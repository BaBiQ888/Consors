import { embeddingsRequest } from '../../../infrastructure/transport/connectors'
import { useLayoutEffect, useRef, useState } from 'react'
import { BookOpenText, FileSearch, Search, ShieldCheck } from 'lucide-react'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { allowedFor, cite, maxQuestion } from '../../../../shared/domain/knowledge/library'
import {
  demoQuestion,
  demoCorpus,
  hybrid,
  current,
  handoff,
  prepareBatch,
  type Hybrid,
  type Batch,
  type Ranked,
} from '../application/retrieval'
import type { ModuleProps } from '../../platform/application/workspace'

type Preview = { nonce: string; expires: number; model: string; endpoint: string; batch: Batch }
type Usage = { tokens: number | null; dimensions: number; count: number; model: string }
function Original({ hit, text }: { hit: Ranked; text: string }) {
  // Preserve literal source offsets, including blank lines and CRLF.
  const lines = text.split(/\r\n?|\n/)
  const line = lines[hit.line - 1],
    start = hit.column - 1
  return (
    <details
      className="m38-right"
      onToggle={(event) => {
        if (event.currentTarget.open)
          event.currentTarget.querySelector('mark')?.scrollIntoView?.({ block: 'nearest' })
      }}
    >
      <summary>回看原文</summary>
      <pre>
        {lines
          .slice(0, hit.line - 1)
          .map((s) => s + '\n')
          .join('')}
        {line.slice(0, start)}
        <mark>{hit.text}</mark>
        {line.slice(start + hit.text.length)}
        {lines
          .slice(hit.line)
          .map((s) => '\n' + s)
          .join('')}
      </pre>
    </details>
  )
}

export default function M38Panel(props: ModuleProps) {
  return <Panel key={props.c.id} {...props} />
}

function Panel({ c, share, navigate, seed, duty, canWrite }: ModuleProps) {
  const [demo, setDemo] = useState(false)
  const source = demo ? demoCorpus(c) : c
  const [person, read] = useState(
    c.staff.find((s) => profileOf(s).tools.includes('cite_lines'))?.id ?? c.staff[0]?.id ?? '',
  )
  const [question, ask] = useState(seed?.goal?.slice(0, maxQuestion) ?? '')
  const [search, setSearch] = useState<Hybrid>()
  const [selected, choose] = useState<number[]>([])
  const [consent, allow] = useState(false)
  const [message, warn] = useState('')
  const [busy, wait] = useState(false)
  const [preview, show] = useState<Preview>()
  const [approved, confirm] = useState(false)
  const [usage, record] = useState<Usage>()
  const request = useRef<AbortController | null>(null)
  const live = useRef(source)
  useLayoutEffect(() => {
    live.current = source
  })
  useLayoutEffect(() => () => request.current?.abort(), [])
  const staff = c.staff.find((s) => s.id === person)
  const readable = staff && profileOf(staff).tools.includes('cite_lines')
  const docs = readable ? (source.m15?.docs.filter((d) => allowedFor(staff, d)) ?? []) : []
  const result = search && current(source, search) ? search : undefined
  useLayoutEffect(() => {
    if (search && !result) {
      reset()
      warn('资料或授权已变化。已隐藏过期摘录，请重新检索。')
    }
  }, [search, result])
  const active = result && preview && current(source, preview.batch) ? preview : undefined
  const canEmbed =
    !!duty &&
    !!staff &&
    profileOf(staff).model !== null &&
    docs.some((d) => d.audience.kind === 'company')
  useLayoutEffect(() => {
    if (!preview) return
    if (!active) {
      clearPreview()
      return
    }
    const timer = window.setTimeout(
      () => {
        clearPreview()
        warn('向量预览已过期，请重新核对。')
      },
      Math.max(0, preview.expires - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [preview, active])

  function clearPreview() {
    show(undefined)
    confirm(false)
  }
  function reset() {
    request.current?.abort()
    request.current = null
    wait(false)
    setSearch(undefined)
    choose([])
    allow(false)
    warn('')
    clearPreview()
    record(undefined)
  }
  function run() {
    reset()
    try {
      setSearch(hybrid(source, person, question))
    } catch (e) {
      warn((e as Error).message)
    }
  }
  function send(target: number) {
    if (!consent || busy || !result) return
    try {
      if (canWrite && !canWrite()) throw Error('存档已过期，请核对本机版本。')
      const transfer = handoff(source, result, selected)
      allow(false)
      if (target === 13) share(target, transfer.name, transfer.text, '整理摘录要点，核对原文出处。')
      else if (target === 54) share(target, transfer.name, transfer.text, result.question)
      else share(target, transfer.name, transfer.text)
    } catch (e) {
      allow(false)
      warn((e as Error).message)
    }
  }

  async function embed(execute: boolean) {
    if (request.current || !canEmbed || !result || (execute && (!active || !approved))) return
    const controller = (request.current = new AbortController())
    wait(true)
    warn('')
    allow(false)
    clearPreview()
    try {
      if (canWrite && !canWrite()) throw Error('存档已过期，未发起请求。')
      const batch = prepareBatch(source, person, question)
      if (
        execute &&
        (!active ||
          active.expires <= Date.now() ||
          !current(source, active.batch) ||
          JSON.stringify(batch) !== JSON.stringify(active.batch))
      )
        throw Error('本轮输入已变化，请重新核对。')
      const command = execute
        ? { action: 'embed', input: batch.input, nonce: active!.nonce, confirmed: true }
        : { action: 'preview', input: batch.input }
      const reply = await embeddingsRequest(command, controller.signal)
      if (controller.signal.aborted || request.current !== controller) return
      const fresh = live.current
      if ((canWrite && !canWrite()) || !current(fresh, batch))
        throw Error('本机资料或权限已变更，未采用响应。')
      if (execute) {
        const next = hybrid(fresh, person, question, batch, reply.scores)
        setSearch(next)
        choose([])
        record({
          tokens: reply.tokens,
          dimensions: reply.dimensions,
          count: batch.candidates.length,
          model: active!.model,
        })
      } else {
        if (!reply.nonce || !reply.endpoint || !reply.model || !Number.isSafeInteger(reply.expires))
          throw Error('预览信息不完整。')
        show({ ...reply, batch })
      }
    } catch (e) {
      if (!controller.signal.aborted) warn((e as Error).message)
    } finally {
      if (request.current === controller) {
        wait(false)
        request.current = null
      }
    }
  }
  return (
    <div className="m38 ws-stack">
      <form
        className="ws-card ws-stack"
        onSubmit={(event) => {
          event.preventDefault()
          run()
        }}
      >
        <div className="ws-row">
          <FileSearch size={19} />
          <h3>在已授权的知识中查找</h3>
          <button
            type="button"
            className="ws-btn m38-right"
            onClick={() => {
              reset()
              setDemo(!demo)
              ask(demo ? '' : demoQuestion)
            }}
          >
            {demo ? '返回公司知识' : '载入退货示例'}
          </button>
          <button type="button" className="ws-btn" onClick={() => navigate?.(15)}>
            <BookOpenText size={15} />
            管理知识库
          </button>
        </div>
        {demo && (
          <p className="m38-status">
            两份虚构文档只用于本次演练。用“退钱”查找只写了“退款”的政策，示例不写入知识库。
          </p>
        )}
        <div className="ws-row">
          <select
            aria-label="检索员工"
            value={person}
            onChange={(e) => {
              reset()
              read(e.target.value)
            }}
          >
            {!staff && <option value="">请选择员工</option>}
            {c.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.dept}
              </option>
            ))}
          </select>
          <input
            type="search"
            aria-label="混合检索问题"
            placeholder="例如，怎么退钱？"
            value={question}
            maxLength={maxQuestion}
            onChange={(e) => {
              reset()
              ask(e.target.value)
            }}
          />
          <button
            className="ws-primary"
            type="submit"
            disabled={!docs.length || !question.trim() || busy}
          >
            <Search size={16} />
            检索依据
          </button>
        </div>
        <p className="ws-muted">
          {!staff
            ? '请先招聘员工。'
            : !readable
              ? '请先在员工 AI 设置中开启原文核查。'
              : !docs.length
                ? '还没有可查的资料。请在企业知识库收录资料并授权，或先载入示例。'
                : '可查 ' +
                  docs.length +
                  ' 份资料。逐次按员工授权建立索引，默认在本机合并关键词和同义概念，按相关性排序。'}
        </p>
      </form>
      {message && (
        <p className="m38-error" role="alert">
          {message}
        </p>
      )}
      {result && (
        <>
          <section className="ws-stack">
            <div className="ws-row">
              <h3>依据 · {result.hits.length} 条</h3>
              <span className="ws-muted">
                索引 {result.chunks} 段 · BM25 命中 {result.lexical} 段 · 概念与词项向量命中{' '}
                {result.semantic} 段
              </span>
            </div>
            <details className="ws-muted">
              <summary>如何排序和引用</summary>
              按原文分行，长行切成有重叠的片段。关键词采用
              BM25，离线向量用词项与预设同义概念的余弦相似度。
              合并各路排名后，优先考虑连续短语和同义词，去掉重复结果。分值仅供比较，不能证明原文准确。
              加载本机模型后，另将高于 0.20 的模型余弦相似度纳入排序。
            </details>
            {usage && (
              <p className="m38-status" role="status">
                {usage.model} · {usage.count} 段 · {usage.dimensions} 维 ·{' '}
                {usage.tokens === null ? '未返回用量' : usage.tokens + ' Token'} · 本次 1 个批次
              </p>
            )}
            {!result.hits.length && (
              <p className="ws-card">未找到匹配依据。试试其他关键词或补充知识库。</p>
            )}
            {result.hits.map((hit, i) => (
              <article
                className="ws-card m38-hit"
                key={hit.doc + '-' + hit.line + '-' + hit.column}
              >
                <div className="ws-row">
                  <label>
                    <input
                      type="checkbox"
                      disabled={busy || !hit.companyOnly}
                      aria-label={'选取摘录 ' + (i + 1)}
                      checked={selected.includes(i)}
                      onChange={(e) => {
                        allow(false)
                        choose(
                          (e.target.checked
                            ? [...selected, i]
                            : selected.filter((n) => n !== i)
                          ).sort((a, b) => a - b),
                        )
                      }}
                    />
                    <b>{cite(hit)}</b>
                  </label>
                  <small className="m38-right">
                    {hit.companyOnly ? '全公司' : '限定可见 · 仅供查看'}
                  </small>
                </div>
                <blockquote>{hit.text}</blockquote>
                <div className="ws-row ws-muted">
                  <span>BM25 {hit.bm25.toFixed(2)}</span>
                  <span>本地余弦 {hit.semantic.toFixed(3)}</span>
                  {hit.embedding !== undefined && <span>模型余弦 {hit.embedding.toFixed(3)}</span>}
                  {!!hit.concepts.length && <b>概念 · {hit.concepts.join('、')}</b>}
                  <Original hit={hit} text={docs.find((d) => d.id === hit.doc)!.text} />
                </div>
              </article>
            ))}
          </section>
          {!!selected.length && (
            <section className="ws-card ws-stack" aria-label="转交依据">
              <label>
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy}
                  onChange={(e) => allow(e.target.checked)}
                />
                允许转交所选公司摘录
              </label>
              <p className="ws-muted">
                将所选 {selected.length}{' '}
                段文字和出处复制到目标模块，接收后另行授权。已复制的内容不会随授权撤销而追回。
              </p>
              <div className="ws-row">
                <button className="ws-primary" disabled={!consent || busy} onClick={() => send(39)}>
                  交给代码沙箱
                </button>
                <button className="ws-btn" disabled={!consent || busy} onClick={() => send(54)}>
                  转交企业记忆
                </button>
                <button className="ws-btn" disabled={!consent || busy} onClick={() => send(43)}>
                  转交自主规划
                </button>
                <button className="ws-btn" disabled={!consent || busy} onClick={() => send(13)}>
                  交给团队协作
                </button>
                <button className="ws-btn" disabled={!consent || busy} onClick={() => send(18)}>
                  转到专业办公
                </button>
              </div>
            </section>
          )}
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <ShieldCheck size={17} />
              <h3>本机向量模型</h3>
              {busy ? (
                <button
                  className="ws-btn m38-right"
                  onClick={() => {
                    request.current?.abort()
                    request.current = null
                    wait(false)
                    warn('已停止等待，发出的请求可能已经执行。')
                  }}
                >
                  停止等待
                </button>
              ) : (
                !active && (
                  <button
                    className="ws-btn m38-right"
                    disabled={!canEmbed}
                    onClick={() => void embed(false)}
                  >
                    预览向量输入
                  </button>
                )
              )}
            </div>
            <p className="ws-muted">
              {!duty
                ? '可选功能。需本机服务版与本地向量模型，离线检索可独立使用。'
                : !canEmbed
                  ? '需员工允许模型处理，并有全公司范围的可查资料。'
                  : '预览只在本机服务中准备，不调用模型。仅支持自行管理的免费回环服务，最多选择 24 段全公司资料，不包含部门或个人资料。'}
            </p>
            {active && (
              <>
                <b>
                  {active.model} · {active.endpoint}
                </b>
                <p>
                  本次包括问题及 {active.batch.total} 段全公司资料中的{' '}
                  {active.batch.candidates.length}{' '}
                  段。未命中时按文档顺序补选。请核对下方实际输入，自动脱敏可能遗漏，含敏感信息时请取消。
                </p>
                <ol className="m38-preview" start={0}>
                  {active.batch.input.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
                <label>
                  <input
                    type="checkbox"
                    checked={approved}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  已确认本机服务不收费、不向外转发，仅授权以上输入一次
                </label>
                <div className="ws-row">
                  <button
                    className="ws-primary"
                    disabled={!approved}
                    onClick={() => void embed(true)}
                  >
                    调用一次并重排
                  </button>
                  <button className="ws-btn" onClick={clearPreview}>
                    取消预览
                  </button>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}
