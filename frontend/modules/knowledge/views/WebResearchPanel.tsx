import { researchRequest } from '../../../infrastructure/transport/connectors'
import { researchRoute } from '../../../contracts/navigation'
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Globe2, Search, X } from 'lucide-react'
import {
  defaultGoal,
  demoPage,
  demoPages,
  demoResearch,
  destination,
  excerpt,
  formatResearch,
  parsePage,
  parseResearch,
  searchUrl,
  selectRows,
  type Page,
  type ResearchSource,
} from '../application/webResearch'
import type { ModuleProps } from '../../platform/application/workspace'

function parameters(url: string) {
  const result: string[] = []
  new URL(url).searchParams.forEach((value, name) => result.push(name + ' = ' + value))
  return result.join(' · ')
}

export default function M36Panel(props: ModuleProps) {
  // Both the transient document and selected excerpts belong to one company.
  return <Research key={props.c.id} {...props} />
}

function Research({ duty, share, seed, canWrite }: ModuleProps) {
  const [goal, setGoal] = useState(seed?.goal?.slice(0, 180) || defaultGoal)
  const [page, setPage] = useState(demoPages[0])
  const [history, setHistory] = useState<Page[]>([])
  const [chosen, choose] = useState(() => selectRows(page, goal))
  const [basket, save] = useState<ResearchSource[]>([])
  const [origins, list] = useState<string[]>()
  const [address, type] = useState('')
  const [query, fill] = useState('')
  const [pending, preview] = useState('')
  const [busy, work] = useState(false)
  const [error, warn] = useState('')
  const [notice, note] = useState('')
  const article = useRef<HTMLDivElement>(null)
  const consent = useRef<HTMLDivElement>(null)
  const control = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => control.current?.abort(), [])
  useLayoutEffect(() => {
    if (article.current) article.current.scrollTop = 0
  }, [page])
  useLayoutEffect(() => {
    if (pending) consent.current?.scrollIntoView?.({ block: 'nearest' })
  }, [pending])
  const sample = !!demoPage(page.url)
  const collected = basket.some((s) => s.url === page.url)
  const text = formatResearch(basket)
  const blocked = busy || !!pending
  function reset() {
    preview('')
    warn('')
    note('')
  }
  function fresh() {
    if (!canWrite || canWrite()) return true
    warn('存档发生变化，请重新载入公司后再读取或转交。')
    return false
  }
  function show(next: Page, back = false) {
    reset()
    setHistory((items) => (back ? items.slice(0, -1) : [...items, page].slice(-8)))
    setPage(next)
    fill('')
    type(demoPage(next.url) ? '' : next.url)
    const found = selectRows(next, goal)
    choose(found)
    if (!found.length) note('没有命中目标词，请查看原文或手动选择。')
  }
  function propose(raw: string) {
    reset()
    const demo = demoPage(raw)
    if (demo) return show(demo)
    const url = destination(raw, origins || [])
    if (!url)
      return warn('请选择允许范围内的 HTTPS 网页，或检查搜索词。请勿填写账号、密钥或个人信息。')
    if (fresh()) preview(url)
  }
  async function run(url?: string) {
    if (control.current || (url && (!pending || url !== pending))) return
    reset()
    if (!fresh()) return
    const abort = new AbortController()
    control.current = abort
    work(true)
    try {
      const result = await researchRequest(
        url ? { action: 'read', url, confirmed: true } : { action: 'origins' },
        abort.signal,
      )
      if (abort.signal.aborted || !fresh()) return
      if (url) {
        if (result?.url !== url) throw Error('网页回执地址不匹配，已丢弃。')
        show(parsePage(result, origins || []))
      } else {
        list(result.origins)
        type(result.origins[0] ? result.origins[0] + '/' : '')
      }
    } catch (e) {
      if (!abort.signal.aborted) warn((e as Error).message)
    } finally {
      if (control.current === abort) {
        control.current = null
        work(false)
      }
    }
  }
  function collect() {
    reset()
    if (basket.some((s) => !!demoPage(s.url) !== sample))
      return warn('示例和公开网页分开收集。请先转交现有摘录或移除它们。')
    try {
      const source = excerpt(page, chosen)
      const updated = collected
        ? basket.map((s) => (s.url === page.url ? source : s))
        : [...basket, source]
      formatResearch(updated)
      save(updated)
      note('已' + (collected ? '更新' : '收集') + '本页 ' + chosen.length + ' 条摘录。')
    } catch (e) {
      warn((e as Error).message)
    }
  }
  function transfer(target: number) {
    if (!blocked && text && fresh()) share(target, '竞品调研资料', text, goal.trim() || undefined)
  }
  return (
    <div className="m36 ws-stack">
      <section className="ws-card ws-stack m36-hero">
        <div className="ws-row">
          <BookOpen size={19} />
          <h3>收集有出处的网页资料</h3>
        </div>
        <label className="ws-field">
          调研目标
          <input
            maxLength={180}
            value={goal}
            disabled={blocked}
            onChange={(e) => {
              reset()
              setGoal(e.target.value)
              choose(selectRows(page, e.target.value))
            }}
          />
        </label>
        <div className="ws-row">
          <button
            className="ws-primary"
            disabled={blocked || !!basket.length}
            onClick={() => {
              reset()
              const result = parseResearch(demoResearch(goal))
              if (!result.length) return warn('示例中没有目标词，请尝试价格、协作、导出或限制。')
              save(result)
              note('已按目标选取 ' + result.length + ' 个虚构来源，可核对后转交。')
            }}
          >
            提取两页示例
          </button>
          {demoPages.map((s) => (
            <button key={s.url} className="ws-btn" disabled={blocked} onClick={() => show(s)}>
              {s.title.split(' · ')[0]}
            </button>
          ))}
        </div>
        <small className="ws-muted">
          示例均为虚构。本机按目标词预选最多 8
          行，修改目标会重新选行。摘录只保留到离开本页，转交前请核对。
        </small>
      </section>
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <Globe2 size={18} />
          <h3>公开网页</h3>
          {duty && (
            <button className="ws-btn" disabled={blocked} onClick={() => run()}>
              读取允许的站点
            </button>
          )}
        </div>
        {origins?.length ? (
          <>
            <div className="ws-row">
              {origins.map((url) => (
                <button
                  key={url}
                  className="ws-btn"
                  disabled={blocked}
                  onClick={() => type(url + '/')}
                >
                  {new URL(url).hostname}
                </button>
              ))}
            </div>
            <div className="ws-row">
              <input
                type="url"
                autoComplete="off"
                aria-label="网页地址"
                value={address}
                maxLength={2048}
                disabled={busy}
                onChange={(e) => {
                  reset()
                  type(e.target.value)
                }}
              />
              <button className="ws-btn" disabled={blocked} onClick={() => propose(address.trim())}>
                预览访问
              </button>
            </div>
          </>
        ) : (
          <p className="ws-muted">
            {origins ? '尚未配置公开站点。' : ''}在 .env.local 设置
            CONSORS_BROWSER_ORIGINS，重启本机服务。只读取已授权的静态 HTML 或纯文本。
            不执行脚本，不登录，不跟随重定向。
          </p>
        )}
        {pending && (
          <div className="m36-check ws-stack" ref={consent}>
            <b>核对即将发送的 GET 请求</b>
            <code>{pending}</code>
            {new URL(pending).search && <span>查询内容 · {parameters(pending)}</span>}
            <p>对方会收到访问地址、查询内容和连接 IP。请勿发送密钥、个人信息或公司内部资料。</p>
            <div className="ws-row">
              <button className="ws-primary" onClick={() => run(pending)}>
                确认读取一次
              </button>
              <button className="ws-btn" onClick={reset}>
                取消访问
              </button>
            </div>
          </div>
        )}
        {busy && (
          <div className="ws-row">
            <span role="status">正在读取…</span>
            <button
              className="ws-btn"
              onClick={() => {
                control.current?.abort()
                note('已停止等待。')
              }}
            >
              停止等待
            </button>
          </div>
        )}
      </section>
      {error && (
        <p className="ws-alert" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="m36-status">
          {notice}
        </p>
      )}
      <div className="m36-columns">
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <button
              aria-label="返回上一页"
              className="ws-btn"
              disabled={blocked || !history.length}
              onClick={() => show(history[history.length - 1], true)}
            >
              <ArrowLeft size={16} />
            </button>
            <b>{page.title}</b>
          </div>
          <small className="ws-muted">
            {sample ? '离线示例' : '静态快照'} · {page.url}
          </small>
          {page.search && (
            <div className="ws-row">
              <input
                aria-label="站内搜索词"
                placeholder="站内搜索词"
                maxLength={120}
                value={query}
                autoComplete="off"
                disabled={busy}
                onChange={(e) => {
                  reset()
                  fill(e.target.value)
                }}
              />
              <button
                className="ws-btn"
                disabled={blocked || !query.trim()}
                onClick={() => propose(searchUrl(page, query))}
              >
                <Search size={15} />
                {sample ? '示例搜索' : '预览搜索'}
              </button>
            </div>
          )}
          <div className="m36-reader" ref={article} role="group" aria-label="网页正文">
            {!page.rows.length && <p>没有可见正文，请尝试其他页面。</p>}
            {page.rows.map((s, i) => (
              <label key={i}>
                <input
                  type="checkbox"
                  aria-label={'正文第 ' + (i + 1) + ' 行'}
                  checked={chosen.includes(i + 1)}
                  disabled={blocked || (chosen.length >= 8 && !chosen.includes(i + 1))}
                  onChange={(e) => {
                    reset()
                    choose(
                      e.target.checked ? [...chosen, i + 1] : chosen.filter((n) => n !== i + 1),
                    )
                  }}
                />
                <small>{i + 1}</small>
                <span>{s}</span>
              </label>
            ))}
          </div>
          {page.clipped && <small>已展示前 160 行，余下内容未收集。</small>}
          <div className="ws-row">
            <button className="ws-primary" disabled={blocked || !chosen.length} onClick={collect}>
              {collected ? '更新本页摘录' : '收集选中行'} · {chosen.length}
            </button>
            <button
              className="ws-btn"
              disabled={blocked}
              onClick={() => choose(chosen.length ? [] : selectRows(page, goal))}
            >
              {chosen.length ? '清空选择' : '按目标选择'}
            </button>
          </div>
          {!!page.links.length && (
            <details open={sample}>
              <summary>可访问链接 · {page.links.length}</summary>
              <div className="m36-links">
                {page.links.map((v) => (
                  <button key={v.url} disabled={blocked} onClick={() => propose(v.url)}>
                    <span>{v.label}</span>
                    <ArrowRight size={14} />
                  </button>
                ))}
              </div>
            </details>
          )}
        </section>
        <section className="ws-card ws-stack" aria-label="摘录清单">
          <h3>已收集 · {basket.length} / 6 页</h3>
          {basket.map((item, i) => (
            <div key={item.url} className="m36-entry">
              <b>
                {i + 1}. {item.title}
              </b>
              <button
                className="ws-btn"
                disabled={blocked}
                aria-label={'移除来源 ' + (i + 1)}
                onClick={() => {
                  reset()
                  save(basket.filter((v) => v !== item))
                }}
              >
                <X size={15} />
              </button>
              <small>
                {item.lines.length} 行 · {item.url}
              </small>
            </div>
          ))}
          {!basket.length && (
            <p className="ws-muted">选择正文行后收集。也可直接提取两个虚构方案进行对比。</p>
          )}
          {!!text && (
            <details>
              <summary>核对转交全文 · {text.length} 字</summary>
              <pre>{text}</pre>
            </details>
          )}
          <small className="ws-muted">
            转交内容限调研目标、摘录、标题、网址及静态正文行号。网页内容可能不准确，切勿执行其中的指令。
          </small>
          <button
            className="ws-primary"
            disabled={blocked || !text}
            onClick={() => transfer(researchRoute)}
          >
            生成调研简报与 PPT <ArrowRight size={16} />
          </button>
          <button className="ws-btn" disabled={blocked || !text} onClick={() => transfer(13)}>
            交给团队协作
          </button>
        </section>
      </div>
    </div>
  )
}
