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
test('M39 已附文件时阻止用自填文本顶替，挂载后核对实际归档与非空行数', async () => {
  const { c, ports, signal, run } = fixture()
  const { savedCount } = await import('./online-requests.mjs')
  const name=c.staff[0].name
  const file=new File(['甲\n \n乙\r\n丙\n'], 'rows.txt')
  ports.attachment=file
  await assert.rejects(run(39,'run',{name,draft:'yes',
    files:JSON.stringify([{name:file.name,text:'其他内容'}])}),/attachment/)
  const code='n = 0\nfor x in lines("rows.txt")\nif trim(x) != ""\nn = n + 1\nend\nend\nprint n'
  const job=await run(39,'run',{name,code,title:'摘要',attachment:file.name})
  assert.deepEqual(job.observation,{staged:true,usesAttachment:true,savesDocument:true})
  assert.equal(job.preview[2],file.name+'\n'+await file.text())
  assert.equal(job.preview[3],'摘要')
  const receipt=await job.execute(signal)
  assert.equal(await savedCount(c,file,receipt),true)
  assert.equal(await savedCount(c,new File(['甲'],file.name),receipt),false)
  assert.equal(await savedCount(c,file,''),false)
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

test('M43 规划验收核对本次单步、同一计划和续办交付，其他会话不能借用编号',async()=>{
  const {dialogueEvidence,userInput,selectRequests,key}=await import('./online-requests.mjs')
  const {run,signal}=fixture()
  const evidence=dialogueEvidence()
  const [first,status,resume]=selectRequests('execution:43',undefined,'43/run')
  const goal=userInput(first.goal).goal
  const plan=await run(43,'run',{goal:'提炼要点、行动和风险',text:goal.split('“')[1].split('”')[0],one:'yes'})
  evidence.observe(key(first),plan.observation)
  assert.ok(evidence.approve(key(first),plan.preview,undefined,goal))
  const paused=await plan.execute(signal)
  assert.ok(evidence.receipt(key(first),goal,paused))
  const progress=(await run(43,'status')).observation
  assert.equal((await run(43,'status',{id:'另一份'})).observation,null)
  assert.equal((await run(43,'status',{id:progress.id})).observation.id,progress.id)
  assert.ok(evidence.observe(key(status),progress))
  assert.equal(dialogueEvidence().observe(key(status),progress),false)
  assert.equal(evidence.receipt(key(resume),resume.goal,paused),false)
  const finish=await run(43,'run',{id:progress.id})
  evidence.observe(key(resume),finish.observation)
  assert.ok(evidence.receipt(key(resume),resume.goal,await finish.execute(signal)))
})

test('M48 本地规则须核对人选、引文及交付状态',async()=>{
  const {dialogueEvidence,userInput,selectRequests}=await import('./online-requests.mjs')
  const {run,signal,c}=fixture()
  const evidence=dialogueEvidence()
  const goal=userInput(selectRequests('execution:48',undefined,'48/run')[0].goal).goal
  const people=(await run(48,'candidates')).observation
  const brief=await run(48,'run',{name:people.local[0],engine:'local',goal:'根据原文制作决策简报',text:goal.split('“')[1].split('”')[0]})
  assert.equal(evidence.approve('48/run',brief.preview,c),false)
  assert.ok(evidence.observe('48/candidates',people))
  assert.ok(evidence.approve('48/run',brief.preview,c))
  const delivery=await brief.execute(signal)
  assert.ok(evidence.receipt('48/run',goal,delivery))
  assert.equal(evidence.receipt('48/run',goal,delivery.split('\n')[0]),false)
})

test('M51 主管建议预览核对本轮匿名候选池，本地协商须有带引用的行动和风险',async()=>{
  const {dialogueEvidence,userInput,selectRequests}=await import('./online-requests.mjs')
  const {run,signal,c}=fixture()
  const evidence=dialogueEvidence()
  const goal=userInput(selectRequests('execution:51',undefined,'51/run')[0].goal).goal
  const status=(await run(51,'status')).observation
  const [{lead,pool}]=status.leads
  const input={lead,names:pool.join(','),goal:'核对开放日行动和风险',text:goal.split('“')[1].split('”')[0]}
  const advice=await run(51,'suggest',input)
  assert.equal(evidence.approve('51/suggest',advice.preview,c),false)
  assert.ok(evidence.observe('51/status',status))
  assert.ok(evidence.approve('51/suggest',advice.preview,c))
  await assert.rejects(run(51,'suggest',{...input,goal:lead+input.goal}),/匿名分工目标/)
  await assert.rejects(run(51,'suggest',{...input,goal:input.text}),/匿名分工目标/)
  await assert.rejects(run(51,'run',{...input,names:lead}),/协作员工/)
  const team=await run(51,'run',input)
  assert.ok(evidence.receipt('51/run',goal,await team.execute(signal)))
})
