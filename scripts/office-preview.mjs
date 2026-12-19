// Render the same mesh, materials and camera as the standalone HTML in Node.
import { crc32, deflateSync } from 'node:zlib'
import { writeFile } from 'node:fs/promises'
import { load } from '../tests/load.mjs'
const [{ office }, { makeCompany }, { rooms, visits }] = await Promise.all(
  ['office', 'model', 'rooms'].map((key) => load(key + '.ts')),
)
const [file = 'docs/assets/office-m10.png', room = 'all', period = 'day', activity] =
  process.argv.slice(2)
if (
  !Object.hasOwn(rooms, room) ||
  !['day', 'night', 'sunset'].includes(period) ||
  (activity && activity !== 'build' && activity !== 'growth' && !Object.hasOwn(visits, activity))
)
  throw Error('Invalid room, period or activity')
let frame, resize, pixels
globalThis.window = {}
globalThis.document = { hidden: false }
globalThis.ResizeObserver = class {
  constructor(fn) {
    resize = fn
  }
  observe() {}
  disconnect() {}
}
globalThis.requestAnimationFrame = (fn) => {
  frame = fn
}
globalThis.cancelAnimationFrame = () => {}
let width = 12,
  height = 10
const canvas = {
  getBoundingClientRect: () => ({ width, height }),
  addEventListener() {},
  removeEventListener() {},
  getContext: (type) =>
    type === '2d'
      ? {
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: (img) => {
            pixels = Buffer.from(img.data.buffer)
          },
        }
      : null,
}
const game = office(
  canvas,
  { querySelector: () => null },
  { activity() {}, zoom() {}, message: console.log },
)
const c =
  activity === 'growth'
    ? (await (await load('frontend/modules/organization/application/expansion.ts')).samplePair())[0]
    : makeCompany('Consors', true)
if (activity === 'growth') c.m21.ground = 'sea'
if (activity === 'build' || process.argv.length === 2) {
  const { sampleLayout } = await load('shared/domain/office/layout.ts')
  Object.assign(c, sampleLayout(c))
}
game.update({ c, period, build: false, selected: '', focus: '' })
if (activity && activity !== 'build' && activity !== 'growth') {
  game.visit(activity)
  for (let i = 1; i <= 44; i++) frame(250 * i)
}
game.view(room)
width = room === 'all' ? 1600 : 1050
height = room === 'all' ? (c.layout ? 1360 : 1140) : 790
resize()
frame(11500)
game.dispose()

function chunk(name, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(name, 4)
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4)
  return out
}
const header = Buffer.alloc(13)
header.writeUInt32BE(width)
header.writeUInt32BE(height, 4)
header[8] = 8
header[9] = 6
const stride = width * 4
const rows = Buffer.alloc((stride + 1) * height)
for (let y = 0; y < height; y++)
  pixels.copy(rows, (stride + 1) * y + 1, stride * y, stride * (y + 1))
await writeFile(
  file,
  Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
)
