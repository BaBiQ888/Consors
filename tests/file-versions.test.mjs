import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { fillPrivate } from './office-inputs.mjs'
import { run, wait } from './browser-fixture.mjs'

const { saveFileVersion, validFileVersions } = await load('shared/domain/projects/fileVersions.ts')
const { restore, backup } = await load('shared/domain/office/model.ts')

test('M4 文件版本拒绝错单、过期基稿、伪造父版本及超限内容', () => {
  const task = { id: 'draft', owner: 'he', created: 5, state: 'done', work: { body: '初稿', attempt: 'one' } }
  const base = { task: 'draft', attempt: 'one', base: '初稿', parent: 1, head: 1, note: '', operation: 'save' }
  assert.throws(() => saveFileVersion(task, '修订', { ...base, attempt: 'wrong' }))
  assert.throws(() => saveFileVersion(task, '多'.repeat(80001), base))
  saveFileVersion(task, '二稿', base)
  assert.throws(() => saveFileVersion(task, '迟到', base))
  assert.equal(task.work.body, '初稿')
  assert.equal(task.fileVersions[1].body, '二稿')
  assert.equal(validFileVersions(task), true)
  task.fileVersions[1].parent = 2
  assert.equal(validFileVersions(task), false)
  task.fileVersions[1].parent = 1
  task.fileVersions[1].restored = true
  assert.equal(validFileVersions(task), false)
})

test('M4 私聊 Markdown 改稿、批准、对比、恢复与重新批准，跨存档保留父版本', async (t) => {
  const ui = await run(t)
  await ui.click('私聊交付')
  await fillPrivate(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  await wait()
  const current = () => ui.company().tasks[0]
  const original = current().work.body
  const read = async () => {
    ui.d.querySelector('.file-card').click()
    await wait()
  }
  const change = async (label, value) => {
    const input = ui.d.querySelector('[aria-label="' + label + '"]')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
    input.dispatchEvent(new ui.w.Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    await wait()
  }
  await read()
  await change('Markdown 正文', '第二版')
  await change('文件修改说明', '精简')
  await ui.click('保存修改')
  await ui.click('验收通过')
  assert.equal(current().fileVersions[1].approved, true)
  await read()
  await change('文件对比基准', '0')
  assert.match(ui.d.querySelector('[aria-label="文件版本差异"]').textContent, /第二版/)
  await change('交付文件版本', '0')
  await ui.click('恢复为新版本')
  await ui.click('确认恢复')
  assert.equal(current().work.body, '第二版')
  assert.equal(current().fileVersions[2].approved, false)
  await read()
  await ui.click('批准 V3')
  await ui.click('确认批准')
  assert.equal(current().work.body, original)
  const saved = restore(backup(ui.company()), []).tasks[0]
  assert.deepEqual(saved.fileVersions.map((v) => [v.parent, v.approved]), [[0, false], [1, true], [1, true]])
  assert.equal(saved.fileVersions[1].note, '精简')
  assert.equal(saved.fileVersions[2].restored, true)
})
