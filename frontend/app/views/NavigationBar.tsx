import {
  Armchair,
  FolderKanban,
  House,
  MessagesSquare,
  PanelRightOpen,
  PanelsTopLeft,
  UsersRound,
} from 'lucide-react'
import { type ShellState } from '../hooks/useShell'

const nav = [
  { page: 'home', label: '办公室', icon: House },
  { page: 'team', label: '员工', icon: UsersRound },
  { page: 'projects', label: '项目', icon: FolderKanban },
  { page: 'meeting', label: '会议', icon: MessagesSquare },
  { page: 'build', label: '布置', icon: Armchair },
] as const

export function NavigationBar({
  go,
  hidden,
  hide,
  live,
  navPage,
  operate,
  pending,
}: Pick<ShellState, 'go' | 'hidden' | 'hide' | 'live' | 'navPage' | 'operate' | 'pending'>) {
  return (
    <>
      <nav className="glass" aria-label="主导航">
        {nav.map(({ page: p, label, icon: Icon }) => (
          <button
            aria-label={label}
            aria-current={navPage === p && !hidden ? 'page' : undefined}
            key={p}
            onClick={() => go(p)}
          >
            <span>
              <Icon />
              {p === 'meeting' && live?.stage === 'decision' && <em>1</em>}
              {p === 'projects' && pending > 0 && <em>{pending}</em>}
            </span>
            {label}
          </button>
        ))}
        <button
          className="ws-launch"
          aria-label="经营工作台"
          title="经营工作台"
          onClick={() => operate(12)}
        >
          <span>
            <PanelsTopLeft />
          </span>
          工作台
        </button>
      </nav>
      {hidden && (
        <button
          className="restore glass icon"
          onClick={() => hide(false)}
          title="展开侧栏"
          aria-label="展开侧栏"
        >
          <PanelRightOpen />
        </button>
      )}
    </>
  )
}
