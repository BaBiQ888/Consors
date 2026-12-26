import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'

const [
  { commitCompany },
  { applyOfficeCommand, commitOfficeCommand },
  { routeChange, handoff, selectModule },
  { changeProject },
  { makeCompany, addTask },
] = await Promise.all([
  load('frontend/app/application/transactions.ts'),
  load('frontend/app/application/formCommands.ts'),
  load('frontend/app/workbench/navigation.ts'),
  load('frontend/app/workbench/portfolio.ts'),
  load('shared/domain/office/model.ts'),
])

const state = () => {
  const company = makeCompany('书店', true)
  return { active: company.id, companies: [company, makeCompany('工作室', false)] }
}

test('界面提交 · 公司切换后旧回调不执行，持久化冲突时不发布草稿', () => {
  const data = state(),
    original = structuredClone(data)
  const unexpected = () => assert.fail('旧请求不可到达执行阶段')
  assert.equal(commitCompany(data, data.companies[1].id, unexpected, unexpected), undefined)
  assert.equal(
    commitCompany(
      data,
      data.active,
      (draft) => {
        draft.name = '新名'
      },
      (next) => {
        assert.equal(next.companies[0].name, '新名')
        return false
      },
    ),
    undefined,
  )
  assert.deepEqual(data, original)
  assert.throws(
    () =>
      commitCompany(
        data,
        data.active,
        (draft) => {
          draft.depts.length = 0
          throw Error('校验失败')
        },
        unexpected,
      ),
    /校验失败/,
  )
  assert.deepEqual(data, original)
})

test('表单 · 成功提交后才执行导航和提示，失败不变更原始部门', () => {
  const data = state()
  const events = []
  const edit = (team) =>
    applyOfficeCommand(team, {
      modal: 'department',
      val: (name) => (name === 'name' ? '新部门' : ''),
    })
  const persist = (ok) => (change) =>
    !!commitCompany(data, data.active, change, (next) => {
      assert.ok(next.companies[0].depts.includes('新部门'))
      events.push('persist')
      return ok
    })
  const publish = (result) => events.push(result.kind)
  assert.equal(commitOfficeCommand(persist(false), edit, publish), false)
  assert.deepEqual(events, ['persist'])
  assert.equal(commitOfficeCommand(persist(true), edit, publish), true)
  assert.deepEqual(events, ['persist', 'persist', 'team'])
  assert.ok(!data.companies[0].depts.includes('新部门'))
})

test('表单 · 过期员工、已占用的工位不允许删除或回写', () => {
  const data = state()
  const c = data.companies[0],
    person = c.staff[0]
  const original = structuredClone(c)
  assert.throws(
    () => applyOfficeCommand(c, { modal: 'remove', selected: person.seat, val: () => '' }),
    /工位/,
  )
  assert.throws(
    () => applyOfficeCommand(c, { modal: 'edit', employee: '已离岗', val: () => '' }),
    /员工已变化/,
  )
  assert.deepEqual(c, original)
})

test('界面提交 · 修改公司时保留旧版任务原样，不按时间虚构验收或回执', () => {
  const data = state(),
    c = data.companies[0]
  addTask(c, c.staff[0].id, '检查合同', 1000)
  const original = structuredClone(c)
  const result = commitCompany(
    data,
    data.active,
    (draft) => {
      draft.name = '新名称'
    },
    () => true,
    90000,
  )
  assert.deepEqual(result.tasks, original.tasks)
  assert.deepEqual(result.events, original.events)
  assert.deepEqual(c, original)
  assert.throws(() => applyOfficeCommand(c, { modal: 'cancel', task: c.tasks[0].id, val: () => '' }))
  assert.deepEqual(c, original)
})

test('工作台导航 · 员工页签复用同一宿主，带新材料或离开工作台进入确认路径', () => {
  assert.equal(routeChange(68, 68, false), 'stay')
  for (const initial of [68, 69, 70, 71]) {
    assert.equal(routeChange(initial, 72, false), 'tab')
    assert.equal(routeChange(initial, 72, true), 'leave')
    assert.equal(routeChange(initial, 67, false), 'leave')
  }
  assert.equal(routeChange(64, 65, false), 'leave')
})

test('资料转交 · 只有团队和复核流程获得评审原文，登录中转不携带引用', () => {
  const seed = {
    name: '摘要',
    text: '共 32 席',
    reference: '原始材料',
    authorId: 'writer',
    workspaceRef: { id: '1', version: 3 },
    parentRun: 'job-1',
    goal: '检查',
  }
  for (const target of [51, 52, 57]) assert.deepEqual(handoff(48, target, seed, false).seed, seed)
  for (const target of [13, 40, 41, 60, 68]) {
    const { seed: result } = handoff(48, target, seed, false)
    assert.ok(!('reference' in result))
    assert.ok(!('authorId' in result))
  }
  for (const [from, to] of [
    [39, 40],
    [39, 41],
    [58, 60],
  ]) {
    const move = handoff(from, to, seed, true)
    assert.equal(move.id, 22)
    assert.equal(move.resume.id, to)
    assert.deepEqual(move.resume.seed, {
      name: seed.name,
      text: seed.text,
      goal: seed.goal,
      parentRun: seed.parentRun,
    })
  }
  assert.throws(() => handoff(48, 51, { ...seed, text: '  ' }, false), /有内容/)
})

test('资料转交 · 组织配置往返可恢复桌面稿，离开和未登录都不能自动带回', () => {
  const seed = { name: '通知', text: '明天集合' }
  const start = { id: 60, seed, key: 2 }
  const pending = selectModule(start, 59, undefined, undefined, true)
  assert.equal(pending.selected.seed, undefined)
  assert.deepEqual(pending.resume, { id: 60, seed })
  assert.equal(
    selectModule(pending.selected, 12, undefined, pending.resume, true).resume,
    undefined,
  )
  assert.equal(
    selectModule(pending.selected, 60, undefined, pending.resume, false).selected.seed,
    undefined,
  )
  const done = selectModule(pending.selected, 60, undefined, pending.resume, true)
  assert.deepEqual(done, { selected: { id: 60, seed, key: 4 }, resume: undefined })
})

test('项目选择 · 确认后重读版本和运行状态，不能删除其他项目', () => {
  const draft = { id: 'a', rev: 4, events: [] }
  const c = { portfolio: { active: 'a', projects: [draft, { id: 'b', rev: 1, events: [] }] } }
  const expected = { id: 'a', rev: 4 }
  assert.throws(() => changeProject(c, { ...expected, rev: 3 }, 'b', false), /项目已变化/)
  draft.events.push({ type: 'start', step: 's' })
  assert.throws(() => changeProject(c, expected, 'a', true), /执行进度/)
  draft.events.push({ type: 'submit', step: 's' })
  assert.throws(() => changeProject(c, expected, 'b', true), /重新核对/)
  changeProject(c, expected, 'a', true)
  assert.equal(c.portfolio.active, 'b')
  assert.equal(c.portfolio.projects.length, 1)
})

test('表单与公司助手 · 新建部门遵守存档上限，超长名称或第 1001 个部门在提交前拒绝', () => {
  const team = makeCompany('部门上限')
  const add = (name) => applyOfficeCommand(team, { modal: 'department', val: (key) => (key === 'name' ? name : '') })
  assert.throws(() => add('x'.repeat(25)), /1 至 24 字/)
  assert.throws(() => add('   '), /1 至 24 字/)
  add('编辑部')
  assert.throws(() => add('编辑部'), /同名/)
  team.depts = Array.from({ length: 1000 }, (_, i) => '部门' + i)
  assert.throws(() => add('新部门'), /上限/)
  assert.equal(team.depts.length, 1000)
})
