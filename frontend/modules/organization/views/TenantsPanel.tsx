import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Building2,
  Check,
  Download,
  FolderTree,
  RefreshCw,
  ShieldCheck,
  UsersRound,
} from 'lucide-react'
import { currentSession, cloudToken, type CloudSession } from '../../platform/application/cloud'
import { enterprise, getTenant, setTenant } from '../hooks/enterprise'
import {
  tenantRoles,
  tenantMatrix,
  tenantActions,
  tenantPermissions,
  allowedTenantRoles,
  tenantUnits,
  tenantReport,
  type TenantInbox,
  type TenantDetail,
  type TenantMember,
  type TenantRole,
} from '../application/tenants'
import type { ModuleProps } from '../../platform/application/workspace'
import { downloadFile } from '../../../infrastructure/files'

type Send = (op: string, fields?: object) => void
const date = (when: number) => new Date(when).toLocaleString('zh-CN', { hour12: false })
const button = 'ws-btn'
const primary = 'ws-primary'
const roleKeys = Object.keys(tenantRoles) as TenantRole[]
const permKeys = Object.keys(tenantPermissions) as (keyof typeof tenantPermissions)[]

function Access({ role }: { role?: TenantRole }) {
  return (
    <section className="ws-card m59-access">
      <h3>
        <ShieldCheck size={17} />
        角色权限
      </h3>
      <p className="ws-muted">查看组织与任务 · 派发任务 · 管理成员与节点 · 管理订阅与费用</p>
      <table aria-label="角色权限">
        <thead>
          <tr>
            <th>角色</th>
            {permKeys.map((p) => (
              <th key={p}>{tenantPermissions[p]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {roleKeys.map((r) => (
            <tr key={r} data-current={r === role}>
              <th scope="row">{tenantRoles[r]}</th>
              {permKeys.map((p) => (
                <td key={p}>
                  {tenantMatrix[r].includes(p) ? <Check size={16} aria-label="允许" /> : '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ws-muted">
        只有创建者能授予、修改或移除管理员与财务权限。部门用于分组，同一组织内的权限由角色决定。
      </p>
    </section>
  )
}
function Confirm({
  title,
  label,
  onConfirm,
}: {
  title: string
  label: string
  onConfirm: () => void
}) {
  const [open, toggle] = useState(false)
  return open ? (
    <div className="ws-row m59-confirm">
      <span>{title}</span>
      <button
        className={button}
        onClick={() => {
          toggle(false)
          onConfirm()
        }}
      >
        确认{label}
      </button>
      <button className={button} onClick={() => toggle(false)}>
        取消
      </button>
    </div>
  ) : (
    <button className={button} onClick={() => toggle(true)}>
      {label}
    </button>
  )
}

function Departments({ tenant, send }: { tenant: TenantDetail; send: Send }) {
  const [id, select] = useState('')
  const [name, rename] = useState('')
  const [parent, move] = useState('')
  const items = tenantUnits(tenant.departments)
  const chosen = items.find((d) => d.id === id)
  const lead = tenant.permissions.includes('manage')
  function pick(next: string) {
    const row = items.find((d) => d.id === next)
    select(next)
    rename(row?.name ?? '')
    move(row?.parent ?? '')
  }
  return (
    <section className="ws-card ws-stack">
      <h3>
        <FolderTree size={18} />
        部门结构 · {items.length}
      </h3>
      <div className="m59-tree">
        <div>
          <strong>{tenant.name}</strong>
          <span>直属 {tenant.members.filter((m) => !m.department).length} 人</span>
        </div>
        {items.map((item) => (
          <div
            key={item.id}
            style={{ paddingLeft: Math.min(6, item.depth + 1) * 15 }}
            title={item.path}
          >
            <span>{item.name}</span>
            <span>{tenant.members.filter((m) => m.department === item.id).length} 人</span>
            {lead && (
              <button
                aria-label={'调整部门 ' + item.name}
                className="link"
                onClick={() => pick(item.id)}
              >
                调整
              </button>
            )}
          </div>
        ))}
      </div>
      {lead && (
        <>
          <div className="ws-row">
            <label className="ws-field">
              部门名称
              <input
                aria-label="部门名称"
                maxLength={48}
                value={name}
                onChange={(e) => rename(e.target.value)}
                placeholder="如现场运营"
              />
            </label>
            <label className="ws-field">
              上级部门
              <select aria-label="上级部门" value={parent} onChange={(e) => move(e.target.value)}>
                <option value="">组织直属</option>
                {tenantUnits(tenant.departments, id).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.path}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ws-row">
            {chosen ? (
              <>
                <button
                  className={primary}
                  disabled={!name.trim()}
                  onClick={() => send('editDepartment', { id, name, parent: parent || null })}
                >
                  保存部门
                </button>
                <button className={button} onClick={() => pick('')}>
                  取消调整
                </button>
                <Confirm
                  key={id}
                  label="删除部门"
                  title={'删除「' + chosen.name + '」？'}
                  onConfirm={() => send('removeDepartment', { id })}
                />
              </>
            ) : (
              <button
                className={button}
                disabled={!name.trim()}
                onClick={() => send('department', { name, parent: parent || null })}
              >
                新增部门
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}

function Grant({
  tenant,
  send,
  member,
  cancel,
}: {
  tenant: TenantDetail
  send: Send
  member?: TenantMember
  cancel?: () => void
}) {
  const [username, setName] = useState(member?.username ?? '')
  const [role, choose] = useState<TenantRole>(member?.role ?? 'viewer')
  const [department, move] = useState(member?.department ?? '')
  const choices = allowedTenantRoles(tenant.role)
  const unchanged = member && member.role === role && member.department === (department || null)
  return (
    <div className="ws-stack m59-grant">
      <div className="ws-row">
        {!member && (
          <label className="ws-field">
            被邀请账号
            <input
              aria-label="被邀请账号"
              maxLength={128}
              value={username}
              onChange={(e) => setName(e.target.value)}
              placeholder="已注册的同步站账号"
            />
          </label>
        )}
        <label className="ws-field">
          角色
          <select
            aria-label={member ? '调整角色' : '邀请角色'}
            value={role}
            onChange={(e) => choose(e.target.value as TenantRole)}
          >
            {choices.map((r) => (
              <option value={r} key={r}>
                {tenantRoles[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="ws-field">
          部门
          <select
            aria-label={member ? '调整所属部门' : '邀请所属部门'}
            value={department}
            onChange={(e) => move(e.target.value)}
          >
            <option value="">组织直属</option>
            {tenantUnits(tenant.departments).map((d) => (
              <option value={d.id} key={d.id}>
                {d.path}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="ws-row">
        <button
          className={primary}
          disabled={!!unchanged || !username.trim() || !choices.includes(role)}
          onClick={() =>
            send(member ? 'update' : 'invite', { username, role, department: department || null })
          }
        >
          {member ? '保存成员设置' : '发送邀请'}
        </button>
        {member && (
          <button className={button} onClick={cancel}>
            取消调整
          </button>
        )}
        <span className="ws-muted">
          {tenantRoles[role]}可{tenantMatrix[role].map((p) => tenantPermissions[p]).join('、')}。
          {member ? '保存后立即生效。' : '对方接受后生效，邀请 24 小时内有效。'}
        </span>
      </div>
    </div>
  )
}

function Members({ tenant, send }: { tenant: TenantDetail; send: Send }) {
  const [editing, select] = useState('')
  const units = tenantUnits(tenant.departments)
  const department = (id: string | null) => units.find((d) => d.id === id)?.path ?? '组织直属'
  const assignable = allowedTenantRoles(tenant.role)
  return (
    <section className="ws-card ws-stack">
      <h3>
        <UsersRound size={18} />
        组织成员 · {tenant.members.length}
      </h3>
      {assignable.length > 0 && <Grant tenant={tenant} send={send} />}
      <div>
        {tenant.pending.map((i) => (
          <div className="m59-person" key={i.id}>
            <div>
              <b>{i.username}</b> · 待加入
              <small>
                {department(i.department)} · {date(i.expires)} 到期
              </small>
            </div>
            <span>{tenantRoles[i.role]}</span>
            {assignable.includes(i.role) && (
              <button className={button} onClick={() => send('cancel', { invitation: i.id })}>
                撤销邀请
              </button>
            )}
          </div>
        ))}
        {tenant.members.map((m) => (
          <div key={m.username}>
            <div className="m59-person">
              <div>
                <b>{m.username}</b>
                <small>{department(m.department)}</small>
              </div>
              <span>{tenantRoles[m.role]}</span>
              {assignable.includes(m.role) && (
                <div className="ws-row">
                  <button
                    className={button}
                    aria-label={'调整成员 ' + m.username}
                    onClick={() => select(m.username)}
                  >
                    调整角色与部门
                  </button>
                  <Confirm
                    label="移除成员"
                    title={'立即撤销 ' + m.username + ' 的成员权限？'}
                    onConfirm={() => send('revoke', { username: m.username })}
                  />
                </div>
              )}
            </div>
            {editing === m.username && (
              <Grant tenant={tenant} member={m} send={send} cancel={() => select('')} />
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

function Audit({ tenant, refresh }: { tenant: TenantDetail; refresh: () => void }) {
  const [size, more] = useState(12)
  const [saving, mark] = useState(false)
  const [problem, warn] = useState('')
  const active = useRef<AbortController | null>(null)
  useLayoutEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  async function save() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    mark(true)
    warn('')
    try {
      // A membership can change while another tab is displaying this audit log.
      const { tenant: current } = await enterprise<{ tenant: TenantDetail }>(
        59,
        { op: 'get', tenant: tenant.id },
        controller.signal,
      )
      if (controller.signal.aborted || getTenant() !== tenant.id) return
      if (!current.permissions.includes('manage')) return refresh()
      const data = JSON.stringify(tenantReport(current.events), null, 2)
      downloadFile('consors-organization-audit.json', data, 'application/json')
    } catch (e) {
      if (!controller.signal.aborted) {
        if ((e as { status?: number })?.status === 403) refresh()
        else warn('无法读取最新的组织审计，请刷新组织后重试。')
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        mark(false)
      }
    }
  }
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row">
        <h3>组织审计 · {tenant.events.length}</h3>
        <button className={button} onClick={save} disabled={saving}>
          <Download size={15} /> 导出匿名记录
        </button>
      </div>
      <p className="ws-muted">
        保留最近 500
        条组织变更和业务事件。导出时用本次报告内的编号替代账号，不含组织名、部门名和任务正文。
      </p>
      {problem && <p role="alert">{problem}</p>}
      <ol className="m59-audit">
        {tenant.events.slice(0, size).map((e) => (
          <li key={e.seq}>
            <time>{date(e.at)}</time>
            <span>
              {e.actor} · <b>{tenantActions[e.action]}</b>
              {e.subject && e.subject !== e.actor ? ' · ' + e.subject : ''}
            </span>
            <span>
              {e.beforeRole && tenantRoles[e.beforeRole]}
              {e.beforeRole && e.afterRole ? ' → ' : ''}
              {e.afterRole && tenantRoles[e.afterRole]}
            </span>
          </li>
        ))}
      </ol>
      {size < tenant.events.length && (
        <button className={button} onClick={() => more(size + 20)}>
          查看更多记录
        </button>
      )}
    </section>
  )
}

function Board({
  account,
  navigate,
}: {
  account: CloudSession
  navigate: ModuleProps['navigate']
}) {
  const [inbox, put] = useState<TenantInbox>({ tenants: [], invitations: [] })
  const [tenant, show] = useState<TenantDetail>()
  const [name, edit] = useState('')
  const [busy, wait] = useState(false)
  const [warning, warn] = useState('')
  const [message, tell] = useState('')
  const active = useRef<AbortController | null>(null)
  const notice = useRef<HTMLDivElement>(null)

  async function execute(op: string, args: object = {}, requested?: string) {
    if (active.current || currentSession() !== account) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    const call = <T,>(body: object) => enterprise<T>(59, body, signal)
    const valid = () => !signal.aborted && currentSession() === account
    wait(true)
    warn('')
    tell('')
    let changed = false
    try {
      const result = op === 'list' ? undefined : await call<{ tenant?: TenantDetail }>({ op, ...args })
      if (!valid()) return
      changed = !!result
      const data = await call<TenantInbox>({ op: 'list' })
      if (!valid()) return
      const last = requested ?? result?.tenant?.id ?? (op === 'leave' ? '' : getTenant())
      const id =
        last ||
        (requested === undefined && op !== 'leave' && data.tenants.length === 1
          ? data.tenants[0].id
          : '')
      const item = data.tenants.find((t) => t.id === id)
      const next = item
        ? (await call<{ tenant: TenantDetail }>({ op: 'get', tenant: item.id })).tenant
        : undefined
      if (!valid()) return
      put(data)
      show(next)
      setTenant(next?.id ?? '')
      if (op === 'create') edit('')
      if (last && !next) warn('已无法访问原组织，请重新选择。')
      else if (changed) tell((tenantActions[op as keyof typeof tenantActions] ?? '组织操作') + '已生效。')
    } catch (e) {
      if (!valid()) return
      const status = (e as { status?: number })?.status
      if (
        op === 'list' ||
        changed ||
        status === 403 ||
        status === 401 ||
        status === 409 ||
        status === 503
      ) {
        show(undefined)
        put({ tenants: [], invitations: [] })
        setTenant('')
      }
      warn(
        (changed ? '操作已提交，刷新失败。' : '') +
          (e instanceof Error ? e.message : '组织服务暂不可用。'),
      )
    } finally {
      if (active.current === controller) {
        active.current = null
        wait(false)
      }
    }
  }
  useLayoutEffect(() => {
    void execute('list')
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [account])
  useLayoutEffect(() => {
    if (warning || message) notice.current?.scrollIntoView?.({ block: 'nearest' })
  }, [warning, message])
  const send: Send = (op, fields) => {
    if (tenant) void execute(op, { tenant: tenant.id, version: tenant.version, ...fields })
  }
  function jump(id: number) {
    if (tenant) {
      setTenant(tenant.id)
      navigate?.(id)
    }
  }
  return (
    <fieldset className="m59-board ws-stack" disabled={busy}>
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <h3>
            <Building2 size={18} />
            {account.username} 的组织
          </h3>
          <button className={button} onClick={() => execute('list')}>
            <RefreshCw size={15} /> 刷新组织
          </button>
          {inbox.tenants.length > 0 && (
            <select
              aria-label="切换组织"
              value={tenant?.id ?? ''}
              onChange={(e) => execute('list', {}, e.target.value)}
            >
              <option value="">选择组织</option>
              {inbox.tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {tenantRoles[t.role]} · {t.id.slice(-6)}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="ws-row">
          <input
            aria-label="组织名称"
            maxLength={48}
            placeholder="新组织名称，如春日市集"
            value={name}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            className={primary}
            disabled={!name.trim()}
            onClick={() => execute('create', { name })}
          >
            创建组织
          </button>
        </div>
        <p className="ws-muted">
          组织绑定同步站账号，独立于本机游戏公司。创建或加入不会自动上传本地资料。不同组织的数据分开保存。
        </p>
        {inbox.invitations.map((i) => (
          <div className="ws-row m59-invite" key={i.id}>
            <div>
              <b>{i.inviter}</b> 邀请你加入「{i.name}」 · {tenantRoles[i.role]}
              <small>加入后该组织成员可见你的账号 · {date(i.expires)} 前有效</small>
            </div>
            <button className={primary} onClick={() => execute('join', { invitation: i.id })}>
              接受邀请
            </button>
            <button className={button} onClick={() => execute('decline', { invitation: i.id })}>
              拒绝邀请
            </button>
          </div>
        ))}
        <div ref={notice} hidden={!busy && !warning && !message}>
          {warning ? (
            <p role="alert">{warning}</p>
          ) : (
            <p role="status">{busy ? '正在同步组织…' : message}</p>
          )}
        </div>
      </section>
      {tenant && (
        <div className="ws-stack" key={tenant.id + '/' + tenant.version}>
          <section className="m59-lead ws-row">
            <div>
              <b>{tenant.name}</b>
              <small>
                {tenantRoles[tenant.role]} · 组织尾号 {tenant.id.slice(-6)} · v{tenant.version}
              </small>
            </div>
            <button className={button} onClick={() => jump(60)}>
              前往分布式调度 <ArrowRight size={15} />
            </button>
            {tenant.permissions.includes('bill') && (
              <button className={button} onClick={() => jump(61)}>
                前往计费 <ArrowRight size={15} />
              </button>
            )}
          </section>
          <div className="ws-grid">
            <Departments tenant={tenant} send={send} />
            <Access role={tenant.role} />
          </div>
          <Members tenant={tenant} send={send} />
          {tenant.permissions.includes('manage') && (
            <Audit tenant={tenant} refresh={() => execute('list')} />
          )}
          {tenant.role !== 'owner' && (
            <div className="ws-row">
              <Confirm
                label="退出组织"
                title={'退出「' + tenant.name + '」后需要再次受邀才能加入。'}
                onConfirm={() => send('leave')}
              />
            </div>
          )}
        </div>
      )}
      {!tenant && <Access />}
    </fieldset>
  )
}

export default function M59Panel({ navigate }: ModuleProps) {
  const [account, setAccount] = useState(currentSession)
  useLayoutEffect(() => {
    const refresh = () => setAccount(currentSession())
    window.addEventListener('consors:session', refresh)
    const timer = account
      ? window.setTimeout(refresh, Math.max(0, account.expires - Date.now() + 1))
      : undefined
    return () => {
      window.removeEventListener('consors:session', refresh)
      window.clearTimeout(timer)
    }
  }, [account])
  const connected = !!cloudToken()
  return (
    <div className="m59 ws-stack">
      {account && connected ? (
        <Board key={account.session} account={account} navigate={navigate} />
      ) : (
        <>
          <section className="ws-card ws-stack">
            <h3>
              <Building2 size={18} />
              企业组织
            </h3>
            <p>按同步站账号管理多个组织，给成员分配部门和角色，并回查派工、节点与计费操作。</p>
            <p className="ws-muted">
              {connected
                ? '登录后可创建组织或接受邀请。请使用同一个同步站上的账号。'
                : '离线页可查看权限表。请启动本机服务或独立同步站，在「云端同步」中登录。'}
            </p>
            {connected && (
              <div className="ws-row">
                <button className={primary} onClick={() => navigate?.(22)}>
                  前往云端同步
                </button>
              </div>
            )}
          </section>
          <Access />
        </>
      )}
    </div>
  )
}
