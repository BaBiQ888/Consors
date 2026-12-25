import { Bot, ChevronDown, CircleHelp, Plus, Save as SaveIcon } from 'lucide-react'
import { LightPicker } from '../../modules/office/views/LightPicker'
import M42Bell from '../../modules/collaboration/views/InboxBell'
import { clock } from './display'
import { type ShellState } from '../hooks/useShell'

function Mark() {
  return (
    <svg viewBox="0 0 48 48" width="43" height="43" aria-hidden>
      <rect width="48" height="48" rx="14" fill="#1e5546" />
      <path d="m7 19 13 2 17-13-4 21-11 8z" fill="#f7f5d9" />
      <path d="M7 19 19 35 34 29 20 21" fill="#b8d788" />
      <path d="m20 21 2 16 5-11 10-18" fill="#79b38b" />
      <circle cx="13.5" cy="12" r="3.5" fill="#f9ad59" />
    </svg>
  )
}

export function TopBar({
  c,
  day,
  duty,
  dutyError,
  go,
  hidden,
  mode,
  now,
  open,
  operate,
  page,
  period,
  selectLight,
  setTemplate,
  storageWarning,
  viewVersions,
  volatile,
}: Pick<
  ShellState,
  | 'c'
  | 'day'
  | 'duty'
  | 'dutyError'
  | 'go'
  | 'hidden'
  | 'mode'
  | 'now'
  | 'open'
  | 'operate'
  | 'page'
  | 'period'
  | 'selectLight'
  | 'setTemplate'
  | 'storageWarning'
  | 'viewVersions'
  | 'volatile'
>) {
  return (
    <header>
      <button
        className="brand glass"
        onClick={() => (page === 'company' && !hidden ? go('home') : go('company'))}
        title="公司管理与切换"
      >
        <Mark />
        <span>
          <b>{c.name}</b>
          <small>CONSORS</small>
        </span>
        <ChevronDown size={17} />
      </button>
      <LightPicker mode={mode} period={period} date={day} time={clock(now)} select={selectLight} />
      <div className="topright">
        <button
          className={'local ' + (storageWarning ? 'warn' : '')}
          aria-label="本地存档状态"
          onClick={() => viewVersions(true)}
        >
          <SaveIcon size={14} />
          {storageWarning
            ? volatile
              ? '请先备份'
              : '存档只读'
            : duty
              ? dutyError
                ? '服务已断开'
                : '本机服务版'
              : '已在本地保存'}
        </button>
        <button className="primary assistant-launch" aria-label="公司助手" title="公司助手" onClick={() => open('assistant')}>
          <Bot size={20} /><span>公司助手</span>
        </button>
        <M42Bell c={c} open={() => operate(42)} />
        <button
          className="glass icon"
          aria-label="使用指南"
          title="使用指南"
          onClick={() => open('help')}
        >
          <CircleHelp />
        </button>
        <button
          className="glass create"
          onClick={() => {
            setTemplate('content')
            open('create')
          }}
        >
          <Plus />
          创建公司
        </button>
      </div>
    </header>
  )
}
