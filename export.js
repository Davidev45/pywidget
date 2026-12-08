// PyWidget export: turns the last real run into an animated GIF, a static PNG and a live link.
// Frame 1 is the finished result, so PDFs/printouts (which freeze GIFs on frame 1) still show code + output.

const EX = {
  PAD: 14, HEAD: 46, FOOT: 14,
  LH: 19, FONT: 13,
  MAX_BODY: 620,                   // max logical height of the panes
  gifScales: { small: 1, standard: 1.5, sharp: 2 },
  pngScales: { standard: 2, print: 3, max: 4 },
  speeds: { normal: 1, fast: 0.55 },
  themes: {
    dark: {
      bg: "#0b0d12", card: "#12151c", cardLine: "rgba(255,255,255,0.12)", panel: "#171b24", panelT: "rgba(23,27,36,0)",
      panel2: "#1d2230", line: "rgba(255,255,255,0.08)", pill: "rgba(255,255,255,0.04)", onAccent: "#0b0d12",
      text: "#e6e9f0", muted: "#8a93a6", faint: "#5b6375", accent: "#7c8cff", accent2: "#5ee0c1",
      err: "#ff6b7d", ok: "#4ade80", busy: "#fbbf24", ring: "#ffffff",
      keyword: "#c792ff", def: "#7cc4ff", builtin: "#5ee0c1", string: "#b7e07a", number: "#ffb86b",
      comment: "#5b6375", "variable-2": "#ffcf7a", operator: "#8fd8ff", property: "#9fb4ff", meta: "#ff9fd0",
      bracket: "#9aa3b5", punctuation: "#9aa3b5"
    },
    light: {
      bg: "#ffffff", card: "#ffffff", cardLine: "rgba(15,23,42,0.14)", panel: "#f6f8fb", panelT: "rgba(246,248,251,0)",
      panel2: "#eef2f8", line: "rgba(15,23,42,0.10)", pill: "rgba(15,23,42,0.04)", onAccent: "#ffffff",
      text: "#1f2430", muted: "#5c667a", faint: "#9aa3b5", accent: "#4f5ee8", accent2: "#0f9f86",
      err: "#d6334a", ok: "#16a34a", busy: "#d97706", ring: "#1f2430",
      keyword: "#7c3aed", def: "#2563eb", builtin: "#0f8f7a", string: "#3f8f1f", number: "#c2410c",
      comment: "#8a93a6", "variable-2": "#b45309", operator: "#0369a1", property: "#4f5ee8", meta: "#be185d",
      bracket: "#6b7280", punctuation: "#6b7280"
    }
  }
};
const MONO = '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace';
const UI = '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif';

// remembered export settings
const exOpts = (() => {
  const d = { gif: "sharp", png: "print", theme: "dark", speed: "normal", show: "both" };
  try { return { ...d, ...(JSON.parse(localStorage.getItem("pywidget-export") || "{}")) }; } catch (e) { return d; }
})();
function saveExOpts() { try { localStorage.setItem("pywidget-export", JSON.stringify(exOpts)); } catch (e) { /* ignore */ } }

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImg(src) {
  return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
}

// code -> lines of coloured tokens (uses the editor's own highlighting)
function codeLines(K) {
  const lines = [];
  for (let i = 0; i < editor.lineCount(); i++) {
    lines.push(editor.getLineTokens(i).map((t) => {
      const type = (t.type || "").split(" ")[0];
      return { s: t.string, c: K[type] || K.text };
    }));
  }
  while (lines.length && lines[lines.length - 1].every((t) => !t.s.trim())) lines.pop();
  return lines;
}

// recorded output -> wrapped lines of coloured segments, images as blocks
async function outputItems(rec, cols, paneW, K) {
  const items = [];
  let cur = [], len = 0;
  const push = () => { items.push({ segs: cur }); cur = []; len = 0; };
  for (const r of rec) {
    if (r.img) {
      if (cur.length) push();
      const im = await loadImg("data:image/png;base64," + r.img);
      if (im) {
        const w = Math.min(paneW, im.width / 1.6);
        items.push({ img: im, w, h: (im.height / im.width) * w });
      }
      continue;
    }
    const color = r.cls === "err" ? K.err : r.cls === "meta" ? K.accent2 : K.text;
    for (const ch of r.s.split(/(\n)/)) {
      if (ch === "\n") { push(); continue; }
      let rest = ch;
      while (rest.length) {
        if (cols - len <= 0) { push(); continue; }
        const part = rest.slice(0, cols - len);
        cur.push({ s: part, c: color });
        len += part.length;
        rest = rest.slice(part.length);
      }
    }
  }
  if (cur.length) push();
  while (items.length && items[items.length - 1].segs && !items[items.length - 1].segs.length) items.pop();
  return items;
}

const itemH = (it) => (it.img ? it.h + 8 : EX.LH);

// mode: "both" | "code" | "output"; full = true -> no height limit (PNG shows every line)
async function buildScene(theme, mode = "both", full = false) {
  const K = EX.themes[theme];
  const showCode = mode !== "output", showOut = mode !== "code", both = showCode && showOut;
  const c = document.createElement("canvas").getContext("2d");
  c.font = `${EX.FONT}px ${MONO}`;
  const cw = c.measureText("M").width;
  // size the image to the content: wide enough for the longest code and output lines (within limits)
  const code = codeLines(K);
  const codeMax = Math.max(20, ...code.map((l) => l.reduce((a, t) => a + t.s.length, 0)));
  const outMax = Math.max(20, ...lastRun.rec.filter((r) => r.s).map((r) => r.s).join("").split("\n").map((l) => l.length));
  const hasImg = lastRun.rec.some((r) => r.img);
  const needCode = 82 + codeMax * cw, needOut = Math.max(30 + outMax * cw, hasImg ? 400 : 0);
  const gap = both ? 12 : 0;
  const need = EX.PAD * 2 + gap + (showCode ? needCode : 0) + (showOut ? needOut : 0);
  const W = Math.round(Math.min(1320, Math.max(both ? 760 : 560, need)));
  const innerW = W - EX.PAD * 2 - gap;
  let codeW = 0, outW = 0;
  if (both) {
    codeW = Math.round(innerW * needCode / (needCode + needOut));
    codeW = Math.min(Math.max(codeW, innerW * 0.35), innerW * 0.75);
    outW = innerW - codeW;
  } else if (showCode) codeW = innerW;
  else outW = innerW;
  const out = showOut ? await outputItems(lastRun.rec, Math.max(10, Math.floor((outW - 24) / cw)), outW - 24, K) : [];
  const codeH = showCode ? code.length * EX.LH + 24 : 0;
  const outH = showOut ? 34 + out.reduce((a, it) => a + itemH(it), 0) + 20 : 0;
  const body = full ? Math.max(160, codeH, outH) : Math.min(EX.MAX_BODY, Math.max(160, codeH, outH));
  return { K, W, cw, codeW, outW, code, out, body, showCode, showOut, full,
           maxCode: Math.floor((body - 24) / EX.LH), H: EX.HEAD + body + EX.FOOT + EX.PAD };
}

// draw one frame: codeN = code lines shown, outN = output items shown, phase = "type" | "run" | "done"
function drawFrame(ctx, sc, S, codeN, outN, phase, scroll = 0) {
  const { PAD, HEAD, LH, FONT } = EX;
  const K = sc.K, W = sc.W;
  ctx.setTransform(S, 0, 0, S, 0, 0);
  ctx.textBaseline = "middle";
  ctx.fillStyle = K.bg;
  ctx.fillRect(0, 0, W, sc.H);
  rr(ctx, 4, 4, W - 8, sc.H - 8, 16);
  ctx.fillStyle = K.card; ctx.fill();
  ctx.strokeStyle = K.cardLine; ctx.lineWidth = 1; ctx.stroke();

  // header: badge + file name
  const g = ctx.createLinearGradient(PAD, 0, PAD + 26, 0);
  g.addColorStop(0, K.accent2); g.addColorStop(1, K.accent);
  rr(ctx, PAD + 2, 14, 26, 18, 6); ctx.fillStyle = g; ctx.fill();
  ctx.fillStyle = K.onAccent; ctx.font = `700 10px ${UI}`;
  ctx.fillText("PY", PAD + 8, 23.5);
  ctx.fillStyle = K.muted; ctx.font = `12px ${MONO}`;
  ctx.fillText("main.py", PAD + 38, 23.5);

  // status pill + run button
  const label = phase === "done" ? "done" : phase === "run" ? "running…" : "ready";
  const dot = phase === "done" ? K.ok : phase === "run" ? K.busy : K.faint;
  ctx.font = `11.5px ${UI}`;
  const pw = ctx.measureText(label).width + 30;
  const bx = W - PAD - 70, px = bx - 8 - pw;
  rr(ctx, px, 12, pw, 22, 11); ctx.fillStyle = K.pill; ctx.fill(); ctx.strokeStyle = K.line; ctx.stroke();
  ctx.beginPath(); ctx.arc(px + 12, 23, 3.5, 0, 7); ctx.fillStyle = dot; ctx.fill();
  ctx.fillStyle = phase === "done" ? K.text : K.muted; ctx.fillText(label, px + 21, 23.5);
  const rg = ctx.createLinearGradient(bx, 0, bx + 70, 0);
  rg.addColorStop(0, K.accent2); rg.addColorStop(1, K.accent);
  rr(ctx, bx, 9, 70, 28, 14); ctx.fillStyle = rg; ctx.fill();
  if (phase === "run") { ctx.strokeStyle = K.ring; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1; }
  ctx.fillStyle = K.onAccent;
  ctx.beginPath(); ctx.moveTo(bx + 16, 17); ctx.lineTo(bx + 16, 29); ctx.lineTo(bx + 26, 23); ctx.closePath(); ctx.fill();
  ctx.font = `600 13px ${UI}`; ctx.fillText("Run", bx + 32, 23.5);

  // code pane
  const top = HEAD, cx = PAD;
  if (sc.showCode) {
  rr(ctx, cx, top, sc.codeW, sc.body, 12); ctx.fillStyle = K.panel; ctx.fill(); ctx.strokeStyle = K.line; ctx.stroke();
  ctx.save(); rr(ctx, cx, top, sc.codeW, sc.body, 12); ctx.clip();
  ctx.font = `${FONT}px ${MONO}`;
  const maxCode = sc.maxCode;
  const shown = Math.min(codeN, sc.code.length);
  const last = Math.min(shown, scroll + maxCode);
  const below = shown >= sc.code.length ? sc.code.length - (scroll + maxCode) : 0;   // finished lines hidden below
  const rows = below > 0 ? maxCode - 1 : maxCode;
  for (let i = scroll; i < Math.min(last, scroll + rows); i++) {
    const y = top + 12 + (i - scroll) * LH + LH / 2;
    ctx.fillStyle = K.faint;
    ctx.textAlign = "right"; ctx.fillText(String(i + 1), cx + 34, y); ctx.textAlign = "left";
    let x = cx + 46;
    for (const t of sc.code[i]) { ctx.fillStyle = t.c; ctx.fillText(t.s, x, y); x += t.s.length * sc.cw; }
  }
  const fade = ctx.createLinearGradient(cx + sc.codeW - 28, 0, cx + sc.codeW, 0);
  fade.addColorStop(0, K.panelT); fade.addColorStop(1, K.panel);
  ctx.fillStyle = fade; ctx.fillRect(cx + sc.codeW - 28, top, 28, sc.body);
  if (below > 0) {
    ctx.fillStyle = K.faint; ctx.font = `12px ${UI}`;
    ctx.fillText(`… ${below + 1} more lines (full code in the PNG)`, cx + 46, top + 12 + (maxCode - 1) * LH + LH / 2);
    ctx.font = `${FONT}px ${MONO}`;
  }
  if (phase === "type" && shown < sc.code.length) {
    const y = top + 12 + Math.min(shown - scroll, maxCode - 1) * LH;
    ctx.fillStyle = K.accent; ctx.fillRect(cx + 46, y + 3, 2, LH - 6);
  }
  ctx.restore();
  }

  // output pane
  if (!sc.showOut) return;
  const ox = sc.showCode ? cx + sc.codeW + 12 : cx;
  const og = ctx.createLinearGradient(0, top, 0, top + sc.body);
  og.addColorStop(0, K.panel2); og.addColorStop(1, K.panel);
  rr(ctx, ox, top, sc.outW, sc.body, 12); ctx.fillStyle = og; ctx.fill(); ctx.strokeStyle = K.line; ctx.stroke();
  ctx.fillStyle = K.muted; ctx.font = `600 11px ${UI}`;
  ctx.fillText("OUTPUT", ox + 12, top + 17);
  ctx.fillStyle = K.line; ctx.fillRect(ox, top + 32, sc.outW, 1);
  ctx.save(); rr(ctx, ox, top + 33, sc.outW, sc.body - 33, 12); ctx.clip();
  const items = sc.out.slice(0, outN);
  if (phase === "type" && !items.length) {
    ctx.fillStyle = K.faint; ctx.font = `12px ${UI}`;
    ctx.fillText("Press Run to see the output.", ox + 12, top + 50);
  }
  const avail = sc.body - 53;                      // newest output wins if it doesn't fit (like a terminal)
  let total = 0, start = items.length;
  while (start > 0 && total + itemH(items[start - 1]) <= avail) { total += itemH(items[start - 1]); start--; }
  let y = top + 44;
  ctx.font = `${FONT}px ${MONO}`;
  for (const it of items.slice(start)) {
    if (it.img) {
      rr(ctx, ox + 12, y, it.w, it.h, 8); ctx.fillStyle = "#fff"; ctx.fill();
      ctx.save(); rr(ctx, ox + 12, y, it.w, it.h, 8); ctx.clip(); ctx.drawImage(it.img, ox + 12, y, it.w, it.h); ctx.restore();
      ctx.strokeStyle = K.line; rr(ctx, ox + 12, y, it.w, it.h, 8); ctx.stroke();
      y += it.h + 8;
      continue;
    }
    let x = ox + 12;
    for (const sg of it.segs) { ctx.fillStyle = sg.c; ctx.fillText(sg.s, x, y + LH / 2); x += sg.s.length * sc.cw; }
    y += LH;
  }
  ctx.restore();
}

// timeline: final first (for PDF), then type code, press run, reveal output, hold
// frame = [codeLinesShown, outputItemsShown, phase, delayMs, codeScroll]
// long code scrolls while it types, so the GIF shows every line
function timeline(sc, speed) {
  const f = [], k = EX.speeds[speed] || 1, fast = speed === "fast";
  const nc = sc.showCode ? sc.code.length : 0, no = sc.out.length;
  const long = nc > sc.maxCode;
  const bottom = Math.max(0, nc - sc.maxCode);
  f.push([nc, no, "done", 1600, 0]);                       // frame 1: finished result (what PDFs show)
  if (sc.showCode) {
    f.push([0, 0, "type", 350 * k, 0]);
    const steps = long ? Math.min(nc, fast ? 45 : 80) : (fast ? 12 : 22);
    const cs = Math.max(1, Math.ceil(nc / steps));
    const d = long ? (fast ? 70 : 95) : 110;
    for (let i = cs; i < nc; i += cs) f.push([i, 0, "type", d, Math.max(0, i - sc.maxCode + 1)]);
    f.push([nc, 0, "type", 500 * k, bottom]);
  }
  if (sc.showOut) {
    f.push([nc, 0, "run", 450 * k, bottom]);
    const os = Math.max(1, Math.ceil(no / (fast ? 12 : 22)));
    for (let i = os; i < no; i += os) f.push([nc, i, "run", 110, bottom]);
  }
  f.push([nc, no, "done", 3200, bottom]);
  return f.map((x) => [x[0], x[1], x[2], Math.round(x[3]), x[4]]);
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function gifLib() {
  try { return await import("./vendor/gifenc.esm.js"); }
  catch (e) { return import("./gifenc.esm.js"); }            // also accept it in the main folder
}

// static PNG of the finished result
async function renderPng(sc, scale) {
  // browsers cap canvas size: shrink the scale for very long code instead of failing
  const s = Math.min(scale, 32000 / sc.H, Math.sqrt(240e6 / (sc.W * sc.H)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sc.W * s); canvas.height = Math.round(sc.H * s);
  drawFrame(canvas.getContext("2d"), sc, s, sc.code.length, sc.out.length, "done", 0);
  return new Promise((ok) => canvas.toBlob((b) => ok({ blob: b, w: canvas.width, h: canvas.height, scale: s }), "image/png"));
}

// animated GIF: one shared palette, so every frame matches and encoding stays fast
async function renderGif(sc, scale, speed, onProgress) {
  const { GIFEncoder, quantize, applyPalette } = await gifLib();
  const w = Math.round(sc.W * scale), h = Math.round(sc.H * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const frames = timeline(sc, speed);
  drawFrame(ctx, sc, scale, frames[0][0], frames[0][1], frames[0][2], 0);
  const palette = quantize(ctx.getImageData(0, 0, w, h).data, 256, { format: "rgb565" });
  const gif = GIFEncoder();
  for (let i = 0; i < frames.length; i++) {
    const [cn, on, ph, delay, scroll] = frames[i];
    drawFrame(ctx, sc, scale, cn, on, ph, scroll);
    const idx = applyPalette(ctx.getImageData(0, 0, w, h).data, palette, "rgb565");
    gif.writeFrame(idx, w, h, i === 0 ? { palette, delay } : { delay });
    onProgress((i + 1) / frames.length);
    await tick();
  }
  gif.finish();
  return { blob: new Blob([gif.bytes()], { type: "image/gif" }), w, h, frames: frames.length,
           secs: frames.reduce((a, f) => a + f[3], 0) / 1000 };
}

// ---------- live link (code in the address) ----------
function codeLink() {
  const bytes = new TextEncoder().encode(st.code);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return location.origin + location.pathname + "#code=" + b64;
}

function codeFromLink() {
  const m = location.hash.match(/code=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch (e) { return null; }
}

// ---------- export panel ----------
const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
let exUrls = [];
let exJob = 0;
let exGifValid = false;          // false while a GIF render is pending or was cancelled

function seg(name, opts, value) {
  return `<div class="ex-seg" data-name="${name}">` +
    Object.entries(opts).map(([k, label]) => `<button data-v="${k}" class="${k === value ? "on" : ""}">${label}</button>`).join("") +
    `</div>`;
}

function exportGif() {
  if (running) return;
  if (!lastRun || lastRun.code !== st.code) { setStatus("press Run first", "err"); return; }
  let ov = document.getElementById("exportPanel");
  if (ov) ov.remove();
  ov = document.createElement("div");
  ov.id = "exportPanel";
  ov.innerHTML = `
    <div class="ex-box">
      <div class="ex-head"><b>Export</b><span id="exInfo">rendering…</span>
        <button class="icon sm" id="exClose" title="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="ex-img"><img id="exPreview" alt="Animated code and output"><div class="ex-bar"><i id="exProg"></i></div></div>
      <div class="ex-grid">
        <label>Show</label>${seg("show", { both: "Code + output", code: "Code only", output: "Output only" }, exOpts.show)}
        <label>Theme</label>${seg("theme", { dark: "Dark", light: "Light" }, exOpts.theme)}
        <label>GIF quality</label>${seg("gif", { small: "Small 1×", standard: "Standard 1.5×", sharp: "Sharp 2×" }, exOpts.gif)}
        <label>PNG quality</label>${seg("png", { standard: "Screen 2×", print: "Print 3×", max: "Max 4×" }, exOpts.png)}
        <label>Animation</label>${seg("speed", { normal: "Normal", fast: "Fast" }, exOpts.speed)}
      </div>
      <div class="ex-actions">
        <a class="ex-btn main disabled" id="exGif" download="main.gif">Download GIF</a>
        <a class="ex-btn disabled" id="exPng" download="main.png">Download PNG</a>
        <button class="ex-btn" id="exCopy">Copy live link</button>
      </div>
      <p class="ex-tip"><b>Word:</b> Insert → Pictures → main.gif. To make it clickable, select it, press Ctrl+K and paste the live link.
        In a PDF or printout the GIF shows its first frame: the finished code and output.</p>
    </div>`;
  document.getElementById("card").appendChild(ov);
  exGifValid = false;
  const close = () => { exJob++; ov.remove(); exUrls.forEach((u) => URL.revokeObjectURL(u)); exUrls = []; };
  ov.querySelector("#exClose").onclick = close;
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  ov.querySelectorAll(".ex-seg").forEach((g) => g.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.classList.contains("on")) return;          // already selected: nothing to redo
    g.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    exOpts[g.dataset.name] = b.dataset.v;
    saveExOpts();
    renderExport(ov, g.dataset.name === "png" ? "png" : "all");
  }));
  ov.querySelector("#exCopy").onclick = async () => {
    const link = codeLink();
    try { await navigator.clipboard.writeText(link); }
    catch (e) {
      const t = document.createElement("textarea"); t.value = link; document.body.appendChild(t); t.select();
      document.execCommand("copy"); t.remove();
    }
    ov.querySelector("#exCopy").textContent = "Link copied ✓";
    setTimeout(() => { const b = ov.querySelector("#exCopy"); if (b) b.textContent = "Copy live link"; }, 2000);
  };
  renderExport(ov, "all");
}

async function renderExport(ov, what) {
  if (what === "png" && !exGifValid) what = "all";         // a cancelled GIF render must be redone
  const job = ++exJob;
  const $e = (id) => ov.querySelector(id);
  const t0 = performance.now();
  await document.fonts.ready;
  const sc = await buildScene(exOpts.theme, exOpts.show, false);        // GIF: fixed size, scrolls
  const scFull = await buildScene(exOpts.theme, exOpts.show, true);    // PNG: every line
  if (job !== exJob) return;

  const png = await renderPng(scFull, EX.pngScales[exOpts.png]);
  if (job !== exJob) return;
  const pngUrl = URL.createObjectURL(png.blob); exUrls.push(pngUrl);
  const pa = $e("#exPng");
  pa.href = pngUrl; pa.classList.remove("disabled");
  pa.textContent = `Download PNG · ${mb(png.blob.size)}`;
  pa.title = `${png.w}×${png.h} px` + (png.scale < EX.pngScales[exOpts.png] - 0.01 ? " (scale reduced to fit browser limits)" : "");
  if (what === "png") return;

  const ga = $e("#exGif");
  exGifValid = false;
  ga.classList.add("disabled"); ga.removeAttribute("href"); ga.textContent = "Rendering GIF…";
  $e("#exPreview").src = pngUrl;
  $e("#exInfo").textContent = "rendering…";
  setStatus("exporting…", "busy");
  const gif = await renderGif(sc, EX.gifScales[exOpts.gif], exOpts.speed, (p) => {
    if (job === exJob) $e("#exProg").style.width = Math.round(p * 100) + "%";
  });
  if (job !== exJob) return;
  const gifUrl = URL.createObjectURL(gif.blob); exUrls.push(gifUrl);
  $e("#exPreview").src = gifUrl;
  $e("#exProg").style.width = "0";
  ga.href = gifUrl; ga.classList.remove("disabled");
  exGifValid = true;
  ga.textContent = `Download GIF · ${mb(gif.blob.size)}`;
  const longCode = sc.showCode && sc.code.length > sc.maxCode;
  $e("#exInfo").textContent = `${gif.w}×${gif.h} · ${gif.secs.toFixed(1)} s loop · made in ${((performance.now() - t0) / 1000).toFixed(1)} s` +
    (longCode ? ` · ${sc.code.length} lines: GIF scrolls, PNG shows all` : "");
  setStatus("GIF ready", "ok");
}
