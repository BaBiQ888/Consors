import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createDesktop } from '../backend/dist/modules/tools/desktop.js'
import { load } from './load.mjs'

const base = 'frontend/modules/employees/application/business/'
const { workspaceTools } = await load(base + 'fileWorkspace.ts')
const { desktopTools } = await load(base + 'fileDesktop.ts')
const { inputFor } = await load(base + 'contracts.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')
const { blank, apply } = await load('shared/domain/platform/persistentWorkspace-store.ts')
const { prepareDesktopFile } = await load('frontend/modules/projects/application/desktopActions.ts')
const signal = new AbortController().signal

function fixture(module, storage = new Map()) {
  const c = makeCompany('文件测试', true)
  const ports = { current: () => true, storage, read: () => c, write: fn => { fn(c); return true } }
  async function stage(name, args = {}) {
    const spec = module.actions[name]
    const draft = { company: structuredClone(c), changes: [], shelf: null }
    const step = await spec.run({ c: draft.company, draft, ports, signal }, inputFor(spec, JSON.stringify(args)))
    return { ...step, draft }
  }
  const approve = async (name, args) => (await stage(name, args)).execute(signal)
  return { c, ports, stage, approve }
}

const id = 'main', name = 'orders.csv', body = 'customer,fee\nA,1\nB,2'

test('业务 M50 预览无写入，汇总与恢复绑定版本，派单复核原件，清除历史需单次核准', async () => {
  const archive = blank()
  const { stage, approve, c } = fixture(workspaceTools(async (_, cmd) => structuredClone(apply(archive, cmd))))
  const save = await stage('save', { id, version: '0', name, body })
  assert.equal((await stage('list')).observation.head, 0)
  await save.execute(signal)
  await assert.rejects(save.execute(signal), /已处理/)
  const file = { id, version: '1', name }
  assert.doesNotMatch(JSON.stringify((await stage('list')).observation), /customer/)
  const read = await stage('read', file)
  assert.doesNotMatch(JSON.stringify(read.observation), /customer/)
  assert.match(await read.execute(signal), /customer/)
  const order = await stage('assign', { ...file, goal: '统计费用', owner: c.staff[0].name })
  assert.equal(order.draft.assignment.material, body)
  await order.verify(signal)
  await approve('summarize', { ...file, column: '2' })
  assert.match(archive.books[0].pages[0].files.find(f => f.name === 'report.md').text, /合计 3/)
  await assert.rejects(order.verify(signal), /版本/)
  await approve('restore', { id, version: '2', at: '1' })
  assert.deepEqual((await stage('list')).observation.files.map(f => f.name), [name])
  await approve('remove', { id, version: '3', name })
  await approve('erase', { id, version: '4' })
  assert.equal(archive.books[0].pages.length, 1)
  await approve('create', { name: '独立工作区' })
  await approve('erase', { id: archive.books[1].id, version: '0' })
  assert.equal(archive.books.length, 1)
})

test('业务 M50 运行绑定预览和输入，拒绝旧授权，指定产物才入库', async () => {
  const archive = blank()
  let executions = 0
  const sandbox = async command => {
    assert.deepEqual(command.job.files, [{ name, text: body }])
    if (command.action === 'preview') return { token: 'test', expires: Date.now() + 60000, image: 'fixture', packages: [] }
    assert.equal(command.action, 'run')
    assert.equal(command.confirmed, true)
    assert.equal(command.token, 'test')
    executions++
    return { ok: true, duration: 1, stdout: 'done', stderr: '',
      files: [{ name: 'report.txt', text: 'ok' }, { name: 'extra.txt', text: 'unrequested' }] }
  }
  const { stage, approve } = fixture(workspaceTools(async (_, cmd) => structuredClone(apply(archive, cmd)), sandbox))
  await approve('save', { id, version: '0', name, body })
  await approve('program', { id, version: '1', language: 'python', code: 'print(1)', inputs: name })
  const args = { id, version: '2', capture: 'report.txt' }
  const stale = await stage('run', args)
  assert.equal(executions, 0)
  assert.match(await approve('run', args), /已保存 V3/)
  await assert.rejects(stale.execute(signal), /版本/)
  assert.equal(executions, 1)
  assert.deepEqual((await stage('list')).observation.files.map(f => f.name).sort(), [name, 'report.txt'])
})

test('业务 M58 隔离目录实际写入，拒绝重复、跨公司和复用授权，读取返回办公副本', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'consors-business-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const launches = []
  const service = createDesktop({ directory, prepare: prepareDesktopFile, openApp: async request => launches.push(request) })
  const send = (company, command, signal) => service({ client: 'e'.repeat(48), company, command }, signal)
  const module = desktopTools(send)
  const { stage, approve, c, ports } = fixture(module)
  const req = { name: '报告', body: '办公室资料', format: 'txt', mode: 'write' }
  const plan = await stage('convert', req)
  assert.equal(plan.effect,undefined)
  assert.doesNotMatch(JSON.stringify(plan.observation), /nonce|办公室资料/)
  assert.equal((await send(c.id, { action: 'list', approved: true })).files.length, 0)
  assert.match(await plan.execute(signal), /报告.txt/)
  await assert.rejects(stage('convert', req), /同名/)
  const target = { name: '报告.txt', mode: 'reveal' }
  await assert.rejects(fixture(module, ports.storage).stage('launch', target), /公司/)
  assert.equal(launches.length, 0)
  const launch = await stage('launch', target)
  assert.equal(launch.effect,undefined)
  assert.equal(launches.length, 0)
  await launch.execute(signal)
  assert.equal(launches[0].mode, 'reveal')
  await assert.rejects(stage('launch', target), /核对/)
  assert.match(await approve('list'), /报告.txt/)
  await approve('read', { name: target.name })
  assert.equal(c.m18.files[0].versions[0].content.text, req.body)
  ports.attachment = new File([body], name)
  const plan2 = await stage('convert', { name: '订单', format: 'xlsx', mode: 'download' })
  assert.match(plan2.preview.join(' '), /customer\tfee/)
})
