import type { Reason } from '../../../../shared/application/autonomy'

// One card body for every place that may need the owner's decision. Each
// reason names why; the only inline actions are the owner's own answers.
export const allowanceSteps = [100, 300]

export function ConfirmReasons({ reasons, raising, raise, markFree }: {
  reasons: Reason[]
  raising?: boolean
  raise?: (calls: number) => void
  markFree?: (alias: string) => void
}) {
  return (
    <>
      <ul className="ca-reasons">
        {reasons.map((r, i) => <li key={i} data-kind={r.kind}>
          <span>{r.text}</span>
          {r.kind === 'price' && markFree && <button className="link" type="button" onClick={() => markFree(r.route)}>
            标为免费或本地
          </button>}
          {r.kind === 'calls' && r.raisable && raise && allowanceSteps.map(n => <button key={n} className="link" type="button"
            disabled={raising} onClick={() => raise(n)}>增加 {n} 次</button>)}
        </li>)}
      </ul>
      {reasons.some(r => r.kind === 'consent') &&
        <small>确认后记住该服务商，以后不再问。可在「模型与授权」里撤回。</small>}
    </>
  )
}
