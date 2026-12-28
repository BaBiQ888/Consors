import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'

const { runBusiness } = await load('frontend/modules/employees/application/business/index.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')
const domain = 'https://catalog.example.org'
const url = domain + '/catalog'
const token = 'a'.repeat(48)
const nextToken = 'b'.repeat(48)

function fixture(t,reply) {
  const c = makeCompany('合成工作室',true)
  const lifetime = new AbortController()
  const signal = new AbortController().signal
  const draft = { company:c, changes:[], shelf:null }
  const ports = { session:{}, lifetime:lifetime.signal, current:()=>true, read:()=>c }
  const send = (module,action,input = {}) => runBusiness({ c,draft,ports,signal },
    { module:String(module),action,input:JSON.stringify(input) })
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
  t.mock.method(globalThis,'fetch',async (_,options) => {
    const payload = JSON.parse(options.body)
    seen.push(payload)
    return Response.json(reply(payload))
  })
  return { c,send,signal,seen,ports,lifetime }
}

test('M45 仅向批准的地址提交公开 GET，拒绝隐含字段，表格预览防公式，行号可写入办公文档', async t => {
  const { send,seen,signal,c } = fixture(t,cmd => cmd.action === 'origins' ? { origins:[domain] } :
    { url:cmd.url,kind:'html',body:'<form action="/find"><input name="q"></form>' +
      '<form action="/ignore"><input type="hidden"><input name="q"></form>' +
      '<table><tr><th>余位</th></tr><tr><td>=1+1</td></tr><tr><td>16</td></tr></table>' })
  await assert.rejects(send(45,'open',{url:'https://outside.example.org/'}),/公开/)
  const read = await send(45,'open',{url})
  assert.ok(seen.every(r => r.action === 'origins'))
  await read.execute(signal)
  const [{ id }] = (await send(45,'history')).observation
  assert.equal((await send(45,'forms',{ id })).observation.length,1)
  const form = await send(45,'submit',{ id, rank:'1', values:'["room"]' })
  assert.equal(form.preview[1],domain + '/find?q=room')
  const search = await send(45,'submit',{ id, rank:'1', query:'room' })
  assert.equal(search.preview[1],form.preview[1])
  await assert.rejects(send(45,'submit',{ id, rank:'1', query:'room', goal:'查询预约' }),/只提供/)
  await assert.rejects(send(45,'submit',{ id, rank:'1', query:'private@example.org' }),/不可发送/)
  assert.equal(seen.filter(r => r.action === 'read').length,1)
  await form.execute(signal)
  assert.equal(seen.at(-1).url,form.preview[1])
  const csv = await send(45,'extract',{ id, table:'1' })
  assert.match(csv.preview.join(' '),/'=1\+1/)
  await send(45,'extract',{ id, table:'1', rows:'2', title:'结果' })
  assert.match(c.m18.files[0].versions[0].content.text,/第 2 行.*16/)
})

test('M49 动态页面票据随操作更换，模型看不到正文或会话，关闭对话释放匿名浏览器', async t => {
  const { send,seen,signal,lifetime,c } = fixture(t,cmd => {
    if (cmd.action === 'status') return { ready:true, origins:[domain] }
    if (cmd.action === 'close') return { closed:true }
    return { kind:'web', url, origin:domain, session:cmd.action === 'open' ? token : nextToken,
      labels:[{ kind:'search', label:'搜索' }], title:'目录', text:'公开摘录原文' }
  })
  const open = await send(49,'open',{ url })
  assert.equal(seen.length,1)
  await open.execute(signal)
  assert.doesNotMatch(JSON.stringify(await send(49,'controls')),/摘录原文|a{48}/)
  await assert.rejects(send(49,'step',{ mode:'click',rank:'1' }),/类型/)
  const step = await send(49,'step',{ mode:'search',rank:'1',query:'展厅' })
  await step.execute(signal)
  assert.equal(seen.at(-1).session,token)
  await send(49,'export',{ title:'摘录' })
  assert.equal(c.m18.files[0].versions[0].content.text,'公开摘录原文')
  lifetime.abort()
  assert.equal(seen.at(-1).action,'close')
  assert.equal(seen.at(-1).session,nextToken)
})

test('M49 本人专用窗口批准接收 CSV 后再次确认存档，关闭后不能转交', async t => {
  const { send,signal,seen,c } = fixture(t,cmd => {
    if (cmd.op === 'list') return { sites:[domain] }
    if (cmd.op === 'open') return { ticket:token }
    if (cmd.op === 'receive') return { text:'时段,名额\n上午,28' }
    return { closed:true }
  })
  const open = await send(49,'window',{ origin:domain })
  await open.execute(signal)
  const transfer = await send(49,'receive')
  assert.doesNotMatch(JSON.stringify(transfer),/a{48}|名额/)
  assert.match(await transfer.execute(signal),/上午,28/)
  assert.equal(seen.at(-1).ticket,token)
  assert.equal(c.m18,undefined)
  const saved = await send(49,'save',{ title:'核对表' })
  await saved.verify(signal)
  assert.match(c.m18.files[0].versions[0].content.text,/上午,28/)
  const close = await send(49,'close',{ kind:'personal' })
  await close.execute(signal)
  await assert.rejects(saved.verify(signal),/窗口/)
  await assert.rejects(send(49,'receive'),/窗口/)
})
