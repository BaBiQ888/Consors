export type ResearchSource = {
  title: string
  url: string
  lines: { line: number; text: string }[]
}
export type Page = {
  title: string
  url: string
  rows: string[]
  links: { label: string; url: string }[]
  search?: { target: string; field: string }
  clipped: boolean
}
export type Snapshot = { url: string; kind: 'html' | 'text'; body: string }
export const defaultGoal = '对比两个方案的价格、协作方式、导出能力和限制，整理成要点简报。'
const maxRows = 160
const maxText = 480
const clean = (s: string) =>
  s
    .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const titleOf = (s: string) =>
  clean(s)
    .replaceAll('|', '｜')
    .slice(0, 100)
    .replace(/[\ud800-\udbff]$/, '')
    .trim()
const word = /^(q|s|query|search|keywords?)$/

// Return a canonical, inspectable destination. The server independently checks the
// configured origin, path, DNS responses and network peer before any external read.
export function destination(raw: string, origins: string[], base?: string) {
  try {
    if (!raw || raw.startsWith('#') || /[\x00-\x20\\]/.test(raw) || raw.length > 2048) return ''
    const u = new URL(raw, base)
    const path = decodeURIComponent(u.pathname)
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      !origins.includes(u.origin) ||
      /[\x00-\x1f\\?#@]|(?:token|password|secret|session|api[_-]?key|authorization)/i.test(path)
    )
      return ''
    u.hash = ''
    let safe = true
    const keys = new Set<string>()
    u.searchParams.forEach((value, key) => {
      if (
        (!word.test(key) && !/^(lang|page|p)$/.test(key)) ||
        !value.trim() ||
        value.length > 120 ||
        keys.has(key) ||
        /[\x00-\x1f\x7f@]|(?:bearer\s|password=|secret=|token=|api[_-]?key=)/i.test(value)
      )
        safe = false
      keys.add(key)
    })
    return safe && u.href.length <= 2048 ? u.href : ''
  } catch {
    return ''
  }
}

export function searchUrl(page: Page, query: string) {
  if (!page.search || !query.trim()) return ''
  const url = new URL(page.search.target)
  url.searchParams.set(page.search.field, query.trim())
  return destination(url.href, [new URL(page.url).origin])
}

function findSearch(doc: DocumentFragment, base: string, url: string) {
  for (const form of Array.from(doc.querySelectorAll('form'))) {
    if (
      (form.getAttribute('method') || 'get').toLowerCase() !== 'get' ||
      form.querySelector(
        'select,textarea,[formaction],[formmethod],button[name],input:disabled,input[readonly],input[hidden]',
      )
    )
      continue
    const fields = form.querySelectorAll('input:not([type=submit]:not([name]))')
    if (fields.length !== 1) continue
    const input = fields[0]
    const field = input.getAttribute('name') || ''
    if (!word.test(field) || !/^(search|text)$/i.test(input.getAttribute('type') || 'text'))
      continue
    const target = destination(form.getAttribute('action') || url, [new URL(url).origin], base)
    if (target && !target.includes('?')) return { target, field }
  }
}

export function parsePage(snapshot: Snapshot, origins: string[]): Page {
  const { body, url, kind } = snapshot
  if (
    typeof body !== 'string' ||
    body.length > 524288 ||
    !['html', 'text'].includes(kind) ||
    !url ||
    destination(url, origins) !== url
  )
    throw Error('网页内容无效或超出允许范围。')
  const page: Page = {
    title: titleOf(new URL(url).hostname),
    url,
    links: [],
    rows: [],
    clipped: false,
  }
  function add(value: string) {
    const line = clean(value)
    for (let n = 0; n < line.length; ) {
      if (page.rows.length >= maxRows) {
        page.clipped = true
        break
      }
      const end = n + maxText - (/[\ud800-\udbff]/.test(line.charAt(n + maxText - 1)) ? 1 : 0)
      page.rows.push(line.slice(n, end).trim())
      n = end
    }
  }
  if (kind === 'text') {
    for (const s of body.split(/\r\n?|\n/)) {
      add(s)
      if (page.clipped) break
    }
  } else {
    // Template content has no browsing context. Never mount, import, or execute
    // the remote subtree, even for previews. Only strings reach React.
    const template = document.createElement('template')
    template.innerHTML = body
    const doc = template.content
    if (doc.querySelectorAll('*').length > 12000) throw Error('网页结构过于复杂，请改用简化页面。')
    const baseHref = doc.querySelector('base[href]')?.getAttribute('href')
    const base = baseHref ? destination(baseHref, origins, url) : url
    page.title = titleOf(doc.querySelector('title')?.textContent || '') || page.title
    for (const node of Array.from(doc.querySelectorAll('[hidden],[aria-hidden=true],[style]'))) {
      if (
        node.hasAttribute('hidden') ||
        node.getAttribute('aria-hidden') === 'true' ||
        /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(node.getAttribute('style') || '')
      ) {
        node.closest('form')?.remove()
        node.remove()
      }
    }
    if (base) page.search = findSearch(doc, base, url)
    for (const node of Array.from(
      doc.querySelectorAll(
        'title,base,meta,link,script,noscript,style,iframe,object,embed,svg,canvas,template,' +
          'video,audio,form,input,button,select,textarea',
      ),
    ))
      node.remove()
    const seen = new Set([url])
    if (base) {
      for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
        const target = destination(a.getAttribute('href') || '', origins, base)
        if (!target || seen.has(target) || a.hasAttribute('download')) continue
        seen.add(target)
        page.links.push({ label: titleOf(a.textContent || '') || target, url: target })
        if (page.links.length === 24) break
      }
    }
    for (const node of Array.from(doc.querySelectorAll('nav,footer,aside,[role=navigation]')))
      node.remove()
    const section = doc.querySelector('main,[role=main]') || doc
    const blocks = 'p,div,br,li,dt,dd,h1,h2,h3,h4,h5,h6,tr,section,article,pre,blockquote,hr'
    for (const node of Array.from(section.querySelectorAll(blocks))) {
      node.before('\n')
      node.after('\n')
    }
    for (const node of Array.from(section.querySelectorAll('td,th'))) node.after(' ')
    for (const line of (section.textContent || '').split('\n')) {
      add(line)
      if (page.clipped) break
    }
  }
  if (!page.rows.length && !page.links.length && !page.search)
    throw Error('未发现静态正文或可用链接。此页可能依赖 JavaScript。')
  return page
}

export function selectRows(page: Page, goal: string) {
  const terms = new Set<string>()
  for (const token of goal
    .slice(0, 300)
    .toLowerCase()
    .match(/[a-z0-9]+|[\u3400-\u9fff]+/g) || []) {
    if (/^[a-z0-9]/.test(token) || token.length <= 2) terms.add(token)
    else for (let i = 1; i < token.length; i++) terms.add(token.slice(i - 1, i + 1))
  }
  return page.rows
    .map((s, i) => {
      const text = s.toLowerCase()
      return { line: i + 1, score: [...terms].filter((term) => text.includes(term)).length }
    })
    .filter((v) => v.score > 0)
    .sort((a, b) => b.score - a.score || a.line - b.line)
    .slice(0, 8)
    .map((s) => s.line)
    .sort((a, b) => a - b)
}

export function excerpt(page: Page, chosen: number[]): ResearchSource {
  const lines = page.rows.flatMap((text, i) =>
    chosen.includes(i + 1) ? [{ line: i + 1, text }] : [],
  )
  if (lines.length < 1 || lines.length > 8) throw Error('每页请选择 1 至 8 行。')
  return { title: page.title, url: page.url, lines }
}

export function formatResearch(sources: ResearchSource[]) {
  const text = sources
    .map(({ title, url, lines }, i) =>
      [
        '来源 ' + (i + 1) + ' | ' + title + ' | ' + url,
        ...lines.map(({ line, text }) => '[' + (i + 1) + ':' + line + '] ' + text),
      ].join('\n'),
    )
    .join('\n\n')
  if (sources.length > 6 || text.length > 12000)
    throw Error('资料最多 6 页、12,000 字，请精简选行或移除旧摘录。')
  return text
}

// Deliberately strict. Numbers identify selected lines of a static text snapshot,
// never a claim that external facts have been independently verified.
export function parseResearch(text: string): ResearchSource[] {
  if (!text || text.length > 12000) return []
  const seen = new Set<string>()
  const all: ResearchSource[] = []
  for (const section of text.trim().split(/\r?\n\r?\n/)) {
    const [head, ...rows] = section.split(/\r?\n/)
    const id = all.length + 1
    const [label, title, url, extra] = head.split(' | ')
    if (
      label !== '来源 ' + id ||
      !title ||
      title !== titleOf(title) ||
      !url ||
      extra !== undefined ||
      seen.has(url) ||
      id > 6 ||
      !rows.length ||
      rows.length > 8
    )
      return []
    try {
      const parsed = new URL(url)
      if (destination(url, [parsed.origin]) !== url) return []
    } catch {
      return []
    }
    seen.add(url)
    const lines: ResearchSource['lines'] = []
    for (const row of rows) {
      const match = /^\[([1-6]):([1-9]\d{0,2})\] (.+)$/.exec(row)
      if (
        !match ||
        +match[1] !== id ||
        +match[2] > maxRows ||
        +match[2] <= (lines.at(-1)?.line || 0) ||
        match[3].length > maxText ||
        match[3] !== clean(match[3])
      )
        return []
      lines.push({ line: +match[2], text: match[3] })
    }
    all.push({ title, url, lines })
  }
  return all
}

export const demoPages: Page[] = [
  {
    title: '云帆协作 · 团队版（虚构）',
    url: 'https://yunfan.example/pricing',
    rows: [
      '价格：团队版每人每月 39 元，按月付费。',
      '协作：支持多人同时编辑，访客仅可评论。',
      '导出：支持 Markdown 和 PDF。',
      '限制：离线模式仅可阅读，工作区最多 50 人。',
    ],
  },
  {
    title: '青藤文档 · 团队版（虚构）',
    url: 'https://qingteng.example/pricing',
    rows: [
      '价格：团队版每人每月 29 元，须按年付费。',
      '协作：支持离线编辑，联网后同步变更。',
      '导出：支持 DOCX 和 Markdown。',
      '限制：每个工作区最多 20 人，访客不可评论。',
    ],
  },
].map((v, i, list) => ({
  ...v,
  links: [{ label: list[1 - i].title, url: list[1 - i].url }],
  search: { target: new URL(v.url).origin + '/search', field: 'q' },
  clipped: false,
}))

export function demoPage(url: string): Page | undefined {
  const site = demoPages.find((p) => url === p.url || url.startsWith(p.search!.target + '?q='))
  if (!site) return
  if (url === site.url) return site
  const q = new URL(url).searchParams.get('q') || ''
  if (searchUrl(site, q) !== url) return
  const rows = site.rows.filter((s) => s.toLowerCase().includes(q.toLowerCase()))
  return {
    ...site,
    title: '搜索结果 · ' + site.title,
    url,
    rows,
    links: [{ label: '返回' + site.title, url: site.url }],
  }
}

export function demoResearch(goal = defaultGoal) {
  return formatResearch(
    demoPages.flatMap((p) => {
      const lines = selectRows(p, goal)
      return lines.length ? [excerpt(p, lines)] : []
    }),
  )
}
