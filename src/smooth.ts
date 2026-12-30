import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Pose } from './pose.js'

/**
 * The picture is shown a moment late, so the watch can be placed knowing what comes next as well as what came before.
 * A filter that only knows the past must choose between shaking and trailing behind; this one does neither.
 *
 * A pose is kept as six plain numbers that each move smoothly on a real arm: where the watch is in the picture (2),
 * distance, the arm's direction in the picture, its lean towards the camera, and the roll around the arm.
 */
type Six = [x: number, y: number, far: number, heading: number, lean: number, roll: number]
type Sample = { now: number; v: Six; /** how far each number is trusted */ w: Six; side: number }
const ROUND = [false, false, false, true, false, true]
/** seconds: how far the averaging reaches when still and at least when moving; pace: speed at which it is halfway; doubt: a miss this big counts half */
export const SMOOTH = {
  lag: 0.1,
  still: [0.12, 0.12, 0.28, 0.15, 0.28, 0.22], quick: [0.049, 0.049, 0.19, 0.06, 0.17, 0.084],
  pace: [0.08, 0.08, 0.35, 0.45, 0.9, 0.8], doubt: [0.006, 0.006, 0.1, 0.07, 0.126, 0.27],
}
const near = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export function toSix(p: Pose): { v: Six; side: number } {
  const c = p.center, a = p.arm, flat = Math.hypot(a.x, a.y), back = new Vector3(0, 1, 0).applyQuaternion(p.turn), crown = new Vector3(1, 0, 0).applyQuaternion(p.turn)
  const [e, f] = frame(a)
  return { v: [c.x / -c.z, c.y / -c.z, Math.log(-c.z), Math.atan2(a.y, a.x), Math.atan2(a.z, flat), Math.atan2(back.dot(f), back.dot(e))], side: Math.sign(crown.dot(a)) || 1 }
}
/** two directions square to the arm: e towards the camera, f across */
function frame(a: Vector3) { const e = new Vector3(0, 0, 1).addScaledVector(a, -a.z).normalize(); return [e, a.clone().cross(e)] }
export function fromSix(v: Six, side: number): Pose {
  const arm = new Vector3(Math.cos(v[3]) * Math.cos(v[4]), Math.sin(v[3]) * Math.cos(v[4]), Math.sin(v[4])), [e, f] = frame(arm), z = Math.exp(v[2])
  const back = e.multiplyScalar(Math.cos(v[5])).addScaledVector(f, Math.sin(v[5])), crown = arm.clone().multiplyScalar(side)
  return { center: new Vector3(v[0] * z, v[1] * z, -z), arm, turn: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(crown, back, crown.clone().cross(back))) }
}

export class Track {
  private all: Sample[] = []
  private looks: number[] = []
  /** usual time between two measured pictures: 33 on a computer, 150 on a slow phone. Everything that counts neighbours goes by it. */
  private gap = 33
  private last?: { now: number; v: Six; speed: Six }
  reset() { this.sure = undefined; this.all = []; this.looks = []; this.last = undefined }
  /** Every measured picture, with or without a hand in it. */
  looked(now: number) {
    this.looks.push(now); while (now - this.looks[0] > 1600) this.looks.shift()
    const d = this.looks.slice(1).map((t, i) => t - this.looks[i]).sort((a, b) => a - b); if (d.length > 2) this.gap = d[d.length >> 1]
  }
  private sure?: { now: number; roll: number; side: number }
  /** `guessed`: most of the hand is outside the picture. Its finder then often turns the palm over, so a sudden flip is not believed until the hand is seen again, or for 2.5 s. */
  add(p: Pose, now: number, w: Six, guessed = false) {
    if (this.all.length && now - this.all[this.all.length - 1].now > 900) this.reset()
    const six = toSix(p)
    if (!guessed) this.sure = { now, roll: six.v[5], side: six.side }
    else if (this.sure && now - this.sure.now < 2500 && Math.abs(near(six.v[5] - this.sure.roll)) > 1.1) { six.v[5] = this.sure.roll; six.side = this.sure.side }
    this.all.push({ now, w, ...six }); while (this.all.length && now - this.all[0].now > 1100) this.all.shift()
  }
  /** The pose at a moment that already lies a little in the past. `shown` fades from 0 to 1 where the hand comes and goes. */
  at(now: number): { pose: Pose; shown: number } | null {
    // the share of the pictures around this moment that had a hand: a single sighting between misses is usually a wrong one
    const span = Math.max(90, this.gap * 1.3), weigh = (t: number) => Math.exp(-(((t - now) / span) ** 2)); let sure = 0, asked = 1e-6, closest = 1e9
    for (const s of this.all) { closest = Math.min(closest, Math.abs(s.now - now)); sure += weigh(s.now) }
    for (const t of this.looks) asked += weigh(t)
    sure /= asked
    // after a gap, a hand without a visible arm behind it (a face, a chair) has to last before it is believed
    let first = this.all.length - 1; while (first > 0 && this.all[first].now - this.all[first - 1].now < Math.max(200, this.gap * 2.6)) first--
    const run = this.all.slice(first); if (run.length && !run.some(s => s.w[2] === 1) && run[run.length - 1].now - run[0].now < 600) return null
    if (closest > Math.max(170, this.gap * 1.6) || sure < 0.19) { if (closest > Math.max(400, this.gap * 3)) this.last = undefined; return null }
    const old = this.last && now - this.last.now < Math.max(400, this.gap * 3) ? this.last : undefined
    const v = [0, 0, 0, 0, 0, 0] as Six, speed = [0, 0, 0, 0, 0, 0] as Six
    for (let i = 0; i < 6; i++) {
      const base = old ? old.v[i] : this.middle(i, now), get = (s: Sample) => ROUND[i] ? base + near(s.v[i] - base) : s.v[i]
      const wide = this.line(i, now, 0.11, get), pace = Math.abs(wide[1]) / SMOOTH.pace[i]
      const reach = Math.max(this.gap * 0.00045, SMOOTH.quick[i] + (SMOOTH.still[i] - SMOOTH.quick[i]) / (1 + pace * pace)) // never so short that it jumps from one measurement to the next
      const fit = this.line(i, now, reach, get); v[i] = fit[0]; speed[i] = fit[1]
    }
    this.last = { now, v, speed }
    const side = this.all.reduce((s, q) => s + q.side, 0) < 0 ? -1 : 1
    return { pose: fromSix(v, side), shown: Math.min(1, (sure - 0.19) / 0.23) }
  }
  private middle(i: number, now: number) { // a value most neighbours agree with
    const near5 = [...this.all].sort((a, b) => Math.abs(a.now - now) - Math.abs(b.now - now)).slice(0, 7).map(s => s.v[i]), far = (a: number, b: number) => Math.abs(ROUND[i] ? near(a - b) : a - b)
    return near5.reduce((m, a) => { const d = near5.reduce((t, b) => t + far(a, b), 0); return d < m[0] ? [d, a] : m }, [1e9, 0])[1]
  }
  /** A straight line through the neighbours, near ones first; the ones that disagree with the rest lose their say. */
  private line(i: number, now: number, reach: number, get: (s: Sample) => number): [number, number] {
    let a = 0, b = 0; const doubt = SMOOTH.doubt[i], pts = this.all.map(s => { const t = (s.now - now) / 1000; return [t, get(s), Math.exp(-t * t / (2 * reach * reach)) * s.w[i]] }).filter(p => p[2] > 1e-4)
    if (!pts.length) return [this.all[this.all.length - 1].v[i], 0]
    for (let round = 0; round < 4; round++) {
      let S = 1e-9, X = 0, Y = 0, XX = 0, XY = 0
      for (const [t, y, w] of pts) { const miss = round ? (y - a - b * t) / doubt : 0, q = w / (1 + miss * miss); S += q; X += q * t; Y += q * y; XX += q * t * t; XY += q * t * y }
      const flat = reach * reach * (S * 0.05 + 0.15) // few points: rather level than a wild slope
      const d = S * (XX + flat) - X * X
      b = (S * XY - X * Y) / d; a = (Y - b * X) / S
    }
    return [a, b]
  }
}
