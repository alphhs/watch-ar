// Puts MediaPipe's runtime and hand model into public/, where the page loads them from. Neither is kept in git.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
const from = 'node_modules/@mediapipe/tasks-vision', model = 'public/models/hand_landmarker.task'
mkdirSync('public/wasm', { recursive: true }); mkdirSync('public/models', { recursive: true })
cpSync(`${from}/wasm`, 'public/wasm', { recursive: true }); cpSync(`${from}/vision_bundle.cjs`, 'public/wasm/vision.js')
if (!existsSync(model)) {
  const got = await fetch('https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task')
  if (!got.ok) throw new Error(`hand model: ${got.status}`)
  writeFileSync(model, Buffer.from(await got.arrayBuffer()))
}
