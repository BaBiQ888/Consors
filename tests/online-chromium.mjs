// Test the compiled page's native browser effects in a disposable Chromium
// profile. Route only this test's page and JSON POSTs to the actual gateway.
import { chromium } from '../vendor/playwright-core/index.mjs'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

async function attachment(context,op) {
  const sheet=await context.newPage()
  try {
    if (op==='18/preview') {
      await sheet.setContent('<h1>Open day manual</h1><p>'+randomBytes(5).toString('hex')+'</p>')
      return {name:'手册.pdf',mimeType:'application/pdf',buffer:await sheet.pdf()}
    }
    // Asymmetric source with different left and right bands. A clockwise
    // quarter turn yields red above blue, with transposed dimensions.
    await sheet.setViewportSize({width:80,height:40})
    await sheet.setContent('<body style="background:linear-gradient(to right,red 50%,blue 50%)">')
    return {name:'色卡.png',mimeType:'image/png',buffer:await sheet.screenshot()}
  } finally { await sheet.close() }
}

async function rotated(page,download) {
  if (download?.suggestedFilename()!=='色卡-旋转.png' || await download.failure()) return false
  const bytes=await readFile(await download.path())
  return page.evaluate(async bytes=>{
    const image=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}))
    if (image.width!==40 || image.height!==80) return false
    const canvas=document.createElement('canvas')
    const paint=canvas.getContext('2d')
    paint.drawImage(image,0,0)
    return paint.getImageData(20,20,1,1).data.join()==='255,0,0,255' &&
      paint.getImageData(20,60,1,1).data.join()==='0,0,255,255'
  },[...bytes])
}

// A new test browser has no other tabs or print jobs. Only dismiss its
// preview through Chrome's Cancel control. Never select a printer or submit.
export async function cancelTestPrint(session,row) {
  const end=Date.now()+18000
  let dialog
  while(Date.now()<end) {
    const {targetInfos}=await session.send('Target.getTargets')
    const previews=targetInfos.filter(t=>t.type==='page' && t.url.startsWith('chrome://print/'))
    if(previews.length>1) throw Error('测试浏览器打开了多份打印预览')
    if(previews.length) {dialog=previews[0];break}
    await delay(150)
  }
  if(!dialog) throw Error('未检测到真实打印预览')
  await delay(1800)
  const {sessionId}=await session.send('Target.attachToTarget',{targetId:dialog.targetId,flatten:false})
  function cancel() {
    if(location.protocol!=='chrome:' || location.host!=='print') return false
    const buttons=[]
    function walk(root) {
      buttons.push(...root.querySelectorAll('cr-button.cancel-button'))
      for(const el of root.querySelectorAll('*')) if(el.shadowRoot) walk(el.shadowRoot)
    }
    walk(document)
    if(buttons.length!==1 || buttons[0].disabled || !buttons[0].getBoundingClientRect().width) return false
    buttons[0].click()
    return true
  }
  const expression='('+cancel.toString()+')()'
  let id=0, clicked=false
  const observe=event=>{
    if(event.sessionId===sessionId && JSON.parse(event.message).result?.result?.value===true) clicked=true
  }
  session.on('Target.receivedMessageFromTarget',observe)
  try {
    while(Date.now()<end) {
      const {targetInfos}=await session.send('Target.getTargets')
      if(!targetInfos.some(t=>t.targetId===dialog.targetId)) {
        row.printPreview=clicked
        return
      }
      if(!clicked) {
        const message=JSON.stringify({id:++id,method:'Runtime.evaluate',params:{expression,returnByValue:true}})
        await session.send('Target.sendMessageToTarget',{sessionId,message})
      }
      await delay(450)
    }
    throw Error('测试打印预览未关闭')
  } finally {session.off('Target.receivedMessageFromTarget',observe)}
}

export async function inChromium({op,goal,row,state,client,origin,home,submit,hash}) {
  const print=op==='18/print'
  const notify=op==='42/notify'
  const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser=await chromium.launch({executablePath:existsSync(chrome)?chrome:chromium.executablePath(),
    headless:!print,chromiumSandbox:true,args:['--disable-background-networking','--disable-sync']})
  try {
    const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',storageState:{
      cookies:[],origins:[{origin,localStorage:[{name:'consors:duty:v1',value:client},
        {name:'consors:workspaces:v1',value:JSON.stringify(state)}]}]}})
    const doc=state.companies.find(c=>c.id===state.active)?.m18?.files.find(f=>f.versions[0].title==='任务留档')
    const content=doc?.versions[0].content.text
    if (print) assert.ok(content && doc.versions.length===1)
    const file=notify || print ? undefined : await attachment(context,op)
    const page=await context.newPage()
    // Observe the real Blob at URL creation. The compiled page's policy
    // need not permit fetching the popup URL from the opener.
    if (op==='18/preview') await page.addInitScript(()=>{
      const create=URL.createObjectURL
      const fingerprints=new Map()
      URL.createObjectURL=function(blob) {
        const url=create.call(this,blob)
        if (blob.type==='application/pdf') fingerprints.set(url,blob.arrayBuffer()
          .then(data=>crypto.subtle.digest('SHA-256',data))
          .then(buffer=>Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('')))
        return url
      }
      window.previewFingerprint=url=>fingerprints.get(url)
    })
    const session=print && await browser.newBrowserCDPSession()
    const downloads=[]
    page.on('download',item=>downloads.push(item))
    await context.route('**/*',async route=>{
      const req=route.request()
      const url=new URL(req.url())
      if(url.protocol==='blob:' && url.origin===origin) return route.continue()
      if(url.origin!==origin || url.search || url.hash) return route.abort()
      let response
      if(req.method()==='GET' && url.pathname==='/') response=home.clone()
      else if(req.method()==='POST' && req.postData()) response=await submit(url.pathname,{
        method:'POST',headers:req.headers(),body:req.postData()})
      else return route.abort()
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
    })
    const preview={'18/preview':'打开所选本机附件 · 手册.pdf','18/rotate':'下载旋转副本 · 色卡.png · 90°',
      '18/print':'打印文字稿 · 任务留档 V1','42/notify':'开启本页系统提醒'}[op]
    assert.ok(preview)
    await page.goto(origin+'/')
    const box=page.locator('.company-assistant')
    const input=box.locator('#company-request')
    if (!await input.isVisible()) {
      const launch=page.locator('button[title="公司助手"]:visible,button[aria-label="公司助手"]:visible').first()
      await launch.click({timeout:10000}).catch(async()=>{
        const status=await page.evaluate(()=>[document.title.length,document.body?.textContent?.length,
          document.querySelectorAll('button').length,!!document.querySelector('meta[name=consors-duty]'),
          document.body?.textContent?.includes('合成组织')])
        console.info('编译页状态',status)
        throw Error('浏览器未找到公司助手入口')
      })
    }
    await input.waitFor({timeout:10000})
    if (file) await box.locator('input[type=file]').setInputFiles(file)
    await input.fill(goal)
    await box.getByRole('button',{name:'发送',exact:true}).click({timeout:10000})
    const end=Date.now()+200000
    const button=box.locator('section.ca-changes > .line > button.primary')
    const latest=box.locator('.ca-log > :last-child')
    while (Date.now()<end) {
      await delay(200)
      if(await box.locator('[role=alert]').count()) {
        const text=await box.locator('[role=alert]').first().textContent()
        row.reason=row.issue ?? (text.includes('未通过校验，未提交')?'unresolved':
          text.includes('已放弃草稿')?'validation':text.includes('重复请求')?'duplicate':'alert')
        break
      }
      if(await button.isVisible()) {
        const lines=await box.locator('section.ca-changes > details > p').allTextContents()
        if(row.confirmations || row.pending.length!==1 || row.pending[0]!==op || !lines.includes(preview) ||
            (print && !lines.includes(content))) {row.reason='preview-mismatch';break}
        // The grant is confined to this ephemeral test origin and context.
        if(notify) await context.grantPermissions(['notifications'],{origin})
        row.confirmations++
        await Promise.all([button.click({timeout:25000}),print && cancelTestPrint(session,row)])
        continue
      }
      if(await input.inputValue() || !await latest.locator('.ca-goal').count() ||
          await latest.locator('.ca-goal').textContent()!==goal) continue
      const records=await latest.locator('.ca-record > p[data-receipt=true]').allTextContents()
      row.records=records.length
      row.response=hash(await latest.textContent())
      if(!row.http.length || row.incomplete || !row.http.every(status=>status===200)) row.reason='transport'
      else if(row.steps.at(-1)!=='finish' || !row.steps.includes(op) || !row.facts.includes(op) ||
          row.confirmations!==(op==='18/rotate'?0:1) || records.length!==1 || await latest.locator('.warn').count() ||
          !(await latest.locator(':scope > p:last-child').textContent({timeout:1000}))?.trim()) row.reason='not-executed'
      if(row.reason) break
      const [record]=records
      if(notify) row.saved=record==='已开启本页系统提醒，仅提示新增数量。' &&
        await page.evaluate(()=>Notification.permission==='granted')
      if(op==='18/rotate') {
        if(!downloads.length) await page.waitForEvent('download',{timeout:5000}).catch(()=>{})
        row.downloads=downloads.length
        row.saved=record.includes('已请求下载 色卡-旋转.png') && row.downloads===1 && await rotated(page,downloads[0])
      }
      if(op==='18/preview') {
        const popup=context.pages().find(p=>p!==page)
        await popup?.waitForLoadState('domcontentloaded',{timeout:7000}).catch(()=>{})
        const url=popup?.url()
        row.saved=record.includes('已请求浏览器预览 · 手册.pdf') && !!url?.startsWith('blob:'+origin+'/') &&
          await popup.evaluate(()=>document.contentType==='application/pdf' || !!document.querySelector('embed[type="application/pdf"]')) &&
          await page.evaluate(url=>window.previewFingerprint(url),url)===hash(file.buffer)
      }
      if(print) row.saved=!!row.printPreview && record.includes('已请求打印 · 任务留档')
      if(row.saved) row.ok=true
      else row.reason='state-mismatch'
      break
    }
    if(!row.ok && !row.reason) row.reason='timeout'
    return row
  } finally { await browser.close() }
}
