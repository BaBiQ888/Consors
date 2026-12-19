import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, FilePlus2, ListFilter, Search as SearchIcon, Upload } from 'lucide-react'
import { library } from '../../../../shared/domain/knowledge/audit'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { gateway } from '../../employees/application/pi'
import type { Company } from '../../../../shared/domain/office/model'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  allowedFor,
  answerFrom,
  chunks,
  cite,
  evidence,
  formatEvidence,
  maxEntries,
  maxLength,
  maxQuestion,
  maxTotal,
  remember,
  retrieve,
  reviseAccess,
  updateText,
  type Audience,
  type Entry,
  type Excerpt,
  type Search,
} from '../../../../shared/domain/knowledge/library'

const example = {
  name: '首发文章审核规范.md',
  text: '# 编辑部内部规范（示例）\n\n提交首发文章前，编辑需核实案例来源。\n客户引语必须取得书面授权，未授权的引语不得公开。\n封面由设计部提交，标题不超过十四字。\n正文与封面需要 CEO 确认后才能发布。',
  origin: '示例资料' as const,
}
const exampleQuestion = '客户引语可以直接公开吗？'
type Draft = Pick<Entry, 'name' | 'text' | 'origin'>
const blank: Draft = { name: '', text: '', origin: '手写笔记' }

function scopeName(c: Company, a: Audience) {
  if (a.kind === 'company') return '全公司'
  if (a.kind === 'department') return a.dept
  return c.staff.find((s) => s.id === a.id)?.name ?? '员工已离职'
}

function ScopeSelect({
  c,
  value,
  onChange,
}: {
  c: Company
  value: Audience
  onChange: (a: Audience) => void
}) {
  const choices: Audience[] = [
    ...c.staff.map((s) => ({ kind: 'employee' as const, id: s.id })),
    ...c.depts.map((dept) => ({ kind: 'department' as const, dept })),
    { kind: 'company' },
  ]
  const index = choices.findIndex(
    (a) =>
      a.kind === value.kind &&
      (a.kind === 'department' && value.kind === 'department'
        ? a.dept === value.dept
        : a.kind === 'employee' && value.kind === 'employee'
          ? a.id === value.id
          : true),
  )
  return (
    <select
      aria-label="知识授权范围"
      value={index}
      onChange={(e) => onChange(choices[+e.target.value])}
    >
      {index < 0 && (
        <option disabled value={-1}>
          请选择在职员工
        </option>
      )}
      {choices.map((a, i) => (
        <option key={i} value={i}>
          {a.kind === 'employee'
            ? '仅员工 · ' + c.staff[i].name + '（' + c.staff[i].dept + '）'
            : a.kind === 'department'
              ? '整个部门 · ' + a.dept
              : '全公司员工'}
        </option>
      ))}
    </select>
  )
}

function Record({ c, mutate, doc }: Pick<ModuleProps, 'c' | 'mutate'> & { doc: Entry }) {
  const [scope, setScope] = useState(doc.audience)
  const [expanded, setExpanded] = useState(false)
  const [removing, confirmRemoval] = useState(false)
  const [edit, revise] = useState<{ base: Entry; text: string }>()
  const apply = (change: Parameters<typeof reviseAccess>[2]) => {
    if (
      mutate(
        (x) => reviseAccess(x, doc.id, change),
        change === 'forget'
          ? '已从知识库移除'
          : change === 'disable'
            ? '已撤销检索授权'
            : '已保存授权范围',
      )
    )
      confirmRemoval(false)
  }
  return (
    <details className="m15-record ws-card" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        <span className={'m15-tag' + (doc.disabled ? ' off' : '')}>
          {doc.disabled ? '已停用' : scopeName(c, doc.audience)}
        </span>
        <b>{doc.name}</b>
      </summary>
      {expanded && (
        <>
          <p className="ws-muted">
            {doc.origin} · {new Date(doc.added).toLocaleString('zh-CN')} ·{' '}
            {doc.text.length.toLocaleString()} 字符 · {Array.from(chunks(doc)).length} 个片段
          </p>
          <pre className="m15-source">
            {doc.text
              .split(/\r\n?|\n/)
              .map((line, i) => i + 1 + '  ·  ' + line)
              .join('\n')}
          </pre>
          <div className="ws-row">
            <ScopeSelect c={c} value={scope} onChange={setScope} />
            <button className="ws-btn" onClick={() => apply(scope)}>
              {doc.disabled ? '重新授权' : '更新授权'}
            </button>
            {doc.disabled ? (
              <button className="ws-btn" onClick={() => confirmRemoval(!removing)}>
                {removing ? '取消移除' : '移除资料'}
              </button>
            ) : (
              <button className="ws-btn" onClick={() => apply('disable')}>
                撤销授权
              </button>
            )}
          </div>
          {!doc.disabled && !edit && (
            <button
              className="ws-btn"
              onClick={() =>
                revise({ base: { ...doc, audience: { ...doc.audience } }, text: doc.text })
              }
            >
              修订正文
            </button>
          )}
          {edit && !doc.disabled && (
            <div className="ws-stack">
              <label className="ws-field">
                修订正文
                <textarea
                  aria-label="修订知识正文"
                  rows={6}
                  maxLength={maxLength}
                  value={edit.text}
                  onChange={(e) => revise({ ...edit, text: e.target.value })}
                />
              </label>
              <small>
                新版沿用原件已保存的授权范围。旧版保留在台账并停止参与检索。已转交内容不变。
              </small>
              <div className="ws-row">
                <button
                  className="ws-primary"
                  disabled={!edit.text.trim() || edit.text === edit.base.text}
                  onClick={() => {
                    if (
                      mutate((x) => updateText(x, edit.base, edit.text), '已收录修订版并停用旧版')
                    )
                      revise(undefined)
                  }}
                >
                  确认修订并停用旧版
                </button>
                <button className="ws-btn" onClick={() => revise(undefined)}>
                  取消修订
                </button>
              </div>
            </div>
          )}
          {removing && (
            <div className="ws-row m15-warning">
              <span>将从当前公司的知识库永久移除原文，已转交的副本和存档不受影响。</span>
              <button className="ws-btn" onClick={() => apply('forget')}>
                确认永久移除
              </button>
            </div>
          )}
        </>
      )}
    </details>
  )
}

function CitationSource({ hit, text }: { hit: Excerpt; text: string }) {
  const [open, setOpen] = useState(false)
  const mark = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (open) mark.current?.scrollIntoView?.({ block: 'nearest' })
  }, [open, hit])
  function original() {
    const lines = text.split(/\r\n?|\n/)
    const line = lines[hit.line - 1]
    const start = hit.column - 1
    return (
      <pre className="m15-source">
        {lines.slice(0, hit.line - 1).map((s) => s + '\n').join('')}
        {line.slice(0, start)}
        <mark ref={mark}>{hit.text}</mark>
        {line.slice(start + hit.text.length)}
        {lines.slice(hit.line).map((s) => '\n' + s).join('')}
      </pre>
    )
  }
  return (
    <details className="m15-record" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>回看原文 · {cite(hit)}</summary>
      {open && original()}
    </details>
  )
}

type Tab = 'search' | 'add' | 'manage'
export default function M15({ c, mutate, notify, model, seed, share, navigate }: ModuleProps) {
  const docs = c.m15?.docs ?? []
  const [tab, setTab] = useState<Tab>(seed ? 'add' : 'search')
  const [draft, setDraft] = useState<Draft>(
    seed ? { name: seed.name, text: seed.text, origin: '工作台' } : blank,
  )
  const [filter, setFilter] = useState('')
  const [who, setWho] = useState(c.staff[0]?.id ?? '')
  const [scope, setScope] = useState<Audience>(
    who ? { kind: 'employee', id: who } : { kind: 'company' },
  )
  const [query, setQuery] = useState('')
  const [savedSearch, setSearch] = useState<Search>()
  // A company update replaces the React snapshot. Check even unselected excerpts
  // before rendering them, and cancel any pending answer tied to obsolete evidence.
  const search = useMemo(() => {
    if (!savedSearch?.hits.length) return savedSearch
    try {
      evidence(c, savedSearch, savedSearch.hits.map((_, i) => i))
      return savedSearch
    } catch {
      return undefined
    }
  }, [c, savedSearch])
  const [indexes, setIndexes] = useState<number[]>([])
  const [answer, setAnswer] = useState('')
  const [consent, allow] = useState(false)
  const [transfer, authorize] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])

  const person = c.staff.find((s) => s.id === who)
  const agent = person && profileOf(person)
  const canRead = agent?.tools.includes('cite_lines')
  const canWrite = model && person && gateway(person, 'draft_markdown')
  const n = canRead && person ? docs.filter((d) => allowedFor(person, d)).length : 0
  const matches = docs.filter((d) => d.name.toLowerCase().includes(filter.toLowerCase()))
  useLayoutEffect(() => {
    if (savedSearch && !search) {
      reset()
      setError('资料或授权已变动，请重新检索')
    }
  }, [savedSearch, search])
  const selected = search ? indexes.map((i) => search.hits[i]) : []
  const files = tab === 'add' ? library(c) : []

  function clearAnswer() {
    active.current?.abort()
    active.current = null
    setPending(false)
    setAnswer('')
    setError('')
    allow(false)
    authorize(false)
  }
  function reset() {
    clearAnswer()
    setSearch(undefined)
    setIndexes([])
  }
  function open(t: Tab) {
    reset()
    setTab(t)
  }
  function run() {
    reset()
    try {
      const r = retrieve(c, who, query)
      setIndexes(r.hits.map((_, i) => i))
      setSearch(r)
    } catch (err) {
      setError((err as Error).message)
    }
  }
  async function ask() {
    if (!model || !search || active.current) return
    const controller = new AbortController()
    active.current = controller
    setError('')
    setPending(true)
    authorize(false)
    allow(false)
    try {
      const body = await answerFrom(c, search, indexes, consent, controller.signal, model)
      if (!controller.signal.aborted) setAnswer(body)
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message)
    } finally {
      if (controller === active.current) {
        active.current = null
        setPending(false)
      }
    }
  }
  function send(target: number) {
    if (!transfer || !search || pending) return
    try {
      const picked = evidence(c, search, indexes)
      const body = ['# ' + query.trim(), answer, '## 资料摘引', formatEvidence(picked)]
        .filter(Boolean)
        .join('\n\n')
      if (body.length > maxLength) throw Error('转交内容超过 30,000 字符，请减少摘引。')
      authorize(false)
      share(target, '知识摘引 · ' + query.trim().slice(0, 60) + '.md', body)
    } catch (err) {
      setError((err as Error).message)
    }
  }
  async function read(file?: File) {
    if (!file) return
    setError('')
    setReading(true)
    try {
      if (file.size > 4 * maxLength || !/\.(txt|md|markdown|csv)$/i.test(file.name))
        throw Error('请上传 30,000 字符以内的 TXT、Markdown 或 CSV 文件。')
      const text = await file.text()
      if (!text.trim() || text.length > maxLength || /[\uFFFD\0]/.test(text))
        throw Error('请使用 UTF-8 文本，长度为 1 至 30,000 字符。')
      setDraft({ name: file.name, text, origin: '本机文件' })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setReading(false)
    }
  }
  function save() {
    if (!mutate((x) => remember(x, { ...draft, audience: scope }), '已收录至企业知识库')) return
    const whoNext =
      scope.kind === 'employee'
        ? scope.id
        : scope.kind === 'department'
          ? c.staff.find((s) => s.dept === scope.dept)?.id
          : who
    setWho(whoNext || who)
    setQuery(draft.origin === '示例资料' ? exampleQuestion : '')
    setDraft(blank)
    open('search')
  }
  function loadExample() {
    setDraft(example)
    open('add')
  }
  return (
    <div className="ws-stack m15">
      <div className="ws-row m15-tabs">
        <button
          className="ws-btn"
          aria-pressed={tab === 'search'}
          disabled={reading}
          onClick={() => open('search')}
        >
          <SearchIcon /> 检索问答
        </button>
        <button
          className="ws-btn"
          aria-pressed={tab === 'manage'}
          disabled={reading}
          onClick={() => open('manage')}
        >
          <BookOpen /> 知识台账 · {docs.length}
        </button>
        <button
          className="ws-btn"
          aria-pressed={tab === 'add'}
          disabled={reading}
          onClick={() => open('add')}
        >
          <FilePlus2 /> 收录知识
        </button>
        {navigate && tab === 'search' && (
          <button className="ws-btn" disabled={pending || reading} onClick={() => navigate(38)}>
            混合检索
          </button>
        )}
      </div>

      {tab === 'add' && (
        <section className="ws-card ws-stack">
          <h3>收录资料或长期经验</h3>
          <div className="ws-row">
            <input
              ref={upload}
              type="file"
              hidden
              accept=".md,.txt,.markdown,.csv"
              onChange={(e) => {
                void read(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <button className="ws-btn" disabled={reading} onClick={() => upload.current?.click()}>
              <Upload /> {reading ? '正在读取' : '选择本机文件'}
            </button>
            <select
              aria-label="选择文件中心资料"
              disabled={!files.length || reading}
              value=""
              onChange={(e) => {
                const f = files[+e.target.value]
                if (f) setDraft({ ...f, origin: '文件中心' })
                setError('')
              }}
            >
              <option value="" disabled>
                {files.length ? '从文件中心选择' : '文件中心暂无文稿'}
              </option>
              {files.map((f, i) => (
                <option key={i} value={i}>
                  {f.name}
                </option>
              ))}
            </select>
            <button className="ws-btn" disabled={reading} onClick={loadExample}>
              载入示例
            </button>
          </div>
          <label className="ws-field">
            资料名称
            <input
              value={draft.name}
              maxLength={160}
              disabled={reading}
              placeholder="例如 首发文章审核规范"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="ws-field">
            正文 · {draft.origin}
            <textarea
              rows={8}
              value={draft.text}
              disabled={reading}
              placeholder="粘贴资料，或写下可供团队长期复用的经验。"
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            />
          </label>
          <div className="ws-row">
            <ScopeSelect c={c} value={scope} onChange={setScope} />
            <button
              className="ws-primary"
              disabled={
                reading ||
                !draft.name.trim() ||
                !draft.text.trim() ||
                draft.text.length > maxLength ||
                draft.name.length > 160
              }
              onClick={save}
            >
              确认收录并授权
            </button>
            <span className="ws-muted">{draft.text.length.toLocaleString()} / 30,000 字符</span>
          </div>
          <p className="ws-muted">
            授权给{scopeName(c, scope)}
            。正文作为独立副本写入本机公司存档，随导出文件保存，原文件修改不会自动同步。
          </p>
        </section>
      )}

      {tab === 'manage' && (
        <>
          <div className="ws-row">
            <ListFilter size={17} />
            <input
              placeholder="按资料名称筛选"
              aria-label="按资料名称筛选"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <span className="ws-muted">
              {docs.length} / {maxEntries} 份 · 已用{' '}
              {docs.reduce((n, d) => n + d.text.length, 0).toLocaleString()} /{' '}
              {maxTotal.toLocaleString()} 字符
            </span>
          </div>
          <p className="ws-muted">
            CEO 可展开原文、调整范围或撤销授权。撤销后员工无法再次检索，已发送的副本仍会保留。
          </p>
          {!matches.length && (
            <p className="ws-card">
              {docs.length ? '没有匹配的资料。' : '知识库为空，请先收录一份资料。'}
            </p>
          )}
          {matches.map((doc) => (
            <Record key={doc.id} {...{ c, doc, mutate }} />
          ))}
        </>
      )}

      {tab === 'search' && (
        <>
          <form
            className="ws-card ws-stack"
            onSubmit={(e) => {
              e.preventDefault()
              run()
            }}
          >
            <div className="ws-row">
              <select
                aria-label="检索员工"
                value={who}
                onChange={(e) => {
                  reset()
                  setWho(e.target.value)
                }}
              >
                {!person && (
                  <option disabled value="">
                    请选择员工
                  </option>
                )}
                {c.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.dept}
                  </option>
                ))}
              </select>
              <span className="ws-muted">
                {!person
                  ? '请先招聘员工'
                  : canRead
                    ? '可查 ' + n + ' 份资料 · 本机检索不消耗模型额度'
                    : '请在员工 AI 设置中开启「原文核查」'}
              </span>
            </div>
            <div className="ws-row">
              <input
                className="m15-question"
                aria-label="知识库问题"
                value={query}
                maxLength={maxQuestion}
                onChange={(e) => {
                  reset()
                  setQuery(e.target.value)
                }}
                placeholder={exampleQuestion}
              />
              <button
                className="ws-primary"
                type="submit"
                disabled={!query.trim() || !n || pending}
              >
                <SearchIcon /> 检索依据
              </button>
            </div>
            {!docs.length && (
              <div className="m15-empty">
                <BookOpen size={26} />
                <div>
                  <b>从一份审核规范开始</b>
                  <p>先确认谁能使用这份示例，再向员工提问，核对原文和行号。</p>
                </div>
                <button type="button" className="ws-btn" onClick={loadExample}>
                  载入示例
                </button>
              </div>
            )}
            {!!docs.length && !n && (
              <span className="ws-muted">请更换员工，或在知识台账中检查授权范围。</span>
            )}
          </form>
          {search &&
            (!search.hits.length ? (
              <p className="ws-card" role="status">
                当前范围内没有匹配的依据。请用资料中的关键词重试，或补充资料。
              </p>
            ) : (
              <section className="ws-card ws-stack">
                <h3>
                  原文摘答 · {person?.name} 找到 {search.hits.length} 处依据
                </h3>
                {search.hits.map((h, i) => (
                  <div key={h.doc + ':' + h.line + ':' + h.column}>
                    <label className="m15-hit">
                      <input
                        type="checkbox"
                        checked={indexes.includes(i)}
                        onChange={(e) => {
                          clearAnswer()
                          setIndexes(
                            e.target.checked
                              ? [...indexes, i].sort((a, b) => a - b)
                              : indexes.filter((j) => j !== i),
                          )
                        }}
                      />
                      <span>
                        <small>
                          {indexes.includes(i) && '[' + (indexes.indexOf(i) + 1) + '] '}
                          {cite(h)}
                        </small>
                        <span className="m15-excerpt">{h.text}</span>
                      </span>
                    </label>
                    <CitationSource hit={h} text={docs.find((doc) => doc.id === h.doc)!.text} />
                  </div>
                ))}
                {!!selected.length && (
                  <>
                    {answer && (
                      <div className="m15-answer">
                        <b>模型答复 · 请对照编号核实</b>
                        <p className="m15-excerpt">{answer}</p>
                      </div>
                    )}
                    {canWrite ? (
                      <div className="ws-row">
                        {pending ? (
                          <button
                            className="ws-btn"
                            onClick={() => {
                              clearAnswer()
                              notify('已停止等待模型答复')
                            }}
                          >
                            停止生成
                          </button>
                        ) : (
                          <>
                            <label className="m15-check">
                              <input
                                type="checkbox"
                                checked={consent}
                                onChange={(e) => allow(e.target.checked)}
                              />
                              允许将问题和 {selected.length} 处摘引及出处发给 {canWrite.model}（
                              {canWrite.destination}），消耗一次模型调用。
                            </label>
                            <button className="ws-btn" onClick={ask} disabled={!consent}>
                              {answer ? '重新生成' : '模型回答'}
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <p className="ws-muted">
                        当前为本地摘答。配置模型并开启该员工的模型写稿权限后，可生成带引用的回答。
                      </p>
                    )}
                    <label className="m15-check">
                      <input
                        type="checkbox"
                        disabled={pending}
                        checked={transfer}
                        onChange={(e) => authorize(e.target.checked)}
                      />
                      允许将问题、{answer && '模型答复、'}
                      勾选的摘引及出处转为独立副本，接收方需重新授权。
                    </label>
                    <div className="ws-row">
                      <button
                        className="ws-btn"
                        disabled={!transfer || pending}
                        onClick={() => send(13)}
                      >
                        交给协作团队
                      </button>
                      <button
                        className="ws-btn"
                        disabled={!transfer || pending}
                        onClick={() => send(16)}
                      >
                        带入会议
                      </button>
                      <button
                        className="ws-btn"
                        disabled={!transfer || pending}
                        onClick={() => send(18)}
                      >
                        送到专业办公
                      </button>
                    </div>
                  </>
                )}
              </section>
            ))}
        </>
      )}
      {error && (
        <p role="alert" className="m15-warning">
          {error}
        </p>
      )}
    </div>
  )
}
