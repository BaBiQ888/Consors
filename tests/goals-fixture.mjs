// Use independent model decisions by default. The adapter receives only
// the goal, runtime material, and the application's current tool observations.
import { describe } from './goals-dialog.mjs'
import { decisions } from './goals-decisions.mjs'
import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { generate } from '../backend/dist/generation.js'
import { config } from '../backend/dist/http/gateway.js'
import { load } from './load.mjs'

const { planCompanyRequest } = await load('frontend/modules/employees/application/companyAssistant.ts')
const { assistantOwner } = await load('shared/contracts/company-assistant.ts')
const settings = config({ CONSORS_MODEL:'test-management' })
const selections = process.env.CONSORS_TEST_SELECTIONS
  ? new Map(JSON.parse(readFileSync(process.env.CONSORS_TEST_SELECTIONS, 'utf8'))) : decisions

function response(name, args) {
  return Response.json({
    choices: [{ finish_reason:'tool_calls', message:{ role:'assistant', tool_calls:[
      { type:'function', function:{ name, arguments:JSON.stringify(args) } },
    ] } }],
    usage:{ prompt_tokens:12, completion_tokens:9 },
  })
}

// Shuffle values deterministically. IDs depend on runtime state, so a model
// chooses the binding of each slot, not an ID captured from an earlier run.
function slots(goal,fields) {
  return Object.values(fields).filter(v=>v!==undefined).map((v,i)=>({
    v, order:createHash('sha256').update(goal+':'+i).digest('hex'),
  })).sort((a,b)=>a.order.localeCompare(b.order))
}

function replay(fields, capture) {
  return async (_, options) => {
    const { messages, tools } = JSON.parse(options.body)
    const { task, source } = JSON.parse(messages.find(m => m.role === 'user').content)
    const { observations } = JSON.parse(source)
    const send = (name,args) => {
      assert.ok(tools.some(t => t.function.name === name))
      return response(name,args)
    }
    const last = observations.at(-1)
    if (!last) return send('business_catalog',{})
    if (last.value?.error) {
      capture.problem = last.value.error
      return send('clarify',{ message:capture.problem })
    }
    const choice = selections.get(task)
    assert.ok(choice, '模型缺少该需求的决定')
    const [module,action] = choice
    if (Array.isArray(last.value) && last.tool === 'business_catalog') {
      assert.ok(last.value.some(m=>m.module === String(module)))
      return send('business_catalog',{module:String(module)})
    }
    if (last.tool === 'business_catalog') {
      const spec = last.value.actions.find(row => row.action === action)
      assert.ok(spec, '未发现可用操作')
      capture.selected = [Number(last.value.module), spec.action]
      const values = slots(task,fields)
      const binding = choice[2]
      assert.equal(binding.length,values.length,'参数数量与当前素材不一致')
      const args = Object.fromEntries(values.map(({ v },i)=>[binding[i],v]))
      capture.args = args
      return send('business_execute',{module:last.value.module,action:spec.action,input:JSON.stringify(args)})
    }
    assert.equal(last.tool,'business_execute/' + module + '/' + action)
    capture.observation = last.value
    return send('finish',{message: JSON.stringify(last.value).slice(0,850).trim()})
  }
}

export function conversation(ports) {
  const map = new Map()
  const defaults = {
    models:['test-management'], session:{}, current:()=>true, sync:async()=>{},
    storage:{getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k)},
    dispatch:assert.fail,
  }
  return async function ask(module, action, goal, fields={}) {
    const label = module + '/' + action + ' · ' + goal
    const capture = {}
    const transport = replay(fields,capture)
    const decide = async (owner,prompt,source,signal,...rest) => {
      if (owner !== assistantOwner) return ports.decide(owner,prompt,source,signal,...rest)
      const result = await generate(settings,{ management:true,role:'公司管理助手',prompt,source },signal,transport)
      return result.body
    }
    try {
      const service = {...defaults,...ports,decide}
      const {plan,result} = await describe(ports.read(),goal,service,
        async (page,request,history,signal,progress,completed) => {
          const proposal = await planCompanyRequest({...page,...service,session:page.session},request,history,signal,progress,completed)
          // Check before granting fixture consent. Wrong calls must never be submitted.
          assert.deepEqual(capture.selected,[module,action])
          assert.deepEqual(capture.args,JSON.parse(JSON.stringify(fields)))
          if (capture.problem) assert.equal(proposal.review,false)
          else assert.notEqual(capture.observation,undefined)
          return proposal
        })
      if (capture.problem) {
        assert.deepEqual(result.records,[])
        assert.equal(result.message,capture.problem)
        throw Error(result.message)
      }
      assert.equal(result.message,JSON.stringify(capture.observation).slice(0,850).trim())
      if (plan.review) assert.ok(result.records.length || result.root)
      const receipt = result.records.at(-1) ?? result.root ?? result.message
      assert.ok(receipt?.trim())
      if (process.env.CONSORS_TEST_TRACE) appendFileSync(process.env.CONSORS_TEST_TRACE, JSON.stringify({
        module,action,goal,review:plan.review,records:result.records.length,order:!!result.root,
        source:'replay',
      })+'\n')
      return { observation:capture.observation, result, receipt, review:plan.review, changes:plan.changes }
    } catch (err) {
      throw Error(label+' · '+err.message,{cause:err})
    }
  }
}
