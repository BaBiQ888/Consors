import {
  AppWindowMac,
  FolderKanban,
  BrainCircuit,
  MessagesSquare,
  ClipboardCheck,
  ArrowRight,
  ChevronRight,
} from 'lucide-react'
import type { Seed } from '../../platform/application/workspace'
import { modules } from '../../quality/application/traces'

const stages = [
  {
    id: 49,
    label: '采集',
    Icon: AppWindowMac,
    hint: '登录演练账号，查询场次，在 CSV 预览里转交工作区。',
  },
  {
    id: 50,
    label: '汇总',
    Icon: FolderKanban,
    hint: '选中余位列，保存并汇总。补入示例说明后转交模型决策。',
  },
  {
    id: 48,
    label: '决策',
    Icon: BrainCircuit,
    hint: '核对目标、授权范围和执行方式。完成后转交团队通信。',
  },
  {
    id: 51,
    label: '协商',
    Icon: MessagesSquare,
    hint: '检查主管、成员和原文，授权团队协作。核对汇编稿后转交质量评估。',
  },
  {
    id: 52,
    label: '评审',
    Icon: ClipboardCheck,
    hint: '对照原文与交付稿，授权评审。通过后仍需本人确认验收。',
  },
] as const

export function OpenDay({ change }: { change: (id: number) => void }) {
  return (
    <section className="od-home" aria-label="开放日交付">
      <div className="od-lead">
        <div>
          <h3>开放日交付</h3>
          <p>从两场活动的余位表，做出一份经团队复核的简报。</p>
        </div>
        <button type="button" onClick={() => change(49)}>
          试跑开放日 <ArrowRight size={16} />
        </button>
      </div>
      <div className="od-path">
        {stages.map(({ id, Icon, label }, i) => (
          <button
            type="button"
            key={id}
            aria-label={'打开' + modules[id]}
            onClick={() => change(id)}
          >
            <span>
              <Icon size={17} aria-hidden="true" />
              {modules[id]}
            </span>
            <small>
              0{i + 1} · {label}
            </small>
          </button>
        ))}
      </div>
    </section>
  )
}

export function Handoff({ id, seed }: { id: number; seed?: Seed }) {
  const current = stages.find((s) => s.id === id)
  if (!current) return null
  // This is a guide, not a progress meter. Any step can be opened on its own.
  return (
    <details className="od-guide">
      <summary>
        <span>{seed?.parentRun ? '已转入材料' : '开放日指南'}</span>
        <span className="od-route">
          {stages.map(({ id: slot, label }, i) => (
            <span key={slot} aria-current={slot === id ? 'step' : undefined}>
              {i > 0 && <ChevronRight aria-hidden="true" size={12} />}
              {label}
            </span>
          ))}
        </span>
      </summary>
      {seed?.parentRun && (
        <p>
          本次接收「{seed.name}」{seed.reference ? '与核对原文' : ''}
          。转交仅填入材料，执行范围请重新核对。
        </p>
      )}
      <p>{current.hint}</p>
    </details>
  )
}
