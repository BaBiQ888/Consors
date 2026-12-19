import { useState } from 'react'
import { ArrowRight, BookOpen, ChevronRight, FolderKanban, Plus, Trash2 } from 'lucide-react'
import {
  type DeliveryProject,
  activeProject,
  approved,
  limits,
  runningSteps,
} from '../../../../shared/domain/projects/deliveryProject'
import type { Company } from '../../../../shared/domain/office/model'
import { example63 } from '../application/scheduling'
import type { ModuleProps, Seed } from '../../platform/application/workspace'

const stages = ['项目排期', '并行执行', '版本审批', '交付打包', '项目回放']
type Open = (id: number, seed?: Seed) => void

function destination(p: DeliveryProject) {
  if (approved(p)) return p.events.at(-1)?.type === 'export' ? 67 : 66
  if (p.steps.some((s) => !['approved', 'review'].includes(p.states[s.id].phase))) return 64
  return 65
}
const stageName = (p: DeliveryProject) => stages[destination(p) - 63]

export function DeliveryResume({ c, open }: { c: Company; open: Open }) {
  const p = activeProject(c)
  if (!p) return null
  const count = p.steps.filter((s) => p.states[s.id].phase === 'approved').length
  return (
    <button className="dp-resume" onClick={() => open(destination(p))}>
      <FolderKanban size={18} />
      <span>
        <b>{p.title}</b>
        <small>
          已批准 {count} / {p.steps.length} 项 · {stageName(p)}
        </small>
      </span>
      <ChevronRight size={15} />
    </button>
  )
}

function Bookshop() {
  return (
    <svg className="dp-shop" viewBox="0 0 252 132" fill="none" aria-hidden="true">
      <ellipse cx="126" cy="121" rx="119" ry="7" fill="#d3bc93" opacity=".52" />
      <circle cx="200" cy="45" r="38" fill="#f3bd65" />
      <path
        d="M199 35q4-5 9 0 5-5 10-2M20 53q4-4 8 0 4-5 9-4"
        stroke="#486459"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <g stroke="#244b42" strokeWidth="2" strokeLinejoin="round">
        <path d="M43 120V36H190V120Z" fill="#fff5dc" />
        <rect x="39" y="20" width="155" height="21" rx="3" fill="#305a4b" />
        <rect x="53" y="62" width="83" height="47" fill="#86b6a8" />
        <rect x="144" y="62" width="35" height="58" fill="#35755d" />
        <rect x="151" y="69" width="21" height="31" fill="#bed9c0" />
        <path d="M42 37H191L203 58H30Z" fill="#fef1d4" />
        <g stroke="none" fill="#d96b43">
          {Array.from({ length: 6 }, (_, i) => (
            <path key={i} d={'M' + (42 + i * 27) + ' 38h13l' + (-10 + 4 * i) + ' 19h-15Z'} />
          ))}
        </g>
        {Array.from({ length: 11 }, (_, i) => (
          <path
            key={i}
            d={'M' + (30 + i * 15.7) + ' 58v3a7.85 6 0 0 0 15.7 0v-3Z'}
            fill={i % 2 ? '#fff2cf' : '#de7149'}
            strokeWidth="1.35"
          />
        ))}
        <g strokeWidth="1.15">
          {Array.from({ length: 2 }, (_, r) => (
            <g key={r} transform={'translate(58 ' + (85 + r * 19) + ')'}>
              {[12, 14, 10, 13, 15, 10, 14, 13, 11, 14, 12, 10].map((h, i) => (
                <rect
                  key={i}
                  x={i * 6.2}
                  y={-h}
                  height={h}
                  width="5"
                  fill={['#ffdd8d', '#fcf3db', '#d47750', '#5a8b78'][(i + r) % 4]}
                />
              ))}
              <path d="M-4 1H77" />
            </g>
          ))}
        </g>
        <path d="M94 67v42M32 120h176" strokeWidth="3" strokeLinecap="round" />
        <circle cx="172" cy="106" r="1.8" fill="#ffc874" />
        <path d="M14 104h21l-3 15H17Z" fill="#db8752" />
        <path
          d="M24 103C5 100 3 83 6 81Q18 79 24 96Q17 70 27 67Q38 70 29 93Q37 79 44 88Q41 101 24 103Z"
          fill="#62916a"
        />
        <path d="M191 117l7-30h26l6 31z" fill="#e3a35b" />
        <path d="M196 113l5-22h19l4 22z" fill="#325e50" />
        <path d="M205 98h11m-13 5h14m-15 5h8" stroke="#f9e6ba" strokeWidth="1.5" />
      </g>
      <g fill="#fff2d5" fontSize="12.5" fontWeight="700" letterSpacing="4">
        <text x="86" y="34">
          山野书店
        </text>
      </g>
      <path d="M64 27l6 2 6-2v6l-6 2-6-2Z" stroke="#fff1cd" strokeWidth="1.6" />
    </svg>
  )
}
function Stages({ id, open, busy = false }: { id: number; open: Open; busy?: boolean }) {
  return (
    <div className="dp-path" role="group" aria-label="项目交付步骤">
      {stages.map((s, i) => (
        <button
          key={s}
          aria-label={'进入' + s}
          aria-current={id === 63 + i ? 'step' : undefined}
          disabled={busy}
          onClick={() => open(63 + i)}
        >
          <small>{i + 1}</small>
          {s}
        </button>
      ))}
    </div>
  )
}
export function DeliveryHome({ c, open }: { c: Company; open: Open }) {
  const p = activeProject(c)
  function demo() {
    const { title, goal, source } = example63(c)
    open(63, { name: title, text: source, goal })
  }
  return (
    <section className="dp-home" aria-label="项目交付">
      <div className="dp-content">
        <div>
          <div className="dp-eyebrow">
            <BookOpen size={16} />
            项目交付
          </div>
          <h3>{p ? p.title : '山野书店读书会'}</h3>
          <p>
            {p
              ? '已批准 ' +
                p.steps.filter((s) => p.states[s.id].phase === 'approved').length +
                ' / ' +
                p.steps.length +
                ' 项 · 下一步，' +
                stageName(p)
              : '分头核对活动信息、分工和风险，汇成一份给店长的简报。'}
          </p>
          <div className="ws-row">
            {p && (
              <button className="ws-primary" onClick={() => open(destination(p))}>
                继续项目 <ArrowRight size={15} />
              </button>
            )}
            <button className={p ? 'ws-btn' : 'ws-primary'} onClick={demo}>
              读书会示例 <ArrowRight size={15} />
            </button>
            {!p && (
              <button className="ws-btn" onClick={() => open(63)}>
                自行排期
              </button>
            )}
          </div>
        </div>
        <Bookshop />
      </div>
      <Stages id={12} open={open} />
    </section>
  )
}
type ToolbarProps = Pick<ModuleProps, 'c'> & {
  id: number
  open: Open
  pick: (id: string, remove?: boolean) => void
}
export function DeliveryToolbar({ c, id, open, pick }: ToolbarProps) {
  const p = activeProject(c)
  const list = c.portfolio?.projects ?? []
  const [removing, ask] = useState(false)
  const busy = !!p && runningSteps(p).size > 0
  return (
    <section className="dp-rail" aria-label="交付项目管理">
      <Stages id={id} open={open} busy={busy} />
      {list.length > 0 && (
        <div className="dp-controls">
          <select
            aria-label="切换交付项目"
            disabled={busy}
            value={p?.id || ''}
            onChange={(e) => pick(e.target.value)}
          >
            {!p && (
              <option value="" disabled>
                选择已保存的项目
              </option>
            )}
            {list.map((item, i) => (
              <option key={item.id} value={item.id}>
                {item.title} · {stageName(item)}
                {list.some((other) => other.id !== item.id && other.title === item.title)
                  ? ' · #' + (i + 1)
                  : ''}
              </option>
            ))}
          </select>
          <small>
            {list.length} / {limits.projects}
          </small>
          <button
            className="ws-btn"
            disabled={busy || list.length >= limits.projects}
            onClick={() => pick('')}
          >
            <Plus size={15} />
            新建项目
          </button>
          {p && (
            <button
              className="dp-delete"
              aria-label="删除当前交付项目"
              title="删除当前交付项目"
              disabled={busy}
              onClick={() => ask(!removing)}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      )}
      {removing && p && (
        <div className="dp-confirm" role="alert">
          <strong>删除「{p.title}」及其所有稿件和审批记录？</strong>
          <p>本机项目无法直接恢复。已下载的文件和已有备份仍然保留。</p>
          <div className="ws-row">
            <button className="ws-btn" onClick={() => ask(false)}>
              保留项目
            </button>
            <button className="ws-btn" disabled={busy} onClick={() => pick(p.id, true)}>
              确认删除项目
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
