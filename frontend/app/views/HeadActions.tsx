import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BriefcaseBusiness,
  ClipboardList,
  Contact,
  Ellipsis,
  Heart,
  History,
  MessageCircle,
  Move,
  Paperclip,
  Pencil,
  Settings2,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react'
import { deskSignal } from '../../modules/office/application/studio'
import { managerAppearance } from '../../modules/office/application/manager'
import { companyManager } from '../../modules/platform/application/workspace'
import Avatar from '../../modules/office/views/Avatar'
import type { ShellState } from '../hooks/useShell'

type Props = Pick<
  ShellState,
  | 'c'
  | 'open'
  | 'managerPanel'
  | 'canvas'
  | 'pins'
  | 'world'
  | 'interaction'
  | 'status'
  | 'inspect'
  | 'current'
  | 'sessionFor'
> & { expandedEmployee?: string }

const conversation = [
  ['chat', '聊天', MessageCircle],
  ['task', '交代工作', BriefcaseBusiness],
] as const
const primary = [
  ...conversation,
  ['collaborate', '找人协作', Users],
  ['file', '交资料', Paperclip],
  ['status', '工作进度', ClipboardList],
  ['more', '更多操作', Ellipsis],
] as const
const secondary = [
  ['profile', '员工档案', Contact],
  ['history', '任务记录', History],
  ['preferences', '会话偏好', SlidersHorizontal],
  ['relationships', '同事关系', Heart],
  ['settings', '模型工具', Settings2],
  ['edit', '编辑档案', Pencil],
  ['seat', '移动工位', Move],
  ['back', '返回', ArrowLeft],
] as const

type Anchor = {
  id: string
  via: 'hover' | 'touch' | 'keyboard'
  x: number
  top: number
  bottom: number
  pin?: DOMRect
  close: (restore?: boolean) => void
  stay: () => void
  leave: () => void
}

// Sample the projected head once. Chasing a walking employee would move the
// buttons out from under the pointer. Reopening takes a new sample.
function useHeadAnchor({
  canvas, pins, world, managerPanel, expandedEmployee, interaction: { tapMenu },
}: Props) {
  const menu = useRef<HTMLDivElement>(null)
  const managerOpen = !!managerPanel && !managerPanel.minimized
  const [anchor, show] = useState<Anchor>()
  useLayoutEffect(() => {
    const scene = canvas.current
    const badges = pins.current
    if (!scene || !badges) return
    let active: Anchor | undefined
    let opener: HTMLElement | undefined
    let intent: number | undefined
    let exit: number | undefined
    function stay() {
      clearTimeout(intent)
      clearTimeout(exit)
      intent = exit = undefined
    }
    function close(restore = false) {
      stay()
      if (!active) return
      active = undefined
      show(undefined)
      if (restore && opener?.isConnected && !opener.hidden) opener.focus({ preventScroll: true })
    }
    function leave() {
      if (active?.via !== 'hover') return
      if (!exit) exit = window.setTimeout(() => close(), 310)
    }
    function open(id: string, via: Anchor['via'], x: number, y: number) {
      stay()
      if (managerOpen && id === companyManager.id) return close()
      if (via === 'hover' && id === expandedEmployee) return close()
      if (active?.id === id && via === 'hover') return
      opener = Array.from(badges!.querySelectorAll<HTMLElement>(badgeSelector)).find(
        (el) => badgeId(el) === id,
      )
      const box = opener && !opener.hidden ? opener.getBoundingClientRect() : undefined
      // A meeting or hidden tags may have no visible nameplate.
      const pin =
        box?.width &&
        (via === 'keyboard' || Math.hypot(box.left + box.width / 2 - x, box.bottom - y) < 140)
          ? box
          : undefined
      active = {
        id,
        via,
        pin,
        x: pin ? pin.left + pin.width / 2 : x,
        top: pin?.top ?? y - 18,
        bottom: pin?.bottom ?? y + 16,
        close,
        stay,
        leave,
      }
      show(active)
    }
    // A manager can be addressed here without becoming a recipient for dropped files or staff.
    const badgeSelector = '[data-office-owner], [data-pin="manager"]'
    function badge(target: EventTarget | null) {
      return target instanceof Element ? target.closest<HTMLElement>(badgeSelector) : null
    }
    function badgeId(el: HTMLElement | null) {
      return el?.dataset.pin === 'manager' ? companyManager.id : el?.dataset.officeOwner
    }
    // A walking badge can move out from under a stationary pointer. Keep its
    // original hit area until the pointer moves away or enters the menu.
    function overOriginalPin(x: number, y: number) {
      const pin = active?.pin
      return pin && x >= pin.left && x <= pin.right && y >= pin.top && y <= pin.bottom
    }
    function enter(e: PointerEvent) {
      if (e.buttons || e.pointerType === 'touch' || (active && active.via !== 'hover')) return
      const id = badgeId(badge(e.target))
      if (!id) return
      stay()
      intent = window.setTimeout(() => open(id, 'hover', e.clientX, e.clientY), 125)
    }
    // The world already raycasts during camera movement. Only sample a resting
    // pointer for this menu, never on each frame or during a drag.
    let x = 0
    let y = 0
    function move(e: PointerEvent) {
      if (e.buttons || e.pointerType === 'touch' || (active && active.via !== 'hover')) return
      x = e.clientX
      y = e.clientY
      if (intent !== undefined) return
      intent = window.setTimeout(() => {
        intent = undefined
        const hit = world.current?.personAt({ clientX: x, clientY: y })
        const id = hit?.kind === 'manager' ? companyManager.id : hit?.id
        if (id) open(id, 'hover', x, y)
        else if (overOriginalPin(x, y)) stay()
        else leave()
      }, 110)
    }
    function out(e: PointerEvent) {
      if (badge(e.target)?.contains(e.relatedTarget instanceof Node ? e.relatedTarget : null))
        return
      clearTimeout(intent)
      intent = undefined
      if (e.relatedTarget === scene && overOriginalPin(e.clientX, e.clientY)) return stay()
      leave()
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && active) {
        e.stopPropagation()
        e.preventDefault()
        close(true)
        return
      }
      const id = badgeId(badge(e.target))
      if (id && badges?.contains(e.target as Node) && (e.key === 'ArrowDown' || e.key === ' ')) {
        e.preventDefault()
        open(id, 'keyboard', 0, 0)
      }
    }
    function outside(e: Event) {
      if (!(e.target instanceof Node && menu.current?.contains(e.target))) close()
    }
    function reset() {
      close()
    }
    tapMenu.current = (id, e) => open(id, 'touch', e.clientX, e.clientY)
    badges.addEventListener('pointerover', enter)
    badges.addEventListener('pointerout', out)
    scene.addEventListener('pointermove', move)
    scene.addEventListener('pointerout', out)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('wheel', outside, true)
    window.addEventListener('dragenter', reset)
    window.addEventListener('blur', reset)
    window.addEventListener('resize', reset)
    return () => {
      stay()
      tapMenu.current = null
      badges.removeEventListener('pointerover', enter)
      badges.removeEventListener('pointerout', out)
      scene.removeEventListener('pointermove', move)
      scene.removeEventListener('pointerout', out)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('dragenter', reset)
      window.removeEventListener('blur', reset)
      window.removeEventListener('resize', reset)
    }
  }, [canvas, pins, world, tapMenu, managerOpen, expandedEmployee])
  return { anchor, menu }
}

export function HeadActions(props: Props) {
  const { anchor, menu } = useHeadAnchor(props)
  const { c, current, sessionFor, inspect, interaction, status } = props
  const [expanded, expand] = useState<Anchor>()
  const more = !!anchor && expanded === anchor
  const manager = anchor?.id === companyManager.id
  const replacesEmployee = !!anchor && anchor.id === props.expandedEmployee
  const person = manager ? companyManager : anchor && c.staff.find((s) => s.id === anchor.id)
  const cue = !manager && person ? deskSignal(c, person.id) : undefined
  useLayoutEffect(() => {
    const box = menu.current
    if (!box || !anchor) return
    const { x, top, bottom } = anchor
    const w = box.offsetWidth
    const h = box.offsetHeight
    const left = Math.max(8, Math.min(x - w / 2, innerWidth - w - 8))
    // Sample the panels only when opening or changing the menu. Keep its
    // buttons stationary while the pointer travels from the badge.
    const selector = replacesEmployee ? '.manager-panel' : '.head-panel'
    const panels = Array.from(box.parentElement?.querySelectorAll(selector) ?? [])
      .map(panel => panel.getBoundingClientRect())
    function fits(y: number) {
      return y >= 8 && y + h <= innerHeight - 8 && !panels.some(panel =>
        left < panel.right && left + w > panel.left && y < panel.bottom && y + h > panel.top,
      )
    }
    const above = fits(top - h - 8) || (!fits(bottom + 8) && top >= innerHeight - bottom)
    const y = above ? top - h - 8 : bottom + 8
    box.style.left = left + 'px'
    box.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px'
    box.style.setProperty('--tip', Math.max(20, Math.min(x - left, w - 20)) + 'px')
    box.dataset.side = above ? 'above' : 'below'
    if (anchor.via === 'keyboard') box.querySelector<HTMLElement>('[data-action]:enabled')?.focus()
  }, [anchor, menu, more, cue?.label, replacesEmployee])
  if (!anchor || !person) return null
  const id = person.id
  const available = manager || interaction.active(id)
  const work = manager ? undefined : current(id)?.work
  const editingLocked = !manager && !!(sessionFor(id) || work?.plan || work?.delegation)
  return (
    <div
      ref={menu}
      role="dialog"
      aria-label={person.name + '的操作'}
      data-owner={id}
      data-replaces-employee={replacesEmployee || undefined}
      className="head-actions"
      onPointerEnter={anchor.stay}
      onPointerLeave={anchor.leave}
    >
      <div className="head-actions-label">
        <Avatar look={person.look} appearance={manager ? managerAppearance : person.appearance} size={28} />
        <strong>{person.name}</strong>
        {manager ? null : cue ? (
          <button
            type="button"
            onClick={() => {
              anchor.close()
              inspect(cue)
            }}
          >
            {cue.label}
          </button>
        ) : (
          <small>{available ? status(id) : '已离岗'}</small>
        )}
        <button type="button" aria-label="收起员工操作" onClick={() => anchor.close(true)}>
          <X />
        </button>
      </div>
      <div className={manager ? 'head-actions-grid manager-actions' : 'head-actions-grid'}>
        {(manager ? conversation : more ? secondary : primary).map(([action, label, Icon]) => (
          <button
            type="button"
            key={action}
            data-action={action}
            disabled={
              (action === 'edit' && editingLocked) ||
              (!available &&
                ['chat', 'task', 'collaborate', 'file', 'preferences'].includes(action))
            }
            onClick={() => {
              if (action === 'more' || action === 'back') {
                expand(action === 'more' ? anchor : undefined)
                return
              }
              anchor.close()
              if (manager) props.open(action === 'chat' ? 'managerChat' : 'assistant')
              else interaction.choose(id, action)
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
