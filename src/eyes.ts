import type { HandLandmarkerOptions } from '@mediapipe/tasks-vision'
import type { Point } from './pose.js'
import { WORKER } from './worker.js'

/** What was found in one picture, and the picture's pixels for finding the arm. */
export type Seen = { hand?: Point[]; world?: Point[]; said: string; score: number; px: ImageData }
export type Eyes = ((small: OffscreenCanvas, now: number) => Promise<Seen>) & { close(): void }
/** Where MediaPipe comes from. */
export type Assets = { /** vision_bundle.cjs */ vision: string; /** folder with its wasm files */ wasm: string; /** hand_landmarker.task */ model: string }
const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0' // the version in package.json: the library and its wasm have to match
export const ASSETS: Assets = { vision: `${CDN}/vision_bundle.cjs`, wasm: `${CDN}/wasm`, model: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task' }
const options = (model: string): HandLandmarkerOptions => ({
  baseOptions: { modelAssetPath: model, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1,
  minHandDetectionConfidence: 0.25, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.35,
})
const pack = (landmarks: Point[][], world: Point[][], hands: { categoryName: string; score: number }[][], px: ImageData): Seen => ({ hand: landmarks[0], world: world[0], said: hands[0]?.[0].categoryName ?? '', score: hands[0]?.[0].score ?? 0, px })

/** A hand finder on a thread of its own. Where a browser cannot do that, it runs here and the picture gets less smooth. */
export async function openEyes(assets: Partial<Assets> = {}, delay = 0): Promise<Eyes> {
  const full = (k: keyof Assets) => new URL(assets[k] ?? ASSETS[k], location.href).href.replace(/\/$/, ''), vision = full('vision'), wasm = full('wasm'), OPTIONS = options(full('model'))
  let worker: Worker | undefined
  try {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })), w = worker = new Worker(url)
    const ask = (message: object, hand: Transferable[] = []) => new Promise<{ seen?: { landmarks: Point[][]; world: Point[][]; hands: { categoryName: string; score: number }[][]; px: ArrayBuffer; w: number; h: number } }>((ok, no) => {
      w.onmessage = e => (e.data.error ? no(new Error(e.data.error)) : ok(e.data)); w.onerror = e => no(new Error(e.message)); w.postMessage(message, hand)
    })
    await ask({ options: OPTIONS, vision, wasm, delay }); URL.revokeObjectURL(url)
    return Object.assign(async (small: OffscreenCanvas, now: number) => {
      const picture = small.transferToImageBitmap(), s = (await ask({ picture, now }, [picture])).seen!
      return pack(s.landmarks, s.world, s.hands, new ImageData(new Uint8ClampedArray(s.px), s.w, s.h))
    }, { close: () => w.terminate() })
  } catch (e) {
    worker?.terminate(); console.warn('hand finder runs on the main thread:', e)
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision'), d = await HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(wasm), OPTIONS); let stamp = 0
    return Object.assign(async (small: OffscreenCanvas, now: number) => { stamp = Math.max(stamp + 1, now); const r = d.detectForVideo(small, stamp); return pack(r.landmarks, r.worldLandmarks, r.handedness, small.getContext('2d')!.getImageData(0, 0, small.width, small.height)) }, { close: () => d.close() })
  }
}
