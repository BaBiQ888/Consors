import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'

const market = await load('shared/domain/tools/skills.ts')
const skill = (body) =>
  market.parseSkill('---\nname: 校对\ndescription: 逐行检查\n---\n' + body)
const connector = {
  type: 'mcp',
  id: 'calendar',
  label: '计划表',
  origin: 'https://example.invalid',
  key: 'c'.repeat(64),
}
const spec = (field) => ({
  name: 'dates',
  description: '查阅日程',
  inputSchema: { type: 'object', properties: { [field]: { type: 'string' } } },
})
const mcp = (field, config = connector) => market.connectorItem(config, spec(field))

function office(item) {
  const c = {
    id: 'studio',
    events: [],
    staff: [{ id: 'lin', name: '林夏', role: '编辑' }],
  }
  market.install(c, item)
  market.setGrant(c, item.id, 'lin', true)
  return c
}

test('M83 同名技能先核对再更新，只保留上一版，回退不恢复员工权限', () => {
  const first = skill('检查姓名')
  const second = skill('检查日期')
  const third = skill('检查地点')
  const c = office(first)
  assert.ok(market.validM14(c.m14, c))
  assert.throws(() => market.install(c, second), /已安装/)
  assert.throws(() => market.inspectRevision(c, first.id, skill(first.body)), /版本/)
  const review = market.inspectRevision(c, first.id, second)
  assert.deepEqual(review.changes, ['指令正文'])
  assert.throws(() => review.confirm(c, false), /确认/)
  assert.equal(market.authorize(c, 'lin', first.id).body, first.body)
  second.body = '修改审核后的输入'
  review.confirm(c, true)
  const grant = c.m14.installed[0]
  assert.equal(grant.item.body, '检查日期')
  assert.deepEqual(grant.previous, first)
  assert.throws(() => market.authorize(c, 'lin', first.id), /授权/)
  assert.throws(() => market.authorize(c, 'lin', second.id), /授权/)
  market.setGrant(c, second.id, 'lin', true)
  market.inspectRevision(c, second.id, third).confirm(c, true)
  assert.equal(grant.previous.body, '检查日期')
  assert.ok(!JSON.stringify(c.m14).includes(first.body))
  market.setGrant(c, third.id, 'lin', true)
  const restore = market.inspectRevision(c, third.id)
  assert.equal(restore.action, '回退')
  restore.confirm(c, true)
  assert.equal(grant.item.id, second.id)
  assert.equal(grant.item.body, '检查日期')
  assert.deepEqual(grant.owners, [])
  assert.ok(!Object.hasOwn(grant, 'previous'))
  assert.throws(() => review.confirm(c, true), /变化/)
  assert.throws(() => market.inspectRevision(c, second.id), /版本/)
  assert.doesNotMatch(JSON.stringify(c.events), /检查姓名|检查日期|检查地点/)
})

test('M83 MCP 同标识参数变化和配置轮换都需重新授权，不得覆盖另一工具', () => {
  const initial = mcp('day')
  const next = mcp('month')
  assert.equal(initial.id, next.id)
  const c = office(initial)
  const plan = market.inspectRevision(c, initial.id, next)
  assert.deepEqual(plan.changes, ['参数格式'])
  plan.confirm(c, true)
  assert.throws(() => market.authorize(c, 'lin', initial.id), /授权/)
  assert.ok(market.validM14(c.m14, c))
  const rotated = mcp('month', { ...connector, key: 'd'.repeat(64) })
  assert.throws(() => market.install(c, rotated), /已安装/)
  const rotation = market.inspectRevision(c, next.id, rotated)
  assert.deepEqual(rotation.changes, ['连接配置'])
  rotation.confirm(c, true)
  assert.deepEqual(c.m14.installed[0].previous, next)
  market.inspectRevision(c, rotated.id).confirm(c, true)
  assert.deepEqual(c.m14.installed[0].item, next)
  assert.throws(() => market.inspectRevision(c, next.id, mcp('day', { ...connector, id: 'b' })))
  assert.throws(() => market.inspectRevision(c, next.id, skill('不授予 MCP 权限')))
  assert.throws(() => market.inspectRevision(c, next.id, { ...next, schema: '{' }))
  assert.throws(() => market.inspectRevision(c, next.id, { ...next, schema: '{"type":"string"}' }))
})

test('M83 核对后换公司、改授权、换清单或移除工具都拒绝旧确认', () => {
  const first = skill('核对时间')
  const c = office(first)
  const review = market.inspectRevision(c, first.id, skill('核对地点'))
  assert.throws(() => review.confirm({ ...c, id: 'another' }, true), /变化/)
  market.setGrant(c, first.id, 'lin', false)
  assert.throws(() => review.confirm(c, true), /变化/)
  market.setGrant(c, first.id, 'lin', true)
  c.m14.installed[0].item.about = '工作要求有变化'
  assert.throws(() => review.confirm(c, true), /变化/)
  market.uninstall(c, first.id)
  assert.throws(() => review.confirm(c, true), /变化/)
  assert.deepEqual(c.m14.installed, [])
})

test('M83 公司快照校验前版定义，不带入旧员工许可、嵌套前版或额外参数', async () => {
  const model = await load('shared/domain/office/model.ts')
  const c = model.makeCompany('分社', true)
  const first = skill('旧稿')
  const next = skill('新稿')
  market.install(c, first)
  market.inspectRevision(c, first.id, next).confirm(c, true)
  const owner = c.staff[0].id
  market.setGrant(c, next.id, owner, true)
  const copy = model.restore(model.backup(c), [c])
  assert.throws(() => market.authorize(copy, owner, next.id), /授权/)
  market.inspectRevision(copy, next.id).confirm(copy, true)
  assert.deepEqual(copy.m14.installed[0].owners, [])
  assert.equal(market.authorize(c, owner, next.id).body, '新稿')
  for (const previous of [
    { ...first, owners: [owner] },
    { ...first, previous: first },
    { ...first, name: '不同名字' },
    { ...first, body: 'a'.repeat(12001) },
    null,
    next,
    mcp('day'),
  ]) {
    const invalid = structuredClone(c.m14)
    invalid.installed[0].previous = previous
    assert.equal(market.validM14(invalid, c), false)
  }
})

test('M83 页面可取消核对、更新与回退同标识 MCP 目录，撤权后不保留发送预览', async (t) => {
  const initial = office(mcp('day'))
  const bundle = await build({
    stdin: {
      contents: `
        import {createRoot} from 'react-dom/client'
        import {useState} from 'react'
        import Panel from './frontend/modules/tools/views/SkillsPanel'
        function Demo() {
          const [c, update] = useState(window.initial)
          window.current = c
          const mutate = fn => {
            const live = JSON.parse(JSON.stringify(c))
            fn(live)
            update(live)
            return true
          }
          return <Panel c={c} duty={{}} mutate={mutate} canWrite={() => !window.stale}/>
        }
        const root = createRoot(document.querySelector('main'))
        window.cleanup = () => root.unmount()
        root.render(<Demo/>)
      `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const dom = new JSDOM('<meta name="consors-duty" data-token="fixture"><main></main>', {
    runScripts: 'dangerously',
  })
  const w = dom.window
  t.after(() => {
    w.cleanup?.()
    w.close()
  })
  w.initial = initial
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  const requests = []
  w.fetch = async (url, init) => {
    assert.equal(url, '/api/tools')
    const { action } = JSON.parse(init.body)
    requests.push(action)
    if (action === 'catalog') return Response.json({ connectors: [connector] })
    if (action === 'list') return Response.json({ tools: [spec('month')] })
    if (action === 'prepare')
      return Response.json({ ...connector, nonce: 'one-use' })
    assert.fail('不得执行工具')
  }
  w.eval(bundle.outputFiles[0].text)
  const find = (name) => [...w.document.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
  )
  async function click(name) {
    for (let n = 0; n < 100; n++) {
      const button = find(name)
      if (button && !button.disabled) {
        button.click()
        return pause(10)
      }
      await pause(10)
    }
    assert.fail('未找到可用操作 ' + name)
  }
  await click('检查发送内容')
  assert.ok(find('确认发送并执行'))
  await click('外部连接')
  await click('读取本机配置')
  await click('连接并读取 MCP 目录')
  await click('核对更新')
  const comparison = w.document.querySelector('[aria-label="工具版本核对"]').textContent
  assert.match(comparison, /参数格式.*day.*month/s)
  await click('取消变更')
  assert.equal(w.current.m14.installed[0].owners.length, 1)
  await click('核对更新')
  w.stale = true
  await click('确认更新并撤权')
  assert.match(w.document.querySelector('[role="alert"]').textContent, /存档/)
  assert.equal(w.current.m14.installed[0].owners.length, 1)
  w.stale = false
  await click('核对更新')
  await click('确认更新并撤权')
  assert.match(w.current.m14.installed[0].item.schema, /month/)
  assert.equal(w.current.m14.installed[0].owners.length, 0)
  assert.equal(find('检查发送内容'), undefined)
  await click('授权林夏')
  assert.ok(find('检查发送内容'))
  assert.equal(find('确认发送并执行'), undefined)
  await click('核对上一版')
  await click('确认回退并撤权')
  assert.match(w.current.m14.installed[0].item.schema, /day/)
  assert.equal(w.current.m14.installed[0].owners.length, 0)
  assert.equal(find('核对上一版'), undefined)
  assert.deepEqual(requests, ['prepare', 'catalog', 'list'])
})
