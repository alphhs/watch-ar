import { tryOn } from '../src'
import { plainWatch } from './watch'

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E
const go = $<HTMLButtonElement>('go'), size = $<HTMLInputElement>('size'), say = $('say')
let running: Awaited<ReturnType<typeof tryOn>> | undefined, clock = 0
const TEXT = { starting: 'Starting the camera', searching: 'Show the back of your hand and your wrist', tracking: '' }
go.onclick = async () => {
  if (running) { running.stop(); running = undefined; clearInterval(clock); say.textContent = ''; go.textContent = 'Try it on'; return }
  go.disabled = true
  try {
    const clip = import.meta.env.DEV && new URLSearchParams(location.search).get('clip'); let video: HTMLVideoElement | undefined // ?clip=name.mp4 plays clips/name.mp4 instead of the camera
    if (clip) { video = Object.assign(document.createElement('video'), { src: `/clips/${clip}`, muted: true, loop: true, playsInline: true }); await video.play() }
    const watch = plainWatch()
    running = await tryOn({ into: $('stage'), watch, wrist: Number(size.value), assets: import.meta.env.BASE_URL, video, onStatus: s => { say.textContent = TEXT[s] }, onError: e => { say.textContent = e.message } })
    clock = window.setInterval(watch.tick, 1000); go.textContent = 'Stop'
  } catch (e) { say.textContent = `The camera did not start: ${(e as Error).message}` }
  go.disabled = false
}
size.oninput = () => { $('cm').textContent = `${size.value} cm`; running?.setWrist(Number(size.value)) }
