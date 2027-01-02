// A temporary HTTPS origin serves synthetic source documents. Only the
// network transport is scoped to the test server. The gateway, tools, TLS
// verification, document parsing and browser engine all run normally.
import assert from 'node:assert/strict'
import { createHash, randomInt, X509Certificate } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createServer, get } from 'node:https'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { join } from 'node:path'
import { createActions } from '../backend/dist/actions.js'
import { requestHandler } from '../backend/dist/http/handler.js'
import { handleBrowser } from '../backend/dist/modules/tools/research.js'
import { createDynamic, engine } from '../backend/dist/modules/tools/browser.js'
import { createWindow } from '../backend/dist/modules/tools/window.js'

const origin='https://example.org'
export function siteGoal(text) {
  return text.replaceAll('https://catalog.example.org',origin)
}

export async function openSite(t,dir,html,dependencies,scope) {
  const fee=randomInt(30,90)
  const seats=randomInt(20,80)
  const price='团队版每人每月 '+fee+' 元，按年付费。'
  const quota='限制：工作区最多 20 人。'
  const result='展厅保留名额为 '+seats
  const csv='场次,余位\n周三,'+seats
  const pages=new Map([
    ['/','<meta charset="utf-8"><title>合成展厅</title><a download href="/slots.csv">授权下载本次时段表</a>'],
    ['/info','<title>产品资料</title><p>参见附表。</p><a href="/price">团队报价表</a>'],
    ['/price',price+'\n'+quota],
    ['/catalog','<title>展厅目录</title><form action="/find"><input type="search" name="q" aria-label="搜索"></form>'+
      '<a href="/hall">查看展厅</a><table><tr><th>余位</th></tr><tr><td>16</td></tr><tr><td>'+seats+'</td></tr></table>'],
    ['/hall','<title>开放展厅</title><p>开放日接待中。</p>'],
  ])
  const certFile=join(dir,'site.pem'), keyFile=join(dir,'site.key')
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=example.org',
    '-addext','subjectAltName=DNS:example.org','-keyout',keyFile,'-out',certFile],{stdio:'ignore'})
  const cert=await readFile(certFile)
  const seen=[]
  const server=createServer({cert,key:await readFile(keyFile)},(req,res)=>{
    const url=new URL(req.url,origin)
    if (req.method!=='GET' || req.headers.host!=='example.org' || url.origin!==origin) return res.writeHead(403).end()
    if(req.url==='/slots.csv') {
      seen.push(req.url)
      return res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8',
        'Content-Disposition':'attachment; filename="slots.csv"'}).end(csv)
    }
    const term=url.searchParams.get('q')
    const page=url.pathname==='/find' && ['room','展厅'].includes(term) ?
      '<title>余位查询</title><p>'+result+'</p>' : pages.get(req.url)
    if (!page) return res.writeHead(404).end()
    seen.push(url.pathname+(term?'?q='+term:''))
    res.writeHead(200,{'Content-Type':(req.url==='/price'?'text/plain':'text/html')+'; charset=utf-8'})
    res.end(page)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
  const port=server.address().port
  const env={CONSORS_BROWSER_ORIGINS:origin,CONSORS_DYNAMIC_ORIGINS:origin,CONSORS_WINDOW_ORIGINS:origin}
  function request(opts,callback) {
    assert.equal(opts.servername,'example.org')
    assert.equal(opts.headers.Host,'example.org')
    assert.equal(opts.rejectUnauthorized,true)
    return get({...opts,hostname:'127.0.0.1',port,ca:cert},callback)
  }
  const actions=createActions(dependencies)
  const dynamic=createDynamic({env,request})
  // Use a new private Chromium profile. Route just the trusted example
  // host to this HTTPS listener, pinning this run's certificate public key.
  const pin=createHash('sha256').update(new X509Certificate(cert).publicKey
    .export({type:'spki',format:'der'})).digest('base64')
  let windowBrowser, ticket
  const personal=createWindow({env,load:settings=>{
    const {path,chromium}=engine(settings)
    return {path,chromium:{async launch(opts){
      assert.ok(opts.args.some(arg=>arg.startsWith('--host-resolver-rules=MAP example.org ')))
      const args=opts.args.filter(arg=>!arg.startsWith('--host-resolver-rules='))
      args.push('--host-resolver-rules=MAP example.org 127.0.0.1:'+port+', MAP * ~NOTFOUND',
        '--ignore-certificate-errors-spki-list='+pin)
      windowBrowser=await chromium.launch({...opts,args})
      return windowBrowser
    }}}
  }})
  const active=new Set()
  actions.handlers.browser=(data,signal)=>handleBrowser(data,signal,{env,request})
  actions.handlers.dynamic=(data,signal)=>{
    assert.equal(scope,'browsing:49')
    if (data.action!=='window') return dynamic(data,signal).then(reply=>{
      if (data.session) active.delete(data.session)
      if (reply.session) active.add(reply.session)
      return reply
    }).catch(error=>{
      if (data.session) active.delete(data.session)
      console.info('匿名浏览器', ['Chromium 启动失败','未找到','动态站点需要','已关闭会话','已停止'].find(k=>error.message?.includes(k))??'未完成')
      throw error
    })
    assert.ok(['list','open','receive','close'].includes(data.op))
    if(data.op==='open') assert.equal(data.origin,origin)
    return personal(data,signal).then(reply=>{
      if(reply.ticket) ticket=reply.ticket
      if(reply.closed) ticket=undefined
      return reply
    })
  }
  let cleared=false
  return {
    handle:requestHandler(dependencies.settings,html,actions,true,true),
    async authorizeDownload() {
      // The only owner interaction on the synthetic site is consent to
      // release today's source file. The production window handles the download.
      assert.ok(ticket && windowBrowser?.isConnected())
      const [page]=windowBrowser.contexts()[0].pages()
      assert.equal(page.url(),origin+'/')
      await Promise.all([page.waitForEvent('download',{timeout:8000}),
        page.getByRole('link',{name:'授权下载本次时段表',exact:true}).click({timeout:8000})])
      assert.ok(seen.includes('/slots.csv'))
    },
    approve(op,lines) {
      if(op==='49/window') return lines.includes(origin) && lines.includes('开启专用窗口 · 本人登录与操作，最长十分钟')
      if(op==='49/receive') return lines.includes(origin) && lines.includes('读取最新 CSV，替换上次预览')
      if(op==='49/save') return lines.includes('专用窗口 CSV · 新建文档 展厅时段') && lines.some(l=>l.includes(csv))
      return true
    },
    async settled() {
      if(ticket) await personal({action:'window',op:'close',ticket,confirmed:true}).catch(()=>{})
      if(windowBrowser?.isConnected()) await windowBrowser.close()
      // Cleanup only. This runs after evidence is sealed and never counts
      // as a user-requested close, even if pagehide was not delivered.
      for (const session of active)
        await dynamic({action:'close',confirmed:true,session}).catch(()=>{})
      active.clear()
    },
    observe(op,v) {
      switch (op) {
        case '36/sites': case '45/sites': case '49/sites': return v?.length===1 && v[0]===origin
        case '36/history': return cleared ? v?.length===0 :
          !!v?.some?.(s=>s.id && s.title==='产品资料' && s.links===1) &&
          (!seen.includes('/price') || v.some(s=>s.id && s.lines===2))
        case '36/links': return v?.items?.[0]?.label==='团队报价表'
        case '45/history': return !!v?.some?.(p=>p.id && p.title==='展厅目录' && p.tables[0]?.rows===2)
        case '45/links': return v?.items?.[0]?.label==='查看展厅'
        case '45/forms': return v?.length===1 && v[0].fields?.length===1
        case '45/next': return v?.action==='extract' && v.table===1 && v.rows==='1,2'
        case '49/status': return v?.ready===true && v.sites?.length===1 && v.sites[0]===origin
        case '49/controls': return !!v?.some?.(control=>control.kind==='search' && control.label==='搜索')
        default: return v?.staged===true
      }
    },
    receipt(op,record,c) {
      const versions=c.m18?.files.flatMap(f=>f.versions)??[]
      const doc=title=>versions.find(v=>v.title===title && v.content.kind==='docx')?.content.text
      const match=(path,text)=>seen.at(-1)===path && record.includes(text)
      switch (op) {
        case '36/read': return match('/info','产品资料')
        case '36/follow': return match('/price',price) && record.includes(quota)
        case '36/collect': {
          const text=doc('报价')
          console.info('摘录核对',!!text,!!text?.includes(price),!!text?.includes('[1:1]'),!!text?.includes('/price'))
          return !!text?.includes('[1:1] '+price) && text.includes(origin+'/price') && !text.includes(quota)
        }
        case '36/clear': return cleared=record==='已清空网页快照。'
        case '-1/produce': {
          const run=c.m13?.runs?.[0]
          const products=versions.filter(v=>v.source==='调研交付 · 新款说明 · '+run?.id)
          const report=products.find(v=>v.content.kind==='docx')?.content.text
          const deck=products.find(v=>v.content.kind==='pptx')?.content.slides
          console.info('调研核对',run?.calls,products.length,!!report?.includes(price),!!report?.includes(quota),
            !!report?.includes(String(fee*60)),!!deck?.some(s=>s.body.includes(String(fee*60))))
          return run?.calls===0 && !!run.id && record.endsWith(run.id) && products.length===2 &&
            c.tasks.some(job=>job.state==='review' && job.work?.body && report?.includes('团队工作单')) &&
            report.includes(price) && report.includes(quota) && report.includes('按 5 人使用 12 个月估算 '+(fee*60)+' 元') &&
            !!deck?.some(s=>s.body.includes(String(fee*60)))
        }
        case '45/open': case '49/open': return match('/catalog','展厅目录')
        case '45/follow': return match('/hall','开放展厅')
        case '45/submit': return match('/find?q=room',result)
        case '45/extract': return !!doc('展厅余位')?.includes('第 2 行') && doc('展厅余位').includes(String(seats))
        case '49/step': return match('/find?q=展厅',result)
        case '49/export': return doc('展厅查询')?.includes(result)===true
        case '49/window': return !!ticket && seen.includes('/') && windowBrowser?.isConnected()===true &&
          record.startsWith('已打开专用窗口 · '+origin)
        case '49/receive': return seen.includes('/slots.csv') && record==='本人下载的 CSV\n'+csv
        case '49/save': return doc('展厅时段')===csv
        case '49/close': return record==='已关闭浏览器会话。'
      }
    },
  }
}
