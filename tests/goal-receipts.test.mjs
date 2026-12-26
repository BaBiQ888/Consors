import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectDialog } from './goals-projects-fixture.mjs'
import { load } from './load.mjs'

const { planCompanyRequest } = await load('frontend/modules/employees/application/companyAssistant.ts')

// A model cannot make an unconfirmed operation succeed by finishing optimistically.
// Local actions run without a confirmation (M118), except where the browser needs
// the owner's click, such as granting notifications. A failure must still surface.
async function submit(ports,module,action,input,review=true) {
  const replies=[
    {name:'business_execute',arguments:{module,action,input:JSON.stringify(input)}},
    {name:'finish',arguments:{message:'已办理。',next:'continue'}},
  ]
  const plan=await planCompanyRequest({...ports,sync:async()=>{},decide:async()=>JSON.stringify(replies.shift())},
    '请按刚才的要求办理并核对结果。',[],new AbortController().signal,()=>{})
  assert.equal(plan.review,review)
  const result=await plan.submit()
  assert.ok(result.warning,'未生效时不能以完成状态继续')
  assert.deepEqual(result.records,[])
  return result.warning
}

test('M33 旧版本、价格、默认项、删除或替换目标不符时不宣告成功',async t=>{
  const {ports}=projectDialog(t)
  const original={version:'previous',restart:false,priceUpdates:true,defaultAlias:'编辑',
    fixedDefault:false,connections:[{alias:'编辑',model:'demo',origin:'https://example.invalid',
      protocol:'openai-chat',hasKey:false,prices:[2,4]}]}
  original.connections.push({...original.connections[0],alias:'写手'})
  let saved=false
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    const {op}=JSON.parse(opts.body)
    return Response.json(saved && op!=='list'?{...original,version:'new'}:original)
  })
  const warning=await submit(ports,'33','update',{alias:'编辑',operation:'prices',input:'1',output:'3'})
  assert.match(warning,/回执/)
  saved=true
  assert.match(await submit(ports,'33','update',{alias:'编辑',operation:'prices',input:'1',output:'3'}),/回执/)
  assert.match(await submit(ports,'33','update',{alias:'写手',operation:'default'}),/回执/)
  assert.match(await submit(ports,'33','update',{alias:'写手',operation:'remove'}),/回执/)
  assert.match(await submit(ports,'33','connect',{
    alias:'编辑',model:'updated',protocol:'openai-chat',baseURL:'https://example.invalid/v1',
    input:'2',output:'4',
  }),/回执/)
})

test('M42 无会话时不声称已刷新',async t=>{
  const {ports,ask}=projectDialog(t)
  const {refresh}=await load('frontend/modules/collaboration/views/InboxBell.tsx')
  ports.inbox=()=>({refresh})
  await assert.rejects(ask(42,'sync','从当前云端账号刷新一次消息中心。'),/未确认|未完成/)
})

test('M42 同一句刷新需求按最新回执区分空收件箱和新消息',async t=>{
  const {ports,ask}=projectDialog(t)
  let count=0
  ports.inbox=()=>({refresh:async()=>count})
  const sync=()=>ask(42,'sync','从当前云端账号刷新一次消息中心。')
  assert.deepEqual(JSON.parse((await sync()).result.message),{refreshed:true,count:0})
  count=2
  assert.deepEqual(JSON.parse((await sync()).result.message),{refreshed:true,count:2})
})

test('M42 临时已读标记和未批准的通知不产生持久成功回执',async t=>{
  const {ports}=projectDialog(t)
  ports.inbox=()=>({
    items:[{id:'n',scope:'a',title:'消息',at:1}],mark:()=>false,enabled:false,
    toggle:async()=>({enabled:false,message:'系统未授权。'}),
  })
  assert.match(await submit(ports,'42','mark',{ids:'n',state:'read'},false),/本页|保存/)
  assert.match(await submit(ports,'42','notify',{state:'on'}),/未授权/)
})

test('M44 容器报告失败时中断续办，不创建文档',async t=>{
  const {ports,c}=projectDialog(t)
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    const {action}=JSON.parse(opts.body)
    return Response.json(action==='preview'?{
      token:'e'.repeat(48),image:'demo',imageId:'sha256:'+'1'.repeat(64),expires:Date.now()+5000,packages:[],
    }:{ok:false,duration:1,stdout:'',stderr:'缺少输入材料',files:[]})
  })
  assert.match(await submit(ports,'44','run',{language:'python',code:'print(1)',title:'结果'},false),/运行异常/)
  assert.ok(!c.m18?.files.length)
})
