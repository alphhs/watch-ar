import { FilesetResolver, HandLandmarker, type HandLandmarkerOptions } from '@mediapipe/tasks-vision'
import type { Point } from './pose'

/** What was found in one picture, and the picture's pixels for finding the arm. */
export type Seen = { hand?: Point[]; world?: Point[]; said: string; score: number; px: ImageData }
const options = (base: string): HandLandmarkerOptions => ({
  baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1,
  minHandDetectionConfidence: 0.25, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.35,
})
const pack = (landmarks: Point[][], world: Point[][], hands: { categoryName: string; score: number }[][], px: ImageData): Seen => ({ hand: landmarks[0], world: world[0], said: hands[0]?.[0].categoryName ?? '', score: hands[0]?.[0].score ?? 0, px })

/** A hand finder on a thread of its own. Where a browser cannot do that, it runs here and the picture gets less smooth. */
export async function openEyes(base = '/', delay = 0): Promise<(small: OffscreenCanvas, now: number) => Promise<Seen>> {
  const at = new URL(base, location.href).href, OPTIONS = options(at)
  try {
    const worker = new Worker(`${at}detect.js`)
    const ask = (message: object, hand: Transferable[] = []) => new Promise<{ seen?: { landmarks: Point[][]; world: Point[][]; hands: { categoryName: string; score: number }[][]; px: ArrayBuffer; w: number; h: number } }>((ok, no) => {
      worker.onmessage = e => (e.data.error ? no(new Error(e.data.error)) : ok(e.data)); worker.onerror = e => no(new Error(e.message)); worker.postMessage(message, hand)
    })
    await ask({ options: OPTIONS, wasm: `${at}wasm`, delay })
    return async (small, now) => {
      const picture = small.transferToImageBitmap(), s = (await ask({ picture, now }, [picture])).seen!
      return pack(s.landmarks, s.world, s.hands, new ImageData(new Uint8ClampedArray(s.px), s.w, s.h))
    }
  } catch (e) {
    console.warn('hand finder runs on the main thread:', e)
    const d = await HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(`${at}wasm`), OPTIONS); let stamp = 0
    return async (small, now) => { stamp = Math.max(stamp + 1, now); const r = d.detectForVideo(small, stamp); return pack(r.landmarks, r.worldLandmarks, r.handedness, small.getContext('2d')!.getImageData(0, 0, small.width, small.height)) }
  }
}
