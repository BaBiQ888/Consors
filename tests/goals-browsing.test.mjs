import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'
import { browserServices, publicPages } from './goals-resources-http.mjs'
import { conversation } from './goals-fixture.mjs'

const { makeCompany } = await load('shared/domain/office/model.ts')
const domain = 'https://catalog.example.org'
const url = domain + '/catalog'

// Network replies are synthetic. The DOM parser, navigation rules, session
// transitions, tool previews and writes into the company are the application’s.
function browser(t, reply) {
  const c = makeCompany('合成浏览工作室', true)
  const lifetime = new AbortController()
  const ask = conversation({
    read: () => c, current: () => true, write(edit) { edit(c); return true },
    session: {}, lifetime: lifetime.signal,
  })
  const dom = new JSDOM('<meta name="consors-duty" data-token="synthetic">')
  const original = globalThis.document
  globalThis.document = dom.window.document
  t.after(() => {
    lifetime.abort()
    dom.window.close()
    if (original) globalThis.document = original
    else delete globalThis.document
  })
  const seen = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const cmd = JSON.parse(options.body)
    seen.push(cmd)
    return Response.json(await reply(cmd,options.signal))
  })
  return { c, ask, seen }
}

test('M45 静态页面由目标发现查询、跟随同源链接、提取表格到本地', async t => {
  const { c, ask, seen } = browser(t, publicPages(domain, () => ({
    type:'text/html', body:'<title>展厅目录</title><a href="/hall">查看展厅</a>' +
      '<form action="/find"><input name="q"></form>' +
      '<form action="/ignore"><input type="hidden"><input name="q"></form>' +
      '<table><tr><th>余位</th></tr><tr><td>16</td></tr><tr><td>28</td></tr></table>',
  })))
  assert.deepEqual((await ask(45, 'sites', '浏览器助手获准访问哪些公开静态站点？')).observation, [domain])
  const opened = await ask(45, 'open', '请用静态浏览器访问公开页面 https://catalog.example.org/catalog', { url })
  assert.match(opened.receipt, /展厅目录/)
  const [page] = (await ask(45, 'history', '查看静态浏览器在本次对话留下的网页快照及表格数量。')).observation
  assert.equal(page.tables[0].rows, 2)
  const id = page.id
  const links = (await ask(45, 'links', '帮我找出展厅目录网页快照里的同站链接。', { id })).observation.items
  assert.equal(links[0].label, '查看展厅')
  const forms = (await ask(45, 'forms', '页面上有哪些可以安全提交的公开查询表单？', { id })).observation
  assert.equal(forms.length, 1)
  const advice = await ask(45, 'next', '推荐一下从目录的哪张表能提取所有余位数据，先别保存。', { id, goal:'余位数据' })
  assert.deepEqual(advice.observation, { action:'extract', table:1, rows:'1,2' })
  await ask(45, 'follow', '请从目录快照跟随“查看展厅”的同源链接。', { id, rank:String(links[0].rank) })
  assert.equal(seen.at(-1).url, domain + '/hall')
  await ask(45, 'submit', '在目录的公开查询表单里填入 room 并提交。', { id, rank:String(forms[0].rank), values:'["room"]' })
  assert.equal(seen.at(-1).url, domain + '/find?q=room')
  await ask(45, 'extract', '将目录快照首张表的第二行提取到办公文档《展厅余位》。', {
    id, table:String(advice.observation.table), rows:'2', title:'展厅余位',
  })
  assert.match(c.m18.files[0].versions[0].content.text, /第 2 行.*28/)
})

test('M49 匿名页面与本人专用窗口分开授权，下载后以公司文件复核结果', async t => {
  const { reply, download, closed, tokens } = browserServices(domain)
  const { c, ask, seen } = browser(t, reply)
  const service = await ask(49, 'status', '动态浏览器的匿名引擎是否可用，有哪些开放的站点？')
  assert.deepEqual(service.observation.sites,[domain])
  assert.equal(service.observation.ready,true)
  await ask(49, 'open', '使用动态浏览器匿名打开 https://catalog.example.org/catalog', { url })
  const controls = await ask(49, 'controls', '匿名动态页面现在有哪些控件可以用？')
  assert.deepEqual(controls.observation,[{rank:1,label:'搜索',kind:'search'}])
  const step = await ask(49, 'step', '用动态页面上的搜索框查询展厅。', {mode:'search', rank:String(controls.observation[0].rank), query:'展厅'})
  assert.match(tokens.open, /^[a-f0-9]{48}$/)
  assert.equal(seen.at(-1).session,tokens.open)
  assert.notEqual(tokens.open,tokens.search)
  assert.equal(seen.at(-1).query,'展厅')
  assert.match(step.receipt, /展厅保留名额为 28/)
  assert.doesNotMatch(JSON.stringify(step.observation), /保留名额|[a-f0-9]{48}/)
  await ask(49, 'export', '把匿名动态浏览器摘录导出为办公文档《展厅查询》。', { title:'展厅查询' })
  assert.equal(c.m18.files[0].versions[0].content.text,'展厅保留名额为 28')
  assert.deepEqual((await ask(49, 'sites', '本人可在哪些可信站点开专用登录窗口？')).observation,[domain])
  await ask(49, 'window', '为 https://catalog.example.org 开启本人专用窗口，登录由我完成。',{origin:domain})
  assert.equal(seen.at(-1).origin,domain)
  assert.match(tokens.personal, /^[a-f0-9]{48}$/)
  await download('时段,名额\n上午,28')
  const received = await ask(49, 'receive', '先接收我在专用窗口下载的最新 CSV，只给我看。')
  assert.equal(seen.at(-1).ticket,tokens.personal)
  assert.match(received.receipt,/上午,28/)
  assert.doesNotMatch(JSON.stringify(received.observation),/上午|[a-f0-9]{48}/)
  await ask(49, 'save', '将专用窗口刚接收的 CSV 存成办公文档《展厅时段》。',{title:'展厅时段'})
  assert.equal(c.m18.files[0].versions[0].content.text,'时段,名额\n上午,28')
  await ask(49, 'close', '关闭动态浏览器的本人专用窗口并清除预览。', {kind:'personal'})
  assert.equal(seen.at(-1).ticket,tokens.personal)
  await ask(49, 'close', '关闭动态浏览器匿名会话。', {kind:'anonymous'})
  assert.equal(seen.at(-1).session,tokens.search)
  assert.deepEqual(closed,['personal','anonymous'])
})
