import { useEffect, useState } from 'react'
import { ArrowRight, Database, Network, Search } from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace } from '../../quality/application/trace'
import { trialInput } from '../../../application/pipeline'
import {
  available54,
  index54,
  key54,
  pack54,
  preview54,
  query54,
  read54,
  resolve54,
  write54,
  type Hit54,
  type Memory54,
  type Evidence54,
} from '../application/memoryStore'
import type { ModuleProps } from '../../platform/application/workspace'

const message = (e: unknown) => (e instanceof Error ? e.message : '本机记忆不可用。')
function parse(s: string) {
  try {
    return JSON.parse(s)
  } catch {
    throw Error('向量格式有误，请检查 JSON 数组。')
  }
}
type Mode = 'trial' | 'seed' | 'library'
const scopeOf = (sources: ReturnType<typeof resolve54>) =>
  JSON.stringify(sources.map((s) => [s.id, s.state, s.rows[0]?.name]))

export default function M54Panel(props: ModuleProps) {
  return <Workspace key={props.c.id} {...props} />
}
function Workspace(props: ModuleProps) {
  const { c, seed } = props
  const [mode, change] = useState<Mode>(seed ? 'seed' : 'library')
  const [person, choose] = useState(c.staff[0]?.id ?? '')
  const active = c.staff.some((s) => s.id === person) ? person : ''
  const [turn, bump] = useState(0)
  useEffect(() => {
    if (seed) {
      change('seed')
      bump((n) => n + 1)
    }
  }, [seed])
  return (
    <div className="m54 ws-stack">
      <div className="m54-head ws-row">
        <Database size={18} />
        <strong>
          {mode === 'trial' ? '临时演练' : mode === 'seed' ? '本次转入' : '本机记忆库'}
        </strong>
        <select aria-label="记忆所属员工" value={active} onChange={(e) => choose(e.target.value)}>
          {!active && <option value="">请选择本公司员工</option>}
          {c.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.dept}
            </option>
          ))}
        </select>
        {mode !== 'library' && (
          <button className="ws-btn" onClick={() => change('library')}>
            返回记忆库
          </button>
        )}
        {mode !== 'seed' && seed && (
          <button className="ws-btn" onClick={() => change('seed')}>
            查看转入资料
          </button>
        )}
        <button
          className="ws-btn"
          onClick={() => {
            change('trial')
            bump((n) => n + 1)
          }}
        >
          载入售后示例
        </button>
      </div>
      <Memory
        key={[mode, active, turn].join('/')}
        {...props}
        mode={mode}
        person={active}
        close={() => change('library')}
      />
    </div>
  )
}

function Memory({
  c,
  seed,
  mode,
  person,
  close,
  canWrite,
  share,
  notify,
  navigate,
}: ModuleProps & { mode: Mode; person: string; close: () => void }) {
  const sample = mode === 'trial' ? trialInput : mode === 'seed' ? seed : undefined
  const parent = mode === 'seed' ? seed?.parentRun : undefined
  function load() {
    try {
      return { items: sample || !person ? [] : read54(c, person), error: '' }
    } catch (e) {
      return { items: [], error: message(e) }
    }
  }
  const [store, update] = useState(load)
  const [goal, ask] = useState(sample?.goal ?? '')
  const [space, setSpace] = useState('')
  const [queryVector, setVector] = useState('')
  const [result, setResult] = useState<{ run: string; hits: Hit54[]; scope: string }>()
  const [selection, select] = useState<string[]>([])
  const [whole, setWhole] = useState(false)
  const [error, warn] = useState('')
  const [confirm, setConfirm] = useState('')
  const [clock, tick] = useState(0)
  function clear() {
    setResult(undefined)
    select([])
    setWhole(false)
    warn('')
    setConfirm('')
  }
  useEffect(() => {
    if (sample) return
    function reload(event: StorageEvent) {
      if (!event.key || event.key === key54(c, person)) {
        update(load())
        clear()
        ask('')
      }
    }
    window.addEventListener('storage', reload)
    return () => window.removeEventListener('storage', reload)
  }, [c.id, person, sample])
  useEffect(() => {
    const now = Date.now()
    const next = Math.min(...store.items.map((m) => m.data?.expires ?? 0).filter((n) => n > now))
    if (!Number.isFinite(next)) return
    const id = window.setTimeout(() => tick((n) => n + 1), Math.min(next - now + 1, 2147483647))
    return () => window.clearTimeout(id)
  }, [store, clock])

  let problem = store.error
  let sources: ReturnType<typeof resolve54> = []
  let docs: ReturnType<typeof available54> = []
  try {
    if (sample) sources = [{ id: 'preview', state: '临时', rows: preview54(sample) }]
    else if (!problem) {
      docs = available54(c, person)
      sources = resolve54(c, person, store.items)
    }
  } catch (e) {
    problem = message(e)
  }
  const rows = sources.flatMap((s) => s.rows)
  const graph = rows.filter((row) => row.relation)
  const scope = scopeOf(sources)
  const hits = result?.scope === scope ? result.hits : undefined
  useEffect(() => {
    // An entity used as the query may itself belong to a revoked source.
    if (result && !hits) {
      clear()
      ask('')
      warn('有效来源已变化，请重新召回。')
    }
  }, [hits, result])
  function checked(requireScope = false) {
    if (canWrite && !canWrite()) throw Error('公司存档已变化，请先刷新页面。')
    if (sample) return preview54(sample)
    const fresh = read54(c, person)
    if (JSON.stringify(store.items) !== JSON.stringify(fresh)) {
      update({ items: fresh, error: '' })
      clear()
      ask('')
      throw Error('记忆库已有变化，请重试。')
    }
    const active = resolve54(c, person, fresh)
    if (requireScope && scopeOf(active) !== scope) throw Error('有效来源已变化，请重新召回。')
    return active.flatMap((s) => s.rows)
  }
  function act(f: () => void) {
    warn('')
    try {
      f()
    } catch (e) {
      warn(message(e))
    }
  }
  function persist(next: Memory54[], previous = store.items) {
    checked()
    write54(c, person, previous, next)
    update({ items: next, error: '' })
    clear()
  }
  function recall(question = goal, raw = queryVector) {
    clear()
    act(() => {
      const start = Date.now()
      const run = uid()
      const hits = query54(
        checked(),
        question,
        raw.trim() ? { space: space.trim(), values: parse(raw) } : undefined,
      )
      setResult({ run, hits, scope })
      if (mode === 'trial') select(hits.map((h) => h.id))
      linkTrace(c.id, run, parent)
      trace(c.id, { module: 54, run, start, end: Date.now(), step: '召回记忆依据', status: 'done' })
    })
  }
  function transfer() {
    if (!result || !hits) return
    act(() => {
      const live = checked(true)
      const text = mode === 'trial' && whole ? trialInput.text : pack54(live, hits, selection)
      const selected = hits.filter((h) => selection.includes(h.id))
      const name =
        sample?.name ??
        (new Set(selected.map((h) => h.doc)).size === 1 ? selected[0].name : '企业记忆摘录.txt')
      const start = Date.now()
      trace(c.id, {
        module: 54,
        run: result.run,
        start,
        end: Date.now(),
        step: '转交记忆原文',
        status: 'done',
      })
      share(53, name, text, goal, undefined, result.run)
    })
  }
  const [name, rename] = useState(seed && mode === 'seed' ? seed.name : '')
  const [text, edit] = useState(seed && mode === 'seed' ? seed.text : '')
  const [source, pick] = useState('')
  const [expires, expire] = useState('')
  const [vectors, setRows] = useState('')
  const [model, setModel] = useState('')
  function add() {
    act(() => {
      const entry = index54(
        c,
        person,
        source ? { m15: source } : { name: name.trim(), text },
        expires ? new Date(expires).getTime() : 0,
        vectors.trim() ? { space: model.trim(), rows: parse(vectors) } : undefined,
      )
      const previous = sample ? read54(c, person) : store.items
      if (
        previous.some((m) => {
          const s = m.data?.source
          return (
            s &&
            (!m.data?.expires || m.data.expires > Date.now()) &&
            ('m15' in s ? s.m15 === source : !source && s.name === name.trim() && s.text === text)
          )
        })
      )
        throw Error('已存在相同资料，请先撤回旧条目。')
      persist([...previous, entry], previous)
      edit('')
      rename('')
      pick('')
      expire('')
      setRows('')
      setModel('')
      notify('已保存到所选员工的本机记忆库。')
      if (sample) close()
    })
  }
  function changeEntry(id: string, remove: boolean) {
    const label = (remove ? 'delete/' : 'revoke/') + id
    if (confirm !== label) {
      setConfirm(label)
      return
    }
    act(() => {
      persist(
        remove
          ? store.items.filter((m) => m.id !== id)
          : store.items.map((m) => (m.id === id ? { ...m, data: null } : m)),
      )
      ask('')
    })
  }
  const [page, setPage] = useState(0)
  const start = Math.min(page, Math.max(0, Math.floor((graph.length - 1) / 6))) * 6
  return (
    <>
      {problem && (
        <div className="ws-alert" role="alert">
          {problem}
        </div>
      )}
      {error && (
        <div className="ws-alert" role="alert">
          {error}
        </div>
      )}
      <div className="m54-grid">
        <div className="ws-stack">
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <Search size={18} />
              <h3>跨任务召回</h3>
              <span className="ws-muted">
                {sources.filter((s) => s.rows.length).length} 份有效资料 · {rows.length} 行原文
              </span>
            </div>
            {sample ? (
              <details>
                <summary>{sample.name} · 临时检索，不写入记忆库</summary>
                <pre>{sample.text}</pre>
              </details>
            ) : (
              <div className="ws-muted">
                本机按公司和员工分开保存，不进入公司快照。默认使用本地词组向量和规则图谱，无需连接模型。
              </div>
            )}
            <label className="ws-field">
              本次任务要找什么？
              <textarea
                rows={3}
                value={goal}
                maxLength={1200}
                placeholder="例如，退货政策有哪些例外？"
                onChange={(e) => {
                  ask(e.target.value)
                  clear()
                }}
              />
            </label>
            {!sample && (
              <details>
                <summary>使用自己的查询向量</summary>
                <div className="ws-row">
                  <input
                    aria-label="查询向量空间"
                    placeholder="向量空间名"
                    value={space}
                    onChange={(e) => {
                      setSpace(e.target.value)
                      clear()
                    }}
                  />
                  <input
                    aria-label="查询向量"
                    placeholder="[0.2, 0.8]"
                    value={queryVector}
                    onChange={(e) => {
                      setVector(e.target.value)
                      clear()
                    }}
                  />
                </div>
                <small>同空间、同维度余弦检索，同时保留图谱关联。留空恢复本地向量。</small>
              </details>
            )}
            <div className="ws-row">
              <button
                className="ws-primary"
                disabled={!!problem || !goal.trim() || !rows.length}
                onClick={() => recall()}
              >
                召回依据
              </button>
              {!rows.length && !problem && (
                <span className="ws-muted">先新增资料、从 M15 摄取或载入售后示例。</span>
              )}
            </div>
          </section>
          {hits && (
            <section className="ws-card ws-stack">
              <div className="ws-row">
                <h3>原文依据 · {hits.length}</h3>
                {!!hits.length && (
                  <button
                    className="ws-btn"
                    disabled={whole}
                    onClick={() =>
                      select(selection.length === hits.length ? [] : hits.map((h) => h.id))
                    }
                  >
                    {selection.length === hits.length ? '取消全选' : '全选依据'}
                  </button>
                )}
              </div>
              {!hits.length && (
                <span className="ws-muted">没有匹配的依据，请改用资料中的实体名或其他关键词。</span>
              )}
              {hits.map((h) => (
                <label className="m54-hit" key={h.id}>
                  <input
                    type="checkbox"
                    disabled={whole}
                    checked={whole || selection.includes(h.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selection, h.id]
                          : selection.filter((id) => id !== h.id),
                      )
                    }
                  />
                  <span>
                    <strong>{h.text}</strong>
                    <small>
                      {h.name} · 第 {h.line} 行 · {h.reason} · {h.score.toFixed(2)}
                    </small>
                  </span>
                </label>
              ))}
              {mode === 'trial' && (
                <label>
                  <input
                    type="checkbox"
                    checked={whole}
                    onChange={(e) => setWhole(e.target.checked)}
                  />
                  转交全文（仅此示例，含无关段落）
                </label>
              )}
              <div className="ws-row">
                <button
                  className="ws-primary"
                  disabled={!whole && !selection.length}
                  onClick={transfer}
                >
                  转交上下文引擎
                  <ArrowRight size={15} />
                </button>
                <small>{whole ? '全部示例' : selection.length + ' 行原文'} · 按资料顺序发送</small>
              </div>
            </section>
          )}
        </div>
        <div className="ws-stack">
          {mode !== 'trial' && !problem && (
            <section
              className="ws-card ws-stack"
              data-unsaved={!sample && !!(name || text || vectors)}
            >
              <h3>{sample ? '保存转入资料' : '新增资料'}</h3>
              {!sample && (
                <label className="ws-field">
                  来源
                  <select
                    aria-label="新增记忆来源"
                    value={source}
                    onChange={(e) => {
                      pick(e.target.value)
                      setRows('')
                      warn('')
                    }}
                  >
                    <option value="">粘贴原文</option>
                    {docs.map((doc) => (
                      <option value={doc.id} key={doc.id}>
                        M15 · {doc.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!sample && !docs.length && (
                <small>
                  暂无获授权的 M15 资料。
                  {navigate && (
                    <button className="ws-btn" onClick={() => navigate(15)}>
                      前往知识库
                    </button>
                  )}
                </small>
              )}
              {!source && !sample && (
                <>
                  <input
                    aria-label="资料名"
                    value={name}
                    maxLength={160}
                    placeholder="资料名"
                    onChange={(e) => rename(e.target.value)}
                  />
                  <textarea
                    rows={4}
                    aria-label="资料原文"
                    placeholder={
                      '每行一条完整原文。例如\n海风计划 | 负责人 | 周宁\n周宁属于运营组。'
                    }
                    value={text}
                    maxLength={30000}
                    onChange={(e) => edit(e.target.value)}
                  />
                </>
              )}
              <details>
                <summary>有效期与自有向量（可选）</summary>
                <div className="ws-stack">
                  <label className="ws-field">
                    到期时间（留空长期有效）
                    <input
                      type="datetime-local"
                      value={expires}
                      onChange={(e) => expire(e.target.value)}
                    />
                  </label>
                  <input
                    aria-label="资料向量空间"
                    placeholder="模型名和版本，如 team-v1"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  />
                  <textarea
                    aria-label="资料向量"
                    placeholder="[[0.1,0.8],[0.3,0.7]]"
                    value={vectors}
                    onChange={(e) => setRows(e.target.value)}
                  />
                  <small>按非空行顺序粘贴等长向量数组，每行 2 至 4096 维。</small>
                </div>
              </details>
              <button className="ws-btn" disabled={!person} onClick={add}>
                {source ? '从 M15 摄取' : '保存到个人记忆'}
              </button>
            </section>
          )}
          {!sample && !!sources.length && (
            <section className="ws-card ws-stack">
              <h3>来源管理</h3>
              {sources.map(({ id, state, rows }, i) => {
                const data = store.items[i].data
                return (
                  <div key={id} className="m54-source">
                    <strong>{rows[0]?.name || '条目 ' + id.slice(0, 6)}</strong>
                    <small>
                      {state}
                      {rows.length ? ' · ' + rows.length + ' 行' : ''}
                      {rows.length && data?.embedding
                        ? ' · ' +
                          data.embedding.space +
                          ' / ' +
                          data.embedding.rows[0].length +
                          ' 维'
                        : ''}
                      {data?.expires
                        ? ' · ' + new Date(data.expires).toLocaleString() + ' 到期'
                        : ''}
                    </small>
                    <div className="ws-row">
                      {data && (
                        <button className="ws-btn" onClick={() => changeEntry(id, false)}>
                          {confirm === 'revoke/' + id ? '确认撤回' : '撤回'}
                        </button>
                      )}
                      <button className="ws-btn" onClick={() => changeEntry(id, true)}>
                        {confirm === 'delete/' + id ? '确认删除' : '删除'}
                      </button>
                      {confirm.endsWith('/' + id) && (
                        <button className="ws-btn" onClick={() => setConfirm('')}>
                          取消
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
              <small>
                撤回会清除原文与索引并保留空记录。删除会移除整条记录。均不改变 M15 原件。
              </small>
            </section>
          )}
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <Network size={18} />
              <h3>知识图谱 · {graph.length} 条关系</h3>
            </div>
            <small>点击实体查找关联原文。规则提取的关系请对照证据核实。</small>
            {!graph.length && (
              <span className="ws-muted">
                可用「实体 | 关系 | 实体」逐行记录，也能识别“负责”“属于”等句式。
              </span>
            )}
            {graph.slice(start, start + 6).map((row) => (
              <Edge
                key={row.id}
                row={row}
                search={(s) => {
                  ask(s)
                  setVector('')
                  recall(s, '')
                }}
              />
            ))}
            {graph.length > 6 && (
              <div className="ws-row">
                <button className="ws-btn" disabled={!start} onClick={() => setPage(start / 6 - 1)}>
                  上一页
                </button>
                <button
                  className="ws-btn"
                  disabled={start + 6 >= graph.length}
                  onClick={() => setPage(start / 6 + 1)}
                >
                  下一页
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  )
}

function Edge({ row, search }: { row: Evidence54; search: (s: string) => void }) {
  const { from, via, to } = row.relation!
  return (
    <div className="m54-edge">
      <div>
        <button onClick={() => search(from)}>{from}</button>
        <span>{via} →</span>
        <button onClick={() => search(to)}>{to}</button>
      </div>
      <details>
        <summary>
          {row.name} · 第 {row.line} 行
        </summary>
        <pre>{row.text}</pre>
      </details>
    </div>
  )
}
