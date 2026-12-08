// PyWidget export: turns the last real run into an animated GIF, a static PNG and a live link.
// Frame 1 is the finished result, so PDFs/printouts (which freeze GIFs on frame 1) still show code + output.

const EX = {
  PAD: 14, HEAD: 46, FOOT: 14,
  LH: 19, FONT: 13,
  MAX_BODY: 620,                   // max logical height of the panes
  gifScales: { small: 1, standard: 1.5, sharp: 2 },
  pngScales: { standard: 2, print: 3, max: 4 },
  speeds: { slow: 0.5, normal: 1, fast: 1.5, vfast: 2 },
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
  const d = { format: "png", gif: "standard", png: "print", theme: "dark", speed: "normal", show: "both", style: "scroll", split: "off" };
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
  if (sc.partLabel) {
    const fw = ctx.measureText("main.py").width;
    ctx.fillStyle = K.faint; ctx.font = `11.5px ${UI}`;
    ctx.fillText(sc.partLabel, PAD + 46 + fw, 23.5);
  }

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
    ctx.textAlign = "right"; ctx.fillText(String(i + 1 + (sc.codeStart || 0)), cx + 34, y); ctx.textAlign = "left";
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
// frame = [codeLinesShown, outputItemsShown, phase, delayMs, codeScroll]
// rate: 0.5 = half speed … 2 = double speed. Same frames at any speed; only the timing changes.
function timeline(sc, speed) {
  const rate = EX.speeds[speed] || 1, t = (ms) => ms / rate;
  const f = [];
  const nc = sc.showCode ? sc.code.length : 0, no = sc.out.length;
  const long = nc > sc.maxCode;
  const bottom = Math.max(0, nc - sc.maxCode);
  f.push([nc, no, "done", 1600, 0]);                       // frame 1: finished result (what PDFs show), fixed
  if (sc.showCode) {
    f.push([0, 0, "type", t(350), 0]);
    const steps = long ? Math.min(nc, 80) : 22;
    const cs = Math.max(1, Math.ceil(nc / steps));
    const d = long ? 95 : 110;
    for (let i = cs; i < nc; i += cs) f.push([i, 0, "type", t(d), Math.max(0, i - sc.maxCode + 1)]);
    f.push([nc, 0, "type", t(500), bottom]);
  }
  if (sc.showOut) {
    f.push([nc, 0, "run", t(450), bottom]);
    const os = Math.max(1, Math.ceil(no / 22));
    for (let i = os; i < no; i += os) f.push([nc, i, "run", t(110), bottom]);
  }
  f.push([nc, no, "done", 3200, bottom]);                  // final hold, fixed
  return f.map((x) => [x[0], x[1], x[2], Math.max(20, Math.round(x[3])), x[4]]);   // GIF minimum is 20 ms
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

// ---------- split a full picture into page-sized parts (cut between lines, never through text or charts) ----------
function splitScene(full, mode) {
  if (mode === "off") return [full];
  let maxBody;
  if (typeof mode === "number") maxBody = mode;                // explicit window height (GIF slides)
  else {
    const ratio = { page: 1.42, half: 0.68, slide: 0.5625 }[mode] || 1.42;   // portrait page / half page / 16:9 slide
    maxBody = Math.max(200, Math.round(full.W * ratio) - EX.HEAD - EX.FOOT - EX.PAD);
  }
  const rows = Math.max(4, Math.floor((maxBody - 24) / EX.LH));
  const codePages = [];
  for (let i = 0; i < full.code.length; i += rows) codePages.push([i, full.code.slice(i, i + rows)]);
  const outPages = [];
  let cur = [], h = 0;
  const avail = maxBody - 53;
  for (const it of full.out) {
    const ih = itemH(it);
    if (cur.length && h + ih > avail) { outPages.push(cur); cur = []; h = 0; }
    cur.push(it); h += ih;
  }
  if (cur.length) outPages.push(cur);
  const n = Math.max(full.showCode ? codePages.length : 0, full.showOut ? outPages.length : 0, 1);
  if (n === 1) return [full];
  const parts = [];
  for (let k = 0; k < n; k++) {
    const [start, code] = codePages[k] || [full.code.length, []];
    const out = outPages[k] || [];
    const codeH = full.showCode ? code.length * EX.LH + 24 : 0;
    const outH = full.showOut ? 34 + out.reduce((a, it) => a + itemH(it), 0) + 20 : 0;
    const body = Math.max(160, codeH, outH);
    parts.push({ ...full, code, codeStart: start, out, body, maxCode: Math.floor((body - 24) / EX.LH),
                 H: EX.HEAD + body + EX.FOOT + EX.PAD, partLabel: `part ${k + 1} of ${n}` });
  }
  if (mode === "slide") {                                      // real slides: every one exactly 16:9
    const H = Math.round(full.W * 0.5625), b2 = H - EX.HEAD - EX.FOOT - EX.PAD;
    return parts.map((p) => ({ ...p, body: b2, maxCode: Math.floor((b2 - 24) / EX.LH), H }));
  }
  return parts;
}

// minimal ZIP writer (stored, no compression: PNGs are already compressed)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
async function makeZip(files) {
  const enc = new TextEncoder(), chunks = [], central = [];
  let offset = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4],
     [18, data.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
      .forEach(([o, v, n]) => (n === 4 ? lh.setUint32(o, v, true) : lh.setUint16(o, v, true)));
    chunks.push(lh.buffer, name, data);
    const ch = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0, 2], [10, 0, 2], [12, time, 2], [14, date, 2], [16, crc, 4],
     [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]]
      .forEach(([o, v, n]) => (n === 4 ? ch.setUint32(o, v, true) : ch.setUint16(o, v, true)));
    central.push(ch.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, csize, 4], [16, offset, 4]]
    .forEach(([o, v, n]) => (n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true)));
  return new Blob([...chunks, ...central, end.buffer], { type: "application/zip" });
}

// several parts stacked with gaps (for the preview)
async function stackPreview(parts, scale) {
  const gap = 18;
  const W = Math.max(...parts.map((p) => p.W)), H = parts.reduce((a, p) => a + p.H, 0) + gap * (parts.length - 1);
  const c = document.createElement("canvas");
  c.width = Math.round(W * scale); c.height = Math.round(H * scale);
  const x = c.getContext("2d");
  let y = 0;
  for (const p of parts) {
    const pc = document.createElement("canvas");
    pc.width = Math.round(p.W * scale); pc.height = Math.round(p.H * scale);
    drawFrame(pc.getContext("2d"), p, scale, p.code.length, p.out.length, "done", 0);
    x.drawImage(pc, 0, Math.round(y * scale));
    y += p.H + gap;
  }
  return new Promise((ok) => c.toBlob((b) => ok({ blob: b }), "image/png"));
}

// ---------- GIF encoding: palette mapping runs in parallel background workers ----------
let gifPool = null;
function getPool() {
  if (gifPool) return gifPool;
  const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
  const workers = [];
  try { for (let i = 0; i < n; i++) workers.push(new Worker("gifworker.js?v=14")); } catch (e) { /* no workers: inline */ }
  const waiting = new Map();
  let seq = 0, rr = 0;
  workers.forEach((w) => { w.onmessage = (e) => { const r = waiting.get(e.data.id); waiting.delete(e.data.id); e.data.err ? r.no(e.data.err) : r.ok(e.data.idx); }; });
  gifPool = {
    size: workers.length,
    map(buf, palette) {
      if (!workers.length) return Promise.reject(new Error("no workers"));
      const id = ++seq;
      return new Promise((ok, no) => {
        waiting.set(id, { ok, no });
        workers[rr++ % workers.length].postMessage({ id, buf, palette }, [buf]);
      });
    }
  };
  return gifPool;
}

// frames come from a generator of { draw(ctx), delay }; encodes with up to 2 frames per worker in flight
async function encodeGif(w, h, frames, palette, onProgress) {
  const { GIFEncoder, applyPalette } = await gifLib();
  const pool = getPool();
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const gif = GIFEncoder();
  const inflight = [];
  const limit = Math.max(2, pool.size * 2);
  let done = 0;
  const T = 255;                                        // transparent index: pixel unchanged
  const match = palette.slice(0, 255);                  // real colours only: pixels never map to T
  let prev = null;
  const flushOne = async () => {
    const { p, delay, first } = inflight.shift();
    const idx = await p;
    if (first) {
      gif.writeFrame(idx, w, h, { palette, delay, transparent: true, transparentIndex: T, dispose: 1 });
    } else {
      const out = new Uint8Array(idx.length);           // only pixels that changed are stored
      for (let i = 0; i < idx.length; i++) out[i] = idx[i] === prev[i] ? T : idx[i];
      gif.writeFrame(out, w, h, { delay, transparent: true, transparentIndex: T, dispose: 1 });
    }
    prev = idx;
    onProgress(++done / frames.length);
  };
  for (let i = 0; i < frames.length; i++) {
    frames[i].draw(ctx);
    const data = ctx.getImageData(0, 0, w, h).data;
    let p;
    if (pool.size) {
      const copy = data.slice();                       // kept in case a worker fails
      p = pool.map(data.buffer, match).catch(() => applyPalette(copy, match, "rgb565"));
    } else { p = Promise.resolve(applyPalette(data, match, "rgb565")); await tick(); }
    inflight.push({ p, delay: frames[i].delay, first: i === 0 });
    if (inflight.length >= limit) await flushOne();
  }
  while (inflight.length) await flushOne();
  gif.finish();
  return new Blob([gif.bytes()], { type: "image/gif" });
}

// palette from a small copy of the whole picture, so colours further down (charts) are included
async function paletteFor(canvas) {
  const { quantize } = await gifLib();
  const k = Math.min(1, 700 / canvas.width);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(canvas.width * k)); c.height = Math.max(1, Math.round(canvas.height * k));
  const x = c.getContext("2d");
  x.drawImage(canvas, 0, 0, c.width, c.height);
  const pal = quantize(x.getImageData(0, 0, c.width, c.height).data, 255, { format: "rgb565" });
  while (pal.length < 255) pal.push([0, 0, 0]);
  pal.push([255, 0, 255]);                              // index 255 = "same as previous frame" (transparent)
  return pal;
}

// "Scroll" style: the full picture glides past under a pinned header, top to bottom
async function renderScrollGif(scFull, scView, scale, speed, onProgress) {
  const full = document.createElement("canvas");
  full.width = Math.round(scFull.W * scale); full.height = Math.round(scFull.H * scale);
  drawFrame(full.getContext("2d"), scFull, scale, scFull.code.length, scFull.out.length, "done", 0);
  const w = full.width;
  const viewH = Math.min(full.height, Math.round(scView.H * scale));
  const head = Math.round(EX.HEAD * scale);
  const travel = full.height - viewH;
  const frames = [];
  const at = (off) => ({
    draw(ctx) {
      ctx.drawImage(full, 0, 0, w, head, 0, 0, w, head);                              // pinned header
      ctx.drawImage(full, 0, head + off, w, viewH - head, 0, head, w, viewH - head);    // scrolling body
    }
  });
  if (travel <= 2) {
    frames.push({ ...at(0), delay: 4000 });
  } else {
    const pxPerSec = 190 * (EX.speeds[speed] || 1) * scale;
    const secs = travel / pxPerSec;                                      // how long the scroll lasts
    let n = Math.min(Math.max(Math.ceil(secs * 10), 8), 140);           // ~10 fps, capped to keep files small
    const frameMs = Math.max(20, Math.round((secs * 1000) / n));         // slower = each frame held longer
    frames.push({ ...at(0), delay: 1500 });
    for (let i = 1; i < n; i++) {
      const t = i / n, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;   // ease in/out
      frames.push({ ...at(Math.round(travel * e)), delay: frameMs });
    }
    frames.push({ ...at(travel), delay: 2500 });
  }
  const palette = await paletteFor(full);
  const blob = await encodeGif(w, viewH, frames, palette, onProgress);
  return { blob, w, h: viewH, frames: frames.length, secs: frames.reduce((a, f) => a + f.delay, 0) / 1000 };
}

// "Slides" style: the full picture as page-sized slides, each held long enough to read
async function renderSlidesGif(scFull, scView, scale, speed, onProgress) {
  const rate = EX.speeds[speed] || 1;
  let parts = splitScene(scFull, scView.body);
  const body = Math.max(...parts.map((p) => p.body));        // same card size on every slide: no jumping
  parts = parts.map((p) => ({ ...p, body, maxCode: Math.floor((body - 24) / EX.LH), H: EX.HEAD + body + EX.FOOT + EX.PAD }));
  const w = Math.round(scFull.W * scale), h = Math.round(parts[0].H * scale);
  const perSlide = (ms) => Math.max(600, Math.round(ms / rate));
  const frames = parts.map((p, i) => ({
    draw: (ctx) => drawFrame(ctx, p, scale, p.code.length, p.out.length, "done", 0),
    delay: parts.length === 1 ? 4000 : perSlide(i === parts.length - 1 ? 5000 : 3500)
  }));
  const pc = document.createElement("canvas"); pc.width = w; pc.height = h;
  const pctx = pc.getContext("2d");
  frames[0].draw(pctx);
  const palette = await paletteFor(pc);
  const blob = await encodeGif(w, h, frames, palette, onProgress);
  return { blob, w, h, frames: frames.length, secs: frames.reduce((a, f) => a + f.delay, 0) / 1000 };
}

// "Typing" style: code types in (scrolling if long), Run is pressed, output appears
async function renderTypingGif(sc, scale, speed, onProgress) {
  const w = Math.round(sc.W * scale), h = Math.round(sc.H * scale);
  const tl = timeline(sc, speed);
  const frames = tl.map(([cn, on, ph, delay, scroll]) => ({ draw: (ctx) => drawFrame(ctx, sc, scale, cn, on, ph, scroll), delay }));
  const pc = document.createElement("canvas"); pc.width = w; pc.height = h;
  drawFrame(pc.getContext("2d"), sc, scale, sc.code.length, sc.out.length, "done", Math.max(0, sc.code.length - sc.maxCode));
  const palette = await paletteFor(pc);
  const blob = await encodeGif(w, h, frames, palette, onProgress);
  return { blob, w, h, frames: frames.length, secs: frames.reduce((a, f) => a + f.delay, 0) / 1000 };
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


// ---------- export panel: choose everything, then press Download ----------
const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
let exJob = 0;
let previewUrl = null;

function seg(name, opts, value) {
  return `<div class="ex-seg" data-name="${name}">` +
    Object.entries(opts).map(([k, label]) => `<button data-v="${k}" class="${k === value ? "on" : ""}">${label}</button>`).join("") +
    `</div>`;
}

const QUALITY = {
  png: { standard: "Screen 2×", print: "Print 3×", max: "Max 4×" },
  gif: { small: "Small 1×", standard: "Standard 1.5×", sharp: "Sharp 2×" }
};

// e.g. pywidget-code-output-dark-2026-12-08-1559.png (never the same name twice in a minute)
let lastName = "", nameCount = 1;
function fileName(ext) {
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  const what = { both: "code-output", code: "code", output: "output" }[exOpts.show];
  const style = ext === "gif" ? "-" + exOpts.style : "";
  const base = `pywidget-${what}-${exOpts.theme}${style}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  nameCount = base === lastName ? nameCount + 1 : 1;
  lastName = base;
  return `${base}${nameCount > 1 ? "-" + nameCount : ""}.${ext}`;
}

// inside Excel, add-in frames silently block downloads
function inOffice() {
  try { return !!(window.Office && Office.context && Office.context.host); } catch (e) { return false; }
}

function triggerDownload(url, name) {
  const a = document.createElement("a");
  a.href = url; a.download = name; a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove();
}

function exportGif() {
  if (running) return;
  if (!lastRun || lastRun.code !== st.code) { setStatus("press Run first", "err"); return; }
  if (!["scroll", "slides", "typing"].includes(exOpts.style)) exOpts.style = "scroll";
  if (!["png", "gif"].includes(exOpts.format)) exOpts.format = "png";
  let ov = document.getElementById("exportPanel");
  if (ov) ov.remove();
  ov = document.createElement("div");
  ov.id = "exportPanel";
  ov.innerHTML = `
    <div class="ex-box">
      <div class="ex-head"><b>Export</b><span id="exInfo"></span>
        <button class="icon sm" id="exClose" title="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="ex-label">Preview · full picture <span>scroll inside the box to check it's all there</span></div>
      <div class="ex-img"><div class="ex-scroll"><img id="exPreview" alt="Preview of the export"></div><div class="ex-bar"><i id="exProg"></i></div></div>
      <div class="ex-grid">
        <label>Format</label>${seg("format", { png: "PNG picture", gif: "GIF animation" }, exOpts.format)}
        <label>Show</label>${seg("show", { both: "Code + output", code: "Code only", output: "Output only" }, exOpts.show)}
        <label>Theme</label>${seg("theme", { dark: "Dark", light: "Light" }, exOpts.theme)}
        <label>Quality</label><div id="exQuality"></div>
        <label class="pngonly">Split</label><div class="pngonly">${seg("split", { off: "Off: one picture", page: "Pages", half: "Half pages", slide: "Slides 16:9" }, exOpts.split)}</div>
        <label class="gifonly">Animation</label><div class="gifonly">${seg("style", { scroll: "Scroll down", slides: "Slides", typing: "Typing" }, exOpts.style)}</div>
        <label class="gifonly">Speed</label><div class="gifonly">${seg("speed", { slow: "0.5× Slow", normal: "1× Normal", fast: "1.5× Fast", vfast: "2× Very fast" }, exOpts.speed)}</div>
      </div>
      <div class="ex-actions">
        <button class="ex-btn main" id="exDownload">Download</button>
        <button class="ex-btn" id="exCopy">Copy live link</button>
        <span id="exDone" class="ex-done"></span>
      </div>
      <div class="ex-result" id="exResult" hidden></div>
      <p class="ex-tip" id="exTip"></p>
    </div>`;
  document.getElementById("card").appendChild(ov);
  const $e = (q) => ov.querySelector(q);
  const close = () => { exJob++; ov.remove(); };
  $e("#exClose").onclick = close;
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });

  const bind = (root) => root.querySelectorAll(".ex-seg").forEach((g) => g.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.classList.contains("on")) return;
    g.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    const name = g.dataset.name === "quality" ? exOpts.format : g.dataset.name;
    exOpts[name] = b.dataset.v;
    saveExOpts();
    syncPanel(ov);
    if (["show", "theme", "split", "format"].includes(name)) updatePreview(ov);   // these change what the picture looks like
  }));
  bind(ov.querySelector(".ex-grid"));
  ov._bind = bind;
  $e("#exDownload").onclick = () => doDownload(ov);
  $e("#exCopy").onclick = async () => {
    const link = codeLink();
    try { await navigator.clipboard.writeText(link); }
    catch (e) {
      const t = document.createElement("textarea"); t.value = link; document.body.appendChild(t); t.select();
      document.execCommand("copy"); t.remove();
    }
    $e("#exCopy").textContent = "Link copied ✓";
    setTimeout(() => { const b = $e("#exCopy"); if (b) b.textContent = "Copy live link"; }, 2000);
  };
  syncPanel(ov);
  updatePreview(ov);
}

// show the right quality choices and tips for the chosen format (no rendering, no download)
function syncPanel(ov) {
  const f = exOpts.format;
  const q = ov.querySelector("#exQuality");
  q.innerHTML = seg("quality", QUALITY[f], exOpts[f]);
  ov._bind(q);
  ov.querySelectorAll(".gifonly").forEach((n) => { n.hidden = f !== "gif"; });
  ov.querySelectorAll(".pngonly").forEach((n) => { n.hidden = f !== "png"; });
  ov.querySelector("#exDownload").textContent = f === "gif" ? "Download GIF" : "Download PNG";
  ov.querySelector("#exDone").textContent = "";
  ov.querySelector("#exTip").innerHTML = f === "gif"
    ? `<b>GIF</b> animates in Word on screen (${{ scroll: "glides down through everything", slides: "shows one page at a time, like slides", typing: "types the code, then shows the output" }[exOpts.style]}).
       PDFs and printouts show only its first frame: for those, use PNG.`
    : `<b>PNG</b> is one sharp picture of everything, however long. Best for PDFs and printing.
       In Word: Insert → Pictures. Ctrl+K on the picture adds the live link.`;
}

// quick low-resolution preview of the full picture
async function updatePreview(ov) {
  await document.fonts.ready;
  const sc = await buildScene(exOpts.theme, exOpts.show, true);
  const parts = exOpts.format === "png" ? splitScene(sc, exOpts.split) : [sc];
  const png = parts.length > 1 ? await stackPreview(parts, 1) : await renderPng(sc, 1);
  if (!ov.isConnected) return;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(png.blob);
  ov.querySelector("#exPreview").src = previewUrl;
  ov.querySelector(".ex-scroll").scrollTop = 0;
  ov.querySelector(".ex-label").innerHTML = parts.length > 1
    ? `Preview · ${parts.length} parts <span>each downloads as its own picture, together in one ZIP</span>`
    : `Preview · full picture <span>scroll inside the box to check it's all there</span>`;
  ov.querySelector("#exInfo").textContent = `${sc.code.length} code lines · ${sc.out.length} output lines` +
    (parts.length > 1 ? ` · ${parts.length} parts` : "");
}

async function doDownload(ov) {
  const $e = (q) => ov.querySelector(q);
  const btn = $e("#exDownload");
  if (btn.disabled) return;
  const job = ++exJob;
  const f = exOpts.format;
  btn.disabled = true;
  $e("#exDone").textContent = "";
  const t0 = performance.now();
  await document.fonts.ready;
  const view = await buildScene(exOpts.theme, exOpts.show, false);
  const full = await buildScene(exOpts.theme, exOpts.show, true);
  let blob, info, zipName = null;
  try {
    if (f === "png") {
      btn.textContent = "Rendering PNG…";
      const parts = splitScene(full, exOpts.split);
      if (parts.length > 1) {
        const base = fileName("png").replace(/\.png$/, "");
        const files = [];
        for (let k = 0; k < parts.length; k++) {
          btn.textContent = `Rendering part ${k + 1} of ${parts.length}…`;
          const png = await renderPng(parts[k], EX.pngScales[exOpts.png]);
          files.push({ name: `${base}-part${k + 1}.png`, blob: png.blob });
        }
        blob = await makeZip(files);
        zipName = base + ".zip";
        info = `${parts.length} PNG parts in a ZIP`;
      } else {
        const png = await renderPng(full, EX.pngScales[exOpts.png]);
        blob = png.blob;
        info = `${png.w}×${png.h}` + (png.scale < EX.pngScales[exOpts.png] - 0.01 ? " (scale lowered to fit browser limits)" : "");
      }
    } else {
      setStatus("creating GIF…", "busy");
      const prog = (p) => {
        if (job !== exJob) return;
        $e("#exProg").style.width = Math.round(p * 100) + "%";
        btn.textContent = `Creating GIF… ${Math.round(p * 100)}%`;
      };
      const scale = EX.gifScales[exOpts.gif];
      const gif = exOpts.style === "typing" ? await renderTypingGif(view, scale, exOpts.speed, prog)
        : exOpts.style === "slides" ? await renderSlidesGif(full, view, scale, exOpts.speed, prog)
        : await renderScrollGif(full, view, scale, exOpts.speed, prog);
      blob = gif.blob;
      info = `${gif.w}×${gif.h}, ${gif.secs.toFixed(1)} s`;
    }
  } catch (e) {
    btn.disabled = false; syncPanel(ov);
    $e("#exDone").textContent = "Export failed: " + (e.message || e);
    setStatus("export failed", "err");
    return;
  }
  if (job !== exJob || !ov.isConnected) return;
  const name = zipName || fileName(f);
  const url = URL.createObjectURL(blob);
  triggerDownload(url, name);
  if (inOffice()) showOfficeFallback(ov, blob, url, name, f, !!zipName);
  else setTimeout(() => URL.revokeObjectURL(url), 60000);
  $e("#exProg").style.width = "0";
  btn.disabled = false;
  syncPanel(ov);
  const done = $e("#exDone");
  done.innerHTML = `✓ Saved <b></b> · ${mb(blob.size)} · ${info} · ${((performance.now() - t0) / 1000).toFixed(1)} s`;
  done.querySelector("b").textContent = name;
  if (inOffice()) {
    done.innerHTML = `✓ Made <b></b> · ${mb(blob.size)}. Excel may block the download: use the options below.`;
    done.querySelector("b").textContent = name;
  }
  setStatus(f === "gif" ? "GIF saved" : "PNG saved", "ok");
}


// Excel fallback: copy the picture, open the browser, or right-click → Save image as
function showOfficeFallback(ov, blob, url, name, format, isZip) {
  const box = ov.querySelector("#exResult");
  box.hidden = false;
  box.innerHTML = `
    <p><b>In Excel, downloads are often blocked.</b> Pick one of these instead:</p>
    <div class="ex-actions">
      ${format === "png" && !isZip ? `<button class="ex-btn main" id="exCopyImg">Copy picture</button>` : ""}
      <button class="ex-btn" id="exOpenBrowser">Open in browser to download</button>
    </div>
    ${isZip ? "" : `<p class="ex-tip">Or right-click the picture below → <b>Save image as…</b> / <b>Copy image</b>.</p>
    <div class="ex-img"><div class="ex-scroll"><img alt="Your export" src="${url}"></div></div>`}
    <p class="ex-tip">"Open in browser" loads this code in your normal browser. Press Run there (answer any inputs again), then Export → Download.</p>`;
  const copy = box.querySelector("#exCopyImg");
  if (copy) copy.onclick = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      copy.textContent = "Copied ✓: paste it into Word";
    } catch (e) {
      copy.textContent = "Copy blocked: right-click the picture instead";
    }
  };
  box.querySelector("#exOpenBrowser").onclick = () => {
    const link = codeLink();
    try { Office.context.ui.openBrowserWindow(link); }
    catch (e) { window.open(link, "_blank", "noopener"); }
  };
  box.scrollIntoView({ block: "nearest" });
}
