# watch-ar

Put a 3D watch on a wrist, live, in the browser. No app and no server of your own: the camera picture never leaves the device.

![The demo page with a plain green watch](https://raw.githubusercontent.com/alphhs/watch-ar/main/docs/demo.jpg)

**[Try the demo](https://alphhs.github.io/watch-ar/)** on a phone or a laptop.

## Use it

```sh
npm install watch-ar three
```

```ts
import { tryOn } from 'watch-ar'

const session = await tryOn({
  into: document.getElementById('stage')!, // positioned element, both canvases fill it
  watch: { head, strap },                  // two three.js objects, see below
  wrist: 17,                               // around the wrist, cm
  onStatus: s => console.log(s),           // starting, searching, tracking
})
session.setWrist(18.5)
session.stop()
```

Call it from a click, so the browser asks for the camera at a moment that makes sense. A phone only opens its camera on an `https://` page.

With TypeScript, add `@types/three` too.

Only want the position? `WristTracker` has no drawing in it: give it what `openEyes()` saw, and ask it for a pose.

### Files it loads

MediaPipe's runtime comes from jsDelivr and its hand model (about 8 MB) from Google's storage. The camera picture is not sent anywhere. To serve the files yourself, copy `vision_bundle.cjs` and the `wasm` folder out of `node_modules/@mediapipe/tasks-vision`, download the [hand model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task), and say where they are:

```ts
tryOn({ into, watch, assets: { vision: '/mp/vision_bundle.cjs', wasm: '/mp/wasm', model: '/mp/hand_landmarker.task' } })
```

A strict Content Security Policy has to allow `blob:` for scripts and workers.

### Your watch

Metres. `x` points to the crown, `y` out of the dial, `z` to 6 o'clock.

- `head`: the case. Its back lies at `y = 0`.
- `strap`: closed around an average wrist, 57 by 43 mm, whose middle is the origin.

[`demo/watch.ts`](https://github.com/alphhs/watch-ar/blob/main/demo/watch.ts) draws a plain one from scratch. Keep yours light: on a wrist it is a few hundred pixels wide.

## How it works

1. **Hand.** MediaPipe finds 21 points on the hand, on a thread of its own (`eyes.ts`, `worker.ts`). When it loses a hand that has hardly moved, the last one is followed by its picture (`hold.ts`).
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

## Work on it

```sh
npm install
npm run dev    # the demo, http://localhost:4680
npm run build  # the package, into dist/
```

To test with a recording, put it in `clips/` (kept out of git) and open `/?clip=name.mp4`.

## Licence

MIT, see `LICENSE`. It uses [three.js](https://github.com/mrdoob/three.js) (MIT) and [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0). MediaPipe's runtime and model are not part of this repository.
