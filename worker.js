// PyWidget worker: runs Python (Pyodide) off the main thread so Excel never freezes.
const BASE = new URL("vendor/pyodide/", self.location.href).href;    // bundled core, works offline
const PKG_CDN = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";     // extra packages (numpy, matplotlib…)
const INPUT_URL = new URL("__pw_input__", self.location.href).href;  // answered by the service worker

importScripts(BASE + "pyodide.js");

let py = null;
let ready = null;
let mplReady = false;
let inputSeq = 0;
let pre = [], idx = 0;          // pre-filled stdin lines for the current run
let interactiveSW = false;      // service-worker relay available
let pending = null;             // { id, resolve } while waiting for a typed answer
// output is batched: at most ~20 messages a second, however fast Python prints
let outBuf = "", outKind = "out", lastFlush = 0;
function flush() {
  if (outBuf) { postMessage({ t: outKind, s: outBuf }); outBuf = ""; }
  lastFlush = performance.now();
}
function buffer(kind, s) {
  if (kind !== outKind) { flush(); outKind = kind; }
  outBuf += s;
  if (outBuf.length > 65536 || performance.now() - lastFlush > 50) flush();
}
const send = (m) => { flush(); postMessage(m); };

// input(): pause Python with JSPI (run_sync) and wait for the answer typed in the output panel.
// No helper needed; falls back to the service-worker relay / stdin box where JSPI is missing.
const INPUT_SETUP = `
import builtins, sys
from pyodide.ffi import run_sync, can_run_sync
from js import pwAsk
_pw_orig_input = builtins.input
def _pw_input(prompt=""):
    if not can_run_sync():
        return _pw_orig_input(prompt)
    if prompt:
        sys.stdout.write(str(prompt))
        sys.stdout.flush()
    r = run_sync(pwAsk())
    if r is None:
        raise EOFError("EOF when reading a line")
    return r
builtins.input = _pw_input
`;
function nextPre() {
  if (idx < pre.length) {
    const line = pre[idx++];
    send({ t: "meta", s: line + "\n" });
    return line;
  }
  return undefined;
}
self.pwAsk = () => {
  const p = nextPre();
  if (p !== undefined) return Promise.resolve(p);
  const id = Date.now().toString(36) + "-" + (++inputSeq);
  send({ t: "input", id, via: "msg" });
  return new Promise((resolve) => { pending = { id, resolve }; });
};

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
self.pwShowImage = (b64) => send({ t: "img", b64 });

// package list from the CDN with absolute URLs, so packages download from there.
// offline -> bundled list (plain Python still works)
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

async function start() {
  const opts = { indexURL: BASE };
  const lockFileURL = await cdnLockURL();
  if (lockFileURL) opts.lockFileURL = lockFileURL;
  py = await loadPyodide(opts);
  const dec = new TextDecoder();
  py.setStdout({ write: (b) => { buffer("out", dec.decode(b)); return b.length; } });
  py.setStderr({ write: (b) => { buffer("err", dec.decode(b)); return b.length; } });
  py.setStdin({
    stdin: () => {
      const p = nextPre();
      if (p !== undefined) return p;
      return interactiveSW ? askUser() : null;
    }
  });
  await py.runPythonAsync(INPUT_SETUP);
}

async function prepare(code) {
  if (!ready) ready = start();
  await ready;
  try {
    await py.loadPackagesFromImports(code, { messageCallback: () => {} });
  } catch (err) {
    return false;
  }
  if (!mplReady && /\bmatplotlib\b/.test(code)) {
    await py.runPythonAsync(MPL_SETUP);
    mplReady = true;
  }
  return true;
}

// ask the page for one line and wait for it (synchronous request held open by the service worker)
function askUser() {
  const id = Date.now().toString(36) + "-" + (++inputSeq);
  send({ t: "input", id, via: "sw" });
  try {
    const x = new XMLHttpRequest();
    x.open("GET", INPUT_URL + "?id=" + id, false);
    x.send();
    return x.status === 200 ? x.responseText : null;
  } catch (e) {
    return null;
  }
}

self.onmessage = async (e) => {
  const m = e.data;

  if (m.t === "answer") {          // typed answer for a JSPI-paused input()
    if (pending && pending.id === m.id) { const r = pending.resolve; pending = null; r(m.text); }
    return;
  }

  if (m.t === "warm") {            // start Python + preload imports before Run is pressed
    try { await prepare(m.code); send({ t: "warm" }); }
    catch (err) { ready = null; send({ t: "err", s: "Could not start Python: " + (err.message || err) }); }
    return;
  }

  const { code, input, interactive } = m;
  pending = null;
  try {
    if (!py) send({ t: "status", s: "loading Python…" });
    else send({ t: "status", s: "preparing…" });
    if (!(await prepare(code))) send({ t: "err", s: "Could not download packages (are you offline?)\n" });

    // stdin: pre-filled lines first, then ask live in the output panel
    pre = input.length === 1 && input[0] === "" ? [] : input;
    idx = 0;
    interactiveSW = !!interactive;

    send({ t: "status", s: "running…" });
    const ns = py.globals.get("dict")();     // fresh namespace every run
    const t0 = performance.now();
    let ok = true;
    try {
      await py.runPythonAsync(code, { globals: ns });
    } catch (err) {
      ok = false;
      const msg = String(err.message || err);
      const i = msg.indexOf('File "<exec>"');
      send({ t: "err", s: i >= 0 ? "Traceback:\n  " + msg.slice(i) : msg });
    } finally {
      ns.destroy();
    }
    if (mplReady) await py.runPythonAsync("_pw_flush()");   // figures even without plt.show()
    send({ t: "done", ok, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    send({ t: "err", s: "Could not start Python: " + (err.message || err) });
    send({ t: "done", ok: false, ms: 0 });
  }
};
