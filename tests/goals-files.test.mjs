import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createDesktop } from '../backend/dist/modules/tools/desktop.js'
import { createWorkspace } from '../backend/dist/modules/tools/workspace.js'
import { load } from './load.mjs'
import { projectDialog } from './goals-projects-fixture.mjs'

const { prepareDesktopFile } = await load('frontend/modules/projects/application/desktopActions.ts')
const { api } = await load('shared/contracts/api.ts')

// Use the ordinary page transport and real service implementations. No listening
// socket, external container, real desktop directory or application launch.
async function services(t, company, sandbox) {
  const directory = await mkdtemp(join(tmpdir(), 'consors-goals-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const launches = []
  const desktop = createDesktop({ directory, prepare: prepareDesktopFile, openApp: async input => launches.push(input) })
  const workspace = createWorkspace({ directory })
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    const payload = JSON.parse(init.body)
    if (path === api.runtime && sandbox) return Response.json(sandbox(payload))
    assert.equal(payload.company, company)
    assert.ok([api.workspace, api.desktop].includes(path))
    const handler = path === api.workspace ? workspace : desktop
    return Response.json(await handler(payload, init.signal))
  })
  return {
    launches,
    // Re-open the database independently, without relying on a tool's status text.
    read: () => createWorkspace({ directory })({
      client: localStorage.getItem('consors:duty:v1'), company, command: { action: 'open', id: 'main' },
    }),
  }
}

test('M50 持久工作区按需保存、汇总、派工、运行、恢复与清除', async t => {
  const { c, ports, ask, orders, downloads } = projectDialog(t)
  const id = 'main'
  const name = 'orders.csv'
  const body = 'customer,fee\nA,1\nB,2'
  const code = 'from pathlib import Path\nPath("report.txt").write_text("done")'
  const requests = []
  const { read } = await services(t, c.id, cmd => {
    requests.push(cmd.action)
    if (cmd.action === 'status') return { ready: true, packages: [] }
    assert.deepEqual(cmd.job.files, [{ name, text: body }])
    assert.equal(cmd.job.code, code)
    if (cmd.action === 'preview') return { token: 'preview', image: 'fixture', expires: Date.now() + 60000, packages: [] }
    assert.equal(cmd.confirmed, true)
    assert.equal(cmd.token, 'preview')
    return { ok: true, duration: 1, stdout: '', stderr: '', files: [
      { name: 'report.txt', text: 'done' }, { name: 'extra.txt', text: 'not selected' },
    ] }
  })
  const created = await ask(50, 'create', '为我新建一个叫春季备份的独立持久工作区。', { name: '春季备份' })
  // A new workspace stays inside the company and runs directly; erasing still asks (M118).
  assert.equal(created.review, false)
  const spaces = (await ask(50, 'list', '列出公司持久工作区，以及默认工作区的历史版本和文件清单。')).observation
  assert.ok(spaces.spaces.some(s => s.name === '春季备份'))
  assert.equal(spaces.head, 0)
  ports.attachment = new File([body], name)
  await ask(50, 'save', '把本次上传的订单表保存为默认持久工作区的输入文件。', { id, version: '0' })
  const file = { id, version: '1', name }
  assert.equal((await read()).page.files[0].text, body)
  const content = await ask(50, 'read', '在这里给我显示默认工作区里的订单表原文。', file)
  assert.match(content.receipt, /customer,fee/)
  assert.doesNotMatch(JSON.stringify(content.observation), /customer/)
  const assignment = await ask(50, 'assign', '把默认工作区中的订单表交给小满，安排她核对费用。', {
    ...file, owner: '小满', goal: '核对费用',
  })
  assert.equal(assignment.result.root, 'isolated-order-1')
  assert.equal(orders[0].material, body)
  assert.equal(orders[0].owner, c.staff[0].id)
  await ask(50, 'summarize', '汇总默认工作区的订单表第二列金额，把报告写回工作区。', { ...file, column: '2' })
  const report = (await read()).page.files.find(f => f.name === 'report.md')
  assert.match(report.text, /合计 3/)
  await ask(50, 'download', '把持久工作区刚生成的汇总报告下载给我。', { id, version: '2', name: report.name })
  assert.equal(downloads[0].name, report.name)
  assert.equal(await downloads[0].blob.text(), report.text)
  const env = await ask(50, 'environment', '帮我看看持久工作区的 Python 隔离运行环境是否可用，有哪些离线包。', { language: 'python' })
  assert.deepEqual(env.observation, { ready: true, packages: [] })
  await ask(50, 'program', '在默认工作区保存一份接收订单表、输出完成标记文件的 Python 运行配置，先别执行。', {
    id, version: '2', language: 'python', code, inputs: name,
  })
  assert.deepEqual(requests, ['status'])
  assert.equal((await read()).page.program.code, code)
  const run = await ask(50, 'run', '执行默认工作区保存的程序，只把 report.txt 归档到工作区。', {
    id, version: '3', capture: 'report.txt',
  })
  assert.match(run.receipt, /已保存 V4/)
  assert.deepEqual(requests, ['status', 'preview', 'run'])
  const outputs = (await read()).page.files
  assert.equal(outputs.find(f => f.name === 'report.txt').text, 'done')
  assert.ok(!outputs.some(f => f.name === 'extra.txt'))
  await ask(50, 'restore', '把默认工作区的内容恢复到第一个历史版本。', { id, version: '4', at: '1' })
  assert.deepEqual((await read()).page.files.map(f => f.name), [name])
  await ask(50, 'remove', '仅从默认工作区移除这份订单表，历史记录先保留。', { id, version: '5', name })
  assert.equal((await read()).page.files.length, 0)
  assert.ok((await read()).versions.length > 1)
  const erased = await ask(50, 'erase', '永久清空默认工作区，连同全部历史版本一起清除。', { id, version: '6' })
  assert.equal(erased.review, true)
  assert.equal((await read()).versions.length, 1)
})

test('M58 桌面交付写入与读取真实临时目录，定位只核对系统请求', async t => {
  const { c, ask } = projectDialog(t)
  const { launches } = await services(t, c.id)
  const body = '本周五完成排期。'
  const name = '排期.txt'
  const file = await ask(58, 'convert', '请将“本周五完成排期。”转成名为排期的纯文本文件，写入公司桌面交付目录。', {
    body, name: '排期', mode: 'write', format: 'txt',
  })
  assert.match(file.receipt, /已写入.*排期.txt/)
  assert.doesNotMatch(JSON.stringify(file.observation), /nonce|完成排期/)
  assert.equal(launches.length, 0)
  const list = await ask(58, 'list', '只给我看看本公司桌面交付目录中的文件清单和大小。')
  assert.match(list.receipt, /排期.txt.*字节/)
  const locate = await ask(58, 'launch', '在访达里定位刚写入桌面交付目录的排期文本文件。', { name, mode: 'reveal' })
  assert.match(locate.receipt, /定位/)
  assert.deepEqual(launches.map(r => r.mode), ['reveal'])
  await ask(58, 'read', '将桌面交付目录里的排期文本文件读回，另存为办公文档。', { name })
  assert.equal(c.m18.files[0].versions[0].content.text, body)
})
