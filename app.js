// PyWidget - Excel content add-in: Python code + output, run locally via Pyodide.
const KEY = "pywidget";
const DEFAULT = {
  code: 'name = input("Name: ")\nprint(f"Hello, {name}!")\n\nfor i in range(1, 4):\n    print(i, i * i)\n',
  stdin: "",          // optional pre-filled answers; otherwise input() asks live
  split: 55,          // % of width for code when output is open
  view: "closed",     // closed = code only, open = code + output on right, full = output page
  out: "",            // last output (kept so it shows on reopen / in snapshot)
  ran: ""             // last run info
};

let st = { ...DEFAULT };
let editor = null;
let saveTimer = null;

const $ = (id) => document.getElementById(id);

// ---------- storage: workbook settings inside Office, localStorage in a plain browser ----------
function officeSettings() {
  try {
    return (window.Office && Office.context && Office.context.document &&
            Office.context.document.settings) || null;
  } catch (e) { return null; }
}

function loadState() {
  const s = officeSettings();
  let d = null;
  try {
    d = s ? s.get(KEY) : JSON.parse(localStorage.getItem(KEY) || "null");
  } catch (e) { d = null; }
  if (d && typeof d === "object") st = { ...DEFAULT, ...d };
  if (st.stdin === "World") st.stdin = "";   // old default
}

// keep only the lines needed: strip trailing spaces + blank lines at start/end
function tidy(code) {
  const lines = code.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, ""));
  while (lines.length && lines[0] === "") lines.shift();
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

function saveNow() {
  st.code = tidy(editor.getValue());
  const s = officeSettings();
  if (s) {
    s.set(KEY, st);
    s.saveAsync((r) => {
      if (r.status !== Office.AsyncResultStatus.Succeeded) setStatus("save failed", "err");
    });
  } else {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* ignore */ }
  }
  showProps();
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 600);
}

// ---------- ui helpers ----------
function setStatus(t, kind) {
  const p = $("status");
  p.className = "pill" + (kind ? " " + kind : "");
  p.querySelector("b").textContent = t;
}

function showProps() {
  const code = tidy(editor.getValue());
  const n = code ? code.split("\n").length : 0;
  const chips = [`Python 3.12`, `${n} line${n === 1 ? "" : "s"}`, `${code.length} chars`];
  const box = $("props");
  box.textContent = "";
  chips.forEach((c) => { const s = document.createElement("span"); s.textContent = c; box.appendChild(s); });
  if (st.ran) {
    st.ran.split(" · ").forEach((c, i) => {
      const s = document.createElement("span");
      s.textContent = c;
      if (i === 0) s.className = c === "ok" ? "ok" : "err";
      box.appendChild(s);
    });
  }
}

// ---------- output: batched + capped so floods of print() never freeze the widget ----------
const OUT_MAX = 200000;      // characters kept on screen (older output is trimmed)
const SAVE_MAX = 20000;      // characters saved in the workbook
let outQueue = [];           // pending [text, cls] chunks
let outFrame = 0;
let outChars = 0;

function renderOut(text) {
  outQueue = [];
  outChars = 0;
  $("out").textContent = "";
  appendOut(text);
}

function appendOut(text, cls) {
  if (!text) return;
  outQueue.push([text, cls || ""]);
  if (!outFrame) outFrame = requestAnimationFrame(flushOut);
}

function flushOut() {
  outFrame = 0;
  const out = $("out");
  const live = out.querySelector("input.live");      // keep the input box last
  const frag = document.createDocumentFragment();
  let cur = null, curCls = null;
  for (const [t, c] of outQueue) {                    // merge chunks of the same style
    if (cur && c === curCls) { cur.textContent += t; continue; }
    cur = document.createElement("span");
    if (c) cur.className = c;
    cur.textContent = t;
    curCls = c;
    frag.appendChild(cur);
  }
  for (const [t] of outQueue) outChars += t.length;
  outQueue = [];
  if (live) out.insertBefore(frag, live); else out.appendChild(frag);

  // trim the oldest output when it gets huge
  if (outChars > OUT_MAX) {
    let note = out.querySelector(".trimmed");
    if (!note) {
      note = document.createElement("span");
      note.className = "trimmed hint";
      note.textContent = "… earlier output trimmed …\n";
      out.insertBefore(note, out.firstChild);
    }
    const target = OUT_MAX * 0.8;
    while (outChars > target && note.nextSibling && note.nextSibling !== live) {
      const n = note.nextSibling;
      const len = (n.textContent || "").length;
      if (n.nodeName !== "SPAN" || outChars - len >= target) {   // drop whole old chunks
        outChars -= len;
        n.remove();
      } else {                                                    // or cut the start of a big one
        const cut = n.textContent.indexOf("\n", outChars - target);
        const from = cut < 0 ? outChars - target : cut + 1;
        n.textContent = n.textContent.slice(from);
        outChars -= from;
        break;
      }
    }
  }
  out.scrollTop = out.scrollHeight;
}

function capSave(text) {
  return text.length > SAVE_MAX ? "… (trimmed)\n" + text.slice(-SAVE_MAX) : text;
}

function setView(v) {
  st.view = v;
  const m = $("main");
  m.className = v;
  m.style.setProperty("--a", st.split + "%");
  $("full").innerHTML = v === "full"
    ? '<svg viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
  setTimeout(() => editor && editor.refresh(), 260);   // after slide animation
  save();
}

// ---------- python ----------
let worker = null;
let running = false;
let lastRun = null;        // { code, rec: [{s, cls} | {img}] } of the last finished run (for Export)
let liveInput = false;     // true when the service worker relay is active (typed input() answers)
let handler = null;        // current message handler for the worker

// ---------- service worker: live input() + caching ----------
async function setupServiceWorker() {
  try {
    if (!("serviceWorker" in navigator)) return false;
    // never let the helper hold things up: give it 3 s, then carry on without it
    const reg = navigator.serviceWorker.register("sw.js?v=11", { scope: "./" });
    const ok = await Promise.race([reg.then(() => true), new Promise((r) => setTimeout(() => r(false), 3000))]);
    if (!ok) return false;
    if (!navigator.serviceWorker.controller) {
      await new Promise((ok) => {
        navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true });
        setTimeout(ok, 4000);
      });
    }
    return !!navigator.serviceWorker.controller;
  } catch (e) {
    return false;             // blocked (e.g. some embedded frames): fall back to the stdin box
  }
}

function newWorker() {
  const w = new Worker("worker.js?v=11");
  w.onmessage = (e) => { if (w === worker && handler) handler(e.data); };   // stale workers are ignored
  w.onerror = (e) => { if (w === worker && handler) handler({ t: "fatal", s: e.message || "could not start" }); };
  worker = w;
  return w;
}

// start Python in the background so Run is instant; also preloads the code's imports
function warm() {
  if (running) return;
  const w = worker || newWorker();
  w.postMessage({ t: "warm", code: tidy(editor.getValue()) });
}

function runBtn(isRunning) {
  running = isRunning;
  const b = $("run");
  b.classList.toggle("stop", isRunning);
  b.querySelector("span").textContent = isRunning ? "Stop" : "Run";
  b.querySelector("svg").innerHTML = isRunning
    ? '<rect x="6" y="6" width="12" height="12" rx="2"/>'
    : '<path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.5-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8z"/>';
  b.title = isRunning ? "Stop the program" : "Run (Ctrl+Enter)";
}

function stopRun() {
  if (worker) worker.terminate();     // kills infinite loops instantly
  worker = null;
  handler = null;
  document.querySelectorAll("#out .live").forEach((n) => n.remove());
  outQueue = [];
  appendOut("\n[stopped]\n", "err");
  flushOut();
  st.out = capSave($("out").textContent);
  st.ran = "stopped · " + new Date().toLocaleString("en-GB");
  setStatus("stopped", "err");
  runBtn(false);
  saveNow();
  setTimeout(warm, 300);              // get a fresh Python ready again
}

// inline text box in the output panel for input()
function askInput(id, via, add) {
  flushOut();
  const box = document.createElement("input");
  box.className = "live";
  box.spellcheck = false;
  box.autocomplete = "off";
  box.placeholder = "type and press Enter";
  $("out").appendChild(box);
  $("out").scrollTop = $("out").scrollHeight;
  setStatus("waiting for input", "busy");
  box.focus();
  box.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    const text = box.value;
    box.remove();
    add(text + "\n", "meta");
    setStatus("running…", "busy");
    if (via === "msg") worker.postMessage({ t: "answer", id, text });       // JSPI route
    else navigator.serviceWorker.controller.postMessage({ id, text });   // service-worker route
  });
}

function run() {
  if (running) return stopRun();
  saveNow();
  renderOut("");
  if (st.view === "closed") setView("open");
  runBtn(true);
  setStatus("running…", "busy");

  let text = "";
  const rec = [];
  let recLen = 0;
  const add = (t, cls) => {
    if (recLen < 60000) { rec.push({ s: t, cls: cls || "" }); recLen += t.length; }
    text += t;
    if (text.length > SAVE_MAX * 2) text = text.slice(-SAVE_MAX);
    appendOut(t, cls);
  };
  handler = (m) => {
    if (m.t === "status") setStatus(m.s, "busy");
    else if (m.t === "out") add(m.s);
    else if (m.t === "err") add(m.s, "err");
    else if (m.t === "meta") add(m.s, "meta");
    else if (m.t === "input") askInput(m.id, m.via, add);
    else if (m.t === "img") {
      flushOut();
      const img = document.createElement("img");
      img.className = "fig";
      img.src = "data:image/png;base64," + m.b64;
      $("out").appendChild(img);
      $("out").scrollTop = $("out").scrollHeight;
      text += "[figure]\n";
      rec.push({ img: m.b64 });
    } else if (m.t === "done") {
      st.ran = `${m.ok ? "ok" : "error"} · ${new Date().toLocaleString("en-GB")}`;
      setStatus(m.ok ? "done" : "error", m.ok ? "ok" : "err");
      flushOut();
      st.out = capSave(text);
      lastRun = { code: st.code, rec };
      handler = null;
      runBtn(false);
      saveNow();
    } else if (m.t === "fatal") {
      add("Worker error: " + m.s, "err");
      setStatus("error", "err");
      worker = null;
      handler = null;
      runBtn(false);
    }
  };
  const w = worker || newWorker();
  w.postMessage({
    t: "run",
    code: st.code,
    input: [],
    interactive: liveInput && !!navigator.serviceWorker.controller
  });
}

// ---------- smart paste: remove copied indentation, then align to the cursor (like PyCharm) ----------
function smartPaste(cm, ch) {
  if (ch.origin !== "paste" || ch.text.length < 2) {
    if (ch.origin === "paste") ch.update(ch.from, ch.to, ch.text.map((l) => l.replace(/\t/g, "    ")));
    return;
  }
  let lines = ch.text.map((l) => l.replace(/\t/g, "    ").replace(/\s+$/, ""));
  const ind = (l) => l.match(/^ */)[0].length;
  const used = lines.filter((l) => l.trim());
  const common = used.length ? Math.min(...used.map(ind)) : 0;
  lines = lines.map((l) => l.slice(Math.min(common, ind(l))));            // dedent the block
  const before = cm.getLine(ch.from.line).slice(0, ch.from.ch);
  if (/^\s*$/.test(before)) {                                             // cursor is in leading space:
    lines = lines.map((l, i) => (i === 0 || !l ? l : before + l));         // keep that indent for every line
  }
  ch.update(ch.from, ch.to, lines);
}

// ---------- trim ----------
function trimToSelection() {
  if (!editor.somethingSelected()) { setStatus("select lines first"); return; }
  const r = editor.listSelections()[0];
  const a = Math.min(r.anchor.line, r.head.line);
  const b = Math.max(r.anchor.line, r.head.line);
  const lines = editor.getValue().split("\n").slice(a, b + 1);
  editor.setValue(tidy(lines.join("\n")));
  setStatus(`kept lines ${a + 1}–${b + 1}`);
  saveNow();
}

// ---------- divider drag ----------
function setupDivider() {
  const d = $("divider");
  const m = $("main");
  d.addEventListener("pointerdown", (e) => {
    d.setPointerCapture(e.pointerId);
    d.classList.add("drag");
    const move = (ev) => {
      const r = m.getBoundingClientRect();
      const pct = ((ev.clientX - r.left) / r.width) * 100;
      st.split = Math.round(Math.min(85, Math.max(15, pct)));
      m.style.setProperty("--a", st.split + "%");
      editor.refresh();
    };
    const up = () => {
      d.classList.remove("drag");
      d.removeEventListener("pointermove", move);
      d.removeEventListener("pointerup", up);
      save();
    };
    d.addEventListener("pointermove", move);
    d.addEventListener("pointerup", up);
  });
}

// ---------- start ----------
function init() {
  loadState();
  editor = CodeMirror.fromTextArea($("code"), {
    mode: "python", theme: "pw", lineNumbers: true,
    indentUnit: 4, tabSize: 4, indentWithTabs: false,
    extraKeys: {
      "Ctrl-Enter": run, "Cmd-Enter": run,
      "Shift-Ctrl-E": () => exportGif(), "Shift-Cmd-E": () => exportGif(),
      Tab: (cm) => cm.replaceSelection("    ")
    }
  });
  const linked = typeof codeFromLink === "function" ? codeFromLink() : null;   // opened from a "live link"
  if (linked) { st.code = linked; st.out = ""; }
  editor.setValue(st.code);
  editor.on("beforeChange", smartPaste);
  editor.on("change", () => { showProps(); save(); });

  if (st.out) renderOut(st.out); else appendOut("Press Run (Ctrl+Enter) to see the output.", "hint");

  $("run").onclick = run;
  $("trim").onclick = trimToSelection;
  $("export").onclick = () => { if (!running) exportGif(); };
  $("close").onclick = () => setView("closed");
  $("full").onclick = () => setView(st.view === "full" ? "open" : "full");

  setupDivider();
  setView(["closed", "open", "full"].includes(st.view) ? st.view : "closed");
  showProps();
  window.addEventListener("resize", () => editor.refresh());
  setStatus("starting Python…", "busy");
  let warmTimer = null;
  editor.on("change", () => { clearTimeout(warmTimer); warmTimer = setTimeout(warm, 1500); });  // preload new imports
  // start Python straight away (doesn't wait for the service worker)
  handler = (m) => {
    if (running) return;
    if (m.t === "warm") setStatus("ready", "ok");
    else if (m.t === "fatal" || m.t === "err") { setStatus("Python failed to start", "err"); appendOut((m.s || "") + "\n", "err"); }
  };
  warm();
  setupServiceWorker().then((ok) => { liveInput = ok; }).catch(() => { liveInput = false; });
}

// start only when every script on the page has loaded AND Office is ready
// (office.js can report "ready" instantly from cache, before export.js has loaded)
const domReady = new Promise((r) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", r, { once: true }) : r()));
const officeReady = window.Office && Office.onReady ? new Promise((r) => Office.onReady(r)) : Promise.resolve();
Promise.all([domReady, officeReady]).then(init);
