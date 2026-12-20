import {
  Check,
  FileText,
  MessageCircle,
  MessagesSquare,
  Plus,
  UserRoundPlus,
} from 'lucide-react'
import { WorkActions } from '../../modules/employees/views/Delivery'
import { type ShellState } from '../hooks/useShell'

export function SideActions({
  acceptTask,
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
  | 'acceptTask'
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
    <button className="primary wide" onClick={() => privateChat()}>
      <MessageCircle />
      私聊交付
    </button>
  ) : (
    <button className="primary wide" onClick={() => hire()}>
      <UserRoundPlus />
      招聘第一位员工
    </button>
  )

  return (
    <footer>
      {(page === 'home' || page === 'projects') && primary}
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
        ) : null)}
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
          accept={acceptTask}
        />
      )}
      {page === 'build' && (
        <button className="primary wide" onClick={() => go('home')}>
          <Check />
          完成布置
        </button>
      )}
    </footer>
  )
}
