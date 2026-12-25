import { useEffect, useRef, useState } from 'react'
import { desktopClient } from '../../infrastructure/transport/desktop'
import { invalidateWork } from '../../modules/employees/hooks/useWorkStatus'
import type { ShellState } from './useShell'

// Only a fresh service read can turn a native notification into a destination.
// Do not replace an active form or a different company's workbench.
export function useDesktopNavigation(state: ShellState) {
  const latest = useRef(state)
  latest.current = state
  const [visit, remount] = useState(0)
  useEffect(() => {
    const client = desktopClient
    if (!client) return
    let serial = 0
    const company = state.c.id
    async function open(token: string) {
      if (!client || token === 'preferences') return
      invalidateWork(company, true)
      if (token === 'show' || token === 'wake') return
      const request = ++serial
      try {
        const destination = token === 'settings' ? undefined : await client.resolve(company, token)
        const current = latest.current
        if (request !== serial || current.c.id !== company || !current.canWrite()) return
        if (current.modal || current.showVersions || document.querySelector('[data-unsaved="true"]'))
          return current.toast('请先保存当前草稿或关闭对话框，再从菜单栏查看。')
        if (destination?.source === 'expired' && token !== 'latest')
          return current.toast('此提醒已过期或工作区已变化，请核对当前公司的工作状态。')
        // A new seed must also take effect when a clean workbench is already open.
        remount(n => n + 1)
        if (!destination) return current.operate(62)
        if (destination.source === 'harness')
          return current.operate(72, { name: '工作单编号', text: '', workRoot: destination.root })
        if (destination.source === 'duty') {
          const { target } = destination
          current.setWorkspace(null)
          if (destination.state === 'budget') return current.showBudget()
          if (target && current.c.tasks.some(task => task.id === target)) return current.taskPage(target)
          if (target && current.c.projects?.some(project => project.id === target)) return current.enterProject(target)
        }
        current.operate(76)
      } catch {
        if (request === serial) latest.current.toast('未能核对原单，请重新连接后查看工作状态。')
      }
    }
    const receive = (event: Event) => { void open((event as CustomEvent<string>).detail) }
    window.addEventListener('consors-desktop', receive)
    return () => { serial++; window.removeEventListener('consors-desktop', receive) }
  }, [state.c.id])
  return visit
}
