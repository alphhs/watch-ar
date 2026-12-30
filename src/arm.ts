import { Quaternion, Vector3 } from 'three'
import { BEHIND, widthSeen, type Point, type Pose } from './pose'

/** radians in the picture, metres from the wrist point to the arm's centre line, measured width against expected */
export type ArmFix = { angle: number; shift: number; ratio: number; /** how well it fits, about 1 when clear */ score?: number; /** how far off the hand's direction it was looked for */ aim?: number; /** the arm's direction in the picture */ heading?: number }
const ROWS = 13, NEAR = 0.012, FAR = 0.08 // lines across the arm, from just behind the wrist to a hand's width up (metres)
const REACH = 0.095, CELL = 0.001, SPAN = Math.round(REACH / CELL), WIDE = 2 * SPAN + 1 // how far each line looks to the sides
export const USUAL = 1.17 // a forearm looks this much wider than its hand promises: 1.23 and 1.15 on two clips
const TAPER = 0.17 // half the arm's width grows by this much per metre towards the elbow

/**
 * The hand says where the wrist is, not where the forearm goes: a bent wrist would throw the watch off the arm.
 * So a whole forearm (centre line, direction, width) is laid over the picture and the best fitting one wins.
 * An edge counts when skin turns into something else there. All lines vote together, so a tattoo,
 * a lamp or a skin-coloured wall spoils a few votes and not the answer. Null when nothing fits well.
 */
export const why = { text: '', edges: [] as number[][], widthPx: 0, expected: 0, map: null as null | { like: Float32Array; edge: Float32Array; wide: number; best: number[]; dir: number[]; scores: number[] }, ends: [] as (number | null)[][], raw: 0 }
const seenL = new Float32Array(ROWS * WIDE), seenA = new Float32Array(ROWS * WIDE), seenB = new Float32Array(ROWS * WIDE), inside = new Uint8Array(ROWS * WIDE) // each spot of the laid-out arm: lightness and colour, and whether it is in the picture
const like = new Float32Array(ROWS * WIDE), run = new Float32Array(ROWS * (WIDE + 1)), step = new Float32Array(ROWS * WIDE)

/** Which colours belong to somebody's skin right now, in the sun as well as in the shade, and which to what is around it. */
const SHADES = [1.25, 0.75, 0.55, 0.4, 0.28]
const LIGHT = 12, HUE = 20, BINS = LIGHT * HUE * HUE
class Colours {
  private skin = new Float32Array(BINS); private rest = new Float32Array(BINS); private odds = new Float32Array(BINS); private some = new Float32Array(BINS)
  static at(l: number, a: number, b: number) { const c = (v: number, n: number) => v < 0 ? 0 : v >= n ? n - 1 : v | 0; return (c((l - 3.4) / 0.28, LIGHT) * HUE + c((a - 0.24) / 0.02, HUE)) * HUE + c((b - 0.08) / 0.02, HUE) }
  copy(from: Colours) { this.skin.set(from.skin); this.rest.set(from.rest) }
  fade(by: number) { for (let i = 0; i < BINS; i++) { this.skin[i] *= by; this.rest[i] *= by } }
  add(skin: boolean, l: number, a: number, b: number, weight = 1) { (skin ? this.skin : this.rest)[Colours.at(l, a, b)] += weight }
  /** The same skin with a shadow on it (which is a little bluer) or more light: expected before it is seen, or a shadow across the arm passes for its edge. */
  shades(l: number, a: number, b: number, weight: number) {
    const sum = Math.exp(l), R = a * sum - 10, B = b * sum - 10, G = sum - 30 - R - B
    for (const f of SHADES) for (const blue of [1, 1.12]) { const x = R * f, y = G * f * (1 + (blue - 1) * 0.4), z = B * f * blue, all = x + y + z + 30; this.skin[Colours.at(Math.log(all), (x + 10) / all, (z + 10) / all)] += weight }
  }
  /** neighbouring shades lend each other their votes, so a handful of spots is enough */
  settle() {
    const soft = (of: Float32Array) => {
      let from = of, to = this.some; const spare = new Float32Array(BINS)
      for (const [gap, n] of [[1, HUE], [HUE, HUE], [HUE * HUE, LIGHT]]) { for (let i = 0; i < BINS; i++) { const k = (i / gap | 0) % n; to[i] = from[i] * 0.5 + (k ? from[i - gap] : from[i]) * 0.25 + (k < n - 1 ? from[i + gap] : from[i]) * 0.25 } from = to; to = to === spare ? this.some : spare }
      let sum = 1e-6; for (let i = 0; i < BINS; i++) sum += from[i]; return { from: from.slice(), sum }
    }
    const s = soft(this.skin), r = soft(this.rest)
    for (let i = 0; i < BINS; i++) { const p = s.from[i] / s.sum + 2e-5, q = r.from[i] / r.sum + 4e-5; this.odds[i] = (p - q) / (p + q) }
  }
  /** -1 surely not skin, 1 surely skin */
  of(l: number, a: number, b: number) { return this.odds[Colours.at(l, a, b)] }
}
const SHADED = 0.12, THIN = 0.9
const known = new Colours(), tried = new Colours(), found = new Colours(); let knows = false
/** With a fist or a bent wrist the hand points well off the forearm. When the arm is not clear along the hand, other directions are tried as well. */
export function followArm(px: ImageData, hand: Point[], pose: Pose, focal: number, k: number, before: ArmFix | null, usual = USUAL): ArmFix | null {
  if (!before) knows = false // another person, another light
  let best: ArmFix | null = null, seen = { ...why }
  const look = (aim: number) => { const f = along(px, hand, pose, focal, k, before, usual, aim); if (!best || (f && f.score! - Math.abs(aim) * 0.15 > best.score! - Math.abs(best.aim!) * 0.15 + 0.05)) { best = f; seen = { ...why }; found.copy(tried) } }
  look(0); const first = best as ArmFix | null
  if (first && first.score! < 0.85) for (const aim of [0.6, -0.6, 1.05, -1.05]) { if (best!.score! > 1) break; look(aim) }
  Object.assign(why, seen); const answer = best as ArmFix | null
  const sure = !!answer && answer.score! >= (before?.heading === undefined ? 0.55 : 0.42)
  if (sure) { known.copy(found); known.fade(0.7); knows = true }
  return sure ? answer : null
}
function along(px: ImageData, hand: Point[], pose: Pose, focal: number, k: number, before: ArmFix | null, usual: number, aim: number): ArmFix | null {
  const { data, width: W, height: H } = px; why.edges = []
  const [wx, wy] = [hand[0].x * W, hand[0].y * H], scale = focal / -pose.center.z * k // pixels per metre at the wrist
  const flat = Math.hypot(pose.arm.x, pose.arm.y)
  if (flat < 0.35) { why.text = 'arm towards camera'; return null }
  const ax = pose.arm.x / flat, ay = -pose.arm.y / flat, dir = { x: ax * Math.cos(aim) - ay * Math.sin(aim), y: ax * Math.sin(aim) + ay * Math.cos(aim) }, side = { x: -dir.y, y: dir.x }

  const expected = widthSeen(pose.turn, pose.arm)
  const spot = (x: number, y: number, to: (l: number, a: number, b: number) => void) => {
    let R = 0, G = 0, B = 0; const n = ((y | 0) * W + (x | 0)) * 4
    for (const o of [0, 4, -4, W * 4, -W * 4]) { R += data[n + o]; G += data[n + o + 1]; B += data[n + o + 2] }
    const sum = (R + G + B) / 5 + 30; to(Math.log(sum), (R / 5 + 10) / sum, (B / 5 + 10) / sum)
  }
  const inPicture = (x: number, y: number) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < WIDE; c++) {
    const t = NEAR + (FAR - NEAR) * r / (ROWS - 1), u = (c - SPAN) * CELL, x = wx + (dir.x * t + side.x * u) * scale, y = wy + (dir.y * t + side.y * u) * scale, i = r * WIDE + c
    if (!(inside[i] = inPicture(x, y) ? 1 : 0)) { seenL[i] = seenA[i] = seenB[i] = 0; continue }
    spot(x, y, (l, a, b) => { seenL[i] = l; seenA[i] = a; seenB[i] = b })
  }
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < WIDE; c++) {
    const i = r * WIDE + c, p = i + 2, m = i - 2; step[i] = 0
    if (c > 1 && c < WIDE - 2 && inside[p] && inside[m]) step[i] = Math.min(1, Math.hypot((seenL[p] - seenL[m]) * 1.2, (seenA[p] - seenA[m]) * 9, (seenB[p] - seenB[m]) * 9))
  }
  /** Learns the shades from the hand, the middle of the arm and, once there is a first answer, all of the arm; everything else in the picture is not skin. */
  const learn = (arm: number[] | null) => {
    if (knows) tried.copy(known); else tried.fade(0)
    for (const f of [5, 9, 13, 17]) for (let q = 0.05; q < 0.85; q += 0.05) { const x = wx + (hand[f].x * W - wx) * q, y = wy + (hand[f].y * H - wy) * q; if (inPicture(x, y)) spot(x, y, (l, a, b) => { tried.add(true, l, a, b, arm ? 0.5 : 1); tried.shades(l, a, b, SHADED) }) }
    for (let r = 0; r < ROWS; r++) {
      const t = NEAR + (FAR - NEAR) * r / (ROWS - 1), mid = arm ? arm[1] + arm[2] * t : 0, h = arm ? (arm[3] + TAPER * (t - BEHIND)) * Math.sqrt(1 + arm[2] * arm[2]) : 0.012
      if (!arm && t > 0.045) break
      // beside an arm that looks too thin may be the rest of it, in the shade: that is not learned as background
      const free = arm ? h + 0.004 + Math.max(0, expected * usual - 2 * arm[3]) : 0
      for (let c = 0; c < WIDE; c++) { const i = r * WIDE + c, u = Math.abs((c - SPAN) * CELL - mid); if (!inside[i]) continue; if (u < h * 0.9) { tried.add(true, seenL[i], seenA[i], seenB[i]); if (c % 4 === 0) tried.shades(seenL[i], seenA[i], seenB[i], SHADED) } else if (arm && u > free) tried.add(false, seenL[i], seenA[i], seenB[i]) }
    }
    // the rest of the picture, without the hand and without the arm on its way out of it
    const cx = (hand[0].x + hand[9].x) / 2 * W, cy = (hand[0].y + hand[9].y) / 2 * H, near = Math.max(...hand.map(p => Math.hypot(p.x * W - cx, p.y * H - cy))) * 1.15, gap = Math.max(8, Math.round(Math.max(W, H) / 48))
    for (let y = gap >> 1; y < H - 1; y += gap) for (let x = gap >> 1; x < W - 1; x += gap) {
      if (!inPicture(x, y) || Math.hypot(x - cx, y - cy) < near) continue
      const t = ((x - wx) * dir.x + (y - wy) * dir.y) / scale, u = ((x - wx) * side.x + (y - wy) * side.y) / scale
      if (t > -0.01 && Math.abs(u - (arm ? arm[1] + arm[2] * t : 0)) < (arm ? arm[3] * 1.25 + 0.3 * Math.max(0, t) : 0.035 + 0.5 * t)) continue
      spot(x, y, (l, a, b) => tried.add(false, l, a, b))
    }
    tried.settle()
    for (let r = 0; r < ROWS; r++) { let sum = 0; for (let c = 0; c < WIDE; c++) { const i = r * WIDE + c; like[i] = inside[i] ? tried.of(seenL[i], seenA[i], seenB[i]) : 0; run[r * (WIDE + 1) + c] = sum; sum += like[i] } run[r * (WIDE + 1) + WIDE] = sum }
  }

  const hands = Math.atan2(dir.y, dir.x), turnTo = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
  const was = before?.heading === undefined ? null : turnTo(before.heading - hands)
  /** `at` centre line at the wrist joint, `slope` its direction, `half` half the width at the watch */
  const fit = (at: number, slope: number, half: number) => {
    let sum = 0, n = 0
    for (let r = 0; r < ROWS; r++) {
      const t = NEAR + (FAR - NEAR) * r / (ROWS - 1), m = at + slope * t, h = (half + TAPER * (t - BEHIND)) * Math.sqrt(1 + slope * slope)
      const a = Math.round((m - h) / CELL) + SPAN, b = Math.round((m + h) / CELL) + SPAN, c = Math.round(m / CELL) + SPAN, beside = Math.max(4, Math.round((b - a) * 0.3))
      if (a < 0 || b >= WIDE) { n += 1; continue }
      if (!inside[r * WIDE + c]) continue // outside the picture: no vote
      const o = r * (WIDE + 1), of = (from: number, to: number) => run[o + Math.min(WIDE, Math.max(0, to))] - run[o + Math.min(WIDE, Math.max(0, from))]
      // skin between the edges, none beside them
      n++; sum += 0.7 * of(a, b + 1) / (b + 1 - a) - 0.5 * (of(a - beside, a) + of(b + 1, b + 1 + beside)) / beside + 0.15 * (step[r * WIDE + a] + step[r * WIDE + b])
    }
    if (n < 6) return -9
    const wide = 2 * half / expected, thin = Math.min(0, Math.log(wide / 0.85)), off = Math.log(wide / usual) // a lit stripe along the arm has edges too, but is far too thin; an arm seen edge-on is a little thin
    let score = sum / n - Math.abs(slope) * 0.08 - Math.abs(at) * 3 + thin * 0.9 - Math.abs(off) * (off < 0 ? 0.12 : 0.3) - Math.max(0, -off - 0.12) * THIN
    if (was !== null) score -= Math.min(0.2, Math.abs(Math.atan(slope) - was) * 0.4)
    return score
  }
  let best = [-9, 0, 0, expected / 2]
  const range = (mid: number, by: number, n: number) => Array.from({ length: 2 * n + 1 }, (_, i) => mid + (i - n) * by)
  const search = () => {
  best = [-9, 0, 0, expected / 2]
  const go = (a: number[], s: number[], h: number[]) => { for (const x of a) for (const y of s) for (const z of h) { const v = fit(x, y, z); if (v > best[0]) best = [v, x, y, z] } }
  go(range(0, 0.0035, 7), [...range(0, 0.11, 10), ...(was !== null && Math.abs(was) < 0.95 ? [Math.tan(was)] : [])], [0.62, 0.7, 0.8, 0.9, 1, 1.12, 1.25, 1.4].map(f => expected * usual / 2 * f))
  go(range(best[1], 0.001, 3), range(best[2], 0.033, 3), range(best[3], 0.0012, 3))
  return best[0]
  }
  learn(null); search()
  if (best[0] === -9) { why.text = 'nothing to go by'; return null }
  // once more, knowing the arm's lit and shaded side and what lies beside it
  const first = best.slice(); learn(best); search()
  const score = best[0]; let slope = best[2]
  if (import.meta.env.DEV) why.map = { like: like.slice(), edge: step.slice(), wide: WIDE, best, dir: [dir.x, dir.y, scale], scores: [first[0]] }
  // Each side is then moved on its own to where skin turns into something else on the lines around the watch.
  const stretch = Math.sqrt(1 + slope * slope)
  const settle = (s: number) => {
    const cuts: number[][] = []
    for (let r = 0; r < ROWS; r++) {
      const t = NEAR + (FAR - NEAR) * r / (ROWS - 1), h = (best[3] + TAPER * (t - BEHIND)) * stretch, mid = (best[1] + slope * t + s * h) / CELL + SPAN, o = r * (WIDE + 1), around = 6
      let top = -9, place = 0; const worth = (c: number) => { if (c < around || c >= WIDE - around || !inside[r * WIDE + c + around] || !inside[r * WIDE + c - around]) return -9; return s * (run[o + c] - run[o + c - around] - run[o + c + 1 + around] + run[o + c + 1]) / around / 2 + 0.5 * step[r * WIDE + c] }
      const from = Math.round(mid - 0.009 / CELL), to = Math.round(mid + 0.009 / CELL)
      for (let c = from; c <= to; c++) { const v = worth(c) - Math.abs(c - mid) * CELL * 12; if (v > top) { top = v; place = c } }
      if (top < 0.35) continue
      const l = worth(place - 1), m = worth(place), n = worth(place + 1), bend = l + n - 2 * m, fine = l > -9 && n > -9 && bend < -1e-3 ? Math.max(-0.5, Math.min(0.5, (l - n) / 2 / bend)) : 0
      cuts.push([s * (place + fine - mid) * CELL / stretch, top * Math.exp(-(((t - BEHIND) / 0.022) ** 2) / 2), t - BEHIND, top])
    }
    if (cuts.length < 4) return null
    cuts.sort((a, b) => a[0] - b[0]); const all = cuts.reduce((sum, c) => sum + c[1], 0); let sum = 0, mid = 0; for (const c of cuts) { sum += c[1]; if (sum >= all / 2) { mid = c[0]; break } }
    let n = 0, far = 0; for (const c of cuts) if (Math.abs(c[0] - mid) < 0.003) { n += c[1]; far += c[0] * c[1] } // the middle opinion and those near it
    // and how much the edge turns away from the fitted one
    let w = 0, x = 0, y = 0, xx = 0, xy = 0; for (const [o, , t, v] of cuts) if (Math.abs(o - mid) < 0.006) { w += v; x += v * t; y += v * o; xx += v * t * t; xy += v * t * o }
    const spread = xx - x * x / Math.max(1e-9, w)
    return [far / n, spread > 1e-4 ? (xy - x * y / w) / spread : 0]
  }
  const ends = [settle(1), settle(-1)], [right, left] = ends.map(e => e?.[0] ?? 0)
  const lean = ends[0] && ends[1] ? Math.max(-0.2, Math.min(0.2, (ends[0][1] - ends[1][1]) / 2)) * stretch : 0 // both edges turning the same way: the arm itself does
  const half = best[3] + (right + left) / 2, at = best[1] + (right - left) / 2 * stretch - lean * BEHIND; slope += lean
  if (import.meta.env.DEV) { why.ends = ends.map(e => [e?.[0] ?? null]); why.raw = 2 * half / expected }
  why.text = `score ${score.toFixed(2)} at ${(at * 1000).toFixed(0)} slope ${slope.toFixed(2)} width ${(half * 2000).toFixed(0)} of ${(expected * 1000).toFixed(0)}`
  why.widthPx = 2 * half * scale; why.expected = expected * k
  for (let r = 0; r < ROWS; r += 2) {
    const t = NEAR + (FAR - NEAR) * r / (ROWS - 1), m = at + slope * t, h = (half + TAPER * (t - BEHIND)) * Math.sqrt(1 + slope * slope)
    why.edges.push([m - h, m + h].flatMap(u => [wx + (dir.x * t + side.x * u) * scale, wy + (dir.y * t + side.y * u) * scale]))
  }
  return { score, aim, angle: aim + Math.atan(slope), shift: at / Math.sqrt(1 + slope * slope) * k, ratio: Math.min(1.6, Math.max(usual * 0.82, 2 * half / expected)) /* thinner than this is a lit stripe of the arm, not the arm: the watch must not shrink with it */, heading: hands + Math.atan(slope) }
}

/** Lays the watch on the arm found: from the wrist point in the picture (`wx`, `wy` over the focal length) a fixed way up the arm's centre line. */
export function applyArm(pose: Pose, fix: ArmFix, k: number, wx: number, wy: number): Pose {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -fix.angle), arm = pose.arm.clone().applyQuaternion(turn)
  const far = -pose.center.z / fix.ratio, flat = Math.hypot(arm.x, arm.y) || 1, up = BEHIND * k * Math.max(flat, 0.85), over = fix.shift / fix.ratio // the lean is the least certain number, it may shorten the way only a little
  const center = new Vector3(wx * far + (arm.x * up + arm.y * over) / flat, wy * far + (arm.y * up - arm.x * over) / flat, -far)
  return { wide: widthSeen(pose.turn, pose.arm) * k / far, center, turn: turn.multiply(pose.turn), arm }
}

/** The arm is not readable in every frame. The last good answer is kept and fades slowly, so the watch never snaps between two opinions. */
export class ArmMemory {
  /** this person's arm against their hand, learned from the clear fits and kept while the page is open */
  usual = USUAL
  private fix: ArmFix = { angle: 0, shift: 0, ratio: USUAL }
  private time = 0
  private fresh = true
  get last() { return this.fresh ? null : this.fix }
  reset() { this.fresh = true; this.fix = { angle: 0, shift: 0, ratio: this.usual } }
  update(next: ArmFix | null, now: number): ArmFix {
    const dt = Math.min(0.1, Math.max(0.001, (now - this.time) / 1000)); this.time = now
    const goal = next ?? { angle: 0, shift: 0, ratio: this.usual }
    const m = next ? (this.fresh ? 1 : 1 - Math.exp(-dt / 0.06)) : 1 - Math.exp(-dt / 1.5)
    if (next) this.fresh = false
    if (next && (next.score ?? 0) > 0.95) this.usual = Math.min(1.35, Math.max(0.95, this.usual + (next.ratio - this.usual) * 0.05))
    for (const key of ['angle', 'shift', 'ratio'] as const) this.fix[key] += (goal[key] - this.fix[key]) * m
    this.fix.heading = next ? next.heading : this.fix.heading
    return { ...this.fix, ratio: next ? next.ratio : Math.min(1.35, Math.max(0.9, this.fix.ratio)) }
  }
}
