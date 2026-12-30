import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { WRIST } from '../src'
import { plainWatch } from './watch'

/** The watch on its own, before the camera is on. Turns by itself until somebody drags it. */
export function preview(canvas: HTMLCanvasElement) {
  const gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true }), scene = new T.Scene(), camera = new T.PerspectiveCamera(24, 1, 0.01, 2), watch = plainWatch(), rig = new T.Group()
  gl.toneMapping = T.NeutralToneMapping; const pmrem = new T.PMREMGenerator(gl); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.75; pmrem.dispose()
  const key = new T.DirectionalLight(0xffffff, 0.7); key.position.set(-0.4, 1, 0.8); watch.head.position.y = WRIST.height / 2 + 0.001; rig.add(watch.head, watch.strap); rig.rotation.order = 'XYZ'; scene.add(rig, key)
  let turn = -0.35, lean = 0.95, on = true, held = false, touched = matchMedia('(prefers-reduced-motion: reduce)').matches, start = 0
  const draw = (now: number) => {
    if (!on) return; requestAnimationFrame(draw); start ||= now
    const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(2, devicePixelRatio); if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { gl.setPixelRatio(r); gl.setSize(w, h, false) }
    camera.aspect = w / h; camera.position.y = 0.012; camera.position.z = 0.235 / Math.min(1, camera.aspect * 1.25); camera.updateProjectionMatrix()
    rig.rotation.set(lean, 0, touched ? turn : turn + Math.sin((now - start) / 2600) * 0.45); watch.tick(); gl.render(scene, camera)
  }
  canvas.onpointerdown = e => { if (!touched) { turn = rig.rotation.z; touched = true } held = true; canvas.setPointerCapture(e.pointerId) }
  canvas.onpointermove = e => { if (!held) return; turn -= e.movementX * 0.008; lean = Math.min(3.1, Math.max(-0.4, lean + e.movementY * 0.008)) }
  canvas.onpointerup = canvas.onpointercancel = () => { held = false }
  requestAnimationFrame(draw)
  return { show(yes: boolean) { canvas.hidden = !yes; if (yes && !on) { on = true; requestAnimationFrame(draw) } else on = yes } }
}
