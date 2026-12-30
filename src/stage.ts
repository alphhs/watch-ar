import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { type Pose, WRIST } from './pose.js'

/**
 * What gets worn. Metres; x towards the crown (along the arm), y out of the dial, z towards 6 o'clock.
 * `head`: the back of the case at y = 0. `strap`: closed around an average wrist whose middle is the origin.
 */
export type Wearable = { head: T.Object3D; strap: T.Object3D }

/** Draws the watch over the picture, with an unseen arm that hides its far side and a soft shade on the skin. */
export function createStage(canvas: HTMLCanvasElement, { head, strap }: Wearable) {
  const gl = new T.WebGLRenderer({ canvas, alpha: true, antialias: true }); gl.toneMapping = T.NeutralToneMapping
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(30, 1, 0.01, 5), rig = new T.Group()
  const pmrem = new T.PMREMGenerator(gl); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture; pmrem.dispose()
  const key = new T.DirectionalLight(0xffffff, 1.2); key.position.set(-0.3, 1, 0.6); scene.add(key, rig); rig.add(head, strap)

  const unseen = () => new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide })
  const arm = new T.Mesh(new T.CylinderGeometry(1, 1, 0.3, 64, 1, true).rotateZ(Math.PI / 2), unseen()); arm.renderOrder = -2
  // from the palm the case is behind the arm: this sheet hides what would peek out past the edges, and slides away as the dial comes round
  const veil = new T.Mesh(new T.PlaneGeometry(0.14, 0.2), unseen()); veil.renderOrder = -2; scene.add(veil)
  const shade = new T.Mesh(new T.CylinderGeometry(1.012, 1.012, 0.09, 96, 1, true).rotateZ(Math.PI / 2), new T.ShaderMaterial({ transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p; void main(){ float edge = mix(.0098, .0205, smoothstep(.35, .95, p.y));
      gl_FragColor = vec4(.05, .02, .01, .55 * exp(-max(abs(p.x) - edge, 0.) * 230.)); }` })); shade.renderOrder = -1
  rig.add(arm, shade)

  const along = new T.Vector3(), up = new T.Vector3(), toEye = new T.Vector3(), across = new T.Vector3(), turn = new T.Matrix4()
  function cover() {
    along.set(1, 0, 0).applyQuaternion(rig.quaternion); up.set(0, 1, 0).applyQuaternion(rig.quaternion)
    toEye.copy(rig.position).negate(); toEye.addScaledVector(along, -toEye.dot(along)).normalize()
    const palm = T.MathUtils.smoothstep(-up.dot(toEye), 0.15, 0.65); veil.visible = rig.visible && palm > 0; if (!veil.visible) return
    across.crossVectors(toEye, along); veil.quaternion.setFromRotationMatrix(turn.makeBasis(along, across, toEye))
    veil.position.copy(rig.position).addScaledVector(toEye, -arm.scale.y * T.MathUtils.lerp(2, 0.3, palm))
  }
  let was = ''
  return {
    gl, scene, camera, rig,
    /** The case keeps its real size; the arm and the strap follow the wrist. */
    fit(scale: number) {
      const h = WRIST.height * scale / 2, w = WRIST.width * scale / 2; head.position.y = h + 0.001
      for (const m of [arm, shade]) m.scale.set(1, h, w); strap.scale.set(1, scale, scale)
    },
    size(w: number, h: number, focal: number, ratio: number) {
      const now = `${w} ${h} ${ratio}`; if (now === was) return; was = now
      gl.setPixelRatio(ratio); gl.setSize(w, h, false); camera.fov = 2 * Math.atan(h / 2 / focal) * 180 / Math.PI; camera.aspect = w / h; camera.updateProjectionMatrix()
    },
    /** 0 dark room, 1 bright */
    light(level: number) { scene.environmentIntensity = 0.35 + level * 0.9; key.intensity = 0.3 + level * 1.4 },
    draw(pose: Pose | null) { rig.visible = !!pose; if (pose) { rig.position.copy(pose.center); rig.quaternion.copy(pose.turn) } cover(); gl.render(scene, camera) },
    dispose() { gl.dispose() },
  }
}
