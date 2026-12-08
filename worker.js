// PyWidget worker: runs Python (Pyodide) off the main thread so Excel never freezes.
const BASE = new URL("vendor/pyodide/", self.location.href).href;    // bundled core, works offline
const PKG_CDN = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";     // extra packages (numpy, matplotlib…)

importScripts(BASE + "pyodide.js");

let py = null;
let mplReady = false;
const send = (m) => postMessage(m);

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
  send({ t: "status", s: "loading Python…" });
  const opts = { indexURL: BASE };
  const lockFileURL = await cdnLockURL();
  if (lockFileURL) opts.lockFileURL = lockFileURL;
  py = await loadPyodide(opts);
  const dec = new TextDecoder();
  py.setStdout({ write: (b) => { send({ t: "out", s: dec.decode(b) }); return b.length; } });
  py.setStderr({ write: (b) => { send({ t: "err", s: dec.decode(b) }); return b.length; } });
}

self.onmessage = async (e) => {
  const { code, input } = e.data;
  try {
    if (!py) await start();

    send({ t: "status", s: "loading packages…" });
    try {
      await py.loadPackagesFromImports(code, { messageCallback: () => {} });
    } catch (err) {
      send({ t: "err", s: "Could not download packages (are you offline?)\n" });
    }
    if (!mplReady && /\bmatplotlib\b/.test(code)) {
      await py.runPythonAsync(MPL_SETUP);
      mplReady = true;
    }

    // stdin: one line per input(), echoed so output reads like a terminal
    let idx = 0;
    py.setStdin({
      stdin: () => {
        if (idx >= input.length || (idx === input.length - 1 && input[idx] === "")) return null;
        const line = input[idx++];
        send({ t: "meta", s: line + "\n" });
        return line;
      }
    });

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
