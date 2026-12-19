import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowUpRight,
  Download,
  FlaskConical,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import { money } from '../../../../shared/domain/organization/finance'
import { clearTrace, readTrace, relatedRuns, tracePersistent } from '../application/trace'
import {
  chains,
  defaults,
  duration,
  example,
  measure,
  modules,
  phases47,
  safeReport,
  select,
  windows,
  type Chain,
  type Filters,
} from '../application/traces'
import type { ModuleProps } from '../../platform/application/workspace'

const absolute = (at: number) => new Date(at).toLocaleString('zh-CN', { hour12: false })
const count = (n: number) => n.toLocaleString('zh-CN')
function exportReport(rows: Chain[], demo: boolean) {
  const url = URL.createObjectURL(new Blob([safeReport(rows, demo)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = '执行观测-' + (demo ? '演练-' : '') + new Date().toISOString().slice(0, 10) + '.json'
  try {
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function Stats({ rows }: { rows: Chain[] }) {
  const m = measure(rows)
  return (
    <section className="m47-stats" aria-label="筛选汇总">
      <div>
        <small>执行链路</small>
        <strong>{count(m.chains)}</strong>
        <span>
          异常 {m.failed} · 待处理 {m.blocked}
        </span>
      </div>
      <div>
        <small>平均耗时</small>
        <strong>{m.timed ? duration(m.meanMs) : '—'}</strong>
        <span>
          可计算 {m.timed} / {m.chains} 条
        </span>
      </div>
      <div>
        <small>已知 Token · {m.calls} 次请求</small>
        <strong>
          {m.calls === 0 ? '—' : !m.inputs && !m.outputs ? '未知' : count(m.input + m.output)}
        </strong>
        <span>
          输入 {m.inputs ? count(m.input) : m.calls ? '未知' : '—'} · 输出{' '}
          {m.outputs ? count(m.output) : m.calls ? '未知' : '—'}
        </span>
        {m.partial > 0 && <span>其中 {m.partial} 次用量不全</span>}
      </div>
      <div>
        <small>已核账 · 美元</small>
        <strong>{m.paid ? money(m.actual) : '—'}</strong>
        <span>
          估算 {m.priced ? money(m.estimated) : '—'} · 未知 {m.unknown} 次
        </span>
      </div>
      {m.unlinked > 0 && <p>{m.unlinked} 条链路缺少对应模型回执，用量和费用仅汇总已有回执。</p>}
    </section>
  )
}

function Status({ state }: { state: Chain['state'] }) {
  return <span className={'m47-pill m47-' + state}>{phases47[state]}</span>
}
const totalTime = (row: Chain) => (row.end == null ? null : row.end - row.start)
const suffix = (id: string) => id.slice(-7)
function Detail({ row, demo, props }: { row: Chain; demo: boolean; props: ModuleProps }) {
  const { source } = row
  const totals = measure([row])
  const names = new Map(
    demo
      ? [
          ['lead', '主管'],
          ['editor', '编辑'],
        ]
      : [...props.c.staff, ...(props.c.m17?.departed ?? [])].map((s) => [s.id, s.name]),
  )
  const span = Math.max(row.last - row.start, 1)
  const hint =
    row.state === 'blocked'
      ? '请回原任务核对材料、授权或预算。'
      : row.state === 'failed'
        ? '请检查中断位置与原记录，核实结果后再决定是否重试。'
        : null
  return (
    <section className="m47-detail ws-card ws-stack" aria-label="链路详情">
      <div className="ws-row">
        <Status state={row.state} />
        <small>
          {modules[row.module]} · 尾号 {suffix(row.run)}
        </small>
      </div>
      <h3>{row.title}</h3>
      {row.parent && <small>上一步链路尾号 {suffix(row.parent)}</small>}
      <p className="ws-muted">
        {absolute(row.start)} 开始 · {row.points.length} 个节点 ·{' '}
        {row.state === 'running' ? '最近记录仍在执行' : '耗时 ' + duration(totalTime(row))}
      </p>
      {!!totals.calls && (
        <p className="m47-cost">
          <b>{totals.calls} 次模型请求</b>
          {totals.paid > 0 && <span>已核账 {money(totals.actual)}</span>}
          {totals.priced > 0 && <span>估算 {money(totals.estimated)}</span>}
          {totals.unknown > 0 && <span>费用未知 {totals.unknown} 次</span>}
        </p>
      )}
      {hint && <p className="m47-note">{hint}</p>}
      {!demo && (
        <div className="ws-row m47-links">
          {source?.type === 'task' && (
            <button className="ws-btn" onClick={() => props.openTask(source.id)}>
              查看任务
              <ArrowUpRight size={14} />
            </button>
          )}
          {source?.type === 'project' && props.openProject && (
            <button className="ws-btn" onClick={() => props.openProject?.(source.id)}>
              查看项目
              <ArrowUpRight size={14} />
            </button>
          )}
          {source?.type === 'team' && props.navigate && (
            <button className="ws-btn" onClick={() => props.navigate?.(13)}>
              团队协作
              <ArrowUpRight size={14} />
            </button>
          )}
          {row.accounting && props.duty && (
            <button className="ws-btn" onClick={props.openBudget}>
              核对回执
              <ArrowUpRight size={14} />
            </button>
          )}
          {typeof row.module === 'number' && props.navigate && (
            <button className="ws-btn" onClick={() => props.navigate?.(Number(row.module))}>
              打开{modules[row.module]}
              <ArrowUpRight size={14} />
            </button>
          )}
        </div>
      )}
      <div className="m47-axis">
        <small>相对开始时间</small>
        <small>末次活动 +{duration(row.last - row.start)}</small>
      </div>
      <ol className="m47-timeline" aria-label="步骤时间轴">
        {row.points.map((p, index) => {
          const left = ((p.start - row.start) / span) * 100
          const width = p.end == null ? 0 : (Math.max(0, p.end - p.start) / span) * 100
          const b = p.charge
          return (
            <li key={index} className={'m47-' + p.state}>
              <div className="m47-meter" aria-hidden="true">
                <i style={{ left: 'min(' + left + '%, calc(100% - 5px))', width: width + '%' }} />
              </div>
              <div className="m47-node">
                <strong>{p.label}</strong>
                <small>
                  +{duration(p.start - row.start)}
                  {p.end != null ? ' · 耗时 ' + duration(p.end - p.start) : ''}
                </small>
              </div>
              <p className="ws-muted">
                {[
                  p.owner ? names.get(p.owner) || '原员工' : '',
                  p.model,
                  p.dispatched != null && p.dispatched >= p.start
                    ? '接单后 ' + duration(p.dispatched - p.start) + ' 发出请求'
                    : '',
                  p.kind === 'step' ? phases47[p.state] : '',
                  p.kind === 'receipt' && p.model && !b ? '未发出请求' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {b && (
                <p className="ws-muted">
                  Token 输入 {b.input == null ? '未知' : count(b.input)} · 输出{' '}
                  {b.output == null ? '未知' : count(b.output)}
                  {' · '}
                  {b.actual != null
                    ? '已核账 ' + money(b.actual)
                    : b.estimate != null
                      ? '估算 ' + money(b.estimate)
                      : '费用未知'}
                </p>
              )}
              {!!p.reason && <p className="m47-reason">{p.reason}</p>}
            </li>
          )
        })}
      </ol>
      {row.operations?.length && (
        <details className="m47-operations">
          <summary>员工执行步骤 · 无单步计时</summary>
          <ol>
            {row.operations.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}

function Monitor(props: ModuleProps) {
  const { c, seed } = props
  const linked = seed?.name === '执行链路' ? seed.text : ''
  const [demo, setDemo] = useState(false)
  const [demoAt, exampleTime] = useState(Date.now)
  const [now, setNow] = useState(Date.now)
  const [focus, locate] = useState(linked)
  const [filters, filter] = useState<Filters>(defaults)
  const [selected, choose] = useState('')
  const [limit, show] = useState(16)
  const [confirm, ask] = useState(false)
  const [events, load] = useState(() => readTrace(c.id))
  const rows = useMemo(
    () => (demo ? example(demoAt) : chains(c, events)),
    [demo, c, events, demoAt],
  )
  const linkedRuns = useMemo(() => (focus ? relatedRuns(events, focus) : null), [events, focus])
  const relevant = linkedRuns
    ? rows.filter((r) => typeof r.module === 'number' && linkedRuns.has(r.run))
    : rows
  const visible = select(relevant, filters, demo ? demoAt : now)
  const row =
    visible.find((r) => r.key === selected) ?? visible.find((r) => r.run === focus) ?? visible[0]
  const related =
    !demo && row && typeof row.module === 'number' ? relatedRuns(events, row.run).size : 0
  function refresh() {
    load(readTrace(c.id))
    setNow(Date.now())
    ask(false)
  }
  useEffect(() => {
    window.addEventListener('consors:trace', refresh)
    return () => window.removeEventListener('consors:trace', refresh)
  }, [c.id])
  useEffect(() => {
    // Keep the clock current for rolling windows. Demonstration data stays
    // fixed until the viewer resets it.
    if (demo) return
    const timer = window.setTimeout(() => setNow(Date.now()), 30000)
    return () => window.clearTimeout(timer)
  }, [demo, now])
  function update(fields: Partial<Filters>) {
    filter({ ...filters, ...fields })
    show(16)
    choose('')
    ask(false)
    setNow(Date.now())
  }
  return (
    <div className="m47 ws-stack">
      <header className="ws-row">
        <h3>
          <Activity size={18} />
          {demo ? '演练 · 虚构记录' : c.name + ' · 执行概览'}
        </h3>
        {!demo && (
          <button
            className="ws-btn"
            onClick={() => {
              refresh()
              void props.duty?.request(c.id, { action: 'sync' })
            }}
          >
            <RefreshCw size={14} />
            刷新记录
          </button>
        )}
        <button
          className="ws-btn"
          aria-pressed={demo}
          onClick={() => {
            if (!demo) exampleTime(Date.now())
            setDemo(!demo)
            locate('')
            update(defaults)
          }}
        >
          <FlaskConical size={14} />
          {demo ? '返回公司' : '查看演练'}
        </button>
      </header>
      {demo ? (
        <p className="m47-note">4 条演练链路。数据为虚构示例，不影响公司记录或账单。</p>
      ) : (
        <p className="ws-muted">
          当前公司任务、项目、团队、值班回执及本浏览器 M43–M46、M48–M67
          步骤。按最近活动时间筛选，统计整条链路。
        </p>
      )}
      {!demo && !tracePersistent(c.id) && (
        <p role="alert" className="m47-note">
          浏览器存储不可用，新步骤只保存在当前页面。
        </p>
      )}
      {focus && (
        <div className="ws-row m47-focus">
          <span>
            已定位 {relevant.length} 条关联链路 · 来源尾号 {suffix(focus)}
          </span>
          <button
            className="ws-btn"
            onClick={() => {
              locate('')
              update(defaults)
            }}
          >
            取消定位
          </button>
        </div>
      )}
      <div className="m47-filters">
        <label>
          <Search size={15} />
          <input
            aria-label="搜索执行链路"
            type="search"
            value={filters.query}
            placeholder="标题、编号或步骤"
            maxLength={128}
            onChange={(e) => update({ query: e.target.value })}
          />
        </label>
        <select
          aria-label="观测时间"
          value={filters.period}
          onChange={(e) => update({ period: e.target.value as Filters['period'] })}
        >
          {Object.entries(windows).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          aria-label="观测模块"
          value={filters.module}
          onChange={(e) => update({ module: e.target.value })}
        >
          <option value="all">全部模块</option>
          {Object.entries(modules).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          aria-label="执行状态"
          value={filters.state}
          onChange={(e) => update({ state: e.target.value as Filters['state'] })}
        >
          <option value="all">全部状态</option>
          {Object.entries(phases47).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button className="ws-btn" onClick={() => update(defaults)}>
          重置筛选
        </button>
      </div>
      <Stats rows={visible} />
      <div className="ws-row m47-actions">
        <span>
          显示 {visible.length} / {rows.length} 条链路
        </span>
        {!focus && related > 1 && row && (
          <button
            className="ws-btn"
            onClick={() => {
              locate(row.run)
              update(defaults)
            }}
          >
            查看关联 · {related}
          </button>
        )}
        <button
          className="ws-btn"
          disabled={!visible.length}
          onClick={() => exportReport(visible, demo)}
        >
          <Download size={15} />
          导出脱敏报告
        </button>
      </div>
      {!row ? (
        <div className="ws-card m47-empty">
          <b>{rows.length ? '没有匹配的执行记录' : '当前公司还没有执行记录'}</b>
          <p>
            {focus
              ? '请调整筛选条件，或取消定位。较早的步骤可能已经移除。'
              : rows.length
                ? '请调整筛选条件，或重置筛选查看全部。'
                : '可以查看演练，或在自主规划中完成一轮任务。'}
          </p>
          {!rows.length && props.navigate && (
            <button className="ws-primary" onClick={() => props.navigate?.(43)}>
              打开自主规划
            </button>
          )}
        </div>
      ) : (
        <div className="m47-grid">
          <div className="m47-list" role="group" aria-label="执行链路">
            {visible.slice(0, limit).map((item) => (
              <button
                key={item.key}
                aria-pressed={item.key === row.key}
                onClick={() => choose(item.key)}
              >
                <span>
                  <small>
                    {focus === item.run ? '来源 · ' : ''}
                    {modules[item.module]} · {suffix(item.run)}
                  </small>
                  <Status state={item.state} />
                </span>
                <b>{item.title}</b>
                <small>
                  {absolute(item.last)} · {item.points.length} 个节点
                </small>
              </button>
            ))}
            {visible.length > limit && (
              <button className="ws-btn" onClick={() => show(limit + 16)}>
                更多链路
              </button>
            )}
          </div>
          <Detail key={row.key} row={row} props={props} demo={demo} />
        </div>
      )}
      <details className="ws-card m47-info">
        <summary>统计口径、导出与本地保留范围</summary>
        <p>
          同一工作单的重试和并行请求放在一起。时间轴短点表示事件，横条表示有起止时间的步骤。平均耗时按有起止记录的整条链路计算，包含等待与并行重叠时间。状态反映最近记录，页面中断后可能尚无结束记录。
        </p>
        <p>
          只统计已发出的值班请求。Token
          汇总所有已知输入、输出，缺失项单独提示。已核账优先，估算另列。导入公司可能缺少原值班回执。云端账号、外部账单和独立向量服务用量不在此处汇总。
        </p>
        <p>
          JSON
          报告覆盖当前筛选的全部链路，仅含分类、顺序、相对时间与用量。金额以百万分之一美元记录。报告不含公司、成员、标题、原始编号、正文或绝对时间。
        </p>
        {!demo && (
          <>
            <p>
              本浏览器保留本公司最近 500 条 M43–M46、M48–M67 步骤，当前 {events.length}{' '}
              条。超出后较早的步骤会被移除，链路可能不完整。
            </p>
            {confirm ? (
              <div className="ws-row">
                <span>清除后无法恢复，原任务和账单保留。</span>
                <button
                  className="ws-btn"
                  onClick={() => {
                    clearTrace(c.id)
                    refresh()
                  }}
                >
                  确认清除
                </button>
                <button className="ws-btn" onClick={() => ask(false)}>
                  取消
                </button>
              </div>
            ) : (
              <button className="ws-btn" disabled={!events.length} onClick={() => ask(true)}>
                <Trash2 size={15} />
                清除本地步骤
              </button>
            )}
          </>
        )}
      </details>
    </div>
  )
}

export default function M47Panel(props: ModuleProps) {
  return <Monitor key={props.c.id} {...props} />
}
