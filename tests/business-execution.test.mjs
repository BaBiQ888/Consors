import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'

const { runBusiness } = await load('frontend/modules/employees/application/business/index.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')
const { sample: planning } = await load('frontend/modules/employees/application/planning.ts')
const { sample: decision } = await load('frontend/modules/employees/application/decisions.ts')
const { sample51 } = await load('frontend/modules/collaboration/application/negotiation.ts')
function fixture() {
  const c = makeCompany('模拟编辑室',true)
  const signal = new AbortController().signal
  const ports = { session:{}, current:()=>true, read:()=>c, write:edit=>{edit(c);return true}, decide:assert.fail }
  const run = (module,action,input={}) => runBusiness({c,ports,signal,draft:{company:c,changes:[]}},
    { module:String(module),action,input:JSON.stringify(input) })
  return { c, ports, signal, run }
}
test('M33 没有参考单价时估价保留未知，不能推荐或按免费计算',async ()=>{
  const {ports,run}=fixture()
  ports.routes=[{alias:'待定',prices:null}]
  const {observation}=await run(33,'routes',{input:'1000',output:'2000'})
  assert.equal(observation.estimates[0].microUSD,null)
  assert.equal(observation.best,undefined)
  assert.match(observation.notice,/无法估价/)
  ports.routes.push({alias:'有单价',prices:[1,3]})
  const {observation:priced}=await run(33,'routes',{input:'1000',output:'2000'})
  assert.equal(priced.best,'有单价')
  assert.equal(priced.estimates[1].microUSD,7000)
})

test('M39、44 沙箱按已确认的代码输出到文档，未登记语言不能送到容器', async () => {
  const { c, signal, run } = fixture()
  const code = (await run(39,'syntax')).observation.summaryCode
  const name = c.staff[0].name
  await assert.rejects(run(39,'run',{name,draft:'yes'}),/本对话/)
  await assert.rejects(run(39,'run',{name,draft:'yes',code}),/不能同时指定/)
  await assert.rejects(run(39,'run',{name,draft:'no'}),/请选择/)
  const job = await run(39,'run',{ name:c.staff[0].name,code,title:'摘要',
    files:JSON.stringify([{ name:'input.txt', text:'核对税费\n\n申请复核。' }]) })
  assert.match(job.preview.join(' '),/核对税费/)
  assert.doesNotMatch(JSON.stringify(job.observation), /税费/)
  assert.match(await job.execute(signal),/已运行/)
  assert.equal(c.m18.files[0].versions[0].title,'摘要')
  await assert.rejects(run(44,'run',{ language:'sh',code:'echo' }), /python/)
})
test('M42、47 隐去远端标题，拒绝标记已有变化的消息，执行轨迹只返回摘要', async () => {
  const { ports, run, signal } = fixture()
  const row = {id:'abc', at:12, scope:'a', read:false, title:'消息私有内容', destination:{kind:'remote'}}
  const marked = []
  let items = [row]
  ports.inbox = () => ({items,mark:(rows,read)=>marked.push([rows,read])})
  const list = await run(42,'list',{filter:'unread'})
  assert.doesNotMatch(JSON.stringify(list.observation), /私有内容/)
  const plan = await run(42,'mark',{ids:'abc',state:'read'})
  items = [{...row,scope:'b'}]
  await assert.rejects(plan.execute(signal), /变化/)
  assert.equal(marked.length,0)
  await (await run(42,'mark',{ids:'all',state:'read'})).execute(signal)
  assert.deepEqual(marked,[[items,true]])
  assert.equal((await run(47,'report')).observation.total,0)
})
test('M43、48、51 本地规划续办、决策和协商复用原执行器，关闭会话后不能串用进度',async () => {
  const { run, signal, ports } = fixture()
  await assert.rejects(run(43,'run',{text:planning.text}),/缺少 goal/)
  await assert.rejects(run(43,'run',{goal:planning.goal}),/缺少 text/)
  const original = await run(43,'run',{goal:planning.goal,text:planning.text,one:'yes'})
  assert.equal((await run(43,'status')).observation,null)
  await original.execute(signal)
  const { id } = (await run(43,'status')).observation
  assert.ok(id)
  assert.match(await (await run(43,'run',{id})).execute(signal), /已完成原文核对/)
  const [name] = (await run(48,'candidates')).observation.local
  await (await run(48,'run',{name,engine:'local',goal:decision.goal,text:decision.text})).execute(signal)
  assert.equal((await run(48,'candidates')).observation.latest.calls,0)
  const [{lead,pool}] = (await run(51,'status')).observation.leads
  await (await run(51,'run',{lead,names:pool.join(','),goal:sample51.goal,text:sample51.text})).execute(signal)
  assert.ok((await run(51,'status')).observation.messages.length)
  ports.session = {}
  await assert.rejects(run(43,'run',{id}), /原计划/)
  assert.equal((await run(51,'status')).observation.run,undefined)
})
