import { sceneOf } from './scene.js'
import { changesOf, apply } from './patch.js'

const canvas = document.getElementById('canvas')
const source = new EventSource('/stream')

let view = null
let connected = false
let shown = []

function draw() {
  if (!view) return
  const scene = sceneOf(view, connected)
  apply(canvas, changesOf(shown, scene.fragments))
  shown = scene.fragments
  canvas.style.width = `${scene.width}px`
  canvas.style.height = `${scene.height}px`
}

source.onopen = () => {
  connected = true
  draw()
}

source.onmessage = event => {
  connected = true
  view = JSON.parse(event.data)
  draw()
}

source.onerror = () => {
  connected = false
  draw()
}
