import { load } from './load.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run, wait } from './browser-fixture.mjs'

// jsdom exercises preview selection, encoding handoff and cleanup. Image bytes
// are deliberately synthetic. A browser must still verify the actual PNG.
const encoded = () => new Blob(['synthetic'], { type: 'image/png' })
async function until(read) {
  for (let i = 0; i < 80; ++i) {
    const value = read()
    if (value) return value
    await wait()
  }
  assert.fail('未能打开指定预览')
}
async function approved(t) {
  const { makeDemo } = await load('frontend/demos/demo.ts')
  const sample = await makeDemo()
  const ui = await run(t, { active: sample.id, companies: [sample] })
  const { d, w } = ui
  const canvas = w.HTMLCanvasElement.prototype
  const fallback = canvas.getContext
  const context = new Proxy(
    { measureText: (text) => ({ width: Array.from(text).length * 30 }) },
    { get: (object, prop) => object[prop] ?? (() => {}) },
  )
  canvas.getContext = function (kind) {
    return kind === '2d' && this.closest('dialog') ? context : fallback.call(this, kind)
  }
  await ui.click('项目', 'nav button')
  await ui.click('文件中心')
  assert.doesNotMatch(d.querySelector('aside').textContent, /载入审阅示例/)
  const row = await until(() => ui.all('.shelf-row').find((x) => x.textContent.includes('已批准')))
  row.click()
  const version = await until(() => d.querySelector('[aria-label="选择正文版本"]'))
  assert.equal(version.value, '2')
  await ui.click('封面', 'dialog button')
  return { ...ui, version, preview: d.querySelector('dialog canvas') }
}

test('M4 批准正文 V2 沿用封面 V1，切换到 V3 再返回也不会下载迟到的结果', async (t) => {
  const ui = await approved(t)
  const { preview, version, downloads } = ui
  const pending = []
  preview.toBlob = (callback, type) => pending.push({ callback, type })
  await ui.click('下载封面.png')
  assert.equal(ui.btn('下载封面.png').disabled, true)
  await ui.click('下载封面.png')
  assert.equal(pending.length, 1)
  assert.equal(pending[0].type, 'image/png')
  version.value = '3'
  version.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
  assert.match(preview.getAttribute('aria-label'), /如何找回采访里的关键一句/)
  await ui.click('回到批准版')
  assert.equal(version.value, '2')
  assert.doesNotMatch(preview.getAttribute('aria-label'), /如何找回采访里的关键一句/)
  await ui.click('下载封面.png')
  pending[0].callback(encoded())
  assert.equal(downloads.length, 0)
  const accepted = encoded()
  pending[1].callback(accepted)
  pending[1].callback(encoded())
  await wait()
  assert.equal(downloads.length, 1)
  assert.equal(downloads[0].blob, accepted)
  assert.match(downloads[0].name, /^封面-V1-已批准-.*\.png$/)
  await ui.click('下载封面.png')
  await ui.click('关闭', 'dialog button')
  pending[2].callback(encoded())
  assert.equal(downloads.length, 1)
})

test('M4 空回执、同步异常与下载失败可重试，过期编码和下载链接均被回收', async (t) => {
  const ui = await approved(t)
  const { d, w, preview } = ui
  const issue = () => d.querySelector('dialog [role="alert"]')?.textContent
  preview.toBlob = (callback) => callback(null)
  await ui.click('下载封面.png')
  assert.match(issue(), /生成 PNG 失败/)
  assert.equal(ui.btn('下载封面.png').disabled, false)
  preview.toBlob = (callback) => callback(new Blob([], { type: 'image/png' }))
  await ui.click('下载封面.png')
  assert.match(issue(), /生成 PNG 失败/)
  assert.equal(ui.downloads.length, 0)
  preview.toBlob = () => {
    throw Error('private encoder detail')
  }
  await ui.click('下载封面.png')
  assert.match(issue(), /生成 PNG 失败/)
  assert.equal(ui.downloads.length, 0)
  const timeout = w.setTimeout.bind(w)
  let expire, late, release
  w.setTimeout = (callback, ms, ...args) => {
    if (ms === 30000) expire = callback
    if (ms === 1000) release = callback
    return timeout(callback, ms, ...args)
  }
  preview.toBlob = (callback) => {
    late = callback
  }
  await ui.click('下载封面.png')
  expire()
  late(encoded())
  await wait()
  assert.match(issue(), /生成 PNG 失败/)
  assert.equal(ui.downloads.length, 0)
  const revoked = []
  w.URL.revokeObjectURL = (url) => revoked.push(url)
  const original = w.HTMLAnchorElement.prototype.click
  w.HTMLAnchorElement.prototype.click = () => {
    throw Error('private download detail')
  }
  preview.toBlob = (callback) => callback(encoded())
  await ui.click('下载封面.png')
  assert.match(issue(), /未能启动下载/)
  assert.equal(d.querySelector('a[download]'), null)
  assert.deepEqual(revoked, ['blob:local-file'])
  w.HTMLAnchorElement.prototype.click = original
  await ui.click('下载封面.png')
  assert.equal(issue(), undefined)
  assert.match(ui.downloads.at(-1).name, /已批准-.*\.png$/)
  release()
  assert.deepEqual(revoked, ['blob:local-file', 'blob:local-file'])
})

test('M18 旋转附件立即释放临时画布，改变角度后忽略旧回调', async (t) => {
  const ui = await run(t)
  const { d, w } = ui
  await ui.click('经营工作台', 'nav button')
  const tab = await until(() => d.querySelector('[data-module="18"]'))
  tab.click()
  const input = await until(() => d.querySelector('[aria-label="导入办公文件"]'))
  const file = new File(['synthetic'], '原稿.png', { type: 'image/png' })
  Object.defineProperty(input, 'files', { value: [file] })
  input.dispatchEvent(new w.Event('change', { bubbles: true }))
  const image = await until(() => d.querySelector('.m18-image img'))
  Object.defineProperties(image, { naturalWidth: { value: 200 }, naturalHeight: { value: 100 } })
  const prototype = w.HTMLCanvasElement.prototype
  const original = prototype.getContext
  prototype.getContext = function (kind) {
    return this.isConnected ? original.call(this, kind) : { translate() {}, rotate() {}, drawImage() {} }
  }
  const pending = []
  prototype.toBlob = function (callback) {
    pending.push({ canvas: this, size: [this.width, this.height], callback })
  }
  const count = ui.downloads.length
  await ui.click('下载 PNG')
  assert.deepEqual(pending[0].size, [200, 100])
  assert.equal(pending[0].canvas.width, 0)
  assert.equal(pending[0].canvas.height, 0)
  await ui.click('旋转')
  pending[0].callback(encoded())
  assert.equal(ui.downloads.length, count)
  await ui.click('下载 PNG')
  assert.deepEqual(pending[1].size, [100, 200])
  pending[1].callback(encoded())
  assert.equal(ui.downloads.at(-1).name, '原稿-旋转.png')
})
