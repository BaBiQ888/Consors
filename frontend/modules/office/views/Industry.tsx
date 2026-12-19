import { useState } from 'react'
import { ArrowRight, ChevronRight, Factory, ListChecks, History } from 'lucide-react'
import type { ModuleProps, Seed } from '../../platform/application/workspace'
import type { Company } from '../../../../shared/domain/office/model'
import { firstOrder, templateTitle, type TemplateId } from '../../../../shared/domain/office/industries'
import M25Templates from './IndustriesTemplates'
import { hasRecap } from '../../../../shared/domain/projects/retrospective'

// Use the actual local company, including edited and imported copies. The
// introductory order is always a draft, never an auto-approved background job.
export default function Industry({ c, startCompany, navigate }: ModuleProps) {
  const [name, setName] = useState('')
  const [id, pick] = useState<TemplateId>('software')
  const [error, warn] = useState('')
  return (
    <div className="ws-stack ws-industry">
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <Factory size={19} />
          <h3>开一家新公司</h3>
        </div>
        <label className="ws-field">
          公司名称
          <input
            aria-label="新公司名称"
            placeholder="例如，远山软件"
            maxLength={24}
            value={name}
            onChange={(e) => {
              warn('')
              setName(e.target.value)
            }}
          />
        </label>
        <M25Templates
          value={id}
          onChange={(v) => {
            warn('')
            pick(v)
          }}
        />
        <div className="ws-row">
          <button
            className="ws-primary"
            disabled={!startCompany || !name.trim()}
            onClick={() => {
              if (!startCompany?.(name.trim(), id)) warn('未创建公司，请核对名称或本地存储空间。')
            }}
          >
            {id === 'empty' ? '创建空白公司' : '创建并预览首单'} <ArrowRight size={16} />
          </button>
          {id !== 'empty' && <small>先核对人员和示例资料，授权后才会执行。</small>}
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="ws-card ws-stack">
        <h3>继续经营「{c.name}」</h3>
        <div className="ws-row">
          <button className="ws-btn" onClick={() => navigate?.(26)}>
            <History size={16} />
            回看已交付的工作
          </button>
          <button className="ws-btn" onClick={() => navigate?.(27)}>
            <ListChecks size={16} />
            使用部门流程
          </button>
        </div>
      </section>
    </div>
  )
}

export function NextOrder({
  c,
  open,
  taskPage,
}: {
  c: Company
  open: (id: number, seed?: Seed) => void
  taskPage: (id: string) => void
}) {
  const draft = firstOrder(c)
  const current = c.tasks.find((t) => t.work?.body && (t.state === 'review' || t.state === 'done'))
  const available = c.m27?.routines.some((x) => !x.disabled)
  if (!draft && !available) return null
  const pending = c.tasks.find(
    (t) => t.state === 'review' && c.m27?.links.some((l) => l.task === t.id),
  )
  const recapped = current && hasRecap(c, current.id)
  const label = pending
    ? '查看流程清单'
    : available
      ? '按流程开新单'
      : !current
        ? '预览首单'
        : current.state === 'review'
          ? '审阅交付'
          : recapped
            ? '整理部门流程'
            : '复盘这一单'
  function follow() {
    if (pending) open(27, { name: '任务编号', text: pending.id })
    else if (available) open(27)
    else if (current?.state === 'review') taskPage(current.id)
    else if (current) open(26, { name: '任务编号', text: current.id })
    else open(13, draft)
  }
  return (
    <button className="ws-next" onClick={follow}>
      <span>
        <b>
          {available || pending ? '部门流程' : c.m25 ? templateTitle(c.m25.template) : '团队协作'}
        </b>
        <small>
          {pending?.title ??
            (available
              ? '本次使用新资料，逐项核对交付'
              : (current?.title ?? draft?.name.replace(/\.md$/, '')))}
        </small>
      </span>
      <strong>{label}</strong>
      <ChevronRight size={14} />
    </button>
  )
}
