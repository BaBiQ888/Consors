import { useContext, useEffect, useState } from 'react'
import { validWorkOrigin } from '../../../../shared/contracts/work-status'
import type { Company } from '../../../../shared/domain/office/model'
import { hosted } from '../../platform/application/duty'
import { activeStaff } from '../hooks/harnessClient'
import { WorkTransferContext, type WorkTransferDraft } from '../hooks/workTransfer'

type Props = {
  c: Company
  owner: string
  origin: WorkTransferDraft['origin']
  goal: string
  material?: string
  label: string
  blocked?: string
}

const id = /^[a-zA-Z0-9_-]{1,64}$/
const invalidText = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u

// Source views supply a goal and at most one optional item. Never spread an
// old task, a grant, an employee profile or a conversation into a new order.
export function WorkTransfer({ c, owner, origin, goal, material, label, blocked }: Props) {
  const open = useContext(WorkTransferContext)
  const [expanded, show] = useState(false)
  if (!open || !hosted() || !validWorkOrigin(origin) || !id.test(c.id) || !id.test(owner))
    return null
  const person = activeStaff(c).find((s) => s.id === owner)
  if (!person) return null
  const issue =
    blocked ||
    (!goal.trim() || goal.length > 1200 || invalidText.test(goal)
      ? '请先核对工作目标，限 1 至 1,200 字。'
      : '')
  return (
    <details className="hr-transfer ws-muted" onToggle={(event) => show(event.currentTarget.open)}>
      <summary className="link">转自主派工</summary>
      {expanded && (
        <div className="ws-stack rewrite-preview">
          <div>
            <strong>拟由{person.name}负责 · 仅创建草稿</strong>
            <p>{goal}</p>
          </div>
          <small>
            请核对目标和资料中的隐私。草稿不继承授权，不改变原记录。派工前需重新确认成员、工具、模型及费用范围。
          </small>
          {issue ? (
            <p role="status">{issue}</p>
          ) : (
            <TransferChoice
              key={[c.id, owner, origin.kind, origin.id, label].join(':')}
              goal={goal}
              label={label}
              material={material}
              submit={(text) =>
                open({
                  company: c.id,
                  owner,
                  goal,
                  text,
                  origin: { kind: origin.kind, id: origin.id },
                })
              }
            />
          )}
        </div>
      )}
    </details>
  )
}

// Scope changes and closing the disclosure discard the previous selection.
function TransferChoice({
  goal,
  label,
  material,
  submit,
}: {
  goal: string
  label: string
  material?: string
  submit: (text: string) => void
}) {
  const text = material && material.length <= 12000 && !invalidText.test(material) ? material : ''
  const [choice, select] = useState<{ goal: string; text: string }>()
  const selected = choice?.goal === goal && choice.text === text
  useEffect(() => select(undefined), [goal, text])
  return (
    <>
      {text && (
        <div>
          <label className="ws-row">
            <input
              type="checkbox"
              aria-label={'另带入' + label}
              checked={selected}
              onChange={(e) => select(e.target.checked ? { goal, text } : undefined)}
            />
            另带入{label} · {text.length} 字
          </label>
          {selected && <p>{text}</p>}
        </div>
      )}
      {material && !text && <small>这份资料过长或格式异常，请在派工页手动填写必要摘录。</small>}
      <small>{selected ? '目标和所选资料会带入草稿。' : '仅带入工作目标。'}</small>
      <button
        type="button"
        className="ws-btn"
        onClick={() => {
          select(undefined)
          submit(selected ? text : '')
        }}
      >
        打开派工草稿
      </button>
    </>
  )
}
