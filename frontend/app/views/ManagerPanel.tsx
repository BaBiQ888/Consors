import { Minus, X } from 'lucide-react'
import { useLayoutEffect, type RefObject } from 'react'
import { CompanyAssistant } from '../../modules/employees/views/CompanyAssistant'
import { StaffChat } from '../../modules/employees/views/StaffChat'
import { companyManager } from '../../modules/platform/application/workspace'
import { managerAppearance } from '../../modules/office/application/manager'
import Avatar from '../../modules/office/views/Avatar'
import type { ShellState } from '../hooks/useShell'

type Panel = NonNullable<ShellState['managerPanel']>
const manager = { ...companyManager, appearance: managerAppearance }

export function ManagerPanel({ state, panel, box, hidden }: {
  state: ShellState
  panel: Panel
  box: RefObject<HTMLDivElement | null>
  hidden: boolean
}) {
  const { c, pins, open, setManagerPanel } = state
  const chat = panel.mode === 'managerChat'
  function close() {
    setManagerPanel(undefined)
    pins.current?.querySelector<HTMLElement>('.manager-pin')?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (hidden) return
    const target = panel.minimized ? '.manager-restore' : chat ? '#manager-message' : '#company-request'
    const field = box.current?.querySelector<HTMLElement>(target + ':enabled') ??
      box.current?.querySelector<HTMLElement>('.manager-modes [aria-pressed="true"]')
    field?.focus({ preventScroll: true })
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      if (e.target instanceof Element && e.target.closest('.employee-panel, aside, .head-actions, .floor-guide')) return
      e.preventDefault()
      close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [panel, hidden])

  function models() {
    state.operate(33)
  }
  return (
    <div ref={box} role="dialog" aria-label={c.name + ' · 总经理'} hidden={hidden}
      className={'head-panel manager-panel' + (chat ? ' manager-chat' : '') + (panel.minimized ? ' minimized' : '')}>
      {panel.minimized ? (
        <button type="button" className="manager-restore" onClick={() => open(panel.mode)}>
          <Avatar look={manager.look} appearance={managerAppearance} size={24} />展开{chat ? '聊天' : '派工'}
        </button>
      ) : (
        <div className="manager-header">
          <Avatar look={manager.look} appearance={managerAppearance} size={28} />
          <strong title={c.name}>总经理</strong>
          <div className="manager-modes">
            <button type="button" aria-pressed={chat} onClick={() => open('managerChat')}>聊天</button>
            <button type="button" aria-pressed={!chat} onClick={() => open('assistant')}>交代工作</button>
          </div>
          <button type="button" aria-label="收起总经理小窗" title="收起" onClick={() => setManagerPanel({ ...panel, minimized: true })}><Minus /></button>
          <button type="button" aria-label="关闭" onClick={close}><X /></button>
        </div>
      )}
      <div className="manager-content" hidden={panel.minimized}>
        {chat && !hidden && !panel.minimized && (
          <StaffChat name={manager.name} chat={state.staffChat(manager)}
            budget={state.showBudget} models={models} settings={models} />
        )}
        {panel.hasAssistant && (
          <div hidden={chat}>
            <CompanyAssistant c={c}
              ready={!!state.duty && !state.dutyError && !!c.duty?.ledger && !state.storageWarning}
              manual={state.storageWarning ? undefined : (owner, goal) => {
                setManagerPanel(undefined)
                state.privateChat(owner, '', goal)
              }}
              hire={state.storageWarning ? undefined : () => state.hire()}
              ports={state.companyPorts}
              connect={models}
              budget={state.showBudget}
              showWork={id => state.operate(72, { name: '工作单编号', text: '', workRoot: id })} />
          </div>
        )}
      </div>
    </div>
  )
}
