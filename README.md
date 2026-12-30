# watch-ar

Put a 3D watch on a wrist, live, in the browser. No app, no server: the camera picture never leaves the device.

![The demo page with a plain green watch](docs/demo.jpg)

## Try it

```sh
npm install   # also fetches MediaPipe's hand model, about 8 MB
npm run dev   # http://localhost:4680
```

To test with a recording, put it in `clips/` (kept out of git and out of the build) and open `/?clip=name.mp4`.

A phone only opens its camera on an `https://` page, so serve the build over https to try it there.

## Use it

```ts
import { tryOn } from './src'

const session = await tryOn({
  into: document.getElementById('stage')!, // positioned element, both canvases fill it
  watch: { head, strap },                  // two three.js objects, see below
  wrist: 17,                               // around the wrist, cm
  onStatus: s => console.log(s),           // starting, searching, tracking
})
session.setWrist(18.5)
session.stop()
```

Only want the position? `WristTracker` has no drawing in it: give it what `openEyes()` saw, and ask it for a pose.

### Your watch

Metres. `x` points to the crown, `y` out of the dial, `z` to 6 o'clock.

- `head`: the case. Its back lies at `y = 0`.
- `strap`: closed around an average wrist, 57 by 43 mm, whose middle is the origin.

`demo/watch.ts` draws a plain one from scratch. Keep yours light: on a wrist it is a few hundred pixels wide.

## How it works

1. **Hand.** MediaPipe finds 21 points on the hand, on a thread of its own (`eyes.ts`, `public/detect.js`). When it loses a hand that has hardly moved, the last one is followed by its picture (`hold.ts`).
2. **Arm.** The hand does not say where the forearm goes. `arm.ts` learns the shades of this skin and of what is around it, lit and in shadow, and lays a whole forearm over the picture until the edges fit.
3. **Pose.** Hand, arm edges and wrist size give the place, distance and turn (`pose.ts`).
4. **Smoothing.** The picture is shown about 0.1 s late, longer on slow phones. The watch is then placed knowing what comes next, so it neither shakes nor trails (`smooth.ts`).
5. **Drawing.** An unseen arm hides the far side of the strap (`stage.ts`).

## Known limits

- Part of the hand has to be in the picture.
- In a fast flip, most of all close to the camera, the watch can slip or grow for a moment.
- It can wiggle a little on a resting arm.
- The camera's angle of view is assumed, not known.
- **It was tuned on recordings of one person's arms.** Other skin tones, sleeves and light need testing. Reports are welcome; please do not post pictures of people who did not agree to it.

## Licence

MIT, see `LICENSE`. It uses [three.js](https://github.com/mrdoob/three.js) (MIT) and [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0). MediaPipe's runtime and model are downloaded on install and are not part of this repository.
