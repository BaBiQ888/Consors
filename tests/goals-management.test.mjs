import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { load } from './load.mjs'
import { projectDialog } from './goals-projects-fixture.mjs'
import { busyTask } from './office-work.mjs'
import { management } from './company-fixture.mjs'

const { sampleText } = await load('shared/domain/platform/work.ts')
const { reconcile } = await load('shared/application/duty.ts')
const { meetingTool } = await load('frontend/modules/employees/application/companyOperations.ts')
const { localDay } = await load('shared/domain/organization/finance.ts')

function dispatch(t) {
  const dialog = projectDialog(t)
  const { c, ports } = dialog
  const duty = openDuty({path:':memory:',settings:config({CONSORS_MODEL:'test-management'}), transport:assert.fail})
  t.after(()=>duty.close())
  const request = (command={}) => {
    const state = duty.request({action:'sync',client:'e'.repeat(48), company:c.id,...command})
    reconcile(c,state,[])
    return state
  }
  request()
  ports.request = async cmd => request(cmd).accepted !== false
  return {...dialog,request}
}
test('M12 从晨报创建摘录计划，核对服务记录及执行次数', async t=>{
  const {ask, c, request, downloads} = dispatch(t)
  const {observation:daily} = await ask(12, 'daily', '今天公司晨报里有哪些员工和待办？')
  assert.equal(daily.staff.length,c.staff.length)
  await ask(12, 'export', '请下载公司晨报和全员日报原稿。')
  assert.match(await downloads.at(-1).blob.text(),/林夏/)
  const name='阿言'
  await ask(12, 'digest', '让阿言每天早上八点从工作动态摘录要点，计划叫早读。',{
    name,title:'早读',time:'08:00',cadence:'daily',goal:'摘录要点',
  })
  const [row] = request().schedules
  assert.equal(row.title,'早读')
  await ask(12, 'run', '把刚建的早读定时计划现在立刻执行一次。',{id:row.id})
  assert.ok(request().jobs.length)
})

test('M13 用原团队协作单核实候选人、建单与停止', async t=>{
  // Keep this local job in the real queue until the stop request is committed.
  // Otherwise extraction can finish before the browser renders the receipt.
  t.mock.timers.enable({apis:['setImmediate']})
  const {ask,request,c} = dispatch(t)
  const {observation:roster} = await ask(13, 'roster', '谁能主持团队协作，林夏可以找哪些协作人？')
  assert.ok(roster.leads.some(row=>row.name==='林夏' && row.workers.includes('阿言')))
  await ask(13, 'collaborate', '请林夏主持团队协作，和阿言、阿禾用本地摘录整理这份材料的行动和风险。',{
    lead:'林夏', names:'阿言,阿禾', goal:'整理行动和风险',text:sampleText,engine:'extract',
  })
  const [row]=request().teams
  assert.ok(row.id)
  await ask(13, 'control', '停止刚才林夏主持的团队协作单。',{id:row.id,operation:'stop'})
  assert.equal(c.m13.runs.find(r=>r.id===row.id).status,'stopped')
  const {observation:rooms}=await ask(13, 'rooms', '列出会议室层有哪些项目会议室、谁在里面、各绑定了什么项目。')
  assert.equal(rooms.length,3)
  await ask(13, 'room', '新建一间叫策划室的会议室，桌椅摆成围坐。',{name:'策划室',operation:'create',layout:'circle'})
  await ask(13, 'room', '把林夏和阿言拉进策划室。',{name:'策划室',operation:'join',names:'林夏,阿言'})
  const room=c.m21.projectRooms.find(r=>r.name==='策划室')
  assert.deepEqual([room.layout,room.members.map(id=>c.staff.find(s=>s.id===id).name)],['circle',['林夏','阿言']])
})

test('M35 从优先级查询到巡检与本地调度',async t=>{
  const {ask,request,c} = dispatch(t)
  const name='林夏'
  const {observation:r}=await ask(35, 'priorities', '把自主调度待办按紧急程度排个序。',{focus:'urgent'})
  assert.ok(Array.isArray(r.items))
  await ask(35, 'watch', '让林夏每天九点巡检一次值班异常。',{name,time:'09:00'})
  assert.equal(request().schedules[0].mode,'watch')
  await ask(35, 'schedule', '按这份资料给林夏安排一单本部门的本地摘录调度，列出行动、要点和风险。',{
    name,goal:'列出行动、要点和风险',text:sampleText,
  })
  const id=c.m35.receipts[0].id
  const active=request().teams ?? []
  assert.ok(active.some(r=>r.id===id) || c.m13.runs.some(r=>r.id===id))
})

test('M16 主持人意见、受控模型发言、决议、纪要与移除后的工作凭证',async t=>{
  const f=management()
  const names=['小林','小杨']
  for (const n of names) f.hire(n)
  f.set({names},['meeting'])
  const {ask,ports,c,downloads}=projectDialog(t,f.read())
  const title='复盘会',topic='交付时间',name=names[0]
  meetingTool({company:c,changes:[]},{action:'create',title,topics:[topic],names,material:'周五下班前由审核员检查交付日期。'})
  const note='请将截止日期提前到周四。'
  await ask(16, 'comment', '在复盘会的交付时间议题里补一句我的意见，截止日期提前到周四。',{title,topic,note})
  const text='建议周四复核并通知交付人。'
  ports.decide=async (by,prompt,source)=>{
    assert.equal(by,c.staff[0].id)
    assert.match(source,/提前到周四/)
    return text
  }
  await ask(16, 'speak', '请小林在复盘会的交付时间议题上作一次提案发言。',{title,topic,name,stance:'提案'})
  assert.equal(c.m16.meetings[0].issues[0].posts.at(-1).text,text)
  const {observation:work}=await ask(16, 'assign', '复盘会决定周四复核，把交付时间的决议作为执行清单交给小林。',{
    title,topic,name,note:'周四复核',format:'执行清单',
  })
  await ask(16, 'minutes', '下载复盘会的原始会议纪要。',{title})
  assert.match(await downloads[0].blob.text(),/通知交付人/)
  await ask(16, 'remove', '删除复盘会，已经交办的工作继续保留。',{title})
  assert.equal(c.m16.meetings.length,0)
  assert.ok(c.tasks.some(j=>j.id===work.id))
})

test('M17 按试岗结果录用、查看成长、培训并晋升，保留原权限',async t=>{
  const {ask,c} = projectDialog(t)
  const name='初晴'
  const {observation:roster}=await ask(17, 'interview', '看看候选人的面试回答，让他们根据材料试岗整理延期风险。',{goal:'整理延期风险',text:sampleText})
  assert.ok(roster.find(x=>x.name===name).result)
  await ask(17, 'onboard', '把面试候选人初晴录用为内容部策划，面试评分给四分。',{
    candidate:name,name,role:'策划',department:'内容部',rating:'4',
  })
  assert.equal(c.staff.find(s=>s.name===name).dept,'内容部')
  const before=await ask(17, 'career', '查询初晴的职级、成长记录和可用课程。',{name})
  await ask(17, 'train', '培训初晴，让她采用分析型工作风格。',{name,style:'analyst'})
  await ask(17, 'promote', '给初晴晋升一个职级。',{name})
  const person=c.staff.find(s=>s.name===name)
  assert.equal(person.persona,'analyst')
  assert.ok(person.grade && person.grade!==before.observation.grade)
  assert.equal(person.agent.model,null)
  await ask(17, 'profile', '把初晴改名为初雪。',{name,to:'初雪'})
  assert.equal(person.id,c.staff.find(s=>s.name==='初雪').id)
})

test('M19 收支凭证关联真实任务，汇总与导出核对同一笔金额',async t=>{
  const {ask,c,downloads,ports}=projectDialog(t)
  const task=busyTask(c.staff[0].id)
  c.tasks.push(task)
  const {observation:r}=await ask(19, 'summary', '汇总公司经营表现并列出能关联收支的工作。',{period:'all'})
  assert.ok(r.links.some(([id])=>id===task.id))
  await ask(19, 'link', '把今天的三点二五美元设计费支出关联到这项在办任务。',{
    day:localDay(Date.now()),kind:'expense',amount:'3.25',note:'设计费',target:task.id,
  })
  assert.equal(c.m19.entries[0].amount,3250000)
  await ask(19, 'export', '把全部经营分析报告导出为表格。',{period:'all'})
  assert.match(await downloads.at(-1).blob.text(),/设计费/)
  const sent=[]
  ports.request=async cmd=>{ sent.push(cmd); return true }
  c.duty={pending:[],ack:[],ledger:{limits:{'':{calls:5,usd:null}},prices:null,totals:{used:1,held:0,amount:0,unknown:1},
    jobs:[{id:'job-bill',owner:c.staff[0].id,name:'核对',engine:'model',status:'done',called:1,created:1,updated:2}]}}
  await ask(19, 'bill', '给刚结束的那次核对登记实际账单，服务商收了零点零一二美元。',{id:'job-bill',usd:'0.012'})
  assert.deepEqual(sent,[{action:'bill',id:'job-bill',usd:12000}])
})
