import { Matrix4, Quaternion, Vector3 } from 'three'

export type Point = { x: number; y: number; z: number }
export type Pose = { /** the arm's width in the picture over the focal length */ wide?: number; center: Vector3; turn: Quaternion; /** from the wrist up the forearm */ arm: Vector3 }

/** Wrist of an average adult, the one the watch model's bracelet is laid around (metres, cm). */
export const WRIST = { width: 0.057, height: 0.043, around: 17 } // boxier than an oval, so narrower for the same length around
const PALM = [0, 1, 5, 9, 13, 17]
export const BEHIND = 0.032 // the watch sits this far up the arm from the wrist joint

/** How wide the average wrist looks from here (metres): broad seen from the back, narrower from the side. */
export function widthSeen(turn: Quaternion, arm: Vector3) {
  const flat = Math.hypot(arm.x, arm.y) || 1, twelve = new Vector3(0, 0, 1).applyQuaternion(turn)
  const across = Math.min(1, Math.abs(twelve.x * arm.y - twelve.y * arm.x) / flat)
  return Math.hypot(WRIST.width * across, WRIST.height * Math.sqrt(1 - across * across))
}

/** MediaPipe: x right, y down, z away. three.js: y up, z towards the viewer. */
const toScene = (p: Point, k: number) => new Vector3(p.x * k, -p.y * k, -p.z * k)

/**
 * Where the hand is. Distance comes from how large the palm is in the picture against how large its known shape should look
 * when turned this way. Solving the exact perspective instead sounds better but leans on the depth of each point, which is
 * the weakest thing MediaPipe gives: with the hand across the view it was off by more than two times.
 */
export function locate(world: Point[], image: Point[], w: number, h: number, focal: number, k: number) {
  const n = PALM.length, p = PALM.map(i => toScene(world[i], k)), q = PALM.map(i => [(image[i].x - 0.5) * w / focal, (0.5 - image[i].y) * h / focal])
  const px = p.reduce((s, v) => s + v.x, 0) / n, py = p.reduce((s, v) => s + v.y, 0) / n, pz = p.reduce((s, v) => s + v.z, 0) / n
  const qx = q.reduce((s, v) => s + v[0], 0) / n, qy = q.reduce((s, v) => s + v[1], 0) / n
  const real = Math.sqrt(p.reduce((s, v) => s + (v.x - px) ** 2 + (v.y - py) ** 2, 0)), seen = Math.sqrt(q.reduce((s, v) => s + (v[0] - qx) ** 2 + (v[1] - qy) ** 2, 0))
  // The shape can be read as more turned away than it is, which would put the hand too close. The longest line in the palm
  // hardly shortens whichever way the hand turns, so it sets the limits: about 9 cm, give or take a quarter.
  const [o, a, b, c, d] = [0, 5, 9, 13, 17].map(i => [(image[i].x - 0.5) * w / focal, (0.5 - image[i].y) * h / focal]), gap = (u: number[], v: number[]) => Math.hypot(u[0] - v[0], u[1] - v[1])
  const near = 0.09 * k / Math.max(1e-6, gap(o, a), gap(o, b), gap(o, c), gap(o, d), 1.3 * gap(a, d))
  const away = Math.min(near * 1.28, Math.max(near * 0.82, real / Math.max(1e-6, seen)))
  return new Vector3(qx * away - px, qy * away - py, -away - pz)
}

/** `right`: the hand looks like a right hand in the picture as shown. */
export function wristPose(world: Point[], image: Point[], right: boolean, w: number, h: number, focal: number, k: number): Pose {
  const at = locate(world, image, w, h, focal, k), p = (i: number) => toScene(world[i], k).add(at)
  const wrist = p(0), index = p(5), pinky = p(17)
  const hand = p(9).add(p(13)).multiplyScalar(0.5).sub(wrist).normalize()
  const back = index.clone().sub(wrist).cross(pinky.clone().sub(wrist)).normalize().multiplyScalar(right ? -1 : 1)
  // a hand bends towards the camera far more than the forearm behind it does
  hand.z *= 0.25; hand.normalize()
  back.addScaledVector(hand, -back.dot(hand)).normalize()
  // 12 o'clock is on the little finger's side on either arm
  const twelve = hand.clone().cross(back)
  if (twelve.dot(pinky.clone().sub(index)) < 0) twelve.negate()
  const crown = twelve.clone().cross(back)
  return {
    arm: hand.clone().negate(),
    center: wrist.addScaledVector(hand, -BEHIND * k),
    turn: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(crown, back, twelve.clone().negate())),
  }
}

/** Seen from the side or as a fist, a left hand is easily called a right one, which turns the watch to the wrong side. A hand does not change sides, so votes are collected. */
export class WhichHand {
  private votes = 0
  private answer?: boolean
  reset() { this.votes = 0; this.answer = undefined }
  get now() { return !!this.answer }
  /** `score` 0.5..1 for this frame's guess, `since` ms after the last one; about two seconds of clear votes are needed to change the answer. */
  update(right: boolean, score: number, since: number) {
    this.votes = Math.max(-40, Math.min(40, this.votes + (right ? 1 : -1) * Math.max(0, score - 0.5) * 2 * Math.min(8, Math.max(1, since / 33))))
    if (this.answer === undefined || this.votes * (this.answer ? 1 : -1) < -5) this.answer = right
    return this.answer
  }
}
