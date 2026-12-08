// PyWidget export: turns the last real run into an animated GIF (+ static PNG + live link).
// Frame 1 is the finished result, so PDFs/printouts (which freeze GIFs on frame 1) still show code + output.

const EX = {
  S: 2,                 // render at 2x so it stays sharp in Word
  PAD: 14, HEAD: 46, FOOT: 14,
  LH: 19, FONT: 13,
  MAX_BODY: 620,        // max logical height of the panes
  colors: {
    bg: "#0b0d12", card: "#12151c", panel: "#171b24", panel2: "#1d2230", line: "rgba(255,255,255,0.08)",
    text: "#e6e9f0", muted: "#8a93a6", faint: "#5b6375", accent: "#7c8cff", accent2: "#5ee0c1",
    err: "#ff6b7d", ok: "#4ade80", busy: "#fbbf24",
    keyword: "#c792ff", def: "#7cc4ff", builtin: "#5ee0c1", string: "#b7e07a", number: "#ffb86b",
    comment: "#5b6375", "variable-2": "#ffcf7a", operator: "#8fd8ff", property: "#9fb4ff", meta: "#ff9fd0",
    bracket: "#9aa3b5", punctuation: "#9aa3b5"
  }
};
const MONO = '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace';
const UI = '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif';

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
function codeLines() {
  const lines = [];
  const n = editor.lineCount();
  for (let i = 0; i < n; i++) {
    const toks = editor.getLineTokens(i).map((t) => {
      const type = (t.type || "").split(" ")[0];
      return { s: t.string, c: EX.colors[type] || EX.colors.text };
    });
    lines.push(toks);
  }
  while (lines.length && lines[lines.length - 1].every((t) => !t.s.trim())) lines.pop();
  return lines;
}

// recorded output -> wrapped lines of coloured segments, images as blocks
async function outputItems(rec, cols, paneW) {
  const items = [];
  let cur = [];
  let len = 0;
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
    const color = r.cls === "err" ? EX.colors.err : r.cls === "meta" ? EX.colors.accent2 : EX.colors.text;
    for (const ch of r.s.split(/(\n)/)) {
      if (ch === "\n") { push(); continue; }
      let rest = ch;
      while (rest.length) {
        const room = cols - len;
        if (room <= 0) { push(); continue; }
        const part = rest.slice(0, room);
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

function itemH(it) { return it.img ? it.h + 8 : EX.LH; }

async function buildScene() {
  const c = document.createElement("canvas").getContext("2d");
  c.font = `${EX.FONT}px ${MONO}`;
  const cw = c.measureText("M").width;
  // size the image to the content: wide enough for the longest code and output lines (within limits)
  const code0 = codeLines();
  const codeMax = Math.max(20, ...code0.map((l) => l.reduce((a, t) => a + t.s.length, 0)));
  const outMax = Math.max(20, ...lastRun.rec.filter((r) => r.s).map((r) => r.s).join("").split("\n").map((l) => l.length));
  const hasImg = lastRun.rec.some((r) => r.img);
  const needCode = 58 + codeMax * cw, needOut = Math.max(30 + outMax * cw, hasImg ? 400 : 0);
  const W = Math.round(Math.min(1320, Math.max(760, EX.PAD * 2 + 12 + needCode + needOut)));
  const innerW = W - EX.PAD * 2 - 12;
  let codeW = Math.round(innerW * needCode / (needCode + needOut));
  codeW = Math.min(Math.max(codeW, innerW * 0.35), innerW * 0.65);
  const outW = innerW - codeW;
  const outCols = Math.max(10, Math.floor((outW - 24) / cw));
  const code = codeLines();
  const out = await outputItems(lastRun.rec, outCols, outW - 24);

  const codeH = code.length * EX.LH + 24;
  const outH = 34 + out.reduce((a, it) => a + itemH(it), 0) + 20;
  const body = Math.min(EX.MAX_BODY, Math.max(160, codeH, outH));
  const H = EX.HEAD + body + EX.FOOT + EX.PAD;
  return { W, cw, codeW, outW, code, out, body, H };
}

// draw one frame: codeN = code lines shown, outN = output items shown, phase = "type" | "run" | "done"
function drawFrame(ctx, sc, codeN, outN, phase) {
  const { S, PAD, HEAD, LH, FONT, colors: K } = EX;
  const W = sc.W;
  ctx.setTransform(S, 0, 0, S, 0, 0);
  ctx.fillStyle = K.bg;
  ctx.fillRect(0, 0, W, sc.H);
  // card
  rr(ctx, 4, 4, W - 8, sc.H - 8, 16);
  ctx.fillStyle = K.card; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.lineWidth = 1; ctx.stroke();

  // header: badge + file name
  const g = ctx.createLinearGradient(PAD, 0, PAD + 26, 0);
  g.addColorStop(0, K.accent2); g.addColorStop(1, K.accent);
  rr(ctx, PAD + 2, 14, 26, 18, 6); ctx.fillStyle = g; ctx.fill();
  ctx.fillStyle = K.bg; ctx.font = `700 10px ${UI}`; ctx.textBaseline = "middle";
  ctx.fillText("PY", PAD + 8, 23.5);
  ctx.fillStyle = K.muted; ctx.font = `12px ${MONO}`;
  ctx.fillText("main.py", PAD + 38, 23.5);

  // status pill + run button
  const label = phase === "done" ? "done" : phase === "run" ? "running…" : "ready";
  const dot = phase === "done" ? K.ok : phase === "run" ? K.busy : K.faint;
  ctx.font = `11.5px ${UI}`;
  const pw = ctx.measureText(label).width + 30;
  const bx = W - PAD - 70, px = bx - 8 - pw;
  rr(ctx, px, 12, pw, 22, 11); ctx.fillStyle = "rgba(255,255,255,0.04)"; ctx.fill();
  ctx.strokeStyle = K.line; ctx.stroke();
  ctx.beginPath(); ctx.arc(px + 12, 23, 3.5, 0, 7); ctx.fillStyle = dot; ctx.fill();
  ctx.fillStyle = phase === "done" ? K.text : K.muted; ctx.fillText(label, px + 21, 23.5);
  const rg = ctx.createLinearGradient(bx, 0, bx + 70, 0);
  rg.addColorStop(0, K.accent2); rg.addColorStop(1, K.accent);
  rr(ctx, bx, 9, 70, 28, 14); ctx.fillStyle = rg; ctx.fill();
  if (phase === "run") { ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1; }
  ctx.fillStyle = K.bg;
  ctx.beginPath(); ctx.moveTo(bx + 16, 17); ctx.lineTo(bx + 16, 29); ctx.lineTo(bx + 26, 23); ctx.closePath(); ctx.fill();
  ctx.font = `600 13px ${UI}`; ctx.fillText("Run", bx + 32, 23.5);

  // code pane
  const top = HEAD;
  const cx = PAD;
  rr(ctx, cx, top, sc.codeW, sc.body, 12); ctx.fillStyle = K.panel; ctx.fill(); ctx.strokeStyle = K.line; ctx.stroke();
  ctx.save(); rr(ctx, cx, top, sc.codeW, sc.body, 12); ctx.clip();
  ctx.font = `${FONT}px ${MONO}`;
  const maxCode = Math.floor((sc.body - 24) / LH);
  const shown = Math.min(codeN, sc.code.length);
  for (let i = 0; i < Math.min(shown, maxCode); i++) {
    const y = top + 12 + i * LH + LH / 2;
    ctx.fillStyle = K.faint;
    ctx.textAlign = "right"; ctx.fillText(String(i + 1), cx + 30, y); ctx.textAlign = "left";
    let x = cx + 42;
    for (const t of sc.code[i]) { ctx.fillStyle = t.c; ctx.fillText(t.s, x, y); x += t.s.length * sc.cw; }
  }
  const fade = ctx.createLinearGradient(cx + sc.codeW - 28, 0, cx + sc.codeW, 0);
  fade.addColorStop(0, "rgba(23,27,36,0)"); fade.addColorStop(1, K.panel);
  ctx.fillStyle = fade; ctx.fillRect(cx + sc.codeW - 28, top, 28, sc.body);
  if (sc.code.length > maxCode && shown >= maxCode) {
    ctx.fillStyle = K.faint; ctx.fillText(`… ${sc.code.length - maxCode + 1} more lines`, cx + 42, top + 12 + (maxCode - 1) * LH + LH / 2);
  }
  if (phase === "type" && shown < sc.code.length) {              // blinking-style cursor
    const y = top + 12 + Math.min(shown, maxCode - 1) * LH;
    ctx.fillStyle = K.accent; ctx.fillRect(cx + 42, y + 3, 2, LH - 6);
  }
  ctx.restore();

  // output pane
  const ox = cx + sc.codeW + 12;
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
  // show the newest output if it doesn't fit (like a scrolled terminal)
  const avail = sc.body - 33 - 20;
  let total = 0, start = items.length;
  while (start > 0 && total + itemH(items[start - 1]) <= avail) { total += itemH(items[start - 1]); start--; }
  let y = top + 44;
  ctx.font = `${FONT}px ${MONO}`;
  for (const it of items.slice(start)) {
    if (it.img) {
      rr(ctx, ox + 12, y, it.w, it.h, 8); ctx.fillStyle = "#fff"; ctx.fill();
      ctx.save(); rr(ctx, ox + 12, y, it.w, it.h, 8); ctx.clip(); ctx.drawImage(it.img, ox + 12, y, it.w, it.h); ctx.restore();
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
function timeline(sc) {
  const f = [];
  const nc = sc.code.length, no = sc.out.length;
  f.push([nc, no, "done", 1600]);
  f.push([0, 0, "type", 350]);
  const cs = Math.max(1, Math.ceil(nc / 22));
  for (let i = cs; i < nc; i += cs) f.push([i, 0, "type", 110]);
  f.push([nc, 0, "type", 500]);
  f.push([nc, 0, "run", 450]);
  const os = Math.max(1, Math.ceil(no / 22));
  for (let i = os; i < no; i += os) f.push([nc, i, "run", 110]);
  f.push([nc, no, "done", 3200]);
  return f;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function exportGif() {
  if (!lastRun || lastRun.code !== st.code) { setStatus("press Run first", "err"); return; }
  setStatus("exporting 0%", "busy");
  await document.fonts.ready;
  let lib;
  try { lib = await import("./vendor/gifenc.esm.js"); }
  catch (e) { lib = await import("./gifenc.esm.js"); }      // also accept it in the main folder
  const { GIFEncoder, quantize, applyPalette } = lib;
  const sc = await buildScene();
  const w = sc.W * EX.S, h = Math.round(sc.H * EX.S);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  const frames = timeline(sc);
  drawFrame(ctx, sc, frames[0][0], frames[0][1], frames[0][2]);
  const pngUrl = canvas.toDataURL("image/png");
  const palette = quantize(ctx.getImageData(0, 0, w, h).data, 256);

  const gif = GIFEncoder();
  for (let i = 0; i < frames.length; i++) {
    const [cn, on, ph, delay] = frames[i];
    drawFrame(ctx, sc, cn, on, ph);
    const idx = applyPalette(ctx.getImageData(0, 0, w, h).data, palette);
    gif.writeFrame(idx, w, h, i === 0 ? { palette, delay } : { delay });
    setStatus(`exporting ${Math.round(((i + 1) / frames.length) * 100)}%`, "busy");
    await tick();
  }
  gif.finish();
  const blob = new Blob([gif.bytes()], { type: "image/gif" });
  showExport(URL.createObjectURL(blob), pngUrl, blob.size);
  setStatus("GIF ready", "ok");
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
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch (e) { return null; }
}

// ---------- export panel ----------
function showExport(gifUrl, pngUrl, size) {
  let ov = document.getElementById("exportPanel");
  if (ov) ov.remove();
  ov = document.createElement("div");
  ov.id = "exportPanel";
  const link = codeLink();
  ov.innerHTML = `
    <div class="ex-box">
      <div class="ex-head"><b>Export</b><span>${(size / 1048576).toFixed(1)} MB GIF</span>
        <button class="icon sm" id="exClose" title="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="ex-img"><img src="${gifUrl}" alt="Animated code and output"></div>
      <div class="ex-actions">
        <a class="ex-btn main" href="${gifUrl}" download="main.gif">Download GIF</a>
        <a class="ex-btn" href="${pngUrl}" download="main.png">Download PNG</a>
        <button class="ex-btn" id="exCopy">Copy live link</button>
      </div>
      <input class="ex-link" readonly value="${link}">
      <p class="ex-tip">Word: Insert → Pictures → main.gif. Then select it, press Ctrl+K and paste the link, so clicking it opens the code live.</p>
    </div>`;
  document.getElementById("card").appendChild(ov);
  ov.querySelector("#exClose").onclick = () => ov.remove();
  ov.querySelector("#exCopy").onclick = async () => {
    const inp = ov.querySelector(".ex-link");
    try { await navigator.clipboard.writeText(link); }
    catch (e) { inp.select(); document.execCommand("copy"); }
    ov.querySelector("#exCopy").textContent = "Copied ✓";
  };
}
