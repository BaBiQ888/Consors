import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { joinRoom } from '../../../shared/domain/office/projectRooms'
import type { Session } from './useSession'
import type { Navigation } from './useNavigation'
import type { Material } from '../../../shared/domain/platform/work'
import { readMaterial } from '../../modules/employees/application/readMaterial'
import type { Company } from '../../../shared/domain/office/model'
import type { office } from '../../modules/office/application/office'

type Draft = { goal: string; partner?: string; material?: Material }
type Gesture = {
  pointer: number; source: string; x: number; y: number
  moved: boolean; timer?: number; seating?: boolean; destination?: string
}
const empty: Draft = { goal: '' }

// A note is only a draft. Only the existing order form can grant tools or spend budget.
export function useOfficeInteraction(
  c: Company,
  world: RefObject<ReturnType<typeof office> | null>,
  mutate: Session['mutate'],
  staffPage: Navigation['staffPage'],
  toast: (message: string) => void,
  scope: string,
  home: boolean,
  meetings: { scope: string; enter: () => void },
) {
  const [drafts, setDrafts] = useState(new Map<string, Draft>())
  const [carried, carry] = useState('')
  const [carriedOver, highlightRoom] = useState('')
  const [review, setReview] = useState('')
  const gesture = useRef<Gesture | null>(null)
  const tapMenu = useRef<((id: string, event: PointerEvent) => void) | null>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const highlighted = useRef<Element | null>(null)
  const suppress = useRef(false)
  const reading = useRef(false)
  const activeIds = useMemo(() => {
    const ids = new Set(c.staff.map((s) => s.id))
    for (const id of c.m17?.suspended ?? []) ids.delete(id)
    return ids
  }, [c.staff, c.m17?.suspended])

  function draft(owner = '') {
    return drafts.get(owner) ?? empty
  }
  function edit(owner: string, next: Draft) {
    setReview('')
    setDrafts((previous) => {
      const copy = new Map(previous)
      if (next.goal || next.partner || next.material) copy.set(owner, next)
      else copy.delete(owner)
      return copy
    })
  }
  function active(id: string) {
    return activeIds.has(id)
  }
  function give(owner: string, partner?: string) {
    if (!active(owner) || (partner && (!active(partner) || owner === partner))) {
      toast('请选择在岗的其他同事。')
      return
    }
    const note = home ? draft().goal.trim() : ''
    const prior = draft(owner)
    const conflict =
      note && (prior.partner || prior.material || (prior.goal.trim() && prior.goal.trim() !== note))
    if (conflict) {
      toast('这位员工已有草稿，便签仍留在首页。')
    } else if (partner || note) {
      edit(owner, { ...prior, goal: note || prior.goal, partner: partner || prior.partner })
      if (note) edit('', empty)
    }
    staffPage(owner, 'task')
  }
  function visit(id: string) {
    if (home && draft().goal.trim() && active(id)) give(id)
    else staffPage(id, drafts.has(id) ? 'task' : 'chat')
  }
  function recipient(el: Element | null, e: Pick<PointerEvent, 'clientX' | 'clientY'>) {
    const badge = el?.closest<HTMLElement>('[data-office-owner]')
    if (badge?.dataset.officeOwner) return badge.dataset.officeOwner
    const person = el instanceof HTMLCanvasElement ? world.current?.personAt(e) : undefined
    return person?.kind === 'staff' ? person.id : ''
  }
  async function attach(id: string, file: File) {
    if (reading.current) return toast('正在读取另一份资料，请稍后再试。')
    if (!active(id)) return toast('请把文件拖到在岗员工身上。')
    if (draft(id).material) return toast('请先移除这位员工草稿中的旧资料。')
    const previous = draft(id)
    reading.current = true
    try {
      const material = await readMaterial(file)
      const now = latest.current
      if (
        c.id !== now.c.id ||
        scope !== now.scope ||
        !now.active(id) ||
        now.draft(id) !== previous ||
        now.review ||
        now.draft() !== draft()
      )
        return toast('当前工作已变化，请重新选择资料。')
      const fromHome = home && !previous.goal && !previous.partner && !!draft().goal.trim()
      edit(id, { ...previous, goal: fromHome ? draft().goal : previous.goal, material })
      if (fromHome) edit('', empty)
      staffPage(id, 'task')
    } catch (error) {
      toast((error as Error).message)
    } finally {
      reading.current = false
    }
  }
  function drop(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    const id = recipient(e.target as Element, e)
    if (e.type === 'dragover') {
      e.dataTransfer.dropEffect = active(id) ? 'copy' : 'none'
      return
    }
    if (e.dataTransfer.files.length !== 1) return toast('一次请拖入一份文本资料。')
    void attach(id, e.dataTransfer.files[0])
  }
  function dropRoom(e: PointerEvent, g: Gesture) {
    return document.elementFromPoint?.(e.clientX, e.clientY)
      ?.closest<HTMLElement>(g.destination ? '[data-project-room]' : '[data-room-drop]')
  }
  function seatHint(g: Gesture, e: PointerEvent) {
    const picker = world.current?.picker
    const hint = ghost.current
    if (!hint) return
    const room = g.moved && dropRoom(e, g)
    highlighted.current?.removeAttribute('data-receiving')
    highlighted.current = !g.destination && room || null
    if (g.destination) highlightRoom(room && room.dataset.projectRoom || '')
    else if (room) {
      const list = room.parentElement
      if (e.type === 'pointermove' && list && list.scrollHeight > list.clientHeight) {
        const bounds = list.getBoundingClientRect()
        if (e.clientY < bounds.top + 32) list.scrollTop -= 12
        if (e.clientY > bounds.bottom - 32) list.scrollTop += 12
      }
      room.setAttribute('data-receiving', '')
      if (picker?.owner) picker.move({ clientX: -10000, clientY: -10000 })
    }
    const seat = !room && g.moved && picker?.owner ? picker.move(e) : undefined
    const name = latest.current.c.staff.find(p => p.id === g.source)?.name ?? ''
    hint.hidden = false
    const action = g.destination ? '拖入会议室' : room ? room.ariaDisabled === 'true' ? '已加入或满员' : '加入项目组'
      : seat || (latest.current.c.m21?.projectRooms?.length === 0 ? '拖到空座' : '拖到空座或会议室')
    hint.textContent = name + ' · ' + action
    const x = Math.max(4, Math.min(innerWidth - hint.offsetWidth - 4, e.clientX + 24))
    hint.style.transform = `translate(${x}px, ${Math.max(4, e.clientY - 50)}px)`
  }
  function begin(e: PointerEvent, source = '') {
    if (gesture.current || e.button !== 0 || e.isPrimary === false) return
    if (!source && !draft().goal.trim()) return
    suppress.current = false
    const g: Gesture = { pointer: e.pointerId, source, x: e.clientX, y: e.clientY, moved: false }
    gesture.current = g
    if (source) {
      g.timer = window.setTimeout(() => {
        if (g !== gesture.current || g.moved) return
        g.seating = true
        world.current?.beginSeating(source)
        carry(source)
        seatHint(g, e)
        // The original nameplate becomes inert when the meeting floor opens.
        // Keep pointer capture on the same persistent element through release.
        ghost.current?.setPointerCapture?.(g.pointer)
      }, 380)
    }
    if (e.target instanceof Element) e.target.setPointerCapture?.(e.pointerId)
  }
  function click(e: React.MouseEvent, action: () => void) {
    if (!suppress.current || !e.detail) action()
    suppress.current = false
  }
  const latest = useRef({ c, give, visit, active, toast, scope, draft, review, meetings, mutate })
  useLayoutEffect(() => {
    latest.current = { c, give, visit, active, toast, scope, draft, review, meetings, mutate }
  })
  useLayoutEffect(() => {
    setDrafts(new Map())
  }, [c.id])
  useLayoutEffect(() => {
    setDrafts((previous) => {
      if (![...previous.keys()].some((id) => id && !activeIds.has(id))) return previous
      return new Map([...previous].filter(([id]) => !id || activeIds.has(id)))
    })
  }, [activeIds])
  function cancel() {
    if (gesture.current) suppress.current = true
    clearTimeout(gesture.current?.timer)
    carry('')
    highlightRoom('')
    world.current?.picker.cancel()
    gesture.current = null
    if (ghost.current) ghost.current.hidden = true
    highlighted.current?.removeAttribute('data-receiving')
    highlighted.current = null
  }
  useLayoutEffect(() => {
    setReview('')
    // Only the drag's own transition can carry it across navigation. Opening
    // another page, modal or company still invalidates the original gesture.
    if (gesture.current?.destination !== scope) cancel()
  }, [scope])
  useLayoutEffect(() => {
    let lastTarget = ''
    function target(e: PointerEvent) {
      const el = document.elementFromPoint(e.clientX, e.clientY)
      const id = recipient(el, e)
      return id && latest.current.active(id) && id !== gesture.current?.source ? id : ''
    }
    function move(e: PointerEvent) {
      const g = gesture.current
      if (!g || e.pointerId !== g.pointer) return
      if (g.seating) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 6) g.moved = true
        if (!g.destination && g.moved && e.type === 'pointermove' && e.clientY >= 0 &&
            e.clientY <= 64 && e.clientY < g.y && e.clientX >= 0 && e.clientX <= innerWidth) {
          g.destination = latest.current.meetings.scope
          world.current?.picker.cancel()
          latest.current.meetings.enter()
        }
        seatHint(g, e)
        return
      }
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return
      clearTimeout(g.timer)
      g.moved = true
      const id = target(e)
      const hint = ghost.current
      if (!hint) return
      if (hint.hidden || lastTarget !== id) {
        const name = latest.current.c.staff.find((p) => p.id === id)?.name
        hint.hidden = false
        hint.textContent = name ? (g.source ? '邀请 ' : '交给 ') + name : '拖到员工身上'
        lastTarget = id
        highlighted.current?.removeAttribute('data-receiving')
        highlighted.current = id
          ? (Array.from(document.querySelectorAll<HTMLElement>('[data-office-owner]')).find(
              (el) => el.dataset.officeOwner === id,
            ) ?? null)
          : null
        highlighted.current?.setAttribute('data-receiving', '')
      }
      const x = Math.max(4, Math.min(innerWidth - hint.offsetWidth - 4, e.clientX + 12))
      hint.style.transform = `translate(${x}px, ${Math.max(4, e.clientY - 44)}px)`
    }
    function end(e: PointerEvent) {
      const g = gesture.current
      if (!g || g.pointer !== e.pointerId) return
      move(e)
      if (g.seating) {
        const room = g.moved && dropRoom(e, g)
        const id = room && (g.destination ? room.dataset.projectRoom : room.dataset.roomDrop)
        if (id) latest.current.mutate(team => joinRoom(team, id, g.source), '已加入会议室项目组')
        else if (g.moved && !g.destination) world.current?.picker.finish()
        cancel()
        return
      }
      const id = g.moved ? target(e) : ''
      cancel()
      suppress.current = g.moved
      if (!g.moved) {
        if (g.source && e.pointerType === 'touch' && tapMenu.current) {
          suppress.current = true
          tapMenu.current(g.source, e)
        } else if (g.source && e.target instanceof HTMLCanvasElement) latest.current.visit(g.source)
      } else if (!id) latest.current.toast('已取消拖放，未派工。')
      else if (g.source) latest.current.give(g.source, id)
      else latest.current.give(id)
    }
    function escape(e: KeyboardEvent) {
      if ((gesture.current || world.current?.picker.owner) && e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        cancel()
      }
    }
    function abort(e: PointerEvent) {
      if (e.type === 'lostpointercapture' && e.target !== ghost.current &&
          ghost.current?.hasPointerCapture?.(e.pointerId)) return
      if (gesture.current?.pointer === e.pointerId) cancel()
    }
    function context(e: Event) {
      if (gesture.current?.source) e.preventDefault()
    }
    function hidden() {
      if (document.hidden) cancel()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('contextmenu', context)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', abort)
    window.addEventListener('lostpointercapture', abort)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape, true)
    return () => {
      cancel()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('contextmenu', context)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', abort)
      window.removeEventListener('lostpointercapture', abort)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape, true)
    }
  }, [c.id, world])
  return {
    carried,
    carriedOver,
    tapMenu,
    attach,
    drop,
    visit,
    begin,
    click,
    ghost,
    draft,
    edit,
    give,
    active,
    review,
    setReview,
  }
}
