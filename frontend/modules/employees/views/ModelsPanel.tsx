import ModelConnections, { type Registry } from './ModelConnections'
import { useState } from 'react'
import { Server } from 'lucide-react'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { phases, remaining } from '../../platform/application/duty'
import { gateway, currentModel } from '../application/pi'
import {
  approvalKey, busy, latest, switchModel, unifyKey, unifyModel, unifyPlan, type ModelRoute,
} from '../../../../shared/domain/employees/models'
import { modelConnections } from '../../../infrastructure/transport/models'
import type { ModuleProps } from '../../platform/application/workspace'

const priceLine = (prices: ModelRoute['prices']) =>
  prices ? '输入 $' + prices[0] + ' · 输出 $' + prices[1] + ' / 百万 Token' : '未设置单价'
const setup = (
  <section className="ws-card ws-stack">
    <h3>通过本机服务配置模型</h3>
    <p>启动本机服务后，可在「模型中心」添加模型。离线版不保存密钥。</p>
    <p className="ws-muted">
      也可由管理员在 .env.local 设置 CONSORS_MODEL_PROTOCOL、CONSORS_MODEL、CONSORS_BASE_URL 和单价，多个供应商写在
      CONSORS_MODEL_ROUTES。改完后重启本机服务并刷新工作台。
    </p>
  </section>
)

// One choice for the whole company, an optional override for one person,
// and the shared connections. Viewing never calls a model.
export default function M33Panel({ c, duty, mutate, openStaff, openBudget, canWrite }: ModuleProps) {
  const info = gateway()
  const ledger = c.duty?.ledger
  const [registry, setRegistry] = useState<Registry>()
  const [target, choose] = useState('')
  const [owner, selectOwner] = useState(
    () =>
      ledger?.jobs.find(
        (r) => r.engine === 'model' && ['failed', 'uncertain'].includes(r.status) && c.staff.some((s) => s.id === r.owner),
      )?.owner ||
      c.staff[0]?.id ||
      '',
  )
  const [pick, setPick] = useState<string>()
  const [working, work] = useState(false)
  const [message, say] = useState('')
  const [error, warn] = useState('')

  if (!info || !duty)
    return (
      <div className="m33 ws-stack">
        <div className="m33-head ws-card">
          <Server size={22} />
          <div>
            <h3>{duty ? '本机尚未配置模型' : '需要本机服务版'}</h3>
            <p>可继续使用本地 Pi。本页未连接模型，也不会上传任何资料。</p>
          </div>
        </div>
        {duty ? <ModelConnections first /> : setup}
      </div>
    )
  const { routes } = info
  const capped = ledger?.limits['']?.usd != null
  const users = new Map<string, number>()
  let localOnly = 0
  for (const s of c.staff) {
    const model = profileOf(s).model
    if (model === null) localOnly++
    else users.set(model || info.model, (users.get(model || info.model) ?? 0) + 1)
  }
  function stale() {
    if (canWrite && !canWrite()) return '本页存档已过期，请先核对本地版本。'
    const fresh = gateway()
    if (!fresh || !currentModel(info!)) return '模型配置已更新，请刷新工作台。'
    return ''
  }
  const reset = () => {
    warn('')
    say('')
  }

  // Whole company: pin every eligible employee, then move the machine default
  // when the server allows it, so the manager, assistant and new hires follow.
  const route = routes.find((r) => r.alias === target)
  const plan = target ? unifyPlan(c, target) : undefined
  const moveDefault = !!registry && !registry.fixedDefault && registry.defaultAlias !== target &&
    registry.connections.some((r) => r.alias === target)
  const queued = ledger?.jobs.filter((j) => ['queued', 'budget'].includes(j.status)).length ?? 0
  const settled = !!plan && !plan.changed.length && !moveDefault
  async function switchAll() {
    if (!target || working) return
    reset()
    const issue = stale()
    if (issue) return warn(issue)
    const fresh = gateway()!
    const key = unifyKey(c, target, fresh.routes)
    let done: ReturnType<typeof unifyModel> | undefined
    try {
      if (!mutate((team) => { done = unifyModel(team, target, fresh.routes, key) }, '全公司改用 ' + target + '，未发送请求'))
        return
    } catch (e) {
      return warn((e as Error).message)
    }
    const waiting = done?.waiting.length ? done.waiting.join('、') + ' 有进行中的任务，完成后再单独切换。' : ''
    if (moveDefault && registry) {
      work(true)
      try {
        await modelConnections({ op: 'default', alias: target, approved: true, version: registry.version }, AbortSignal.timeout(12000))
        if (registry.restart) say('员工已改用 ' + target + '。默认模型在重启服务后生效。' + waiting)
        else {
          say('已切换，正在刷新工作台…')
          window.location.reload()
        }
      } catch (e) {
        warn('员工已改用 ' + target + '，但本机默认模型没有改成：' + (e as Error).message +
          ' 总经理、公司助手和新员工仍用 ' + info!.model + '。')
      } finally {
        work(false)
      }
    } else say('全公司已改用 ' + target + '。' + waiting)
    choose('')
  }

  // One employee.
  const staff = c.staff.find((s) => s.id === owner)
  const profile = staff && profileOf(staff)
  const local = profile?.model === null
  const current = profile && !local ? profile.model ?? '' : undefined
  const choice = pick ?? current ?? ''
  const personal = routes.find((r) => r.alias === (choice || info.model))
  const entry = latest(c, owner)
  const failed = entry && (entry.status === 'failed' || entry.status === 'uncertain')
  const blocked = !staff
    ? '请先招聘员工。'
    : local
      ? '此员工仅限本地 Pi，请在员工 AI 设置里调整。'
      : !ledger
        ? '正在同步员工任务和额度。'
        : busy(c, owner)
          ? '员工有未结束的后台任务，完成或停止后再换。'
          : ''
  function switchOne() {
    if (pick === undefined || !staff || blocked || pick === current) return
    reset()
    const issue = stale()
    if (issue) return warn(issue)
    const fresh = gateway()!
    try {
      const key = approvalKey(c, owner, pick, fresh.routes)
      if (mutate((team) => switchModel(team, owner, pick, fresh.routes, key),
        staff.name + ' 已改用' + (pick || '默认模型') + '，未发送请求')) {
        setPick(undefined)
        say(staff.name + ' 已改用 ' + (pick || '默认模型 ' + info!.model) + '。')
      }
    } catch (e) {
      warn((e as Error).message)
    }
  }

  return (
    <div className="m33 ws-stack">
      <section className="ws-card ws-stack" aria-label="全公司模型">
        <div className="ws-row m33-title">
          <h3>全公司模型</h3>
          <button className="ws-btn" onClick={openBudget}>
            {ledger ? '剩余 ' + remaining(c) + ' 次' : '同步中'} · 预算
          </button>
        </div>
        <p className="ws-muted">选一个模型，全公司员工统一改用它。只影响之后的新任务，不会发送模型请求。</p>
        <div className="m33-options" role="radiogroup" aria-label="全公司模型">
          {routes.map((r) => (
            <button key={r.alias} role="radio" aria-checked={r.alias === target} className="m33-option"
              aria-label={'选择模型 ' + r.alias} disabled={working}
              onClick={() => { reset(); choose(r.alias === target ? '' : r.alias) }}>
              <span className="m33-id">
                <b>{r.alias}</b>
                {r.alias === info.model && <small>默认</small>}
              </span>
              <small>{r.destination} · {r.model}</small>
              <small>{priceLine(r.prices)}</small>
              <small className="m33-users">{users.get(r.alias) ? users.get(r.alias) + ' 人在用' : '暂无员工使用'}</small>
            </button>
          ))}
        </div>
        {localOnly > 0 && <p className="ws-muted">{localOnly} 位员工仅限本地 Pi，不参与切换。</p>}
        {plan && route && (settled ? (
          <p className="ws-muted">全公司已经在用 {target}。</p>
        ) : (
          <div className="m33-confirm ws-stack">
            <b>全公司改用 {target}</b>
            <p>
              {plan.changed.length ? plan.changed.length + ' 位员工改用 ' + target + '。' : '员工已在用 ' + target + '。'}
              {plan.waiting.length > 0 && plan.waiting.join('、') + ' 有进行中的任务，完成后再单独切换。'}
            </p>
            {moveDefault ? (
              <p>
                同时设为本机默认模型：总经理、公司助手和新员工也会用它，本机其他公司跟随默认的员工同样生效。
                {queued > 0 && '本公司 ' + queued + ' 个排队或等待额度的任务需要重新派。'}
                {registry?.restart ? '默认模型在重启服务后生效。' : '切换后会刷新工作台。'}
              </p>
            ) : target !== info.model && (
              <p>默认模型{registry?.fixedDefault ? '由服务器指定' : '不变'}，总经理、公司助手和新员工仍用 {info.model}。</p>
            )}
            {capped && !route.prices && (
              <p className="ws-alert">公司设了金额上限，{target} 没有单价，调用会被拒绝。请先在下方「修改」里补上单价。</p>
            )}
            <div className="ws-row">
              <button className="ws-primary" disabled={working} onClick={() => void switchAll()}>确认切换</button>
              <button className="ws-btn" disabled={working} onClick={() => choose('')}>取消</button>
            </div>
          </div>
        ))}
        {message && <p role="status">{message}</p>}
        {error && <p className="ws-alert" role="alert">{error}</p>}
      </section>

      <section className="ws-card ws-stack" aria-label="单独指定">
        <h3>给某位员工单独指定</h3>
        <div className="m33-fields m33-person">
          <label className="ws-field">员工
            <select aria-label="选择模型使用人" value={owner}
              onChange={(e) => { selectOwner(e.target.value); setPick(undefined); reset() }}>
              {!staff && <option value="">请选择员工</option>}
              {c.staff.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}
            </select>
          </label>
          <label className="ws-field">模型
            <select aria-label="选择员工模型" value={choice} disabled={!!blocked || working}
              onChange={(e) => { setPick(e.target.value); reset() }}>
              <option value="">跟随默认（{info.model}）</option>
              {routes.map((r) => <option key={r.alias} value={r.alias}>{r.alias}</option>)}
            </select>
          </label>
        </div>
        {personal && !blocked && <small className="ws-muted">{personal.destination} · {personal.model} · {priceLine(personal.prices)}</small>}
        {!blocked && capped && personal && !personal.prices && (
          <p className="ws-alert">公司设了金额上限，{personal.alias} 没有单价，调用会被拒绝。</p>
        )}
        {failed && (
          <p className="ws-alert">
            最近一次请求「{entry.name}」{phases[entry.status]}，没有自动重发。可以换个模型，再回原任务重新派。
          </p>
        )}
        {blocked && <p className="ws-muted">{blocked}</p>}
        <div className="ws-row">
          <button className="ws-primary" disabled={!!blocked || working || pick === undefined || pick === current}
            onClick={switchOne}>保存</button>
          {staff && <button className="ws-btn" onClick={() => openStaff(owner)}>查看员工</button>}
        </div>
      </section>

      <ModelConnections onRegistry={setRegistry} />
    </div>
  )
}
