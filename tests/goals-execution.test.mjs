import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ModelConnections } from '../backend/dist/application/model-connections.js'
import { modelFile } from '../backend/dist/infrastructure/storage/model-connections.js'
import { config } from '../backend/dist/providers/settings.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { api } from '../shared/dist/contracts/api.js'
import { projectDialog } from './goals-projects-fixture.mjs'
import { load } from './load.mjs'

const { reconcile } = await load('shared/application/duty.ts')
const { sample: planning } = await load('frontend/modules/employees/application/planning.ts')
const { sample: decision } = await load('frontend/modules/employees/application/decisions.ts')
const { sample51 } = await load('frontend/modules/collaboration/application/negotiation.ts')

function setup(t) {
  const ui=projectDialog(t)
  const {document}=ui.window
  const meta=document.createElement('meta')
  meta.name='consors-gateway'
  Object.assign(meta.dataset,{token:'fixture',model:'fixture',destination:'https://model.invalid'})
  document.head.append(meta)
  return ui
}
test('M30 受控模型经真实值班服务提交一次验收，读出费用和导出回执',async t=>{
  const {ask,c,downloads,window}=setup(t)
  const name='林夏'
  const client='d'.repeat(48)
  window.localStorage.setItem('consors:duty:v1',client)
  let calls=0
  const duty=openDuty({path:':memory:',settings:config({CONSORS_MODEL:'fixture'}),transport:async()=>{
    calls++
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'周五请到白塔展厅参加开放日。'}}],
      usage:{prompt_tokens:101,completion_tokens:5}})
  }})
  t.after(()=>duty.close())
  const scope={client,company:c.id}
  reconcile(c,duty.request({...scope,action:'limit',target:'',calls:10,usd:null}),[])
  t.mock.method(globalThis,'fetch',async(path,opts)=>{
    assert.equal(path,api.duty)
    return Response.json(duty.request(JSON.parse(opts.body)))
  })
  const check=await ask(30, 'test', '请为林夏执行一次模型验收，用通知写稿的固定样例。',{name,step:'draft'})
  assert.equal(calls,1)
  assert.match(check.receipt,/通过/)
  reconcile(c,duty.request({...scope,action:'sync'}),[])
  const {observation}=await ask(30, 'inspect', '查看林夏的模型验收、可用额度和调用记录。',{name})
  assert.equal(observation.calls[0].input,101)
  await ask(30, 'export', '把林夏最近十笔模型调用的脱敏回执下载下来。',{name})
  assert.deepEqual(JSON.parse(await downloads.at(-1).blob.text()).results,observation.calls)
})

test('M33 模型连接保存到临时文件、修改价格后重新加载，密钥不回传',async t=>{
  const {ask,ports}=setup(t)
  const dir=await mkdtemp(join(tmpdir(),'consors-goal-connections-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file=modelFile(join(dir,'fixture.json'))
  const registry=()=>new ModelConnections(config({},true),file,false)
  const store=registry()
  t.mock.method(globalThis,'fetch',async(path,opts)=>{
    assert.equal(path,api.modelConnections)
    return Response.json(store.request(JSON.parse(opts.body),opts.signal))
  })
  const alias='演示'
  ports.modelKey=()=> 'synthetic-temporary-credential'
  await ask(33, 'connect', '为本机新增演示模型连接，用我授权栏里的密钥连接示例代理的默认模型。',{
    alias,model:'default',protocol:'openai-chat',baseURL:'https://proxy.invalid/v1',
  })
  const {observation:info}=await ask(33, 'connections', '列出本机能管理的模型连接、协议和单价。')
  assert.equal(info.items[0].alias,alias)
  assert.doesNotMatch(JSON.stringify(info),/credential/)
  await ask(33, 'update', '把已有演示模型的输入和输出报价改成每百万一美元和三美元。',{
    alias,operation:'prices',input:'1',output:'3',
  })
  const [item]=registry().request({op:'list'},new AbortController().signal).connections
  assert.deepEqual(item.prices,[1,3])
  ports.routes=[item]
  const {observation}=await ask(33, 'routes', '估算输入一千、输出两千个词元的调用费用并推荐模型。',{input:'1000',output:'2000'})
  assert.equal(observation.best,alias)
  assert.equal(observation.estimates[0].microUSD,7000)
})

test('M39 用受控员工草稿在真实虚拟文件沙箱运行，结果写回文档',async t=>{
  const {c,ask,ports}=setup(t)
  const name='林夏'
  const {observation:syntax}=await ask(39, 'syntax', '本地虚拟文件沙箱有哪些语言指令、步数限制和汇总示例？')
  assert.ok(syntax.summaryCode.length)
  ports.decide=async (owner,language)=>{assert.match(language,/文件/);return syntax.summaryCode}
  const program=await ask(39, 'draft', '请林夏先起草本地虚拟文件沙箱的汇总程序，不运行。',{name,goal:'汇总原文'})
  assert.equal(program.receipt,syntax.summaryCode.trim())
  const job=await ask(39, 'run', '让林夏把刚起草的程序在虚拟文件沙箱实际运行，把输出保存为摘要。',{
    name,code:program.receipt,title:'摘要',files:JSON.stringify([{name:'input.txt',text:'核对税费。\n\n申请复核。'}]),
  })
  assert.match(job.receipt,/已运行/)
  assert.equal(c.m18.files[0].versions[0].title,'摘要')
})
test('M44 M47 容器边界使用合成回执，原执行轨迹可查询、导出与清理',async t=>{
  const {ask,downloads,c}=setup(t)
  const language='python'
  const token='a'.repeat(48)
  t.mock.method(globalThis,'fetch',async (path,opts)=>{
    assert.equal(path,api.runtime)
    const cmd=JSON.parse(opts.body)
    if(cmd.action==='status') return Response.json({ready:true,packages:[]})
    if(cmd.action==='preview') return Response.json({token,imageId:'sha256:'+'f'.repeat(64),
      packages:[],expires:Date.now()+60000,image:'synthetic'})
    assert.equal(cmd.token,token)
    assert.ok(cmd.confirmed)
    assert.equal(cmd.job.code,'print(4+5)')
    return Response.json({ok:true,duration:10,stdout:'9',stderr:'',files:[]})
  })
  const env=await ask(44, 'environment', '查看隔离容器的 Python 运行环境及可用离线包。',{language})
  assert.equal(env.observation.ready,true)
  const r=await ask(44, 'run', '在隔离容器内用 Python 算四加五，结果保存到公司文档。',{language,code:'print(4+5)',title:'加法结果'})
  assert.match(r.receipt,/运行成功/)
  assert.match(c.m18.files[0].versions[0].content.text,/9/)
  const {observation:log}=await ask(47, 'report', '查询本机执行轨迹的状态、用时与费用统计。')
  assert.equal(log.items[0].module,44)
  await ask(47, 'export', '把脱敏的执行链路报告导出到本机。')
  assert.match(await downloads.at(-1).blob.text(),/44/)
  const clear=await ask(47, 'clear', '清除本公司的本机执行轨迹，保留账本和工作。')
  assert.ok(clear.review)
  assert.equal((await ask(47, 'report', '确认本机执行轨迹是否已经清空。')).observation.total,0)
})

test('M43 M48 M51 原文规划与续办、本地决策、匿名候选建议及协商', async t=>{
  const {ask,ports}=setup(t)
  const first=await ask(43, 'candidates', '查询本机原文规划的步骤、候选人和复盘规则。')
  assert.ok(first.observation)
  const plan=await ask(43, 'run', '请把材料按本地原文规划执行一步。',{goal:planning.goal,text:planning.text,one:'yes'})
  const status=await ask(43, 'status', '查看本次对话里刚才原文规划的进度和补料需求。')
  assert.equal(status.observation.id,plan.observation.id)
  const done=await ask(43, 'run', '把刚才的本地原文计划继续执行到完成。',{id:plan.observation.id})
  assert.match(done.receipt,/已完成原文核对/)
  const [name]=(await ask(48, 'candidates', '列出可做本地规则决策简报的员工。')).observation.local
  const report=await ask(48, 'run', '用本地规则决策工具，根据这份原文制作决策简报。',{name,engine:'local',goal:decision.goal,text:decision.text})
  assert.match(report.receipt,/done/)
  const [{lead,pool}]=(await ask(51, 'status', '本地团队协商演练有哪些主管和候选协作人？')).observation.leads
  const team={lead,names:pool.join(','),goal:sample51.goal,text:sample51.text}
  ports.decide=async(_,prompt,source)=>{
    assert.ok(!source.includes(team.text))
    return JSON.stringify(JSON.parse(source).topics.map(()=>1))
  }
  const suggest=await ask(51, 'suggest', '让主管模型通过匿名候选序号推荐协商人选。',team)
  assert.match(suggest.receipt,new RegExp(pool[0]))
  const negotiated=await ask(51, 'run', '请主管按给出的材料和人选开始本地协商演练，推进至交稿。',team)
  assert.match(negotiated.receipt,/done/)
})
