import { destination, selectRows, type Snapshot } from '../../knowledge/application/webResearch'

export const fair = 'https://fair.example'
export const demoGoal = '搜索「设计」，语言选中文，进入设计开放日，提取场次和余位并下载表格。'
export type Field = {
  key: string
  label: string
  required: boolean
  options?: { value: string; label: string }[]
}
export type Form = { action: string; fields: Field[] }
export type Link = { url: string; label: string; file: boolean }
export type Table = { name: string; head: string[]; rows: string[][] }
export type View = {
  title: string
  url: string
  links: Link[]
  forms: Form[]
  tables: Table[]
  rows: string[]
  file?: string
  limited: boolean
  rejected: number
}
export type Output = { name: string; body: string; csv: boolean; summary?: string }
export type Step =
  | { kind: 'search'; index: number; values: string[]; url: string }
  | { kind: 'link'; link: Link }
  | { kind: 'extract'; table: number; selected: number[] }
  | { kind: 'file' }
  | { kind: 'stop'; reason: string }

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
function clean(text: string | null) {
  return (text || '')
    .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
function short(text: string | null, limit = 80) {
  return clean(text)
    .slice(0, limit)
    .replace(/[\ud800-\udbff]$/, '')
}
const query = /^(?:q|query|s|search|keywords?)$/
const sensitive =
  /(?:口令|密码|验证码|密钥|凭证|账号|邮箱|电话|手机|住址|身份证|银行卡|信用卡|登录|令牌|[\x00-\x1f\x7f@\u200b-\u200f\u202a-\u202e\u2066-\u2069]|\d{10}|(?:sk-|ghp_|github_pat_)|token|password|passport|secret|session|cookie|key[=：:]|authorization|bearer\s|api[_-]?key|sign[ _-]?in|login|phone|email|credit[ _-]?card|one.time.code)/i
function safe(value: string) {
  return (
    value.length <= 120 &&
    !!value.trim() &&
    !sensitive.test(value.normalize('NFKC')) &&
    !/(?:https?:|www\.|%[\da-f]{2}|[a-z0-9_+/=-]{32})/i.test(value)
  )
}
export function address(value: string, origins: string[], base?: string) {
  const canonical = destination(value, origins, base)
  if (!canonical) return ''
  const url = new URL(canonical)
  try {
    const path = decodeURIComponent(url.pathname).normalize('NFKC')
    if (
      sensitive.test(path) ||
      /%[0-9a-f]{2}|(?:^|\/)(?:logout|delete|remove|purchase|checkout|confirm|unsubscribe|submit)(?:\/|$)/i.test(
        path,
      )
    )
      return ''
    for (const val of url.searchParams.values()) if (!safe(val)) return ''
    return canonical
  } catch {
    return ''
  }
}

// Only explicitly represented, public GET controls are rebuilt. The original
// form never becomes interactive. No hidden values, targets or events survive.
function formOf(node: Element, page: string, base: string): Form | undefined {
  const action = address(
    node.getAttribute('action') || new URL(page).pathname,
    [new URL(page).origin],
    base,
  )
  if (
    !action ||
    new URL(action).search ||
    (node.getAttribute('method') || 'GET').toUpperCase() !== 'GET' ||
    node.matches('[onsubmit],[onreset],[target],[hidden],[inert]') ||
    node.querySelector(
      '[formaction],[formmethod],[formtarget],[form],[onclick],textarea,[disabled],[readonly],[hidden],[multiple],[contenteditable]',
    ) ||
    sensitive.test(clean(node.textContent))
  )
    return
  const fields: Field[] = []
  const labels = [...node.querySelectorAll('label[for]')]
  for (const input of node.querySelectorAll('input,select,button')) {
    const key = input.getAttribute('name') || ''
    const type = (input.getAttribute('type') || 'text').toLowerCase()
    if (!key && (input.tagName === 'BUTTON' || (input.tagName === 'INPUT' && type === 'submit')))
      continue
    if (
      !/^(q|s|query|search|keywords?|lang|page|p)$/.test(key) ||
      fields.some((f) => f.key === key || (query.test(f.key) && query.test(key)))
    )
      return
    const label = short(
      input.getAttribute('aria-label') ||
        labels.find((l) => input.id && l.getAttribute('for') === input.id)?.textContent ||
        input.closest('label')?.firstChild?.textContent ||
        input.getAttribute('placeholder') ||
        key,
      45,
    )
    if (
      sensitive.test(
        [
          label,
          input.id,
          input.getAttribute('autocomplete'),
          input.getAttribute('placeholder'),
          input.getAttribute('title'),
        ].join(' '),
      )
    )
      return
    const field: Field = {
      key,
      label: label || key,
      required: input.hasAttribute('required') || query.test(key),
    }
    if (input.tagName === 'SELECT') {
      const options = [...input.querySelectorAll('option')]
      if (!options.length || options.length > 40) return
      field.options = []
      for (const option of options) {
        const value = option.getAttribute('value') ?? clean(option.textContent)
        if (!value) continue
        const title = clean(option.textContent) || value
        if (!safe(value) || !safe(title) || field.options.some((o) => o.value === value)) return
        field.options.push({ value, label: title })
      }
      if (!field.options.length) return
    } else if (input.tagName !== 'INPUT' || !['text', 'search', 'number'].includes(type)) return
    fields.push(field)
  }
  if (fields.some((f) => query.test(f.key)) && fields.length <= 4) return { action, fields }
}

export function submission(form: Form, values: string[], page: string) {
  const target = new URL(form.action)
  check(!target.search && form.fields.length === values.length, '表单已变化，请重新填写。')
  form.fields.forEach(({ key, required, options }, i) => {
    const v = values[i].trim()
    if (!required && !v) return
    check(
      safe(v) && (!options || options.some((o) => o.value === v)),
      '请核对必填项，不可发送密钥、个人信息或链接。',
    )
    if (key === 'page' || key === 'p') check(/^[1-9]\d{0,3}$/.test(v), '页码仅支持 1 至 9999。')
    if (key === 'lang')
      check(/^[a-z]{2,3}(?:[-_][a-z]{2,8})?$/i.test(v), '请填写语言代码，如 zh 或 en。')
    target.searchParams.set(key, v)
  })
  const url = address(target.href, [new URL(page).origin])
  check(url, '查询地址超出允许范围，已停止。')
  return url
}

function readTable(el: Element, index: number): Table | undefined {
  if (el.querySelector('table,[colspan],[rowspan]')) return
  const data = [...el.querySelectorAll('tr')].map((row) =>
    [...row.children].filter((c) => /^(?:TD|TH)$/.test(c.tagName)).map((c) => clean(c.textContent)),
  )
  if (
    data.length < 2 ||
    data.length > 101 ||
    !data[0].length ||
    data[0].length > 12 ||
    data.some((row) => row.length !== data[0].length || row.some((c) => c.length > 480))
  )
    return
  const header = el.querySelector('tr')!
  const head =
    header.querySelector('th') && !header.querySelector('td')
      ? data.shift()!
      : data[0].map((_, i) => '列 ' + (i + 1))
  if (data.length > 100) return
  return {
    name:
      short(el.querySelector('caption')?.textContent || el.getAttribute('aria-label')) ||
      '表格 ' + (index + 1),
    head,
    rows: data,
  }
}

export function inspect(snapshot: Snapshot, origins: string[], attachment = false): View {
  const { url, kind, body } = snapshot
  check(
    url &&
      address(url, origins) === url &&
      (kind === 'html' || kind === 'text') &&
      typeof body === 'string' &&
      body.length <= 524288,
    '站点、内容或页长不符合要求。',
  )
  const page: View = {
    url,
    title: new URL(url).hostname,
    rows: [],
    links: [],
    forms: [],
    tables: [],
    limited: false,
    rejected: 0,
  }
  const same = [new URL(url).origin]
  function add(line: string) {
    const value = clean(line)
    if (!value) return
    if (value.length > 480 || page.rows.length >= 120) page.limited = true
    if (page.rows.length < 120) page.rows.push(short(value, 480))
  }
  if (kind === 'text') {
    check(
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(body) && body.trim(),
      '纯文本不完整或含不可见控制符，已停止。',
    )
    page.file = body
    for (const line of body.split(/\r\n?|\n/)) {
      add(line)
      if (page.rows.length >= 120) {
        page.limited = true
        break
      }
    }
  } else {
    check(!attachment, '附件未返回纯文本，已停止。')
    // The inert template is discarded here. React receives plain strings only.
    const template = document.createElement('template')
    template.innerHTML = body
    const doc = template.content
    check(doc.querySelectorAll('*').length <= 12000, '页面过于复杂，请换用更小的静态页面。')
    const baseTag = doc.querySelector('base[href]')
    const base = baseTag ? address(baseTag.getAttribute('href')!, same, url) : url
    for (const el of doc.querySelectorAll(
      '[hidden],[inert],[aria-hidden="true"],[style],input[type=hidden]',
    )) {
      if (
        el.matches('[hidden],[inert],[aria-hidden="true"],input[type=hidden]') ||
        /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(el.getAttribute('style') || '')
      ) {
        el.closest('form')?.setAttribute('inert', '')
        el.remove()
      }
    }
    for (const el of doc.querySelectorAll(
      'script,noscript,style,iframe,object,embed,svg,math,canvas,template,video,audio,base,meta,link,img',
    ))
      el.remove()
    page.title =
      short(
        doc.querySelector('title')?.textContent || doc.querySelector('h1')?.textContent || '',
      ) || page.title
    const standalone = doc.querySelector('input[form],button[form],select[form],textarea[form]')
    for (const form of doc.querySelectorAll('form')) {
      const parsed = base && !standalone && page.forms.length < 4 && formOf(form, url, base)
      if (parsed) page.forms.push(parsed)
      else page.rejected++
      form.remove()
    }
    for (const el of doc.querySelectorAll('title,input,textarea,button,select')) el.remove()
    const seen = new Set([url])
    if (base)
      for (const a of doc.querySelectorAll('a[href]')) {
        const target = address(a.getAttribute('href') || '', same, base)
        if (!target || seen.has(target) || a.hasAttribute('onclick')) continue
        if (page.links.length >= 32) {
          page.limited = true
          break
        }
        seen.add(target)
        const file =
          a.hasAttribute('download') || /\.(?:md|csv|txt)$/i.test(new URL(target).pathname)
        page.links.push({ url: target, label: short(a.textContent) || short(target), file })
      }
    else page.limited = true
    for (const t of doc.querySelectorAll('table')) {
      const model = page.tables.length < 6 && readTable(t, page.tables.length)
      if (model) {
        page.tables.push(model)
        t.remove()
      } else page.limited = true
    }
    for (const el of doc.querySelectorAll('nav,footer,aside,[role=navigation]')) el.remove()
    const section = doc.querySelector('main,[role=main]') || doc
    for (const el of section.querySelectorAll(
      'p,br,div,li,h1,h2,h3,h4,h5,h6,tr,section,article,pre,hr',
    )) {
      el.before('\n')
      el.after('\n')
    }
    for (const el of section.querySelectorAll('td,th')) el.after(' ')
    for (const line of (section.textContent || '').split('\n')) add(line)
  }
  check(
    page.rows.length || page.forms.length || page.tables.length || page.links.length,
    '未识别可操作的静态内容。脚本、登录和受限表单不会执行。',
  )
  return page
}

export function inputs(form: Form, goal: string) {
  // Only a user-provided search term may populate the query. Never inject page
  // instructions, form defaults, active workspace data or a whole task goal.
  if (!safeGoal(goal)) return form.fields.map(() => '')
  const term = (
    goal.match(/[「“"]([^」”"]{1,120})[」”"]/)?.[1] ||
    goal.match(/(?:搜索|查询|查找|检索|搜一下|search\s+)([^\s，。；,;]{1,60})/i)?.[1] ||
    ''
  ).trim()
  const page = goal.match(/第\s*([1-9]\d{0,3})\s*页/)?.[1] || ''
  return form.fields.map(({ key, options }) => {
    let v = query.test(key)
      ? term
      : key === 'lang'
        ? /中文|汉语|Chinese/i.test(goal)
          ? 'zh'
          : /英文|英语|English/i.test(goal)
            ? 'en'
            : ''
        : page
    if (options)
      v =
        options.find(
          (o) =>
            o.value === v ||
            o.label === v ||
            (key === 'lang' && v && o.value.toLowerCase().startsWith(v + '-')),
        )?.value ||
        ''
    return safe(v) ? v : ''
  })
}

function terms(goal: string) {
  const tokens = new Set<string>()
  for (const match of goal.toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g) || []) {
    if (match.length <= 2 || /^[a-z0-9]/.test(match)) tokens.add(match)
    else for (let i = 1; i < match.length; i++) tokens.add(match.slice(i - 1, i + 1))
  }
  return (text: string) => [...tokens].filter((t) => text.toLowerCase().includes(t)).length
}

export function next(page: View, goal: string, visited: string[]): Step {
  const stop = (reason: string): Step => ({ kind: 'stop', reason })
  if (!goal.trim()) return stop('请先填写目标。')
  if (!safeGoal(goal)) return stop('请移除目标中的个人信息、凭证或敏感字段。')
  if (page.file && /附件|下载|原文|\.txt/i.test(goal)) return { kind: 'file' }
  const score = terms(goal)
  const files = /附件|指南|\.txt|手册|说明文件/i.test(goal)
  const tabular = /表格|场次|余位|价格|名单|数据|对比|csv/i.test(goal)
  if (page.tables.length && tabular && !files) {
    const ranked = page.tables
      .map((t, i) => ({ i, s: score(t.name + ' ' + t.head.join(' ')) }))
      .sort((a, b) => b.s - a.s)
    if (ranked.length > 1 && ranked[0].s === ranked[1].s)
      return stop('发现多张相关表格，请手选一张。')
    const table = ranked[0].i
    return { kind: 'extract', table, selected: page.tables[table].rows.map((_, i) => i) }
  }
  if (
    visited.length < 6 &&
    !visited.some((url) => [...new URL(url).searchParams.keys()].some((key) => query.test(key)))
  ) {
    const options: Step[] = []
    for (const [index, form] of page.forms.entries()) {
      const values = inputs(form, goal)
      try {
        const url = submission(form, values, page.url)
        if (!visited.includes(url)) options.push({ kind: 'search', index, values, url })
      } catch {
        /* An unsupported field must be resolved by hand. */
      }
    }
    if (options.length > 1) return stop('有多个匹配表单，请选择要填写的表单。')
    if (options.length === 1) return options[0]
  }
  const candidates = page.links
    .filter((l) => !visited.includes(l.url) && (!l.file || files))
    .map((link) => ({ link, s: score(link.label) + (link.file && files ? 1 : 0) }))
    .filter((l) => l.s > 0)
    .sort((a, b) => b.s - a.s)
  if (candidates.length) {
    if (visited.length >= 6) return stop('已到达本轮六页上限，请核对当前页面。')
    if (candidates[1]?.s === candidates[0].s) return stop('有多个匹配链接，请选择要前往的页面。')
    return { kind: 'link', link: candidates[0].link }
  }
  const selected = selectRows({ ...page, clipped: page.limited }, goal).map((n) => n - 1)
  if (selected.length && !tabular && !files) return { kind: 'extract', table: -1, selected }
  return stop(
    page.forms.length
      ? '请在目标中用「」标出搜索词，或手动填写表单。'
      : '没有找到明确的下一步，请手选链接或需要提取的内容。',
  )
}
function safeGoal(goal: string) {
  return goal.length <= 240 && !sensitive.test(goal.normalize('NFKC'))
}

function cell(text: string) {
  // Preserve plain integer values for M44. Continue escaping expressions such as -8+9.
  const integer = /^-\d{1,10}$/.test(text) && Number(text) >= -1e9
  const safeText = !integer && /^[=+\-@＝＋－＠]/.test(text.trimStart()) ? "'" + text : text
  return '"' + safeText.replace(/"/g, '""') + '"'
}
export function extract(page: View, table: number, selected: number[]): Output {
  if (table === -2) {
    check(page.file, '本页没有纯文本附件。')
    return { name: '网页附件.txt', body: page.file, csv: false }
  }
  const rows = page.tables[table]?.rows || page.rows
  check(
    (table === -1 || !!page.tables[table]) &&
      selected.length > 0 &&
      selected.every((i) => Number.isInteger(i) && i >= 0 && i < rows.length),
    '请至少选取一行。',
  )
  const chosen = new Set(selected)
  if (table >= 0) {
    const t = page.tables[table]
    const csv = [t.head, ...t.rows.filter((_, i) => chosen.has(i))]
      .map((row) => row.map(cell).join(','))
      .join('\r\n')
    const summary = [
      page.title,
      page.url,
      '',
      ...t.rows.flatMap((row, i) =>
        chosen.has(i)
          ? [
              '[第 ' +
                (i + 1) +
                ' 行] ' +
                row.map((v, j) => (t.head[j] || '列 ' + (j + 1)) + ' ' + v).join('，') +
                '。',
            ]
          : [],
      ),
    ].join('\n')
    return { name: '网页表格.csv', body: csv, csv: true, summary }
  }
  return {
    name: '网页摘录.txt',
    body: [
      page.title,
      page.url,
      '',
      ...page.rows.flatMap((line, i) => (chosen.has(i) ? ['[' + (i + 1) + '] ' + line] : [])),
    ].join('\n'),
    csv: false,
  }
}

export function demo(url = fair + '/'): Snapshot {
  const path = new URL(url)
  check(path.origin === fair, '未找到演练页面。')
  const wrap = (title: string, body: string): Snapshot => ({
    kind: 'html',
    url,
    body: '<title>' + title + '</title><main><h1>' + title + '</h1>' + body + '</main>',
  })
  if (path.pathname === '/')
    return wrap(
      '森屿会展目录',
      '<p>查询演出和开放日场次，查看各展区的剩余席位。</p><form action="/events" method="get"><label>关键词<input name="q" type="search" required /></label><label>语言<select name="lang"><option value="">请选择</option><option value="zh">中文</option><option value="en">英文</option></select></label></form>',
    )
  if (path.pathname === '/events') {
    const q = path.searchParams.get('q')?.toLowerCase()
    const listing = [
      ['设计开放日', '/design'],
      ['手工体验日', '/craft'],
    ]
    const results = listing
      .filter(([label]) => q && label.includes(q))
      .map(([label, href]) => '<p><a href="' + href + '">查看' + label + '</a></p>')
      .join('')
    return wrap(
      '目录查询结果',
      (results || '<p>没有匹配的活动，可试试“设计”或“手工”。</p>') +
        '<nav><a href="/">返回目录</a></nav>',
    )
  }
  if (path.pathname === '/guide.txt')
    return {
      kind: 'text',
      url,
      body: '森屿会展 · 虚构参观指南\n请在开场前 10 分钟到达一层大厅。\n主展厅和工坊分别检票。',
    }
  const design = path.pathname === '/design'
  check(design || path.pathname === '/craft', '演练页面不存在。')
  return wrap(
    design ? '设计开放日' : '手工体验日',
    '<p>入场安排在活动开始前 10 分钟，请到一层大厅集合。</p><table><caption>活动场次</caption><thead><tr><th>场次</th><th>展区</th><th>余位</th></tr></thead><tbody>' +
      (design
        ? '<tr><td>10:00</td><td>主展厅</td><td>24</td></tr><tr><td>14:30</td><td>创意工坊</td><td>8</td></tr>'
        : '<tr><td>13:00</td><td>手作坊</td><td>12</td></tr>') +
      '</tbody></table><nav><a href="/guide.txt" download>参观指南</a><a href="/">返回目录</a></nav>',
  )
}
