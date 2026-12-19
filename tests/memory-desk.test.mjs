import assert from 'node:assert/strict'
import { test } from 'node:test'
import { html, run, wait } from './browser-fixture.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const summary = '先核对确认函，遇到日期不一致时请委托人核实。'
const title = '日期核对'
const saved = { id: 'a'.repeat(32), title, text: summary, updated: 1 }
const list = ({ owner, session }, entries = [], version = 0) => ({
  owner, session, entries, revision: String(version).repeat(32),
})

async function until(check) {
  for (let n = 0; n < 250; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('等待长期记忆界面超时')
}

// Leave admission and storage real in the first case. The other cases control
// the journal and response ordering without sending anything off the machine.
async function desk(t, respond) {
  const settings = config({}, true)
  const transport = () => assert.fail('记忆管理不得调用外部服务')
  const duty = openDuty({ settings, path: ':memory:', transport })
  const harness = openHarness({ path: ':memory:', settings, duty, transport, env: {} })
  t.after(() => {
    harness.close()
    duty.close()
  })
  const board = { employees: [], tasks: [], sessions: [] }
  const calls = []
  const ui = await run(t, undefined, {
    client: '8'.repeat(48),
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const d = JSON.parse(options.body)
      if (url === '/api/duty') return Response.json(duty.request(d))
      assert.equal(url, '/api/harness')
      if (d.op === 'read' && respond) return Response.json(board)
      if (['memory', 'saveMemory', 'forgetMemory'].includes(d.op)) {
        calls.push(d)
        if (respond) return Response.json(await respond(d, options.signal))
      }
      return Response.json(await harness.request(d))
    },
  })
  if (respond) {
    for (const [i, { id: owner }] of ui.company().staff.slice(0, 2).entries()) {
      const session = 'session' + i
      const id = 'job' + i
      board.sessions.push({ id: session, owner, turns: 1, created: 1, updated: 1 })
      board.tasks.push({
        id, root: id, owner, session, team: [owner], engine: 'model', goal: '核对日期',
        phase: 'done', result: '受限的交稿原文', attempts: 2, limit: 6, created: 1, updated: 1,
        usage: { input: 0, output: 0, unknown: 0 },
        history: [
          { type: 'error', call: 'failed', name: 'propose_experience', text: '未通过', at: 1,
            args: { text: '错误的提议' } },
          { type: 'tool', call: 'ok', name: 'propose_experience', at: 2,
            text: '已提出工作方法，等待用户确认，尚未生效。', args: { text: summary } },
        ],
      })
    }
  }
  const field = (name) => ui.d.querySelector('.hr-panel [aria-label="' + name + '"]')
  const panel = () => field('员工长期记忆')?.textContent || ''
  const press = (name) => ui.click(name, '.hr-panel button')
  const set = async (name, value) => {
    const el = field(name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    await wait()
  }
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主派工', '.hr-intro button')
  if (!respond) {
    await until(() => field('授权本工作单') && !field('授权本工作单').disabled)
    field('授权本工作单').click()
    await wait()
    await press('授权并派工')
    await until(() => ui.d.querySelector('.hr-result'))
  }
  await press('进入员工会话')
  await until(() => field('员工长期记忆'))
  assert.deepEqual(calls, [])
  return { ui, field, panel, press, set, calls }
}

test('M79 本人交付可手动提炼，变更需独立确认，更正保留来源，遗忘后不再展示', async (t) => {
  const { ui, field, panel, press, set, calls } = await desk(t)
  await press('查看长期记忆')
  await until(() => panel().includes('暂无已确认'))
  await press('新增记忆')
  const source = field('记忆来源').options[1].value
  await set('记忆来源', source)
  assert.equal(field('记忆摘要').value, '')
  assert.ok(ui.btn('核对记忆').disabled)
  await set('记忆标题', title)
  await set('记忆摘要', '请先核对。')
  await press('核对记忆')
  assert.match(panel(), /停止.*工作单.*无法撤回/)
  await set('记忆摘要', summary)
  assert.doesNotMatch(panel(), /确认保存记忆/)
  assert.equal(calls.length, 1)
  await press('核对记忆')
  await press('确认保存记忆')
  await until(() => panel().includes('已保存长期记忆'))
  const [read, save] = calls
  assert.equal(save.op, 'saveMemory')
  assert.equal(save.revision, '0'.repeat(32))
  assert.equal(save.owner, read.owner)
  assert.equal(save.session, read.session)
  assert.equal(save.source, source)
  assert.equal(save.text, summary)
  assert.equal(save.approved, true)
  assert.ok(!JSON.stringify(ui.company()).includes(summary))
  await press('更正记忆')
  assert.ok(ui.btn('核对记忆').disabled)
  assert.ok(!field('记忆来源'))
  await set('记忆摘要', '核对最新确认函。')
  await press('核对记忆')
  await press('确认更正记忆')
  await until(() => panel().includes('已更正长期记忆'))
  assert.ok(panel().includes(source))
  assert.ok(!panel().includes(summary))
  const update = calls[2]
  assert.notEqual(update.revision, save.revision)
  assert.equal(update.source, undefined)
  assert.match(update.id, /^[0-9a-f]{32}$/)
  await press('遗忘记忆')
  await press('取消遗忘记忆')
  assert.equal(calls.length, 3)
  await press('遗忘记忆')
  await press('确认遗忘记忆')
  await until(() => panel().includes('这条长期记忆已遗忘'))
  const deletion = calls[3]
  assert.equal(deletion.op, 'forgetMemory')
  assert.equal(deletion.id, update.id)
  assert.notEqual(deletion.revision, update.revision)
  assert.equal(deletion.approved, true)
  assert.equal(deletion.text, undefined)
  await press('刷新长期记忆')
  await until(() => panel().includes('暂无已确认'))
  assert.doesNotMatch(panel(), /核对最新确认函/)
})

test('M79 仅能选择本人交付和成功提议，写入前检查同名、上限与凭据范围', async (t) => {
  let full = false
  const { ui, field, panel, press, set, calls } = await desk(t, (d) => {
    if (full) return list(d, Array.from({ length: 8 }, (_, i) => ({
      ...saved, id: String(i).repeat(32), title: title + i,
    })), 3)
    if (d.op === 'saveMemory')
      return list(d, [saved, { ...saved, title: d.title, id: 'b'.repeat(32), source: d.source }], 2)
    return list(d, [saved], 1)
  })
  await press('查看长期记忆')
  await until(() => panel().includes('新增记忆'))
  await press('新增记忆')
  const sources = field('记忆来源').options
  assert.equal(sources.length, 2)
  const source = sources[1].value
  assert.equal(source, 'job' + calls[0].session.at(-1))
  await set('记忆来源', source)
  assert.equal(field('记忆摘要').value, '')
  assert.doesNotMatch(panel(), /错误的提议/)
  await press('填入员工提议')
  assert.equal(field('记忆摘要').value, summary)
  await set('记忆标题', title)
  assert.match(panel(), /同名记忆/)
  assert.ok(ui.btn('核对记忆').disabled)
  await set('记忆标题', '核对新稿')
  await press('核对记忆')
  assert.equal(calls.length, 1)
  await press('确认保存记忆')
  await until(() => panel().includes('已保存长期记忆'))
  assert.deepEqual(calls[1], {
    ...calls[0], op: 'saveMemory', revision: '1'.repeat(32), approved: true,
    title: '核对新稿', text: summary, source,
  })
  full = true
  await press('刷新长期记忆')
  await until(() => panel().includes('已存满'))
  assert.doesNotMatch(panel(), /新增记忆/)
})

test('M79 切换员工取消读取，错会话和迟到回执不展示', async (t) => {
  let signal, late
  const { ui, panel, press, calls } = await desk(t, (d, ctrl) => {
    if (late) return { ...list(d, [saved]), session: 'other' }
    signal = ctrl
    return new Promise((resolve) => {
      late = () => resolve(list(d, [saved]))
    })
  })
  await press('查看长期记忆')
  ui.all('.hr-people button')[1].click()
  await wait()
  assert.equal(signal.aborted, true)
  await press('查看长期记忆')
  await until(() => panel().includes('不匹配'))
  assert.notEqual(calls[0].owner, calls[1].owner)
  late()
  await wait()
  assert.ok(!panel().includes(summary))
  assert.doesNotMatch(panel(), /新增记忆/)
})

test('M79 目录换版使确认失效，遗忘回执异常隐藏原文并要求人工刷新', async (t) => {
  let version = 1
  const { ui, field, panel, press, set, calls } = await desk(t, (d) => {
    if (d.op === 'forgetMemory') return list(d, [saved], 3)
    return list(d, [{ ...saved, text: version === 1 ? summary : '另一窗口已更正。' }], version)
  })
  await press('查看长期记忆')
  await until(() => panel().includes('更正记忆'))
  await press('更正记忆')
  await set('记忆标题', '修改中的标题')
  await press('核对记忆')
  version = 2
  await press('刷新长期记忆')
  await until(() => panel().includes('目录已变化'))
  assert.equal(field('记忆标题').value, '修改中的标题')
  assert.equal(field('记忆摘要').value, '')
  assert.ok(ui.btn('核对记忆').disabled)
  assert.doesNotMatch(panel(), /确认更正记忆/)
  await press('取消记忆草稿')
  await press('遗忘记忆')
  await press('确认遗忘记忆')
  await until(() => panel().includes('无法核对本次记忆变更'))
  assert.equal(calls.length, 3)
  assert.ok(!panel().includes(summary))
  assert.doesNotMatch(panel(), /另一窗口已更正|确认遗忘|已遗忘|新增记忆/)
  assert.match(panel(), /刷新长期记忆/)
})
