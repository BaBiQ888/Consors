import { moduleMap } from './module-map.mjs'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isEntry } from './is-entry.mjs'

const root = new URL('../', import.meta.url)
const read = (file) => readFileSync(new URL(file, root), 'utf8')
const version = JSON.parse(read('package.json')).version

// This function runs in the offline document. Only text nodes are created from repository content.
function handbook() {
  const { modules, evidence, architecture } = JSON.parse(
    document.getElementById('data').textContent,
  )
  const el = (tag, text, cls) => {
    const part = document.createElement(tag)
    if (text !== undefined) part.textContent = text
    if (cls) part.className = cls
    return part
  }
  const get = (id) => document.getElementById(id)
  const all = Object.keys(modules)
  const criteria = Object.values(evidence)
  const open = (m) => m.state !== '本机通过'
  const state = (m) => el('span', m.state, 'badge' + (open(m) ? ' warn' : ''))
  const domains = new Set(all.map((id) => modules[id].domain))
  const notes = (box, value) => {
    // Keep the referenced file paths visible in a document that can be moved independently.
    const lines = value.split(/\n\n+/)
    for (const line of lines) {
      const p = el('p')
      const tokens = line.split(/(`[^`]+`|\[[^\]]+\]\([^)]+\))/g)
      for (const s of tokens) {
        const match = s.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
        if (match) {
          const file = match[2].replace(/^(\.\.\/)+/, '')
          const code = el('code', match[1].replaceAll('`', ''))
          code.title = file
          p.append(code)
        } else if (s.startsWith('`')) p.append(el('code', s.slice(1, -1)))
        else p.append(s)
      }
      box.append(p)
    }
  }
  for (const d of domains) get('domain').append(new Option(d, d))
  for (const [n, caption] of [
    [all.length, '模块'],
    [criteria.length, '验收条件'],
    [criteria.filter((c) => !open(c)).length, '本机通过'],
    [criteria.filter(open).length, '待复验'],
  ]) {
    const item = el('div')
    item.append(el('strong', String(n)), el('span', caption))
    get('numbers').append(item)
  }
  const q = get('q'),
    domain = get('domain'),
    todo = get('todo'),
    list = get('list'),
    detail = get('detail')
  const search = new Map(
    all.map((id) => [
      id,
      JSON.stringify([id, modules[id], modules[id].criteria.map((a) => evidence[a])]).toLowerCase(),
    ]),
  )
  let current = ''
  function reset() {
    q.value = ''
    domain.value = ''
    todo.checked = false
  }
  function pick(id) {
    if (location.hash !== '#' + id) location.hash = id
    paint(id)
    if (window.matchMedia?.('(max-width: 760px)').matches) detail.scrollIntoView()
  }
  function links(parent, caption, ids) {
    if (!ids.length) return
    const row = el('div', undefined, 'links')
    row.append(el('span', caption))
    for (const id of ids) {
      const button = el('button', id + ' ' + modules[id].title, 'jump')
      button.onclick = () => {
        reset()
        pick(id)
      }
      row.append(button)
    }
    parent.append(row)
  }
  function section(caption) {
    const body = el('section')
    body.append(el('h2', caption))
    detail.append(body)
    return body
  }
  function draw(id) {
    detail.replaceChildren()
    detail.scrollTop = 0
    const m = modules[id]
    if (!m) {
      detail.append(
        el('h2', '没有匹配的模块'),
        el('p', '可尝试输入 M68、A90、插件或 shared/domain/office/model.ts。'),
      )
      return
    }
    const line = el('div', undefined, 'line')
    line.append(el('span', m.domain), state(m))
    detail.append(line, el('h1', id + '　' + m.title))
    const spec = el('div', undefined, 'spec')
    notes(spec, m.story)
    notes(spec, m.scope.replace(/。$/, '') + '。' + m.boundary)
    detail.append(spec)
    const code = section('实现分层')
    filesIn(
      code,
      m.files.filter((path) => implementation[path]),
    )
    const map = section('模块关联')
    links(map, '修改时一并核对', m.related)
    links(
      map,
      '引用本模块',
      all.filter((k) => modules[k].related.includes(id)),
    )
    map.append(el('small', '按业务关系整理。源文件的实际依赖可用下方命令反查。'))
    const checks = section('验收与复验')
    for (const a of m.criteria) {
      const c = evidence[a],
        card = el('article', undefined, open(c) ? 'pending' : '')
      const row = el('div', undefined, 'line')
      row.append(el('h3', a + '　' + c.scenario), state(c))
      card.append(row)
      notes(card, c.condition)
      card.append(el('small', '核验记录'))
      notes(card, c.proof)
      if (!['—', '无', '无。'].includes(c.gap)) {
        card.append(el('small', open(c) ? '仍需复验' : '验证范围'))
        notes(card, c.gap)
      }
      card.append(el('small', 'docs/acceptance/' + c.file))
      checks.append(card)
    }
    const plan = section('技术设计')
    for (const [heading, body] of m.plan) {
      plan.append(el('h3', heading))
      notes(plan, body)
    }
    const files = section('实现与回归')
    files.append(
      el('small', '代码与文档位于源码包中'),
      el('pre', m.files.join('\n') + '\n' + m.folder + '{spec,plan,tasks}.md'),
    )
    files.append(
      el('small', '按 agent.md 分模块回归，每次只选一个模块的相关用例。候选测试文件如下。'),
      el('pre', m.tests.join('\n')),
      el('small', '在仓库根目录先查影响范围，按需单独构建。替换示例中的用例名与文件名。'),
      el(
        'pre',
        'npm run impact -- ' +
          m.files[0] +
          "\nnode --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs",
      ),
    )
  }
  const { layers, files: implementation, routes } = architecture
  function selectView(show) {
    get('architecture').setAttribute('aria-pressed', String(show))
    get('catalog').setAttribute('aria-pressed', String(!show))
    get('q').closest('.tools').hidden = show
  }
  function filesIn(box, items) {
    for (const path of items) {
      if (!implementation[path]) {
        box.append(el('pre', path))
        continue
      }
      const b = el('button', path, 'codeLink')
      b.onclick = () => architecturePage(implementation[path].layer, path)
      box.append(b)
    }
  }
  function sessionGuide() {
    const guide = section('员工会话与服务性能')
    guide.id = 'sessionGuide'
    guide.append(
      el(
        'p',
        '同一员工的私聊、会议、项目返工和自主派工共用一个会话，逐轮执行。不同员工可以并行。只有已确认的偏好跨单沿用，原文留在本单。',
      ),
    )
    function figures(entries) {
      const row = el('div', undefined, 'figures')
      for (const [label, value] of entries) {
        const item = el('div')
        item.append(el('small', label), el('strong', value))
        row.append(item)
      }
      return row
    }
    guide.append(
      figures([
        ['参与员工', '16 人'],
        ['累计执行', '10240 轮'],
        ['并发峰值', '8'],
        ['结束时排队', '0'],
      ]),
    )
    const samples = [
      [
        '员工看板 · 32 份工作单',
        [
          ['完整看板', '965801 B'],
          ['只查一人', '303 B'],
          ['未变化', '167 B'],
          ['仅刷新会话', '2429 B'],
        ],
      ],
      [
        '值班账本 · 2 万条回执',
        [
          ['首次读取', '2762815 B'],
          ['未变化', '97 B'],
          ['补账回包', '440 B'],
          ['单票轮询', '149 B'],
        ],
      ],
      [
        '历史回执 · 20001 条',
        [
          ['每页摘要', '20 条'],
          ['首页响应', '2883 B'],
          ['最大请求量', '50 条'],
          ['响应上限', '64 KiB'],
        ],
      ],
    ]
    const choices = el('div', undefined, 'tabs')
    choices.setAttribute('role', 'group')
    choices.setAttribute('aria-label', '切换接口样本')
    const response = el('div')
    response.setAttribute('aria-live', 'polite')
    for (const [label, values] of samples) {
      const choice = el('button', label)
      choice.onclick = () => {
        for (const button of choices.children)
          button.setAttribute('aria-pressed', String(choice === button))
        response.replaceChildren(figures(values))
      }
      choices.append(choice)
    }
    choices.firstChild.click()
    guide.append(
      choices,
      response,
      el('small', '本机合成样本 · B 表示接口响应正文的字节数。实际大小随工作单和回执内容变化。'),
    )
    const more = el('details')
    more.append(
      el('summary', '查看模块、源码与离线范围'),
      el(
        'p',
        '会话按客户端、公司和员工隔离。离线版把轮次和偏好保存在本机工作区，不自动同步到服务版。模型、工具和资料仍按单授权。',
      ),
    )
    more.append(
      el(
        'p',
        '会话短测用 8 名员工运行 512 批，共 12288 轮。结束时执行、等待和取消监听均为零。历史浏览独立分页，首次公司同步及本地存档仍需完整账本。',
      ),
    )
    more.append(
      el(
        'p',
        '多人并行复核时，负责人可一次向 2 至 4 位同事分别提问。等待期间可以处理其他任务，收齐回复后再汇总。',
      ),
    )
    more.append(
      el(
        'p',
        '员工提出分歧后，负责人可以只改派争议项，保留其他答复。在自主派工中载入协商示例，查看两版分工及对应的回信。',
      ),
    )
    links(more, '工作入口', ['M2', 'M3', 'M4', 'M5', 'M16', 'M29'])
    links(more, '调度与存储', ['M68', 'M72', 'M73', 'M74', 'M75', 'M76', 'M77', 'M78', 'M79', 'M79.5', 'M80', 'M81', 'M82', 'M83', 'M84', 'M85', 'M86', 'M87', 'M88', 'M89', 'M90', 'M91', 'M92', 'M93', 'M94', 'M95', 'M96', 'M97', 'M98', 'M99', 'M100', 'M50'])
    const source = el('p', '源码包中的设计说明　')
    source.append(el('code', 'docs/architecture/unified-sessions.md'))
    more.append(source)
    filesIn(
      more,
      [
        'frontend/modules/employees/views/SessionNotice.tsx',
        'frontend/modules/employees/views/HarnessDesk.tsx',
        'shared/domain/office/sessions.ts',
        'backend/src/modules/employees/application/sessions.ts',
        'backend/src/modules/employees/application/commands.ts',
        'backend/src/modules/employees/application/messages.ts',
        'backend/src/modules/employees/application/plan-work.ts',
        'backend/src/modules/employees/application/plan-journal.ts',
        'frontend/modules/employees/views/NegotiationProgress.tsx',
        'backend/src/modules/employees/adapters/review-sources.ts',
        'backend/src/modules/employees/application/recovery.ts',
        'backend/src/modules/employees/adapters/sessions.ts',
        'backend/src/modules/workforce/application/duty.ts',
        'backend/src/modules/workforce/application/history.ts',
        'frontend/modules/platform/application/briefing.ts',
        'backend/src/modules/tools/workspace.ts',
      ].filter((file) => implementation[file]),
    )
    guide.append(more)
  }
  function architecturePage(i = -1, path = '') {
    selectView(true)
    list.replaceChildren()
    detail.replaceChildren()
    detail.scrollTop = 0
    get('total').textContent =
      Object.keys(implementation).length +
      ' 个源文件 · ' +
      Object.keys(routes).length +
      ' 个 HTTP 接口'
    for (const [n, layer] of [{ label: '整体架构', files: [] }, ...layers].entries()) {
      const button = el('button', undefined, 'layer')
      button.append(el('span', layer.label), el('span', n ? String(layer.files.length) : '总览'))
      if (n - 1 === i) button.setAttribute('aria-current', 'true')
      button.onclick = () => architecturePage(n - 1)
      list.append(button)
    }
    if (i < 0) {
      detail.append(
        el('h1', '前后端如何协作'),
        el(
          'p',
          '网页和 API 可在两份独立目录里运行。按左侧分层浏览文件，点击文件查看直接依赖、引用它的代码与关联设计。',
        ),
      )
      const overview = el('div', undefined, 'flow')
      overview.append(
        el('b', '本机双进程'),
        el('div', '浏览器 → 网页宿主 4399 → API 4398 → 业务用例 → 账本与工具'),
      )
      links(overview, '员工自主工作', ['M68', 'M69', 'M70', 'M71', 'M72', 'M73', 'M74', 'M75', 'M76', 'M77', 'M78', 'M79', 'M80', 'M81', 'M82', 'M83', 'M84', 'M85', 'M86', 'M87', 'M88', 'M89', 'M90', 'M91', 'M92', 'M93', 'M94', 'M95', 'M96', 'M97', 'M98', 'M99', 'M100'])
      links(overview, '组织派单与计费', ['M59', 'M60', 'M61'])
      links(overview, '交付与回放', ['M63', 'M64', 'M65', 'M66', 'M67'])
      detail.append(overview)
      const searchBox = section('按文件名或路径查找')
      const filter = el('input')
      filter.type = 'search'
      filter.placeholder = '输入 scheduler、billing 或 frontend/app'
      filter.setAttribute('aria-label', '搜索源文件')
      const results = el('div')
      filter.oninput = () => {
        results.replaceChildren()
        if (!filter.value.trim()) return
        const matches = Object.keys(implementation).filter((k) =>
          k.toLowerCase().includes(filter.value.trim().toLowerCase()),
        )
        results.append(el('small', matches.length + ' 个匹配文件'))
        filesIn(results, matches)
      }
      searchBox.append(filter, results)
      sessionGuide()
      const auth = section('接口边界')
      auth.append(
        el(
          'p',
          '网页请求由传输层携带当前凭据。工作节点和支付回调走独立身份验证，网页宿主拒绝转发。',
        ),
      )
      auth.append(el('pre', Object.values(routes).join('\n')))
      return
    }
    const layer = layers[i]
    if (!path) {
      detail.append(el('h1', layer.label), el('p', layer.description))
      filesIn(section('源文件'), layer.files)
    } else {
      const f = implementation[path]
      const back = el('button', '← ' + layer.label, 'jump')
      back.onclick = () => architecturePage(i)
      detail.append(back, el('h2', path), el('p', layer.description))
      if (f.modules.length) links(detail, '设计引用', f.modules)
      detail.append(el('pre', 'npm run impact -- ' + path))
      for (const [label, entries] of [
        ['运行时直接依赖', f.runtime],
        ['仅类型依赖', f.imports.filter((x) => !f.runtime.includes(x))],
        ['哪些文件引用了它', f.callers],
      ]) {
        const box = section(label + ' · ' + entries.length)
        filesIn(box, entries)
      }
    }
  }
  get('architecture').onclick = () => architecturePage()
  get('catalog').onclick = () => paint(current)
  function paint(preferred) {
    selectView(false)

    const term = q.value.trim().toLowerCase()
    const num = term.match(/^([ma])0*(\d+(?:\.5)?)$/)
    const result = all.filter((id) => {
      const m = modules[id]
      if ((domain.value && domain.value !== m.domain) || (todo.checked && !open(m))) return false
      if (num)
        return num[1] === 'm'
          ? id === 'M' + Number(num[2])
          : m.criteria.includes('A' + String(Number(num[2])).padStart(2, '0'))
      return search.get(id).includes(term)
    })
    current = result.includes(preferred) ? preferred : result[0]
    get('total').textContent = '显示 ' + result.length + ' / ' + all.length + ' 个模块'
    const top = list.scrollTop
    list.replaceChildren()
    let selected
    for (const id of result) {
      const m = modules[id],
        b = el('button')
      b.append(el('span', id, 'id'), el('span', m.title))
      if (open(m)) b.append(el('span', '待验', 'tag'))
      if (current === id) {
        b.setAttribute('aria-current', 'true')
        selected = b
      }
      b.onclick = () => pick(id)
      list.append(b)
    }
    list.scrollTop = top
    if (
      selected &&
      (selected.offsetTop < list.scrollTop ||
        selected.offsetTop + selected.offsetHeight > list.scrollTop + list.clientHeight)
    )
      list.scrollTop = selected.offsetTop - list.clientHeight / 3
    draw(current)
  }
  q.oninput = domain.onchange = todo.onchange = () => paint(current)
  get('reset').onclick = () => {
    reset()
    paint(current)
  }
  window.onhashchange = () => {
    const id = location.hash.slice(1)
    if (!id) {
      architecturePage()
      return
    }
    if (current !== id || get('architecture').getAttribute('aria-pressed') === 'true') {
      reset()
      paint(id)
    }
  }
  if (location.hash) paint(location.hash.slice(1))
  else architecturePage()
}

export function renderIndex() {
  const data = JSON.parse(read('specs/catalog.json'))
  data.architecture = moduleMap(data)
  for (const m of Object.values(data.modules)) {
    m.plan = read(m.folder + 'plan.md')
      .split(/^## /m)
      .slice(1)
      .map((s) => {
        const i = s.indexOf('\n')
        return [s.slice(0, i).trim(), s.slice(i + 1).trim()]
      })
  }
  const json = JSON.stringify(data).replaceAll('<', '\\u003c')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Consors · 模块设计与验收</title>
<style>
*{box-sizing:border-box}
:root{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#17332f;background:#f6f7f4;font-size:15px;--line:#dbe5e1;--accent:#026954}
body{margin:0}
header,.line,.links,footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{background:#102f2a;color:white;padding:21px 4vw}
.brand{font-size:22px;font-weight:650;letter-spacing:.5px}
.brand small{color:#a0d1be;font-size:13px;font-weight:500;letter-spacing:0;display:block;margin-top:4px}
#numbers{display:flex;gap:clamp(16px,3vw,48px);color:#c4dad2}
#numbers strong{font-size:25px;font-variant-numeric:tabular-nums;color:white;display:block}
#numbers div:last-child strong{color:#ffcc81}
#numbers span{font-size:12px}
main{display:grid;grid-template-columns:minmax(275px,26%) minmax(0,1fr);margin:auto;max-width:1420px;background:white;height:calc(100dvh - 94px)}
aside{display:flex;flex-direction:column;min-height:0;border-right:1px solid var(--line);background:#fafbf9}
nav{overflow:auto;position:relative;flex:1;padding:4px 12px 18px}
.tools{padding:18px}
button,input,select{font:inherit;color:inherit}
button{cursor:pointer;background:none;border:0;color:var(--accent);text-align:left}
button:hover,nav button:hover{background:#ebf4ee}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #11866f}
input[type=search],select{width:100%;background:white;border:1px solid #c5d6cd;border-radius:7px;padding:10px 12px;margin-bottom:11px;font-size:14px}
input[type=checkbox]{accent-color:var(--accent);vertical-align:middle}
label,.tools button{font-size:14px}
#total,small{color:#627770;font-size:13px}
#total{padding:0 20px 10px;border-bottom:1px solid var(--line)}
nav button{width:100%;display:grid;grid-template-columns:40px 1fr auto;color:inherit;align-items:center;padding:12px 10px;font-size:14px;border-radius:6px}
nav button[aria-current]{color:#055041;background:#dceee7;font-weight:650}
.id{color:#416f65;font-variant-numeric:tabular-nums}
.tag{color:#995114;font-size:12px}
#detail{overflow:auto;padding:30px clamp(22px,5vw,96px) 80px;overflow-wrap:anywhere}
#detail>.line {color:var(--accent);font-weight:600}
h1{font-size:clamp(25px,3vw,35px);margin:12px 0 20px;line-height:1.4}
h2{margin:0 0 15px;font-size:20px}
h3{margin:18px 0 8px;font-size:16px}
p{line-height:1.85;color:#304741;margin:7px 0 13px}
.spec p:first-child{font-size:17px;font-weight:500}
section{border-top:1px solid var(--line);padding-top:21px;margin-top:24px}
.links{justify-content:flex-start;flex-wrap:wrap;gap:7px;margin-bottom:10px}
.links span{font-size:13px;color:#536963;min-width:98px}
.jump{border-radius:6px;border:1px solid #cce0d8;padding:7px 10px;font-size:14px}
.badge{font-size:12px;font-weight:600;padding:5px 10px;color:#00624a;background:#dcf4ec;border-radius:20px;white-space:nowrap}
.badge.warn{color:#8d4608;background:#ffedcf}
article{padding:20px;border:1px solid var(--line);border-radius:10px;margin-top:14px}
article.pending{border-color:#eacf9c;background:#fffcf6}
article h3{margin:0}
article p{font-size:14px}
article small{font-size:12px;font-weight:600}
code,pre{font: .93em/1.75 ui-monospace,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
code{color:var(--accent);background:#f1f5f2;border-radius:4px;padding:2px 4px}
pre{background:#f0f4f2;border-radius:6px;padding:14px;font-size:13px;user-select:all}
@media(max-width:760px){
header{align-items:flex-start;flex-direction:column;padding:15px 18px}
.brand{font-size:18px}
#numbers{width:100%;justify-content:space-between}
#numbers strong{font-size:21px}
main{display:block;height:auto}
aside{height:355px;border-bottom:1px solid var(--line)}
.tools{padding:14px 18px 10px}
#detail{padding:24px 18px 44px;overflow:visible}
article{padding:14px}
}
@media print{aside,header{display:none}main,#detail{display:block;height:auto;overflow:visible;padding:0}article{break-inside:avoid}}
.tabs{display:flex;gap:4px;margin:0 16px 12px;padding:3px;border-radius:8px;background:#eaf1ed}
.tabs button{flex:1;text-align:center;font-weight:550;border-radius:6px;padding:8px 0;font-size:14px}
.tabs button[aria-pressed=true]{background:white;box-shadow:0 1px 3px #17332f22}
#list .layer{display:flex;justify-content:space-between}
#list .layer span:last-child{font-size:12px}
#detail .codeLink{font:13px/1.45 ui-monospace,Menlo,monospace;display:block;width:100%;overflow-wrap:anywhere;border-bottom:1px solid #e0ebe5;padding:9px 3px}
#detail .codeLink:after{content:'  ↗';opacity:.6}
#detail .flow{border-radius:12px;background:#ecf4ef;padding:20px;line-height:2.1;margin:20px 0}
.flow b{display:block;color:#04634f;margin-bottom:4px}
#detail .flow button{background:white}
#detail input{max-width:100%}
#sessionGuide .figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,118px),1fr));gap:6px;margin-bottom:8px}
#sessionGuide .figures>div{background:#f3f7f4;border-radius:7px;padding:9px 13px}
#sessionGuide strong{display:block;color:var(--accent);font-size:17px;font-variant-numeric:tabular-nums;margin-top:3px}
#sessionGuide .tabs{margin:14px 0 7px}
#sessionGuide .tabs button{padding:7px}
#sessionGuide summary{cursor:pointer;color:var(--accent);font-weight:600;margin-top:12px}
@media(max-width:760px){aside{height:410px}}
</style>
</head>
<body>
<header><div class="brand">Consors　模块设计与验收<small>v${version}　·　离线手册</small></div><div id="numbers"></div></header>
<main>
<aside>
<div class="tools">
<input type="search" id="q" aria-label="搜索模块、验收编号或代码文件" placeholder="搜 M68、A90、插件或文件名">
<select id="domain" aria-label="按业务领域筛选"><option value="">全部业务领域</option></select>
<div class="line"><label><input type="checkbox" id="todo"> 只看待复验</label><button id="reset">清除筛选</button></div>
</div>
<div class="tabs"><button id="architecture">架构与依赖</button><button id="catalog">模块设计</button></div><div aria-live="polite" id="total"></div>
<nav aria-label="模块目录" id="list"></nav>
</aside>
<div id="detail" tabindex="0" role="region" aria-label="模块详情"><noscript>请用浏览器打开本地手册并启用脚本，或在源码包中打开 specs/README.md。</noscript></div>
</main>
<script type="application/json" id="data">${json}</script>
<script>(${handbook.toString()})()</script>
</body>
</html>\n`
}
if (isEntry(import.meta.url)) {
  const output = new URL('dist/Consors-v' + version + '-模块设计与验收.html', root)
  mkdirSync(new URL('dist/', root), { recursive: true })
  writeFileSync(output, renderIndex())
  console.log(fileURLToPath(output))
}
