import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  BellRing,
  CheckCheck,
  CircleAlert,
  Clock3,
  Inbox,
  Mail,
  MailOpen,
  RefreshCw,
} from 'lucide-react'
import { stamp } from '../../../../shared/domain/employees/operations'
import { cloudToken, currentSession } from '../../platform/application/cloud'
import { select, type Entry, type Filter } from '../application/inbox'
import { AttentionSync, mark, refresh, useInbox } from './InboxBell'
import type { ModuleProps } from '../../platform/application/workspace'

const pageSize = 50
const labels: Record<Filter, string> = {
  all: '全部',
  unread: '未读',
  read: '已读',
  action: '待处理',
  warning: '异常',
  info: '进展',
}
const destinations = {
  work: '查看工作单',
  task: '查看任务',
  project: '查看项目',
  budget: '秘书简报',
  team: '查看协作',
  remote: '查看详情',
}
const icons = { action: Clock3, warning: CircleAlert, info: MailOpen }

export default function M42Panel(props: ModuleProps) {
  const { c, notify, navigate } = props
  const { items, attention, attentionNotice, account, loading, issue, supported, enabled, toggle, temporary } = useInbox(c)
  const [filter, setFilter] = useState<Filter>('all')
  const [origin, setOrigin] = useState<'all' | 'company' | 'account'>('all')
  const [limit, setLimit] = useState(pageSize)
  useEffect(() => {
    void refresh()
    attention?.refresh()
  }, [])
  useEffect(() => setLimit(pageSize), [filter, origin, account, c.id])
  const visible = select(items, filter, origin)
  const unread = items.filter((i) => !i.read).length
  const pending = visible.filter((i) => !i.read)

  function open(item: Entry) {
    const dest = item.destination
    if (dest.kind === 'remote' && (!account || currentSession() !== account)) {
      void refresh()
      notify('登录状态已变化，请重新查看消息。')
      return
    }
    if (dest.kind === 'budget' && !props.duty) {
      notify('请从本机服务版打开秘书简报，核对当前回执。')
      return
    }
    mark([item], true)
    switch (dest.kind) {
      case 'work':
        return props.openWork ? props.openWork(dest.id) : navigate?.(76)
      case 'task':
        return props.openTask(dest.id)
      case 'project':
        return props.openProject?.(dest.id)
      case 'budget':
        return props.openBudget()
      case 'team':
        return navigate?.(13)
      case 'remote':
        return dest.target
          ? props.share(dest.module, '消息定位', dest.target)
          : navigate?.(dest.module)
    }
  }

  return (
    <div className="m42 ws-stack">
      <section className="m42-overview ws-card ws-stack" aria-label="消息概览">
        <div className="ws-row">
          <h3 aria-live="polite">
            <Inbox size={20} />
            {unread ? unread + ' 条未读' : attentionNotice ? '消息中心' : '暂无未读消息'}
          </h3>
          {account && (
            <button className="ws-btn" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw size={14} />
              {loading ? '刷新中' : '刷新账号消息'}
            </button>
          )}
          {!account && cloudToken() && (
            <button className="ws-btn" onClick={() => navigate?.(22)}>
              登录查看账号消息
            </button>
          )}
          {supported && (
            <button
              className="ws-btn"
              aria-pressed={enabled}
              onClick={async () => notify(await toggle())}
            >
              <BellRing size={15} />
              {enabled ? '关闭系统提醒' : '开启系统提醒'}
            </button>
          )}
        </div>
        <div className="ws-muted">
          <p>
            当前公司 · <strong>{c.name}</strong>
            {account ? (
              <>
                　当前账号 · <strong>{account.username}</strong>
              </>
            ) : cloudToken() ? (
              '　尚未登录'
            ) : (
              '　离线版仅显示本公司消息'
            )}
          </p>
          <p>
            已读标记保留在本浏览器。
            {supported
              ? '系统提醒仅在本页开启期间提示新增数量，切换公司或账号后关闭。'
              : '本浏览器暂不支持系统提醒。'}
          </p>
          {issue && <p role="alert">{issue}</p>}
          <AttentionSync />
          {attention?.page?.nextCursor && (
            <button className="link" onClick={() => navigate?.(76)}>还有更多待办，查看全部工作状态</button>
          )}
          {temporary && <p role="alert">浏览器存储不可用，已读标记可能在刷新后丢失。</p>}
        </div>
      </section>

      <div className="ws-row m42-controls">
        <select
          aria-label="消息来源"
          value={origin}
          onChange={(e) => setOrigin(e.target.value as typeof origin)}
        >
          <option value="all">全部来源</option>
          <option value="company">当前公司</option>
          <option value="account">当前账号</option>
        </select>
        <select
          aria-label="消息筛选"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
        >
          {Object.entries(labels).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
        <button className="ws-btn" disabled={!pending.length} onClick={() => mark(pending, true)}>
          <CheckCheck size={16} />
          当前筛选标为已读{pending.length ? ' · ' + pending.length : ''}
        </button>
      </div>

      {!visible.length ? (
        <section className="m42-empty ws-card" role="status">
          <MailOpen size={25} />
          <strong>
            {origin === 'account' && !account
              ? cloudToken()
                ? '登录后查看云端任务与协作消息'
                : '离线版不提供账号消息'
              : loading && origin !== 'company'
                ? '正在读取账号消息…'
                : origin !== 'account' && attentionNotice
                  ? attentionNotice
                  : !items.length
                    ? '暂无消息'
                    : '没有符合筛选条件的消息'}
          </strong>
          {origin !== 'account' && (
            <p className="ws-muted">员工提交成果、需要补资料或等待额度时，会在这里提示。</p>
          )}
        </section>
      ) : (
        <section className="m42-messages" aria-label="消息列表">
          {visible.slice(0, limit).map((item) => {
            const Icon = icons[item.level]
            return (
              <article
                className={'m42-row m42-' + item.level + (item.read ? '' : ' m42-unread')}
                key={item.id}
              >
                <div className="m42-symbol" aria-hidden="true">
                  <Icon size={18} />
                </div>
                <div className="m42-content">
                  <div className="m42-meta">
                    <span>{item.read ? '已读' : '未读'}</span>
                    <b>{labels[item.level]}</b>
                    <span>{item.source}</span>
                    <time dateTime={new Date(item.at).toISOString()}>{stamp(item.at)}</time>
                  </div>
                  <h4>{item.title}</h4>
                  <p className="ws-muted">{item.detail}</p>
                </div>
                <div className="m42-actions">
                  <button className="ws-btn" onClick={() => open(item)}>
                    {destinations[item.destination.kind]}
                    <ArrowUpRight size={14} />
                  </button>
                  <button className="m42-toggle" onClick={() => mark([item], !item.read)}>
                    {item.read ? <Mail size={14} /> : <MailOpen size={14} />}
                    {item.read ? '标为未读' : '标为已读'}
                  </button>
                </div>
              </article>
            )
          })}
        </section>
      )}
      {visible.length > limit && (
        <button className="ws-btn" onClick={() => setLimit(limit + pageSize)}>
          显示更多 · 还有 {visible.length - limit} 条
        </button>
      )}
    </div>
  )
}
