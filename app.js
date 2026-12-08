// PyWidget - Excel content add-in: Python code + output, run locally via Pyodide.
const KEY = "pywidget";
const PYODIDE_URL = new URL("vendor/pyodide/", location.href).href;  // bundled core, works offline
const PKG_CDN = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";      // extra packages (numpy, matplotlib…)

// package list from the CDN with absolute URLs, so packages download from there.
// offline -> falls back to the bundled list (plain Python still works)
async function cdnLockURL() {
  try {
    const lock = await (await fetch(PKG_CDN + "pyodide-lock.json")).json();
    for (const k in lock.packages) {
      const f = lock.packages[k].file_name;
      if (!/^https?:/.test(f)) lock.packages[k].file_name = PKG_CDN + f;
    }
    return URL.createObjectURL(new Blob([JSON.stringify(lock)], { type: "application/json" }));
  } catch (e) {
    return undefined;
  }
}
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
let py = null;        // pyodide instance
let pyLoading = null;
let saveTimer = null;
let mplReady = false;

// matplotlib: draw figures into the output panel instead of a popup window
const MPL_SETUP = `
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as _pw_plt, io as _pw_io, base64 as _pw_b64
from js import pwShowImage as _pw_img
def _pw_flush(*args, **kwargs):
    for n in _pw_plt.get_fignums():
        f = _pw_plt.figure(n)
        buf = _pw_io.BytesIO()
        f.savefig(buf, format="png", dpi=110, bbox_inches="tight", facecolor="white")
        _pw_img(_pw_b64.b64encode(buf.getvalue()).decode())
    _pw_plt.close("all")
_pw_plt.show = _pw_flush
`;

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
function getPy() {
  if (py) return Promise.resolve(py);
  if (!pyLoading) {
    setStatus("loading Python…", "busy");
    pyLoading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PYODIDE_URL + "pyodide.js";
      s.onload = async () => {
        const lockFileURL = await cdnLockURL();
        const opts = { indexURL: PYODIDE_URL };
        if (lockFileURL) opts.lockFileURL = lockFileURL;
        loadPyodide(opts).then(resolve, reject);
      };
      s.onerror = () => reject(new Error("could not download Pyodide"));
      document.head.appendChild(s);
    }).then((p) => { py = p; return p; });
  }
  return pyLoading;
}

window.pwShowImage = (b64) => {
  const img = document.createElement("img");
  img.className = "fig";
  img.src = "data:image/png;base64," + b64;
  $("out").appendChild(img);
  $("out").scrollTop = $("out").scrollHeight;
};

async function run() {
  saveNow();
  const btn = $("run");
  btn.disabled = true;
  let text = "";
  const add = (t, cls) => { text += t; appendOut(t, cls); };
  $("out").textContent = "";
  if (st.view === "closed") setView("open");

  try {
    const p = await getPy();
    const input = $("stdin").value.replace(/\r\n?/g, "\n").split("\n");
    let idx = 0;
    const dec = new TextDecoder();
    p.setStdout({ write: (buf) => { add(dec.decode(buf)); return buf.length; } });   // unbuffered: prompts appear before input
    p.setStderr({ write: (buf) => { add(dec.decode(buf), "err"); return buf.length; } });
    p.setStdin({
      stdin: () => {
        if (idx >= input.length || (idx === input.length - 1 && input[idx] === "")) return null;
        const line = input[idx++];
        add(line + "\n", "meta");              // echo input so output reads like a terminal
        return line;
      }
    });

    // download any packages the code imports (numpy, matplotlib, pandas…), first time only
    setStatus("loading packages…", "busy");
    try {
      await p.loadPackagesFromImports(st.code, { messageCallback: () => {} });
    } catch (e) {
      add("Could not download packages (are you offline?)\n", "err");
    }
    if (!mplReady && /\bmatplotlib\b/.test(st.code)) {
      await p.runPythonAsync(MPL_SETUP);
      mplReady = true;
    }
    setStatus("running…", "busy");

    const ns = p.globals.get("dict")();       // fresh namespace every run
    const t0 = performance.now();
    let ok = true;
    try {
      await p.runPythonAsync(st.code, { globals: ns });
    } catch (e) {
      ok = false;
      const msg = String(e.message || e);
      // keep just the useful tail of the traceback
      const i = msg.indexOf('File "<exec>"');
      add(i >= 0 ? "Traceback:\n  " + msg.slice(i) : msg, "err");
    } finally {
      ns.destroy();
    }
    if (mplReady) await p.runPythonAsync("_pw_flush()");   // show figures even without plt.show()
    const ms = Math.round(performance.now() - t0);
    st.ran = `${ok ? "ok" : "error"} · ${ms} ms · ${new Date().toLocaleString("en-GB")}`;
    setStatus(ok ? `done · ${ms} ms` : "error", ok ? "ok" : "err");
  } catch (e) {
    add("Could not start Python: " + (e.message || e), "err");
    setStatus("error", "err");
  }
  st.out = text;
  btn.disabled = false;
  saveNow();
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
