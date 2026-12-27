import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
export const html = await readFile('Consors.html', 'utf8')
export const wait = () => new Promise((r) => setTimeout(r, 16))
export async function run(t, initial, bridge) {
  const downloads = []
  const errors = [],
    requests = [],
    console = new VirtualConsole()
  console.on('jsdomError', (e) => errors.push(e.detail?.message || e.message))
  let time = 1_800_000_000_000,
    frame,
    tick
  const dom = new JSDOM(bridge ? bridge.html : html, {
    url: 'https://offline.invalid/',
    runScripts: 'dangerously',
    virtualConsole: console,
    pretendToBeVisual: true,
    beforeParse(w) {
      if (bridge?.client) w.localStorage.setItem('consors:duty:v1', bridge.client)
      if (initial) w.localStorage.setItem('consors:workspaces:v1', JSON.stringify(initial))
      w.AbortController = AbortController
      w.AbortSignal = AbortSignal
      w.structuredClone = structuredClone
      Object.defineProperty(w.crypto, 'subtle', { value: globalThis.crypto.subtle })
      w.TextEncoder = TextEncoder
      w.TextDecoder = TextDecoder
      w.Blob = Blob
      w.URL.createObjectURL = (blob) => {
        downloads.push({ blob })
        return 'blob:local-file'
      }
      w.URL.revokeObjectURL = () => {}
      w.HTMLAnchorElement.prototype.click = function () {
        downloads.at(-1).name = this.download
      }

      if (!bridge?.realTime) w.Date.now = () => time
      w.ResizeObserver = class {
        observe() {}
        disconnect() {}
      }
      w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true
      }
      w.HTMLDialogElement.prototype.close = function () {
        this.open = false
      }
      w.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({
        width: 700,
        height: 540,
        top: 0,
        left: 0,
      })
      w.HTMLCanvasElement.prototype.setPointerCapture = () => {}
      w.HTMLCanvasElement.prototype.getContext = (kind) =>
        kind === '2d'
          ? {
              createImageData: (x, y) => ({ data: new Uint8ClampedArray(x * y * 4) }),
              putImageData() {},
            }
          : null
      w.fetch = bridge ? bridge.fetch : (...args) => requests.push(args)
      w.XMLHttpRequest.prototype.open = (...args) => requests.push(args)
      w.requestAnimationFrame = (fn) => {
        frame = fn
        return 1
      }
      if (!bridge?.realTime) w.setInterval = (fn) => {
        tick = fn
        return 1
      }
    },
  })
  t.after(() => {
    dom.window.close()
    assert.deepEqual(errors, [])
    assert.deepEqual(requests, [])
  })
  const w = dom.window,
    d = w.document
  const all = (s) => [...d.querySelectorAll(s)]
  const btn = (name, selector = 'button') => {
    const b = all(selector).find(
      (o) => o.textContent.trim() === name || o.getAttribute('aria-label') === name,
    )
    assert.ok(
      b,
      name +
        ' not found: ' +
        all('button')
          .map((i) => i.textContent.trim())
          .join(', '),
    )
    return b
  }
  const click = async (name, selector) => {
    btn(name, selector).click()
    await wait()
  }
  // Use the browser's native setter so React observes a user edit, not a preset.
  const fill = async (selector, value) => {
    const el = typeof selector === 'string' ? d.querySelector(selector) : selector
    assert.ok(el, String(selector))
    assert.ok(!el.disabled && !el.readOnly, 'Cannot edit ' + String(selector))
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    const event = el instanceof w.HTMLSelectElement ? 'change' : 'input'
    el.dispatchEvent(new w.Event(event, { bubbles: true }))
    await wait()
  }
  const val = (key, v) => {
    const input = d.querySelector('[name="' + key + '"]')
    assert.ok(input, key)
    input.value = v
    input.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  const state = () => JSON.parse(w.localStorage.getItem('consors:workspaces:v1'))
  const company = () => state().companies.find((c) => c.id === state().active)
  const advance = async (ms) => {
    time += ms
    tick()
    await wait()
  }
  await wait()
  await wait()
  assert.deepEqual(errors, [])
  frame(200)
  await wait()
  return {
    d,
    w,
    downloads,
    btn,
    all,
    click,
    val,
    fill,
    state,
    company,
    advance,
    render: (ts) => frame(ts),
  }
}
