import {
  Armchair,
  Bot,
  ClipboardList,
  Files,
  FolderKanban,
  House,
  MessagesSquare,
  PanelRightOpen,
  PanelsTopLeft,
  UsersRound,
} from 'lucide-react'
import { useContext } from 'react'
import { DailyView } from '../hooks/useCompanySurface'
import { type ShellState } from '../hooks/useShell'

export const nav = [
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
  openHome,
  operate,
  open,
  page,
  pending,
}: Pick<ShellState, 'go' | 'hidden' | 'hide' | 'live' | 'navPage' | 'operate' | 'open' | 'page' | 'pending'> & { openHome: () => void }) {
  const daily = useContext(DailyView)
  return (
    <>
      <nav className="glass" aria-label="主导航">
        {daily ? (
          <>
            <button aria-current={page === 'home' ? 'page' : undefined} onClick={openHome}>
              <House />办公室
            </button>
            <button title="公司助手" onClick={() => open('assistant')}><Bot />对话</button>
            <button onClick={() => operate(76)}><ClipboardList />工作</button>
            <button aria-current={page === 'library' && !hidden ? 'page' : undefined} onClick={() => go('library')}>
              <Files />成果
            </button>
          </>
        ) : (
          <>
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
          </>
        )}
      </nav>
      {hidden && (
        <button
          className="restore glass icon"
          onClick={() => daily && page === 'home' ? openHome() : hide(false)}
          title="展开侧栏"
          aria-label="展开侧栏"
        >
          <PanelRightOpen />
        </button>
      )}
    </>
  )
}
