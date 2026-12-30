import { applyArm, ArmMemory, followArm } from './arm.js'
import type { Seen } from './eyes.js'
import { Hold } from './hold.js'
import { type Pose, WhichHand, WRIST, wristPose } from './pose.js'
import { Track } from './smooth.js'

/** Turns what was seen in each picture into where the watch sits. Needs no drawing, so it works with any renderer. */
export class WristTracker {
  /** this wrist against the average one */
  scale = 1
  lastSeen = -1e9
  private lastReal = -1e9
  private track = new Track(); private memory = new ArmMemory(); private side = new WhichHand(); private hold = new Hold()
  constructor(wristCm: number = WRIST.around) { this.wrist = wristCm }
  /** around the wrist, in cm */
  set wrist(cm: number) { this.scale = cm / WRIST.around }
  reset() { this.track.reset(); this.memory.reset(); this.side.reset(); this.hold.drop(); this.lastSeen = this.lastReal = -1e9 }

  /** `focal` in pixels of the measured picture, `now` in ms. */
  look({ hand, world, said, score, px }: Seen, now: number, focal: number) {
    let held = false
    if (hand && world) this.hold.saw(px, hand, world, now)
    else { const kept = this.hold.guess(px, now); if (kept) { ({ hand, world } = kept); held = true; score = 0.5; said = this.side.now ? 'Right' : '' } }
    this.track.looked(now); if (!hand || !world) return
    const { width: w, height: h } = px, k = this.scale
    if (now - this.lastSeen > 900) { this.memory.reset(); this.side.reset() }
    if (!held) { if (now - this.lastReal > 450) this.side.reset(); this.lastReal = now } // while it was only held, the other arm may have come in
    const guess = said === 'Right', right = this.side.update(guess, score, now - this.lastSeen)
    let pose = wristPose(world, hand, right, w, h, focal, k)
    const seen = followArm(px, hand, pose, focal, k, this.memory.last, this.memory.usual), fix = this.memory.update(seen, now)
    pose = applyArm(pose, fix ?? { angle: 0, shift: 0, ratio: this.memory.usual }, k, (hand[0].x - 0.5) * w / focal, (0.5 - hand[0].y) * h / focal)
    const arm = seen ? 1 : 0.12, spot = seen ? 1 : 0.4 // without the arm's edges the hand alone is a rough guess
    this.track.add(pose, now, [spot, spot, arm, arm, 1, guess === right ? 1 : 0.35], hand.filter(p => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1).length > 12)
    this.lastSeen = now
  }
  /** The pose at a moment that already lies a little in the past; `shown` fades from 0 to 1. */
  at(now: number): { pose: Pose; shown: number } | null { return this.track.at(now) }
}
