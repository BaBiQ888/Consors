import { useState } from 'react'
import { supportsEntryFeedback } from '../../platform/application/workspace'
import { gateway } from '../application/pi'

// Only choose which editor can start work. No request, approval or scheduler
// change belongs here. Previously created work remains visible in both modes.
export function useEntryMode(
  alternative: string,
  clearApproval: () => void,
  { enabled = true, busy = false, initialLegacy = false } = {},
) {
  const [legacy, choose] = useState(initialLegacy)
  const supported = enabled && supportsEntryFeedback() && !!gateway()
  const autonomous = supported && !legacy
  return {
    autonomous,
    followOnly: supported && legacy,
    choice: supported && (
      <label className="entry-mode">
        执行方式
        <select
          aria-label="执行方式"
          disabled={busy}
          value={legacy ? 'legacy' : 'autonomous'}
          onChange={(event) => {
            clearApproval()
            choose(event.currentTarget.value === 'legacy')
          }}
        >
          <option value="autonomous">自主执行 · 按进度决策</option>
          <option value="legacy">{alternative}</option>
        </select>
        {autonomous && <small>下方展开「自主执行与验收」，核对资料与权限后再派工。</small>}
      </label>
    ),
  }
}
