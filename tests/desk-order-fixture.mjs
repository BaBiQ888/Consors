import { call } from './work-order-fixture.mjs'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { wait } from './browser-fixture.mjs'

const { orderPerson } = await load('frontend/modules/employees/hooks/harnessClient.ts')

export async function editOrder(ui, label, text) {
  const input = ui.d.querySelector('.hr-panel [aria-label="' + label + '"]')
  Object.getOwnPropertyDescriptor(ui.w.HTMLTextAreaElement.prototype, 'value').set.call(input, text)
  input.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
}

// Earlier workspaces can still contain local deliveries. Seed them through
// the real in-memory service without adding a rehearsal control to the UI.
export async function historicalOrder(harness, client, workspace, kind = 'pair') {
  const employees = workspace.staff.slice(0, kind === 'pair' ? 2 : 3).map(orderPerson)
  const scope = { client, company: workspace.id }
  const order = {
    ...scope,
    op: 'submit',
    id: 'historical',
    approved: true,
    engine: 'local',
    owner: employees[0].id,
    employees,
    goal: '核对开放日安排后交付简报',
    grants: [],
    limit: 12,
    source: '山野书店仅有 39 个名额。',
  }
  if (kind === 'parallel') {
    order.parallelReviews = true
    order.limit = 8
    order.source = [
      '周六下午两点，山野书店在二楼举办开放日。',
      '现场开放 36 个预约名额，每人可带一本旧书。',
      '小周周四提交报名名单，小林周五布置座位。',
      '摄影授权尚未确认，活动照片暂不对外发布。',
    ].join('\n')
  }
  if (kind === 'negotiation') {
    order.negotiation = true
    order.source = [
      '周六下午两点，山野书店在二楼举办开放日。',
      '初稿：预约名额为 36 人。',
      '确认：预约名额为 28 人。',
      '入场时请出示预约码。',
    ].join('\n')
  }
  await harness.request(order)
  for (let n = 0; n < 200; n++) {
    const board = await harness.request({ ...scope, op: 'read' })
    const job = board.tasks.find((task) => task.id === order.id)
    if (job?.phase === 'done') return order
    await wait()
  }
  assert.fail('历史单未交付')
}

// The transport is local to these tests. A different observation must lead to
// a different action without a fixed "demo" switch in the shipped application.
export async function reviewTransport(_url, { body }) {
  const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
  const observed = input.history.find((event) => event.name === 'read_source')
  if (!observed) return call('read_source')
  const count = observed.text.match(/确认：预约名额为 (\d+) 人/)
  return count
    ? call('finish', { text: '已核对名额为 ' + count[1] + ' 人。' })
    : call('help', { text: '请提供唯一且明确的确认行。' })
}
