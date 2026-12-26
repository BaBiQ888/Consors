import { Minus, X } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { CompanyAssistant } from '../../modules/employees/views/CompanyAssistant'
import { StaffChat } from '../../modules/employees/views/StaffChat'
import { companyManager } from '../../modules/platform/application/workspace'
import { managerAppearance } from '../../modules/office/application/manager'
import Avatar from '../../modules/office/views/Avatar'
import type { ShellState } from '../hooks/useShell'

type Panel = NonNullable<ShellState['managerPanel']>
const manager = { ...companyManager, appearance: managerAppearance }

// The camera projects the same point as the nameplate, even with labels off.
// Keep the staff sidebar free and use the viewport edge for off-camera rooms.
function place(box: HTMLElement, canvas: HTMLCanvasElement, x: number, y: number, tags: boolean) {
  const rect = canvas.getBoundingClientRect()
  const view = window.visualViewport
  const left = (view?.offsetLeft ?? 0) + 8
  const top = (view?.offsetTop ?? 0) + 8
  const right = left + (view?.width ?? innerWidth) - 16
  const bottom = top + (view?.height ?? innerHeight) - 16
  const cx = rect.left + x
  const cy = rect.top + y
  const edge = Math.min(right, rect.left + rect.width - 6)
  const base = Math.min(bottom, rect.top + rect.height)
  const width = box.offsetWidth
  const visible = cx >= left && cx <= edge && cy >= top && cy <= base
  const above = cy - (tags ? 41 : 12)
  const below = cy + 66
  const side = !visible ? 'edge' : above - top >= 204 || above - top >= base - below ? 'above' : 'below'
  const space = side === 'above' ? above - top : side === 'below' ? base - below : base - top - 74
  const height = Math.min(base - top, Math.max(164, space), 460)
  box.style.setProperty('--room', height + 'px')
  const start = Math.max(left, Math.min(visible ? cx - width / 2 : edge - width, edge - width))
  const anchor = side === 'above' ? above - box.offsetHeight : side === 'below' ? below : top + 74
  box.style.left = start + 'px'
  box.style.top = Math.max(top, Math.min(anchor, base - box.offsetHeight)) + 'px'
  box.style.setProperty('--tip', Math.max(18, Math.min(cx - start, width - 18)) + 'px')
  box.dataset.side = side
}

export function ManagerPanel({ state, panel }: { state: ShellState; panel: Panel }) {
  const { c, canvas, world, pins, tags, open, setManagerPanel } = state
  const box = useRef<HTMLDivElement>(null)
  const hidden = !!(state.modal || state.workspace || state.showVersions || state.isBuild)
  const chat = panel.mode === 'managerChat'
  function close() {
    setManagerPanel(undefined)
    pins.current?.querySelector<HTMLElement>('.manager-pin')?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const card = box.current
    const surface = canvas.current
    if (!card || !surface || !world.current || hidden) return
    let x = -1, y = 0
    const position = () => place(card, surface, x, y, tags)
    const unsubscribe = world.current.watchManager((px, py) => {
      x = px
      y = py
      position()
    })
    const resize = new ResizeObserver(position)
    resize.observe(card)
    window.addEventListener('resize', position)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    return () => {
      unsubscribe()
      resize.disconnect()
      window.removeEventListener('resize', position)
      viewport?.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
    }
  }, [canvas, world, tags, hidden, panel])
  useLayoutEffect(() => {
    if (hidden) return
    const target = panel.minimized ? '.manager-restore' : chat ? '#manager-message' : '#company-request'
    const field = box.current?.querySelector<HTMLElement>(target + ':enabled') ??
      box.current?.querySelector<HTMLElement>('.manager-modes [aria-pressed="true"]')
    field?.focus({ preventScroll: true })
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      if (e.target instanceof Element && e.target.closest('aside, .head-actions, .floor-guide')) return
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
      className={'manager-panel' + (chat ? ' manager-chat' : '') + (panel.minimized ? ' minimized' : '')}>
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
