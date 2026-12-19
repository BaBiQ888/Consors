import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
const m = await load('shared/domain/office/model.ts'),
  p = await load('shared/domain/collaboration/project.ts'),
  q = await load('frontend/modules/collaboration/application/team.ts')
const r = await load('shared/domain/projects/review.ts'),
  { RevisionQueue } = await load('frontend/modules/projects/application/revisions.ts'),
  { compareLines } = await load('shared/domain/projects/diff.ts')
const now = () => Date.now()
const note = {
  note: '先抛出读者找引语的困难。',
  action: 'question',
  line: 3,
  replacement: '',
  title: '',
}
function context() {
  let s = m.firstSave()
  return {
    read: () => s,
    save: (v) => (s = v),
    notify: () => {},
    company: () => s.companies[0],
    current: () => s.companies[0].projects[0],
  }
}
async function project(store, overrides = {}) {
  const c = store.company()
  const plan = {
    title: p.sampleTitle,
    goal: p.sampleGoal,
    due: '明早',
    limit: 1,
    ids: Object.fromEntries(p.roles.map((k, i) => [k, c.staff[i].id])),
    source: { id: m.uid(), text: p.sampleMaterial, name: '首发资料.md' },
    authorized: true,
    ...overrides,
  }
  const v = (await q.prepare(c, plan, new AbortController().signal))(c)
  new q.TeamQueue().launch(store, v.id, { route: 'feature', reason: '先讲做法。', evidence: '' })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(store.current().stage, 'review')
}
function revise(s, base = 1, feedback = note) {
  return new RevisionQueue().start(s, s.company().id, s.current().id, base, feedback)
}
test('A08 local Pi revision retains the original, attaches the comment to its line and reuses the cover', async () => {
  const s = context()
  await project(s)
  const original = structuredClone(s.current().tasks)
  const work = revise(s)
  assert.equal(p.occupation(s.company(), original.editor.owner), '修改中')
  assert.throws(() => m.addTask(s.company(), original.editor.owner, '其他任务', now()))
  assert.throws(() => p.acceptProject(s.company(), s.current(), now(), 1))
  assert.throws(() => revise(s))
  await work
  const current = s.current(),
    [a, b] = current.review.versions
  assert.deepEqual(current.tasks, original)
  assert.equal(a.body, original.editor.output)
  assert.equal(b.parent, 1)
  assert.equal(b.cover, 1)
  assert.equal(b.feedback.line, 3)
  assert.equal(b.note, note.note)
  assert.match(b.body, /核对一句引语/)
  assert.deepEqual(b.usage, { input: 0, output: 0 })
  assert.equal(p.reserved(s.company(), original.editor.owner), undefined)
  assert.equal(m.restore(m.backup(s.company()), []).projects[0].review.versions.length, 2)
})
test('A08 independent branches, title changes, specific approvals and a restored new draft never overwrite a version', async () => {
  const s = context()
  await project(s)
  const c = s.company(),
    v = s.current(),
    base = r.version(v, 1).body
  const b = r.edit(c, v, 1, base.replace(/^# .+/, '# 第一版新标题'), '改标题', now())
  const d = r.edit(c, v, 1, base + '补充说明', '加一句', now())
  assert.equal(d.parent, 1)
  assert.equal(b.cover, 2)
  assert.equal(d.cover, 1)
  assert.equal(v.review.versions.length, 3)
  p.acceptProject(c, v, now(), 2)
  assert.equal(r.currentVersion(v).number, 2)
  assert.equal(r.currentVersion(v).body, b.body)
  assert.throws(() => r.edit(c, v, 2, b.body + '绕过验收', '', now()))
  assert.throws(() => p.acceptProject(c, v, now(), 3))
  const copy = r.restoreVersion(c, v, 1, now())
  assert.equal(copy.number, 4)
  assert.equal(copy.parent, 1)
  assert.equal(copy.body, base)
  assert.equal(v.stage, 'review')
  assert.deepEqual(
    v.review.approvals.map((a) => a.version),
    [2],
  )
  assert.throws(() => r.remember(c, v, 4, 'summary', now()))
  p.acceptProject(c, v, now(), 4)
  const imported = m.restore(m.backup(c), [c])
  assert.deepEqual(imported.projects[0].review, v.review)
  assert.equal(r.currentVersion(imported.projects[0]).body, base)
})
test('A08 selective line replacement is literal, bad or unchanged work is rejected, interrupted work stays recoverable', async () => {
  const s = context()
  await project(s)
  await revise(s, 1, {
    ...note,
    action: 'replace',
    title: '我的 $& 标题',
    replacement: '保留 $& 新句。',
  })
  assert.equal(r.currentVersion(s.current()).body.split('\n')[2], '保留 $& 新句。')
  assert.equal(r.headline(r.currentVersion(s.current()).body), '我的 $& 标题')
  assert.throws(() => revise(s, 1, { ...note, note: ' ' }))
  assert.throws(() => revise(s, 1, { ...note, action: 'replace', line: 10001, replacement: '非法' }))
  assert.throws(() => revise(s, 1, { ...note, action: 'model' }), /确认/)
  const job = revise(s, 1, { ...note, action: 'replace', line: 1, replacement: '没有 Markdown 标题' })
  const copy = m.restore(m.backup(s.company()), [])
  assert.match(copy.projects[0].review.pending.error, /中断/)
  await job
  assert.match(s.current().review.pending.error, /标题/)
  assert.equal(s.current().review.versions.length, 2)
  new RevisionQueue().stop(s.company(), s.current(), s.current().review.pending.id)
  assert.ok(!s.current().review.pending)
})
test('A09 applies only a confirmed department style, with traceability, project opt-out, revocation and no copied comments', async () => {
  const s = context()
  await project(s)
  await revise(s)
  let v = s.current()
  assert.equal(s.company().preferences, undefined)
  p.acceptProject(s.company(), v, now(), 2)
  assert.throws(() => r.remember(s.company(), v, 1, 'summary', now()))
  const pref = r.remember(s.company(), v, 2, 'question', now())
  assert.equal(r.activePreference(s.company(), '总经办'), undefined)
  assert.equal(r.activePreference(m.makeCompany('另一家', true), '内容部'), undefined)
  await project(s, {
    title: '部门第二单',
    source: { id: m.uid(), name: '新产品.md', text: '这份产品支持多人协作。\n可以按日期查看进度。' },
  })
  const applied = s.current()
  assert.equal(applied.preference, pref.id)
  assert.equal(r.usedPreference(s.company(), applied).origin, v.id)
  assert.match(r.currentVersion(applied).body, /第一次了解「部门第二单」/)
  assert.doesNotMatch(JSON.stringify(applied), /读者找引语|在 Consors 的办公室里/)
  await project(s, { skipPreference: true })
  assert.equal(s.current().preference, undefined)
  r.revoke(s.company(), pref.id, now())
  await project(s)
  assert.equal(s.current().preference, undefined)
  assert.doesNotMatch(r.currentVersion(s.current()).body, /想核对一句引语/)
  const copy = m.restore(m.backup(s.company()), [])
  assert.equal(r.activePreference(copy, '内容部'), undefined)
  assert.equal(r.usedPreference(copy, copy.projects[2]).id, pref.id)
})
test('M3 saves migrate without changing the original article and forged version or preference links are refused', async () => {
  const s = context()
  await project(s)
  const c = s.company(),
    v = s.current()
  p.acceptProject(c, v, now())
  const old = structuredClone(c)
  delete old.projects[0].review
  const upgraded = m.restore(m.backup(old), [])
  assert.equal(r.currentVersion(upgraded.projects[0]).body, v.tasks.editor.output)
  assert.equal(upgraded.projects[0].review.approvals[0].version, 1)
  r.remember(c, v, 1, 'summary', now())
  r.restoreVersion(c, v, 1, now())
  for (const forge of [
    (x) => (x.projects[0].review.versions[1].parent = 2),
    (x) => (x.projects[0].review.versions[1].body = '伪造恢复'),
    (x) => (x.projects[0].review.approvals[0].version = 33),
    (x) => (x.projects[0].review.versions[1].cover = 2),
    (x) => (x.projects[0].preference = x.preferences[0].id),
    (x) => (x.preferences[0].dept = '设计部'),
    (x) => (x.preferences[0].origin = 'unrelated'),
    (x) => (x.preferences[0].version = 2),
  ]) {
    const data = structuredClone(c)
    forge(data)
    assert.throws(() => m.restore(m.backup(data), []), /存档/)
  }
})
test('line comparison reconstructs both versions for repeated and large inputs', () => {
  for (const [a, b] of [
    ['aa\nb\nb', 'b\naa\nb'],
    ['# 文章\n旧行\n\n尾', '新\n# 文章\n新行\n\n尾'],
    ['x', 'x'],
    ['a\n'.repeat(4000), 'b\n'.repeat(4000)],
  ]) {
    const rows = compareLines(a, b)
    assert.equal(
      rows
        .filter((x) => x.kind !== 'add')
        .map((x) => x.value)
        .join('\n'),
      a,
    )
    assert.equal(
      rows
        .filter((x) => x.kind !== 'remove')
        .map((x) => x.value)
        .join('\n'),
      b,
    )
  }
})
