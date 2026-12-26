import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DesktopActivity } from '../backend/dist/bootstrap/desktop-activity.js'

function feed(items) {
  let revision = 0, conflict = false, reads = 0
  const focus = { company: 'bookstore', receipts: new Set() }
  const service = new DesktopActivity('1'.repeat(48), {
    request({ op, client, company, attention, limit, cursor, ifRevision }) {
      reads++
      assert.equal(op, 'workStatus')
      assert.equal(limit, 20)
      assert.equal(client, '1'.repeat(48))
      if (conflict && cursor) throw Error('expired')
      const latest = company + revision
      const head = { version: 1, revision: latest }
      if (ifRevision === latest) return { ...head, unchanged: true }
      const rows = attention ? items.filter(i => i.source === 'harness' && i.attention) : items
      const start = Number(cursor ?? 0)
      const more = start + limit < rows.length
      return { ...head, items: rows.slice(start, start + limit), more, nextCursor: more ? String(start + limit) : null }
    },
  })
  return {
    focus, reads: () => reads, change: () => { revision++ }, conflict: v => { conflict = v },
    poll: () => service.read(focus, { op: 'poll' }),
    resolve: (token, company = focus.company) => service.read(focus, { op: 'resolve', token, company }),
  }
}

test('M113 第三页出现变化才提醒，同一根单合并，错游标不交付半页，失效提醒不打开旧稿', async () => {
  const rows = Array.from({ length: 43 }, (_, n) => ({
    root: 'job' + n, state: 'done', source: 'harness', attention: true, updated: 99 - n,
    title: '不可见标题', secret: '不可见正文',
  }))
  const f = feed(rows)
  const baseline = { count: 43, running: 0, notice: null }
  assert.deepEqual(await f.poll(), baseline)
  const previous = f.reads()
  assert.deepEqual(await Promise.all([f.poll(), f.poll()]), [baseline, baseline])
  assert.equal(f.reads() - previous, 2)
  rows[42].updated++
  f.change()
  f.conflict(true)
  await assert.rejects(f.poll(), /expired/)
  f.conflict(false)
  const next = await f.poll()
  assert.equal(next.count, 43)
  assert.match(next.notice, /^[a-f0-9-]{36}$/)
  assert.deepEqual(await f.resolve(next.notice), { root: 'job42', state: 'done', source: 'harness', target: undefined })
  assert.deepEqual(await f.resolve(next.notice, 'another'), { source: 'expired' })
  rows.push({ ...rows[42] })
  f.change()
  assert.deepEqual(await f.poll(), next)
  rows.splice(42)
  f.change()
  assert.deepEqual(await f.resolve(next.notice), { source: 'expired' })
  assert.deepEqual(await f.poll(), { ...baseline, count: 42 })
})

test('M113 公司、来源和版本隔离，回执变化不重复派工，切换范围不补发', async () => {
  const rows = [{ root: 'same', source: 'duty', target: 'now', state: 'running', updated: 1 }]
  const f = feed(rows)
  assert.equal((await f.poll()).running, 1)
  rows[0].state = 'budget'
  f.change()
  const first = await f.poll()
  assert.equal((await f.resolve(first.notice)).target, 'now')
  rows.push({ source: 'harness', root: 'same', state: 'approval', attention: true, updated: 3 })
  f.change()
  const both = await f.poll()
  assert.equal(both.count, 2)
  assert.equal((await f.resolve(both.notice)).source, 'harness')
  rows[0].state = 'failed'
  f.focus.receipts.add('same')
  f.change()
  const failed = await f.poll()
  assert.equal((await f.resolve(failed.notice)).state, 'failed')
  assert.deepEqual(await f.resolve(first.notice), { source: 'expired' })
  f.focus.company = 'another'
  assert.deepEqual(await f.poll(), { count: 2, running: 0, notice: null })
  assert.deepEqual(await f.resolve(both.notice), { source: 'expired' })
  assert.deepEqual(await f.resolve('invalid'), { source: 'expired' })
})

test('M114 切换公司时旧轮询仍在读取，新公司的第一次交稿不能被当成旧待办', async () => {
  let delivered = false
  const company = name => ({ company: name, receipts: new Set() })
  const old = company('first'), current = company('second')
  const service = new DesktopActivity('a'.repeat(48), {
    request({ company, ifRevision }) {
      const revision = company + Number(delivered)
      if (ifRevision === revision) return { version: 1, revision, unchanged: true }
      const items = company === 'second' && delivered
        ? [{ source: 'harness', root: 'draft', state: 'done', updated: 1 }] : []
      return { version: 1, revision, items, more: false, nextCursor: null }
    },
  })
  await service.baseline(old)
  const polling = service.read(old, { op: 'poll' })
  await Promise.all([polling, service.baseline(current)])
  delivered = true
  const first = await service.read(current, { op: 'poll' })
  assert.equal(first.count, 1)
  assert.match(first.notice, /^[a-f0-9-]{36}$/)
  assert.deepEqual(await service.read(current, { op: 'resolve', company: old.company, token: first.notice }),
    { source: 'expired' })
  assert.equal((await service.read(current, { op: 'resolve', company: current.company, token: first.notice })).root, 'draft')
})
