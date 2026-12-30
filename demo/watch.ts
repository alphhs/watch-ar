import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { WRIST, type Wearable } from '../src'

/** A plain 40 mm watch on a rubber strap, all drawn here. No brand, free to use. */
export function plainWatch(): Wearable & { tick(): void } {
  const steel = new T.MeshStandardMaterial({ color: 0xc9cbce, metalness: 1, roughness: 0.28 }), rubber = new T.MeshStandardMaterial({ color: 0x23292c, roughness: 0.75 }), lume = new T.MeshStandardMaterial({ color: 0xf4f1e6, roughness: 0.5 }), orange = new T.MeshStandardMaterial({ color: 0xe8622c, roughness: 0.5 })
  const head = new T.Group(), mm = 0.001, box = (w: number, h: number, d: number, m: T.Material) => new T.Mesh(new T.BoxGeometry(w * mm, h * mm, d * mm), m)
  head.add(new T.Mesh(new T.LatheGeometry([[0, 0], [17, 0], [19.3, 1.6], [20, 3], [20, 7], [19.4, 8.2], [17.6, 9.4], [17, 9.4], [16.8, 8.3]].map(([x, y]) => new T.Vector2(x * mm, y * mm)), 96), steel))
  const dial = new T.Mesh(new T.CircleGeometry(17 * mm, 96).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x1d4a45, roughness: 0.45, metalness: 0.3 })); dial.position.y = 8.3 * mm; head.add(dial)
  for (let i = 0; i < 60; i++) { const big = i % 5 === 0, m = box(big ? 1.2 : 0.3, 0.2, big ? 3.2 : 1.2, lume), a = i * Math.PI / 30, r = (big ? 14 : 15) * mm; m.position.set(Math.sin(a) * r, 8.45 * mm, -Math.cos(a) * r); m.rotation.y = -a; head.add(m) }
  const crown = new T.Mesh(new T.CylinderGeometry(2.6 * mm, 2.6 * mm, 3 * mm, 32).rotateZ(Math.PI / 2), steel); crown.position.set(21.3 * mm, 5 * mm, 0); head.add(crown)
  for (const x of [-1, 1]) for (const z of [-1, 1]) { const lug = new T.Mesh(new RoundedBoxGeometry(3.6 * mm, 4.6 * mm, 9 * mm, 5, 1 * mm), steel); lug.position.set(x * 12 * mm, 3.4 * mm, z * 16.2 * mm); lug.rotation.x = z * 0.42; head.add(lug) }
  const hand = (w: number, long: number, y: number, m: T.Material) => { const g = new T.Group(), b = box(w, 0.25, long, m); b.position.set(0, y * mm, -(long / 2 - 2) * mm); g.add(b); head.add(g); return g }
  const hour = hand(1.6, 10.5, 8.8, lume), minute = hand(1.1, 15.5, 9.1, lume), second = hand(0.45, 17, 9.35, orange)

  const cap = new T.Mesh(new T.CylinderGeometry(1.1 * mm, 1.1 * mm, 0.5 * mm, 32), orange); cap.position.y = 9.5 * mm; head.add(cap)

  // the strap: a flat band laid around the wrist, narrower towards the clasp
  const N = 128, at: number[] = [], index: number[] = [], strap = new T.Group()
  for (let i = 0; i <= N; i++) {
    const a = i / N * Math.PI * 2, up = Math.cos(a), side = Math.sin(a), half = T.MathUtils.lerp(8.2, 10, T.MathUtils.smoothstep(up, -0.4, 0.8)) * mm
    const edge = [[-half, 0.4], [-half, 2.2], [-half + 0.7 * mm, 2.9], [half - 0.7 * mm, 2.9], [half, 2.2], [half, 0.4]]
    // every face has its own two points, so it is smooth along the strap and still has crisp edges across
    edge.forEach((from, j) => { for (const [x, out] of [from, edge[(j + 1) % 6]]) at.push(x, up * (WRIST.height / 2 + out * mm), side * (WRIST.width / 2 + out * mm)) })
    if (i < N) for (let j = 0; j < 6; j++) { const p = (i * 6 + j) * 2, q = p + 12; index.push(p, p + 1, q, p + 1, q + 1, q) }
  }
  const band = new T.BufferGeometry(); band.setAttribute('position', new T.Float32BufferAttribute(at, 3)); band.setIndex(index); band.computeVertexNormals()
  rubber.side = T.DoubleSide; strap.add(new T.Mesh(band, rubber))
  const clasp = new T.Mesh(new RoundedBoxGeometry(18.5 * mm, 1.8 * mm, 15 * mm, 4, 0.7 * mm), steel); clasp.position.y = -(WRIST.height / 2 + 3 * mm); strap.add(clasp)
  const tick = () => { const t = new Date(), s = t.getSeconds(), m = t.getMinutes() + s / 60; second.rotation.y = -s * Math.PI / 30; minute.rotation.y = -m * Math.PI / 30; hour.rotation.y = -(t.getHours() % 12 + m / 60) * Math.PI / 6 }
  tick(); return { head, strap, tick }
}
