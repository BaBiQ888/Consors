import assert from 'node:assert/strict'
import { after, afterEach } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { fillField } from './manual-input.mjs'

// Render the actual component. The browser runs in its own realm so the
// original planner can use each service fixture's host (including Mac and
// cloud clients) without sharing cookies, storage or DOM with the chat.
const bundle = await build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import { createRoot } from 'react-dom/client'
    import { flushSync } from 'react-dom'
    import { CompanyAssistant } from './frontend/modules/employees/views/CompanyAssistant'
    window.mount = (c,ports) => {
      const root = createRoot(document.querySelector('main'))
      flushSync(()=>root.render(<CompanyAssistant c={c} ready ports={ports}/>))
      return ()=>root.unmount()
    }
  `},
  jsx:'automatic',bundle:true,format:'iife',write:false,platform:'browser',minify:true,
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'isolated-planner',setup(b){
    b.onResolve({filter:/\/application\/companyAssistant$/},()=>({path:'planner',namespace:'bridge'}))
    b.onLoad({filter:/.*/,namespace:'bridge'},()=>({
      contents:'export const planCompanyRequest = (...args) => window.prepare(...args)',
    }))
  }}],
})
const dom=new JSDOM('<meta name="consors-gateway" data-token="fixture" data-model="fixture" data-destination="https://model.invalid"><main></main>',{
  url:'https://office.invalid/',runScripts:'outside-only',
})
const {window}=dom
Object.assign(window,{TextEncoder,TextDecoder,structuredClone,AbortController,AbortSignal})
window.eval(bundle.outputFiles[0].text)
after(()=>window.close())

// Preserve one real component lifetime across related requests, including
// opaque plans that must expire when their dialog closes.
let dialog
function closeDialog() {
  dialog?.unmount()
  dialog = undefined
}
afterEach(closeDialog)

export async function describe(company,goal,ports,prepare) {
  const d=window.document
  let plan, result, problem, approved=false
  window.prepare=async (...args)=>{
    try {
      plan=await prepare(...args)
    } catch (error) {
      // Keep the original assertion across the browser/Node realm boundary.
      problem=error
      throw error
    }
    return {...plan,submit:async()=>{
      assert.equal(approved,plan.review)
      result=await plan.submit()
      return result
    }}
  }
  // A simulated budget enables the shell for domains with no duty service.
  // The business planner still receives the fixture's unmodified company.
  const page={...company,duty:{ledger:{limits:{'':{calls:50}},totals:{used:0,held:0},jobs:[]}}}
  if (dialog?.session !== ports.session) {
    closeDialog()
    dialog = {session:ports.session, unmount:window.mount(page,()=>dialog.ports)}
  }
  dialog.ports = ports
  try {
    const input=d.querySelector('#company-request')
    await fillField(input,goal)
    const send=d.querySelector('.company-assistant [type=submit]')
    assert.ok(!send.disabled)
    send.click()
    for(let i=0;i<1000;i++){
      await delay(4)
      const issue=d.querySelector('.company-assistant [role=alert]')
      if (issue) throw problem ?? Error(issue.textContent)
      const button=d.querySelector('.ca-changes .primary')
      if (button && !approved) {
        assert.equal(button.textContent,'确认执行')
        assert.ok(plan.review && plan.changes.length)
        approved=true
        button.click()
      }
      if (!input.value && result) {
        if (result.warning) throw Error(result.warning)
        const text=d.querySelector('.ca-log').lastElementChild.textContent
        assert.ok(text.includes(goal) && text.includes(result.message))
        for (const entry of result.records) assert.ok(entry.trim() && text.includes(entry))
        if (result.root) assert.match(text,/已接单/)
        return {result,plan}
      }
    }
    throw Error('公司助手对话未在限定时间内返回')
  } finally {
    delete window.prepare
  }
}
