// PyWidget - Excel content add-in: Python code + output, run locally via Pyodide.
const KEY = "pywidget";
const DEFAULT = {
  code: 'name = input("Name: ")\nprint(f"Hello, {name}!")\n\nfor i in range(1, 4):\n    print(i, i * i)\n',
  stdin: "World",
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
  st.stdin = $("stdin").value;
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

function renderOut(text) {
  const out = $("out");
  out.textContent = "";
  appendOut(text);
}

function appendOut(text, cls) {
  const span = document.createElement("span");
  if (cls) span.className = cls;
  span.textContent = text;
  $("out").appendChild(span);
  $("out").scrollTop = $("out").scrollHeight;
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

function newWorker() {
  worker = new Worker("worker.js?v=4");
  return worker;
}

function runBtn(isRunning) {
  running = isRunning;
  const b = $("run");
  b.classList.toggle("stop", isRunning);
  b.querySelector("span").textContent = isRunning ? "Stop" : "Run";
  b.title = isRunning ? "Stop the program" : "Run (Ctrl+Enter)";
}

function stopRun() {
  if (worker) worker.terminate();     // kills infinite loops instantly
  worker = null;                      // next run starts a fresh Python
  appendOut("\n[stopped]\n", "err");
  st.out = $("out").textContent;
  st.ran = "stopped · " + new Date().toLocaleString("en-GB");
  setStatus("stopped", "err");
  runBtn(false);
  saveNow();
}

function run() {
  if (running) return stopRun();
  saveNow();
  $("out").textContent = "";
  if (st.view === "closed") setView("open");
  runBtn(true);

  let text = "";
  const add = (t, cls) => { text += t; appendOut(t, cls); };
  const w = worker || newWorker();
  w.onmessage = (e) => {
    const m = e.data;
    if (m.t === "status") setStatus(m.s, "busy");
    else if (m.t === "out") add(m.s);
    else if (m.t === "err") add(m.s, "err");
    else if (m.t === "meta") add(m.s, "meta");
    else if (m.t === "img") {
      const img = document.createElement("img");
      img.className = "fig";
      img.src = "data:image/png;base64," + m.b64;
      $("out").appendChild(img);
      $("out").scrollTop = $("out").scrollHeight;
      text += "[figure]\n";
    } else if (m.t === "done") {
      st.ran = `${m.ok ? "ok" : "error"} · ${m.ms} ms · ${new Date().toLocaleString("en-GB")}`;
      setStatus(m.ok ? `done · ${m.ms} ms` : "error", m.ok ? "ok" : "err");
      st.out = text;
      runBtn(false);
      saveNow();
    }
  };
  w.onerror = (e) => {
    add("Worker error: " + (e.message || "could not start"), "err");
    setStatus("error", "err");
    worker = null;
    runBtn(false);
  };
  w.postMessage({ code: st.code, input: $("stdin").value.replace(/\r\n?/g, "\n").split("\n") });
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
      Tab: (cm) => cm.replaceSelection("    ")
    }
  });
  editor.setValue(st.code);
  editor.on("change", () => { showProps(); save(); });

  $("stdin").value = st.stdin;
  $("stdin").addEventListener("input", save);
  $("stdinRow").hidden = true;          // code fills the widget; click "stdin" to show
  if (st.out) renderOut(st.out); else appendOut("Press Run to see the output.", "hint");

  $("run").onclick = run;
  $("trim").onclick = trimToSelection;
  $("stdinBtn").onclick = () => {
    const r = $("stdinRow");
    r.hidden = !r.hidden;
    $("stdinBtn").classList.toggle("on", !r.hidden);
    editor.refresh();
  };
  $("close").onclick = () => setView("closed");
  $("full").onclick = () => setView(st.view === "full" ? "open" : "full");

  setupDivider();
  setView(["closed", "open", "full"].includes(st.view) ? st.view : "closed");
  showProps();
  window.addEventListener("resize", () => editor.refresh());
  setStatus(officeSettings() ? "ready" : "browser mode");
}

if (window.Office && Office.onReady) Office.onReady(init);
else document.addEventListener("DOMContentLoaded", init);
