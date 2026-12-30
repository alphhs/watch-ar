/** The hand finder's own thread, kept as text so that whoever installs the package has no file to copy. */
export const WORKER = `// Finds the hand on a thread of its own, so the camera picture never waits for it. A classic script: MediaPipe's loader does not run in a module worker.
self.exports = {}
const PAD = 1.7, wide = new OffscreenCanvas(1, 1), wideCtx = wide.getContext('2d')
let hands, delay = 0, padded = false, work, ctx, stamp = 0
/** MediaPipe misses hands that fill the picture, so when nothing is found the next picture is shown to it smaller, inside a grey border. */
function look(w, h) {
  let r
  if (!padded) r = hands.detectForVideo(work, stamp)
  else {
    wide.width = Math.round(w * PAD); wide.height = Math.round(h * PAD); wideCtx.fillStyle = '#777'; wideCtx.fillRect(0, 0, wide.width, wide.height)
    wideCtx.drawImage(work, (wide.width - w) / 2, (wide.height - h) / 2); r = hands.detectForVideo(wide, stamp)
    for (const l of r.landmarks) for (const p of l) { p.x = (p.x - 0.5) * PAD + 0.5; p.y = (p.y - 0.5) * PAD + 0.5 }
  }
  if (!r.landmarks.length) padded = !padded
  return r
}
self.onmessage = async ({ data }) => {
  try {
    if (data.options) {
      const lib = await fetch(data.vision); if (!lib.ok) throw new Error('MediaPipe did not load: ' + lib.status)
      importScripts(URL.createObjectURL(new Blob([await lib.text()], { type: 'text/javascript' }))) // CDNs serve this .cjs with a type that browsers refuse to run
      const { HandLandmarker, FilesetResolver } = self.exports, files = await FilesetResolver.forVisionTasks(data.wasm); delay = data.delay ?? 0
      hands = await HandLandmarker.createFromOptions(files, data.options)
      new OffscreenCanvas(1, 1); return postMessage({ ready: true })
    }
    const { picture, now } = data, w = picture.width, h = picture.height
    if (!work || work.width !== w || work.height !== h) { work = new OffscreenCanvas(w, h); ctx = work.getContext('2d', { willReadFrequently: true }) }
    ctx.drawImage(picture, 0, 0); picture.close(); stamp = Math.max(stamp + 1, now)
    const r = look(w, h), px = ctx.getImageData(0, 0, w, h).data.buffer
    for (const end = performance.now() + delay; performance.now() < end;); // only in tests: a slow phone
    postMessage({ seen: { landmarks: r.landmarks, world: r.worldLandmarks, hands: r.handedness, px, w, h } }, [px])
  } catch (e) { postMessage({ error: String(e?.message ?? e) }) }
}
`
