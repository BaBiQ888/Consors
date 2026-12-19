import {
  Check,
  CheckCheck,
  FileText,
  MessageCircle,
  MessagesSquare,
  Pause,
  Play,
  Plus,
  Send,
  UserRoundPlus,
} from 'lucide-react'
import { WorkActions } from '../../modules/employees/views/Delivery'
import { type ShellState } from '../hooks/useShell'

export function SideActions({
  action,
  assign,
  c,
  current,
  delegate,
  e,
  employeeSession,
  enterProject,
  former,
  go,
  hire,
  mission,
  open,
  operate,
  page,
  privateChat,
  setTemplate,
  stopAssignment,
  t,
  taskPage,
}: Pick<
  ShellState,
  | 'action'
  | 'assign'
  | 'c'
  | 'current'
  | 'delegate'
  | 'e'
  | 'employeeSession'
  | 'enterProject'
  | 'former'
  | 'go'
  | 'hire'
  | 'mission'
  | 'open'
  | 'operate'
  | 'page'
  | 'privateChat'
  | 'setTemplate'
  | 'stopAssignment'
  | 't'
  | 'taskPage'
>) {
  const primary = c.staff.length ? (
    <div className="pair work-commands">
      <button className="secondary" aria-label="派发任务" onClick={() => assign()}>
        <Send />
        演示任务
      </button>
      <button className="primary" onClick={() => privateChat()}>
        <MessageCircle />
        私聊交付
      </button>
    </div>
  ) : (
    <button className="primary wide" onClick={() => hire()}>
      <UserRoundPlus />
      招聘第一位员工
    </button>
  )

  return (
    <footer>
      {['home', 'projects'].includes(page) && primary}
      {page === 'team' && (
        <button className="primary wide" onClick={() => hire()}>
          <UserRoundPlus />
          招聘员工
        </button>
      )}
      {page === 'company' && (
        <button
          className="primary wide"
          onClick={() => {
            setTemplate('content')
            open('create')
          }}
        >
          <Plus />
          创建公司
        </button>
      )}
      {page === 'employee' &&
        e &&
        (employeeSession ? (
          <button
            className="primary wide"
            onClick={() =>
              'teamRun' in employeeSession ? operate(13) : enterProject(employeeSession.id)
            }
          >
            <MessagesSquare />
            {'teamRun' in employeeSession ? '查看团队协作' : '进入协作项目'}
          </button>
        ) : current(e.id) ? (
          <button className="primary wide" onClick={() => taskPage(current(e.id)!.id)}>
            <FileText />
            查看当前任务
          </button>
        ) : (
          <div className="pair work-commands">
            <button
              className="secondary"
              aria-label={'给' + e.name + '派发任务'}
              onClick={() => assign(e.id)}
            >
              <Send />
              演示任务
            </button>
            <button className="primary" onClick={() => privateChat(e.id)}>
              <MessageCircle />
              私聊交付
            </button>
          </div>
        ))}
      {page === 'task' && t?.work && !former && (
        <WorkActions
          task={t}
          cancel={stopAssignment}
          retry={() =>
            t.work?.delegation
              ? delegate(t.id)
              : t.work?.plan
                ? mission(t.id)
                : privateChat(t.owner, t.id)
          }
          accept={() => action('accept')}
        />
      )}
      {page === 'task' &&
        t &&
        !t.work &&
        (t.state === 'review' ? (
          <div className="pair">
            <button className="secondary" onClick={() => action('revise')}>
              退回修改
            </button>
            <button className="primary" onClick={() => action('accept')}>
              <CheckCheck />
              验收通过
            </button>
          </div>
        ) : t.state === 'done' ? (
          primary
        ) : t.state === 'paused' ? (
          <button className="primary wide" onClick={() => action('resume')}>
            <Play />
            继续任务
          </button>
        ) : (
          <button className="secondary wide" onClick={() => action('pause')}>
            <Pause />
            暂停任务
          </button>
        ))}
      {page === 'build' && (
        <button className="primary wide" onClick={() => go('home')}>
          <Check />
          完成布置
        </button>
      )}
    </footer>
  )
}
