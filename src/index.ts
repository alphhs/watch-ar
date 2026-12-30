import { type Assets, type Eyes, openEyes } from './eyes.js'
import { SMOOTH } from './smooth.js'
import { createStage, type Wearable } from './stage.js'
import { WristTracker } from './tracker.js'

export { ASSETS, type Assets, type Eyes, openEyes, type Seen } from './eyes.js'
export { WRIST, type Pose } from './pose.js'
export { createStage, type Wearable } from './stage.js'
export { WristTracker } from './tracker.js'

export type Status = 'starting' | 'searching' | 'tracking'
export type Options = {
  /** Both canvases go in here and fill it. */
  into: HTMLElement
  watch: Wearable
  /** around the wrist, cm */
  wrist?: number
  /** Your own copies of MediaPipe's files. By default they come from a CDN. */
  assets?: Partial<Assets>
  /** A playing video to use instead of the camera. */
  video?: HTMLVideoElement
  /** Mirror the picture. By default on for a front camera. */
  mirror?: boolean
  onStatus?: (now: Status) => void
  onError?: (e: Error) => void
}
const MEASURED = 640 // long side of the picture the hand and the arm are looked for in
const LONG_FOV = 62 * Math.PI / 180 // typical webcam and phone main camera, along the long side
const focalOf = (w: number, h: number) => Math.max(w, h) / 2 / Math.tan(LONG_FOV / 2)

/** Opens the camera and puts the watch on the wrist in it. */
export async function tryOn({ into, watch, wrist = 17, assets, video, mirror, onStatus, onError }: Options) {
  let status: Status | undefined; const say = (s: Status) => { if (s !== status) onStatus?.(status = s) }; say('starting')
  const own = !video, phone = matchMedia('(pointer: coarse)').matches, flip = mirror ?? (own && !phone)
  let stream: MediaStream | undefined, stage: ReturnType<typeof createStage> | undefined, eyes: Eyes | undefined
  const canvas = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover'; return c }
  const picture = canvas(), drawing = canvas(), shown = picture.getContext('2d')!, tracker = new WristTracker(wrist)
  const close = () => { stream?.getTracks().forEach(t => t.stop()); stage?.dispose(); eyes?.close(); picture.remove(); drawing.remove() }
  try {
    if (!video) {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: phone ? 'environment' : 'user', width: { ideal: 1280 }, height: { ideal: 720 } } })
      video = Object.assign(document.createElement('video'), { srcObject: stream, muted: true, playsInline: true }); await video.play()
    }
    stage = createStage(drawing, watch); stage.fit(tracker.scale); into.append(picture, drawing)
    eyes = await openEyes(assets)
  } catch (e) { close(); throw e }
  const source = video, view = stage, find = eyes
  type Frame = { now: number; picture: HTMLCanvasElement }
  const waiting: Frame[] = [], spare: HTMLCanvasElement[] = []
  let live = true, busy = false, bright = 0.5, lag = SMOOTH.lag * 1000, sharp = 2, slow = 0, presented = 0, small: OffscreenCanvas | undefined

  function show(now: number) {
    let due: Frame | undefined
    while (waiting.length && waiting[0].now <= now - lag + 4) { if (due) spare.push(due.picture); due = waiting.shift() }
    if (!due) return
    const at = tracker.at(due.now); shown.drawImage(due.picture, 0, 0); spare.push(due.picture)
    view.draw(at?.pose ?? null); drawing.style.opacity = String(at?.shown ?? 0); say(now - tracker.lastSeen < 700 ? 'tracking' : 'searching')
  }
  const tick = (now: number, frame: VideoFrameCallbackMetadata) => {
    if (!live) return
    source.requestVideoFrameCallback(tick); const w = source.videoWidth, h = source.videoHeight; if (!w) return
    const t = frame.captureTime ?? now
    if (picture.width !== w || picture.height !== h) { picture.width = w; picture.height = h; waiting.length = spare.length = 0; tracker.reset() }
    const copy = spare.pop() ?? Object.assign(document.createElement('canvas'), { width: w, height: h }), c = copy.getContext('2d')!
    c.setTransform(flip ? -1 : 1, 0, 0, 1, flip ? w : 0, 0); c.drawImage(source, 0, 0, w, h); waiting.push({ now: t, picture: copy })
    if (!busy) {
      busy = true; const began = performance.now(), z = Math.min(1, MEASURED / Math.max(w, h)), sw = Math.round(w * z), sh = Math.round(h * z)
      if (small?.width !== sw || small.height !== sh) small = new OffscreenCanvas(sw, sh)
      small.getContext('2d')!.drawImage(copy, 0, 0, sw, sh)
      find(small, t).then(seen => {
        if (!live) return
        const d = seen.px.data; let sum = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 211) { sum += d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1; n++ }
        bright += (sum / n / 255 - bright) * 0.2; view.light(bright)
        tracker.look(seen, t, focalOf(sw, sh))
        lag += (Math.min(320, Math.max(SMOOTH.lag * 1000, (performance.now() - began) * 2 + 20)) - lag) * 0.15 // a slow phone needs longer
      }).catch(e => onError?.(e as Error)).finally(() => { busy = false })
    }
    view.size(w, h, focalOf(w, h), Math.min(sharp, Math.max(1, Math.min(2, picture.clientWidth * devicePixelRatio / w)))); show(t)
    const missed = presented ? Math.min(3, frame.presentedFrames - presented - 1) : 0; presented = frame.presentedFrames
    slow += (missed - slow) * 0.04; if (slow > 0.6 && sharp > 1) { slow = 0; sharp -= 0.5 } // too heavy here: fewer pixels
  }
  source.requestVideoFrameCallback(tick)
  return {
    setWrist(cm: number) { tracker.wrist = cm; view.fit(tracker.scale) },
    stop() { live = false; waiting.length = 0; close() },
  }
}
