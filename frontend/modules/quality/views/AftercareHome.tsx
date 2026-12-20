import type { Seed } from '../../platform/application/workspace'

export function AftercareGuide({ seed }: { id: number; seed?: Seed }) {
  if (!seed?.parentRun) return null
  return (
    <p className="ws-muted" role="status">
      已接收「{seed.name}」{seed.reference ? '及上一步的核对原文' : ''}
      。请重新核对本次授权范围。
    </p>
  )
}
