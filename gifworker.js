// PyWidget GIF helper: maps one frame's pixels to the shared palette (the slow part of GIF encoding).
// Several of these run in parallel, one per CPU core.
let lib = null;

async function load() {
  if (lib) return lib;
  try { lib = await import("./vendor/gifenc.esm.js"); }
  catch (e) { lib = await import("./gifenc.esm.js"); }      // also accept it in the main folder
  return lib;
}

self.onmessage = async (e) => {
  const { id, buf, palette } = e.data;
  try {
    const { applyPalette } = await load();
    const idx = applyPalette(new Uint8ClampedArray(buf), palette, "rgb565");
    self.postMessage({ id, idx }, [idx.buffer]);
  } catch (err) {
    self.postMessage({ id, err: String(err && err.message || err) });
  }
};
