import type { Point } from './pose.js'

/**
 * The hand finder now and then loses a hand that has hardly moved, a fist seen from above most of all.
 * Then the piece of picture around the hand is looked up again near where it was, and the last known hand moves along with it.
 */
const N = 28, LONGEST = 5000 // points a side; ms without a real sighting
export type Kept = { hand: Point[]; world: Point[] }

export class Hold {
  score = 0
  private kept?: Kept
  private patch = new Float32Array(N * N)
  private step = 1
  private real = 0
  private speed = [0, 0]
  private grey(px: ImageData, x: number, y: number) {
    x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= px.width || y >= px.height) return -1
    const d = Math.max(1, Math.round(this.step / 3)); let sum = 0 // an average of nine: carpet and camera noise never look the same twice
    for (let v = -d; v <= d; v += d) for (let u = -d; u <= d; u += d) { const n = (Math.min(px.height - 1, Math.max(0, y + v)) * px.width + Math.min(px.width - 1, Math.max(0, x + u))) * 4; sum += px.data[n] * 0.3 + px.data[n + 1] * 0.6 + px.data[n + 2] * 0.1 }
    return sum / 9
  }
  private middle(px: ImageData) { const h = this.kept!.hand; return [(h[0].x + h[9].x) / 2 * px.width, (h[0].y + h[9].y) / 2 * px.height] }
  private take(px: ImageData) {
    const [x, y] = this.middle(px); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.patch[j * N + i] = this.grey(px, x + (i - N / 2) * this.step, y + (j - N / 2) * this.step)
  }
  /** A real sighting. */
  saw(px: ImageData, hand: Point[], world: Point[], now: number) {
    this.kept = { hand, world }; this.real = now; this.speed = [0, 0]
    this.step = Math.max(1, Math.hypot((hand[9].x - hand[0].x) * px.width, (hand[9].y - hand[0].y) * px.height) * 1.7 / N); this.take(px)
  }
  /** How alike the kept piece and the picture are there, 1 is the same. `skip` looks at every second or third point. */
  private alike(px: ImageData, x: number, y: number, skip: number) {
    let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0, all = 0
    for (let j = 0; j < N; j += skip) for (let i = 0; i < N; i += skip) {
      const p = this.patch[j * N + i]; if (p < 0) continue
      all++; const q = this.grey(px, x + (i - N / 2) * this.step, y + (j - N / 2) * this.step); if (q < 0) continue
      n++; a += p; b += q; aa += p * p; bb += q * q; ab += p * q
    }
    if (n < all * 0.6 || n < 20) return -1
    return (ab - a * b / n) / Math.sqrt(Math.max(1, aa - a * a / n) * Math.max(1, bb - b * b / n))
  }
  /** No hand was found: where it must be now, or null when the picture there has changed too much. */
  guess(px: ImageData, now: number): Kept | null {
    if (!this.kept || now - this.real > LONGEST) return this.kept = undefined, null
    const [x0, y0] = this.middle(px), reach = Math.max(px.width, px.height) * 0.09; let best = [-1, 0, 0]
    const search = (mx: number, my: number, far: number, by: number, skip: number) => {
      best = [-1, mx, my]; for (let v = -far; v <= far + 0.01; v += by) for (let u = -far; u <= far + 0.01; u += by) { const s = this.alike(px, x0 + mx + u, y0 + my + v, skip) - Math.hypot(u, v) / reach * 0.02; if (s > best[0]) best = [s, mx + u, my + v] }
    }
    search(this.speed[0], this.speed[1], reach, reach / 7, 3); search(best[1], best[2], reach / 7, reach / 28, 2); search(best[1], best[2], 2, 1, 1)
    const [score, dx, dy] = best
    this.score = score
    if (score < 0.78) return this.kept = undefined, null
    this.speed = [dx * 0.6, dy * 0.6]
    this.kept = { world: this.kept.world, hand: this.kept.hand.map(p => ({ x: p.x + dx / px.width, y: p.y + dy / px.height, z: p.z })) }; this.take(px)
    return this.kept
  }
  drop() { this.kept = undefined }
}
