import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { management } from './company-fixture.mjs'
const { runBusiness } = await load('frontend/modules/employees/application/business/index.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')
const { meetingTool } = await load('frontend/modules/employees/application/companyOperations.ts')
const { planCompanyRequest } = await load('frontend/modules/employees/application/companyAssistant.ts')
const signal = new AbortController().signal
function company(c = makeCompany('经营测试', true)) {
  const draft = { company:c, changes:[], shelf:null }
  const calls = []
  const ports = { current:()=>true, read:()=>c, request: async cmd => { calls.push(cmd); return true } }
  const run = (id,action,args={}) => runBusiness({ c, draft, ports, signal }, { module:String(id),action,input:JSON.stringify(args) })
  return { c, draft, run, calls }
}

test('M12、13、35 查询后才生成原协作单及巡检请求，确认前没有值班提交', async () => {
  const { c, run, calls } = company()
  assert.equal((await run(12,'daily')).observation.staff.length,c.staff.length)
  const [person] = (await run(13,'roster')).observation.leads
  const { name:lead, workers } = person
  const brief = { lead, names:workers.slice(0,3).join(','), goal:'整理交付清单', text:'请在本周五之前核对材料，确保所有交付日期和金额都有原文记录。', engine:'extract' }
  const team = await run(13,'collaborate',brief)
  const watch = await run(35,'watch',{ name:lead, time:'09:30' })
  assert.equal(calls.length,0)
  await team.execute(signal)
  await watch.execute(signal)
  assert.equal(calls[0].ticket.order.goal,brief.goal)
  assert.equal(calls[1].input.mode,'watch')
  await assert.rejects(run(12,'digest',{ name:lead,title:'摘要', goal:brief.goal,time:'31:00',cadence:'daily' }), /时间/)
  await assert.rejects(run(35,'priorities',{focus:'unknown'}))
})
test('M16、17、19、30、33 会议意见和人员成长落到原公司，经营和模型查询保留未知金额', async () => {
  const f = management()
  const name = '甲'
  f.hire(name)
  f.hire('乙')
  const names = [name,'乙']
  f.set({names},['meeting'])
  const { c, draft, run } = company(f.read())
  const title = '售后复盘', topic = '交付时间', note = '周五之前提前核对日期。'
  assert.throws(()=>meetingTool(draft,{action:'create',title,topics:[topic],names,limit:'13'}))
  meetingTool(draft,{action:'create',title,topics:[topic],names,rounds:'1',limit:'0',material:'本周内需要交付复盘报告并安排审阅。'})
  assert.equal(meetingTool(draft,{action:'list'}).observation[0].limit,0)
  await assert.rejects(run(16,'speak',{title,topic,name}), /预算/)
  await run(16,'comment',{title,topic,note})
  assert.match(JSON.stringify(c.m16), /提前核对日期/)
  await assert.rejects(run(17,'train',{name,style:'analyst'}), /待办/)
  await run(16,'remove',{title})
  await run(17,'train',{name,style:'analyst'})
  assert.match(JSON.stringify((await run(17,'career',{name})).observation), /分析/)
  assert.ok(Array.isArray((await run(19,'summary',{period:'all'})).observation.people))
  assert.deepEqual((await run(30,'inspect',{name})).observation.calls,[])
  assert.deepEqual((await run(33,'routes',{input:'20',output:'30'})).observation.estimates,[])
  await assert.rejects(run(33,'routes',{input:'-10',output:'50'}))
})

test('跨步重复写入、确认前版本变化和跨轮重复服务均拒绝，观察结果无凭据', async () => {
  const { c } = company()
  const name = c.staff[0].name
  const act = (module,action,args) => ({name:'business_execute',arguments:{module,action,input:JSON.stringify(args)}})
  const train = act('17','train',{ name, style:'driver' })
  const repeated = act('17','train',{ style:'driver',name })
  const watch = act('35','watch',{ name,time:'09:15' })
  const finish = {name:'finish',arguments:{message:'核对记录。',next:'continue'}}
  const contexts = []
  let calls = 0
  function plan(script,completed) {
    return planCompanyRequest({read:()=>c, current:()=>true,storage:{getItem:()=>null}, models:[],
      credential:()=> '凭据仅限本地', request:async()=>{calls++; return true},
      decide:async (_,__,context)=>{contexts.push(context);return JSON.stringify(script.shift())}},
    '日常巡检',[],signal,()=>{},completed)
  }
  await assert.rejects(plan([train,repeated]),/重复/)
  const stale = await plan([watch,finish])
  c.staff[0].name = '暂时替换'
  await assert.rejects(stale.submit(),/变化/)
  c.staff[0].name = name
  const p = await plan([watch,finish])
  await p.submit()
  await assert.rejects(plan([watch,finish],[p.followUp]), /重复/)
  assert.equal(calls,1)
  assert.doesNotMatch(JSON.stringify(contexts), /凭据仅限本地/)
})
