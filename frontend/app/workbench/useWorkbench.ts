import { type ModuleEntry } from './registry'
import { type ModuleProps, type Seed } from '../../modules/platform/application/workspace'
import {
  type Resume,
  type Selection,
  handoff,
  panelFamily,
  routeChange,
  selectModule,
} from './navigation'
import { type WorkbenchProps } from './contracts'
import { activeProject } from '../../../shared/domain/projects/deliveryProject'
import { changeProject } from './portfolio'
import { cloudToken, currentSession } from '../../modules/platform/application/cloud'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function useWorkbench(
  props: WorkbenchProps,
  lookupModule: (id: number) => ModuleEntry | undefined,
  defaultModule: ModuleEntry,
) {
  const { c, duty, notify, mutate, close, openTask, openStaff, openBudget } = props

  const [selected, select] = useState<Selection>({
    id: props.start === 12 && !props.seed ? 0 : props.start,
    seed: props.seed,
    key: 0,
  })
  const [resume, setResume] = useState<Resume>()
  const [user, track] = useState(currentSession)
  useEffect(() => {
    function onSession() {
      const next = currentSession()
      track(next)
      if (!next) setResume(undefined)
    }
    window.addEventListener('consors:session', onSession)
    return () => window.removeEventListener('consors:session', onSession)
  }, [])

  const active = lookupModule(selected.id) ?? defaultModule
  const dialog = useRef<HTMLDialogElement>(null)
  const area = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    area.current!.scrollTop = 0
    dialog.current
      ?.querySelector<HTMLButtonElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [selected.key])
  function remind() {
    if (area.current?.querySelector('[data-unsaved="true"]'))
      notify('办公草稿仅暂存在当前页面，刷新或退出前请保存版本。')
  }
  const [deferred, defer] = useState<{ action: () => void }>()

  const delivering = panelFamily(active.id) === 'delivery'
  const harness = panelFamily(active.id) === 'employees'
  function guard(action: () => void) {
    if ((delivering || harness) && area.current?.querySelector('[data-unsaved="true"]')) {
      defer({ action })
      area.current.scrollTop = 0
    } else {
      defer(undefined)
      action()
    }
  }
  function leave() {
    guard(() => {
      if (!delivering && !harness) remind()
      close()
    })
  }
  function pick(id: string, remove = false) {
    const p = activeProject(c)
    guard(() => {
      if (
        !mutate(
          (team) => changeProject(team, p, id, remove),
          remove ? '已删除本机项目。' : undefined,
        )
      )
        return
      select({ id: !id || remove ? 63 : active.id, key: selected.key + 1, seed: undefined })
    })
  }

  function change(id: number, seed?: Seed, interrupted?: Resume) {
    if (id !== 0 && !lookupModule(id)) return notify('未找到目标模块')
    const action = routeChange(selected.id, id, !!seed)
    if (action === 'stay') return
    const navigate = () => {
      if (id !== active.id && !delivering && !harness) remind()
      const next = selectModule(selected, id, seed, interrupted ?? resume, !!currentSession())
      setResume(next.resume)
      select(next.selected)
    }
    if (action === 'tab') navigate()
    else guard(navigate)
  }
  const context: ModuleProps = {
    c,
    duty,
    notify,
    mutate,
    openTask,
    openProject: props.openProject,
    openStaff,
    openBudget: props.openOffice && duty ? () => guard(() => props.openOffice?.('budget')) : openBudget,
    navigate: (module) => change(module),
    openWork: (root) => change(72, { name: '工作单编号', text: '', workRoot: root }),
    canWrite: props.canWrite,
    importSnapshot: props.importSnapshot,
    partners: props.partners,
    exchange: props.exchange,
    visitCompany: props.visitCompany,
    createPartner: props.createPartner,
    seed: selected.seed,
    startCompany: props.startCompany,
    sendToTeam: (draft) => change(13, draft),
    share: (id, name, text, goal, workspaceRef, parentRun, reference, authorId) => {
      let move
      try {
        move = handoff(
          active.id,
          id,
          { name, text, goal, workspaceRef, parentRun, reference, authorId },
          !!cloudToken() && !currentSession(),
        )
      } catch (error) {
        return notify((error as Error).message)
      }
      change(move.id, move.seed, move.resume)
    },
  }
  return {
    active,
    selected,
    area,
    dialog,
    resume,
    setResume,
    user,
    delivering,
    harness,
    deferred,
    defer,
    change,
    guard,
    leave,
    pick,
    context,
  }
}
