import { CircleHelp, Ellipsis, Footprints, PanelsTopLeft, PanelTop, Plus } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { ShellState } from '../hooks/useShell'
import { nav } from './NavigationBar'

type Props = Pick<ShellState, 'go' | 'page' | 'open' | 'operate' | 'setTemplate'> & { toggleView: () => void; rehearse?: () => void }

export function AdvancedMenu({ go, page, open, operate, setTemplate, toggleView, rehearse }: Props) {
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const container = menu.current!
    function dismiss(e: Event) {
      if (container.open && e.target instanceof Node && !container.contains(e.target)) container.open = false
    }
    function escape(e: KeyboardEvent) {
      if (!container.open || e.key !== 'Escape') return
      e.stopPropagation()
      container.open = false
      container.querySelector('summary')?.focus()
    }
    window.addEventListener('keydown', escape, true)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      window.removeEventListener('keydown', escape, true)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [])
  return (
    <details className="company-more" ref={menu}>
      <summary title="高级管理" aria-label="高级管理" className="glass icon"><Ellipsis /></summary>
      <nav className="glass company-shortcuts" aria-label="高级管理入口" onClick={e => {
        if (e.target instanceof Element && e.target.closest('button') && menu.current) menu.current.open = false
      }}>
        <button onClick={() => operate(12)}><PanelsTopLeft />经营工作台</button>
        {nav.slice(1).map(({ page: target, label, icon: Icon }) => (
          <button key={target} onClick={() => go(target)} aria-current={target === page ? 'page' : undefined}>
            <Icon />{label}
          </button>
        ))}
        <button onClick={() => { setTemplate('content'); open('create') }}><Plus />创建公司</button>
        {rehearse && <button title="只播放动作，不运行任务或调用模型" onClick={rehearse}>
          <Footprints />动作演示
        </button>}
        <button onClick={() => open('help')}><CircleHelp />使用指南</button>
        <button onClick={toggleView}><PanelTop />切换到完整界面</button>
      </nav>
    </details>
  )
}
