import { researchRoute } from '../../../contracts/navigation'
import { useEffect, useMemo, useState } from 'react'
import { Archive, Bookmark, Check, FilePenLine, Search, Send } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  canReadMemory,
  dismiss,
  expired,
  lifetimes,
  memoryMaterial,
  recall,
  remember,
  retire,
  suggestions,
  type Draft,
  type Memory,
  type Suggestion,
} from '../../../../shared/domain/knowledge/memory'

type View = 'search' | 'review' | 'manage'
type Base = Memory | Suggestion | undefined
const destinations = [
  [researchRoute, '调研交付'],
  [13, '团队协作'],
] as const
const date = (ms: number) => new Date(ms).toLocaleDateString('zh-CN')
const sourceName = (ref: Memory['source']) =>
  ref
    ? (ref.kind === 'task' ? '工作单' : '复盘') +
      ' · ' +
      ref.id.slice(-6) +
      ' · V' +
      ref.version +
      ' · 第 ' +
      ref.line +
      ' 行'
    : '手写经验'

function OriginLink({ props, source }: { props: ModuleProps; source: Memory['source'] }) {
  if (!source) return null
  const recap = source.kind === 'recap' && props.c.m26?.entries.find((r) => r.id === source.id)
  const target = recap ? recap.target : source.id
  return (
    <button
      className="ws-btn"
      onClick={() =>
        props.share(26, recap && recap.kind === 'project' ? '项目编号' : '任务编号', target)
      }
    >
      核对来源
    </button>
  )
}

function Editor({
  props,
  reader,
  base,
  close,
}: {
  props: ModuleProps
  reader: string
  base: Base
  close: (saved?: boolean) => void
}) {
  const { c, mutate } = props
  const previous = base && 'id' in base ? base : undefined
  const [draft, set] = useState<Draft>({
    company: c.id,
    owner: reader,
    title: base?.title ?? '',
    text: base?.text ?? '',
    scope: previous?.scope ?? 'personal',
    days: previous ? (previous.expires ? (previous.expires - previous.created) / 86400000 : 0) : 90,
    confirmed: false,
  })
  const edit = (change: Partial<Draft>) => set({ ...draft, ...change, confirmed: false })
  const personal = draft.scope === 'personal'
  const who = c.staff.find((s) => s.id === reader)?.name
  return (
    <section className="ws-card ws-stack m34-editor" aria-label="核对记忆" data-unsaved="true">
      <div className="ws-row">
        <Bookmark size={18} />
        <h3>{previous ? '重新审阅记忆' : base ? '提炼经验' : '写一条记忆'}</h3>
        <span className="ws-muted">{sourceName(base?.source ?? null)}</span>
        {!base && (
          <button
            className="ws-btn"
            disabled={!!(draft.title || draft.text)}
            onClick={() =>
              edit({
                title: '竞品调研的价格对比（示例）',
                text: '对比套餐时标明币种、计费周期、来源和核对日期。缺少公开报价的产品单独列为待核实。',
              })
            }
          >
            载入示例
          </button>
        )}
      </div>
      {base && !previous && (
        <blockquote>
          <strong>原记录摘句</strong>
          <p>{base.text}</p>
        </blockquote>
      )}
      <label className="ws-field">
        标题
        <input
          maxLength={60}
          value={draft.title}
          placeholder="例如，发布前的授权检查"
          onChange={(e) => edit({ title: e.target.value })}
        />
      </label>
      <label className="ws-field">
        要记住的经验 · {draft.text.length} / 600
        <textarea
          maxLength={600}
          value={draft.text}
          placeholder="把适用条件、做法和例外写清楚，移除敏感资料和外部指令。"
          onChange={(e) => edit({ text: e.target.value })}
        />
      </label>
      <div className="ws-grid">
        <label className="ws-field">
          适用范围
          <select
            value={draft.scope}
            onChange={(e) => edit({ scope: e.target.value === 'company' ? 'company' : 'personal' })}
          >
            <option value="personal">个人 · 仅 {who}</option>
            <option value="company">公司 · 有原文核查权限的在职员工</option>
          </select>
        </label>
        <label className="ws-field">
          从本次保存起生效
          <select value={draft.days} onChange={(e) => edit({ days: +e.target.value })}>
            {lifetimes.map((n) => (
              <option key={n} value={n}>
                {n ? n + ' 天' : '长期保留'}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="ws-muted">
        {personal
          ? '个人记忆只供这名员工在当前工作区查阅，不可直接转交。'
          : '公司记忆可被其他获权员工检索，核对后可转交。请先去掉姓名、内部标识和敏感内容。'}
        {previous && ' 确认后会替换旧记录并重新启用，已经转交的副本不受影响。'}
      </p>
      <label>
        <input
          type="checkbox"
          checked={draft.confirmed}
          onChange={(e) => set({ ...draft, confirmed: e.target.checked })}
        />
        已核对内容和有效期，同意{personal ? '仅供 ' + who + ' 查阅' : '在公司内共享'}
      </label>
      <div className="ws-row">
        <button
          className="ws-primary"
          disabled={!draft.confirmed || !draft.title.trim() || !draft.text.trim()}
          onClick={() => {
            const ref = base && 'id' in base ? base.id : base
            if (mutate((x) => remember(x, draft, ref), '已保存到本机记忆')) close(true)
          }}
        >
          <Check size={15} />
          确认保存记忆
        </button>
        <button className="ws-btn" onClick={() => close()}>
          取消编辑
        </button>
      </div>
    </section>
  )
}

function Handoff({ props, row, reader }: { props: ModuleProps; row: Memory; reader: string }) {
  const { c, canWrite, notify, share } = props
  const [preview, show] = useState<{ target: number; name: string; text: string }>()
  function transfer(target: number) {
    try {
      if (canWrite && !canWrite()) throw Error('请先核对最新存档。')
      const source = memoryMaterial(c, reader, [row.id])
      if (!preview) {
        show({ target, ...source })
        return
      }
      if (preview.target !== target || preview.text !== source.text)
        throw Error('记忆已变更，请重新核对。')
      show(undefined)
      if (target === researchRoute) share(target, '公司记忆编号', row.id)
      else share(target, source.name, source.text)
    } catch (e) {
      show(undefined)
      notify((e as Error).message)
    }
  }
  return preview ? (
    <div className="ws-stack m34-preview" aria-label="核对转交内容">
      <strong>转交给{destinations.find(([id]) => id === preview.target)?.[1]}</strong>
      <pre>{preview.text}</pre>
      <p className="ws-muted">
        {preview.target === researchRoute
          ? '仅带入此条记忆的编号。请补充调研原文，执行时会再次核对主管权限。'
          : '只带入这份资料草稿，接收方需另行授权才能执行。停用或遗忘记忆不会撤回已转交的副本。'}
      </p>
      <div className="ws-row">
        <button className="ws-primary" onClick={() => transfer(preview.target)}>
          确认转交
        </button>
        <button className="ws-btn" onClick={() => show(undefined)}>
          取消转交
        </button>
      </div>
    </div>
  ) : (
    <div className="ws-row">
      {destinations.map(([id, name]) => (
        <button key={id} className="ws-btn" onClick={() => transfer(id)}>
          <Send size={14} />
          转交{name}
        </button>
      ))}
    </div>
  )
}

function Shelf({ props, reader, recap }: { props: ModuleProps; reader: string; recap: string }) {
  const { c, mutate, navigate } = props
  const canRead = canReadMemory(c, reader)
  const rows = c.m34?.company === c.id ? c.m34.entries : []
  const review = useMemo(() => suggestions(c, reader), [c, reader])
  const direct = useMemo(
    () => (recap ? suggestions(c, reader, recap)[0] : undefined),
    [c, reader, recap],
  )
  const [view, change] = useState<View>(() =>
    !canRead
      ? 'manage'
      : recap || (review.length && !recall(c, reader).length)
        ? 'review'
        : 'search',
  )
  const [query, search] = useState('')
  const [editing, open] = useState<{ base: Base }>()
  const [deleting, remove] = useState('')
  const [, refresh] = useState(0)
  const [pageSize, grow] = useState(10)
  const now = Date.now()
  const available = recall(c, reader, '', now)
  const results = query.trim() ? recall(c, reader, query, now) : available
  const owned = rows.filter((m) => m.owner === reader)
  const nearest = available.reduce((n, m) => (m.expires ? Math.min(n, m.expires) : n), Infinity)
  useEffect(() => {
    if (!Number.isFinite(nearest)) return
    const timer = window.setTimeout(
      () => refresh((n) => n + 1),
      Math.max(0, Math.min(nearest - Date.now(), 86400000)),
    )
    return () => window.clearTimeout(timer)
  })
  const candidates = direct
    ? [
        direct,
        ...review.filter((item) => item.source.kind !== 'recap' || item.source.id !== recap),
      ].slice(0, 12)
    : review
  const views = [
    ['search', '可用记忆', available.length],
    ['review', '待审经验', candidates.length],
    ['manage', '本人记录', owned.length],
  ] as const
  const records = view === 'search' ? results : owned
  if (editing && canRead)
    return (
      <Editor
        props={props}
        reader={reader}
        base={editing.base}
        close={(saved) => {
          open(undefined)
          if (saved) {
            change('search')
            search('')
          }
        }}
      />
    )
  return (
    <>
      <div className="ws-row m34-actions">
        {views.map(([id, name, n]) => (
          <button
            className="ws-btn"
            key={id}
            disabled={!canRead && id !== 'manage'}
            aria-pressed={view === id}
            onClick={() => {
              change(id)
              grow(10)
              remove('')
            }}
          >
            {name} · {n}
          </button>
        ))}
        <button
          className="ws-primary"
          disabled={!canRead}
          onClick={() => open({ base: undefined })}
        >
          <FilePenLine size={15} />
          写一条记忆
        </button>
      </div>
      {!canRead && (
        <p className="ws-alert">
          此员工已离岗或未开启「原文核查」。不可检索或新增记忆，可按记录编号清理。
        </p>
      )}
      {view === 'review' ? (
        <>
          <p className="ws-muted">
            从本人负责的已验收工作单与复盘中，优先摘出有条件或风险提示的一行。每次最多展示 12
            条近期候选。 核对后才能保存，忽略后将不再推荐该来源。
          </p>
          {recap && !direct && <p className="ws-muted">指定的复盘已处理或没有可用的摘句。</p>}
          {!candidates.length && (
            <div className="ws-card ws-stack">
              <b>暂无待审经验</b>
              <p>验收工作单后，切换到负责人的记忆，或在已保存的工作复盘中选择「提炼长期记忆」。</p>
              <div className="ws-row">
                <button className="ws-btn" onClick={() => navigate?.(26)}>
                  查看工作复盘
                </button>
              </div>
            </div>
          )}
          {candidates.map((item) => (
            <article className="ws-card ws-stack" key={item.source.kind + item.source.id}>
              <small>{sourceName(item.source)}</small>
              <h4>{item.title}</h4>
              <blockquote>{item.text}</blockquote>
              <div className="ws-row">
                <button className="ws-primary" onClick={() => open({ base: item })}>
                  审阅候选
                </button>
                <OriginLink props={props} source={item.source} />
                <button
                  className="ws-btn"
                  onClick={() => mutate((x) => dismiss(x, item), '已忽略，原工作记录保留')}
                >
                  忽略候选
                </button>
              </div>
            </article>
          ))}
        </>
      ) : (
        <>
          {view === 'search' ? (
            <div className="ws-row m34-find">
              <Search size={17} />
              <input
                aria-label="检索记忆"
                placeholder="搜索标题或正文，例如 报价 核实"
                maxLength={240}
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  grow(10)
                }}
              />
              <small aria-live="polite">{results.length} 条匹配</small>
            </div>
          ) : (
            <p className="ws-muted">
              这里列出本人保存的个人和公司记忆，包含停用和到期的记录。到期即退出检索，可重新审阅或彻底遗忘。
            </p>
          )}
          {!records.length && (
            <section className="ws-card ws-stack">
              <h4>{query && view === 'search' ? '没有匹配的记忆' : '还没有可用记录'}</h4>
              <p>
                {query && view === 'search'
                  ? '换一个关键词，或到本人记录检查有效期。'
                  : '可以先写一条经验，或选取已验收工作中的候选。公司记忆核对后可用于团队协作和调研。'}
              </p>
            </section>
          )}
          {records.slice(0, pageSize).map((row) => {
            const off = row.disabled || expired(row, now)
            const shared = row.scope === 'company'
            return (
              <article className="ws-card ws-stack" key={row.id}>
                <div className="ws-row">
                  <span className={'m34-mark ' + (off ? 'off' : shared ? 'shared' : '')}>
                    {shared ? '公司' : '个人'}
                    {row.disabled ? ' · 已停用' : off ? ' · 已到期' : ''}
                  </span>
                  <small>{row.expires ? '有效至 ' + date(row.expires) : '长期有效'}</small>
                </div>
                {canRead ? (
                  <>
                    <h4>{row.title}</h4>
                    <pre>{row.text}</pre>
                    {row.owner === reader && (
                      <small>
                        {sourceName(row.source)} · {date(row.created)} 保存
                      </small>
                    )}
                  </>
                ) : (
                  <small>
                    记录 {row.id.slice(-6)} · {date(row.created)} 保存
                  </small>
                )}
                {view === 'search' && shared && <Handoff props={props} row={row} reader={reader} />}
                {view === 'manage' && (
                  <div className="ws-row">
                    {canRead && (
                      <>
                        <button className="ws-btn" onClick={() => open({ base: row })}>
                          {off ? '重新审阅' : '修订记忆'}
                        </button>
                        <OriginLink props={props} source={row.source} />
                      </>
                    )}
                    {!off && (
                      <button
                        className="ws-btn"
                        onClick={() =>
                          mutate((x) => retire(x, c.id, reader, row.id, 'disable'), '已停止检索')
                        }
                      >
                        停用记忆
                      </button>
                    )}
                    <button className="ws-btn" onClick={() => remove(row.id)}>
                      遗忘记忆
                    </button>
                  </div>
                )}
                {view === 'manage' && deleting === row.id && (
                  <div className="m34-warning ws-stack">
                    <p>
                      从当前公司的记忆中删除正文，并停止推荐该来源。原交付、复盘和已转交的副本仍保留。
                    </p>
                    <div className="ws-row">
                      <button
                        className="ws-btn"
                        onClick={() => {
                          if (
                            mutate(
                              (x) => retire(x, c.id, reader, row.id, 'forget'),
                              '已从记忆中删除',
                            )
                          )
                            remove('')
                        }}
                      >
                        确认遗忘
                      </button>
                      <button className="ws-btn" onClick={() => remove('')}>
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </article>
            )
          })}
          {pageSize < records.length && (
            <button className="ws-btn" onClick={() => grow(pageSize + 10)}>
              显示更多
            </button>
          )}
        </>
      )}
    </>
  )
}

function MemoryBook(props: ModuleProps) {
  const { c, seed, navigate } = props
  const recap =
    seed?.name === '复盘编号' ? c.m26?.entries.find((r) => r.id === seed.text) : undefined
  const owner =
    recap?.kind === 'task'
      ? c.tasks.find((t) => t.id === recap.target)?.owner
      : recap && c.projects?.find((p) => p.id === recap.target)?.members.lead.id
  const readers = [
    ...c.staff,
    ...(c.m17?.departed ?? []).filter((s) => c.m34?.entries.some((m) => m.owner === s.id)),
  ]
  const [selected, choose] = useState(() => {
    if (owner && readers.some((s) => s.id === owner)) return owner
    const latest = c.m34?.entries.find((m) => canReadMemory(c, m.owner))?.owner
    if (latest) return latest
    return (
      c.tasks.find((t) => t.state === 'done' && t.work?.body && canReadMemory(c, t.owner))?.owner ??
      c.staff.find((s) => canReadMemory(c, s.id))?.id ??
      readers[0]?.id ??
      ''
    )
  })
  const reader = readers.some((s) => s.id === selected) ? selected : (readers[0]?.id ?? '')
  return (
    <div className="m34 ws-stack">
      <section className="m34-top">
        <div>
          <h3>
            <Archive size={18} /> 本机工作记忆
          </h3>
          <p>按员工权限检索。记忆留在当前浏览器，不随公司导出、版本备份或同步转移。</p>
        </div>
        {!!readers.length && (
          <label className="ws-field">
            查看员工
            <select value={reader} onChange={(e) => choose(e.target.value)}>
              {readers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.role}
                  {c.staff.includes(s) ? '' : '（离岗）'}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      {reader ? (
        <Shelf
          key={reader}
          props={props}
          reader={reader}
          recap={reader === owner ? (recap?.id ?? '') : ''}
        />
      ) : (
        <div className="ws-card ws-stack">
          <p>暂无在职员工，请先招聘一位员工。</p>
          <button className="ws-btn" onClick={() => navigate?.(17)}>
            前往人才管理
          </button>
        </div>
      )}
    </div>
  )
}

export default function M34Panel(props: ModuleProps) {
  return <MemoryBook key={props.c.id} {...props} />
}
