import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectDialog } from './goals-projects-fixture.mjs'
import { management } from './company-fixture.mjs'
import { call, fixture, key, people, settings } from './work-order-fixture.mjs'
import { load } from './load.mjs'
import { api } from '../shared/dist/contracts/api.js'

const name='林夏'
const [client,company]=JSON.parse(key)
function staff(t, reply=()=>call('finish',{text:'已整理交付项目清单。'})) {
  const f=management()
  f.hire(name)
  const c=f.read()
  c.id=company
  c.staff[0].id='lin'
  f.set({names:[name]},['local:mask'],'grant')
  const ui=projectDialog(t,f.read())
  const old=Object.getOwnPropertyDescriptor(globalThis,'CustomEvent')
  Object.defineProperty(globalThis,'CustomEvent',{value:ui.window.CustomEvent,configurable:true})
  t.after(()=>Object.defineProperty(globalThis,'CustomEvent',old))
  ui.window.localStorage.setItem('consors:duty:v1',client)
  const work=fixture(t,reply)
  work.ledger({action:'limit',target:'',calls:15,usd:null})
  t.mock.method(globalThis,'fetch',async(path,opts)=>{
    assert.equal(path,api.harness)
    const cmd=JSON.parse(opts.body)
    assert.equal(cmd.client,client)
    assert.equal(cmd.company,company)
    return Response.json(await work.request(cmd))
  })
  const submit=async(id,grants=[])=>work.request({
    op:'submit',id,owner:'lin',engine:'model',approved:true,goal:'核对清单',
    source:'需要整理交付项目。',employees:people.slice(0,1),grants,limit:6,
    routes:[{owner:'lin',model:settings.model,alias:settings.model,destination:new URL(settings.endpoint).origin}],
  })
  return {...ui,work,submit}
}

test('M68 M69 M70 M71 M72 M76 同一员工和原单贯穿偏好、个人记忆、经验及交稿下载',async t=>{
  const {ask,work,submit,downloads}=staff(t)
  const id='checklist'
  const available=await ask(69, 'available', '林夏这单可以单独选用哪些已授权的扩展工具？',{name})
  assert.ok(available.observation.some(row=>row.id==='local:mask' && !row.automatic))
  await submit(id)
  const {tasks:[job]}=await work.read(([r])=>r.phase==='done')
  const {observation:state}=await ask(76, 'list', '查看林夏的真实工作状态列表。',{name})
  assert.ok(state.items.some(item=>item.root===id && item.who===name))
  const {observation:details}=await ask(71, 'inspect', '核对这张自主派工单的授权、消耗和交稿版本。',{id})
  assert.equal(details.deliveryVersion,job.deliveryVersion)
  const {observation:branches}=await ask(70, 'progress', '看这单的同事协作消息类型和各分支进度。',{id})
  assert.equal(branches.find(b=>b.id===id).steps,job.history.length)
  await ask(71, 'export', '下载这个自主工作单的待验收交稿。',{id})
  assert.equal(await downloads.at(-1).blob.text(),job.result)
  const {observation:summary}=await ask(68, 'summary', '查看林夏个人会话的轮次和偏好设置状态。',{name})
  assert.equal(summary[0].name,name)
  const keys={owner:'lin',session:job.session}
  await ask(68, 'preference', '把林夏的长期工作偏好改为先写结论。',{name,operation:'set',text:'先写结论'})
  assert.equal((await work.request()).sessions.find(s=>s.id===job.session).preference,'先写结论')
  await ask(68, 'memory', '给林夏的个人会话记忆里加一条交稿准则，日期一律写明年份。',{
    name,operation:'save',title:'交稿准则',text:'日期一律写明年份。',
  })
  assert.equal((await work.request({op:'memory',...keys})).entries[0].text,'日期一律写明年份。')
  await ask(68, 'experience', '把核对清单前要确认版本的做法，作为林夏从刚交付这单获得的个人经验保存。',{
    name,operation:'remember',source:id,text:'核对清单前要确认版本。',
  })
  assert.equal((await work.request({op:'experience',...keys})).entries[0].source,id)
  await ask(72, 'remove', '在员工后台永久移除这份已结束且已核账的工作单及其分支。',{id})
  assert.equal((await work.request()).tasks.length,0)
})

test('M69 M72 真实等待项的静默、撤权和停止',async t=>{
  const {ask,work,submit}=staff(t,()=>call('wait_for_event',{reason:'等待日期',timeoutSeconds:120}))
  const item={type:'skill',id:'skill-check',name:'核对',about:'确认版本',body:'核对清单。'}
  const grant={id:'skill:'+item.id,item,kind:'skill',owners:['lin']}
  const id='pause'
  await submit(id,[grant])
  await work.read(([row])=>row.phase==='listening')
  await ask(72, 'wake', '把后台等待补料的这张工单设为静默等待。',{id,mode:'quiet'})
  assert.equal((await work.request()).tasks[0].wake.quiet,true)
  await ask(69, 'revoke', '撤销本单核对技能的工具授权并停止原单。',{id,grant:grant.id})
  const [stopped]=(await work.request()).tasks
  assert.equal(stopped.phase,'stopped')
  assert.ok(!stopped.tools?.length)
  await submit('halt')
  await work.read(rows=>rows.some(r=>r.id==='halt' && r.phase==='listening'))
  await ask(72, 'intervene', '停止员工后台的另一张在途工作单。',{id:'halt',operation:'stop'})
  assert.equal((await work.request()).tasks.find(j=>j.id==='halt').phase,'stopped')
})

test('M42 消息按当前身份读回，已读写到临时浏览器，通知与同步通过宿主端口核对',async t=>{
  const {ask,ports,window}=projectDialog(t)
  const {mark}=await load('frontend/modules/collaboration/views/InboxBell.tsx')
  const scope='fixture-messages',id='abcdef1234567890'
  let enabled=false,synced=0
  ports.inbox=()=>({
    items:[{id,scope,source:'工作',title:'等待补料',at:1,destination:{kind:'local'},read:false}],
    enabled,mark,refresh:async()=>{synced++;return 1},
    toggle:async()=>{enabled=!enabled;return {enabled,message:'本页系统提醒已开启。'}},
  })
  const messages=await ask(42, 'list', '帮我查当前消息中心的未读消息。',{filter:'unread'})
  assert.equal(messages.observation.items[0].id,id)
  await ask(42, 'mark', '把刚才这条等待补料的消息标成已读。',{ids:id,state:'read'})
  assert.deepEqual(JSON.parse(window.localStorage.getItem(scope)),[id])
  await ask(42, 'notify', '在当前浏览器页面开启系统消息提醒。',{state:'on'})
  assert.equal(enabled,true)
  const sync=await ask(42, 'sync', '从当前云端账号刷新一次消息中心。')
  assert.deepEqual(sync.observation,{refreshed:true,count:1})
  assert.equal(synced,1)
})
