import ModelConnections from './ModelConnections'
import { useState } from 'react'
import { ArrowRight, CheckCircle2, CircleDollarSign, Server, TriangleAlert } from 'lucide-react'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { phases, remaining } from '../../platform/application/duty'
import { gateway, currentModel, type ModelInfo } from '../application/pi'
import { approvalKey, busy, economical, latest, quote, switchModel } from '../../../../shared/domain/employees/models'
import type { ModuleProps } from '../../platform/application/workspace'

const dollars = (n: number) => '$' + (n / 1e6).toFixed(6)
const tokens = (s: string) => (/^\d{1,7}$/.test(s) ? Number(s) : NaN)
const setup = (
  <section className="ws-card ws-stack">
    <h3>通过本机服务配置模型</h3>
    <p>启动本机服务后，可在「模型中心」选择协议并填写 Base URL、模型 ID 和密钥。离线版不保存密钥。</p>
    <p>
      将 .env.example 复制为 .env.local，已有配置请直接编辑。设置协议 CONSORS_MODEL_PROTOCOL、默认模型 CONSORS_MODEL、服务地址
      CONSORS_BASE_URL 和单价。如需其他供应商，在 CONSORS_MODEL_ROUTES
      中填写别名、服务地址、上游模型名及密钥变量名。
    </p>
    <p className="ws-muted">
      仅在服务端配置密钥。确认后台任务结束后，重启本机服务并刷新工作台。
    </p>
  </section>
)

export default function M33Panel({
  c,
  duty,
  navigate,
  mutate,
  openStaff,
  openBudget,
  canWrite,
}: ModuleProps) {
  const info = gateway()
  const ledger = c.duty?.ledger
  const [owner, selectOwner] = useState(
    () =>
      ledger?.jobs.find(
        (r) =>
          r.engine === 'model' &&
          ['failed', 'uncertain'].includes(r.status) &&
          c.staff.some((s) => s.id === r.owner),
      )?.owner ||
      c.staff[0]?.id ||
      '',
  )
  const [input, setInput] = useState('1000')
  const [output, setOutput] = useState('500')
  const [choice, setChoice] = useState<string | undefined>()
  const [consent, authorize] = useState<{ key: string; info: ModelInfo }>()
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
  const staff = c.staff.find((s) => s.id === owner)
  const profile = staff && profileOf(staff)
  const local = profile?.model === null
  const current = local || !profile ? undefined : profile.model || info.model
  const actual = routes.find((r) => r.alias === current)
  const next = choice === '' ? info.model : choice
  const route = routes.find((r) => r.alias === next)
  const entry = latest(c, owner)
  const failed = entry && (entry.status === 'failed' || entry.status === 'uncertain')
  const blocked = !staff
    ? '请先招聘员工。'
    : local
      ? '此员工仅限本地 Pi。请在员工 AI 设置中单独核对权限。'
      : !ledger
        ? '正在同步员工任务和额度。'
        : busy(c, owner)
          ? '员工有未结束的后台任务。请先完成或停止该任务。'
          : ''
  const key =
    staff && route && choice !== undefined && !blocked && choice !== profile?.model
      ? approvalKey(c, owner, choice, routes)
      : ''
  const incoming = tokens(input)
  const outgoing = tokens(output)
  const valid = incoming <= 1e6 && outgoing <= 1e6 && incoming + outgoing > 0
  const compare = routes.length > 1
  const best = compare ? economical(routes, incoming, outgoing, failed ? entry.name : undefined) : undefined
  const zero = ledger?.limits['']?.usd != null && route?.prices === null
  const select = (alias?: string) => {
    authorize(undefined)
    warn('')
    setChoice(alias)
  }
  function apply() {
    if (!key || consent?.key !== key || choice === undefined || !staff || !route) return
    authorize(undefined)
    if (canWrite && !canWrite()) return warn('本页存档已过期，请先核对本地版本。')
    const fresh = gateway()
    if (!fresh || !currentModel(consent.info)) return warn('模型配置已更新，请刷新页面。')
    try {
      if (
        mutate(
          (team) => switchModel(team, owner, choice, fresh.routes, key),
          staff.name + ' 已改用' + (choice || '公司默认模型') + '，未发送请求',
        )
      )
        select()
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <div className="m33 ws-stack">
      <section className="ws-card m33-head">
        <Server size={22} />
        <div>
          <h3>
            {new Set(routes.map((r) => r.destination)).size} 个服务地址 · {routes.length} 个模型
          </h3>
          <p>默认使用 {info.model}。查看配置和估算费用不会发起模型请求。</p>
        </div>
        <button className="ws-btn" onClick={openBudget}>
          {ledger ? '剩余 ' + remaining(c) + ' 次' : '同步中'} · 查看预算
        </button>
      </section>

      <ModelConnections />
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <label className="ws-field">
            分配模型给
            <select
              aria-label="选择模型使用人"
              value={owner}
              onChange={(e) => {
                selectOwner(e.target.value)
                select()
              }}
            >
              {!staff && <option value="">请选择员工</option>}
              {c.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.role}
                </option>
              ))}
            </select>
          </label>
          {staff && (
            <div className="m33-current">
              <small>{profile?.model === '' ? '跟随公司' : '当前设置'}</small>
              <b>{local ? '仅限本地 Pi' : current}</b>
              {!local && <small>{actual?.destination || '已移除，请重新选择'}</small>}
            </div>
          )}
          {staff && (
            <button className="ws-btn" onClick={() => openStaff(owner)}>
              查看员工
            </button>
          )}
        </div>
        {entry && (
          <div className={failed ? 'ws-alert' : 'ws-muted'}>
            {failed && <TriangleAlert size={15} />} 最近一次请求 · {entry.name} ·{' '}
            {phases[entry.status]}
            {' · '}
            {entry.actual != null
              ? '已核账 ' + dollars(entry.actual)
              : entry.estimate != null
                ? '预估 ' + dollars(entry.estimate)
                : '费用待核对'}
            {failed && <p>未自动重发。请先核对原账单，切换备用模型后，再回到原任务单独授权。</p>}
          </div>
        )}
        {blocked && <p className="ws-muted">{blocked}</p>}
      </section>

      <section className="ws-card ws-stack">
        <div className="ws-row">
          <CircleDollarSign size={19} />
          <h3>{compare ? '按一次请求比价' : '估算单次费用'}</h3>
          <label className="m33-size">
            输入 Token
            <input
              type="number"
              value={input}
              min={0}
              max={1000000}
              onChange={(e) => {
                setInput(e.target.value)
                select()
              }}
            />
          </label>
          <label className="m33-size">
            输出 Token
            <input
              type="number"
              value={output}
              min={0}
              max={1000000}
              onChange={(e) => {
                setOutput(e.target.value)
                select()
              }}
            />
          </label>
        </div>
        <p className="ws-muted">
          美元单价按每百万 Token 计。{compare && (failed ? '只比较已报价模型，推荐时排除刚才失败的模型。' : '只比较已报价模型。')}
          预估不代表可用性、效果或实际账单。设置金额上限后，未报价模型会暂停。
        </p>
        {!valid && <p className="ws-alert">每项请填 0 至 100 万的整数，合计应大于零。</p>}
        {compare && valid && !best && <p className="ws-muted">暂无可推荐的已报价模型。</p>}
        <div className="m33-options">
          {routes.map((r) => {
            const estimate = quote(r, incoming, outgoing)
            const picked = r.alias === next
            return (
              <button
                key={r.alias}
                className="m33-option"
                aria-label={'选择模型 ' + r.alias}
                aria-pressed={picked}
                disabled={!!blocked}
                onClick={() => select(r.alias)}
              >
                <span className="m33-id">
                  <b>{r.alias}</b>
                  {r.alias === current && <small>当前</small>}
                  {r === best && <small>{failed ? '经济备选' : '预估最低'}</small>}
                </span>
                <small>
                  {r.destination} · {r.model}
                </small>
                <small>
                  {r.prices ? '输入 $' + r.prices[0] + ' / 输出 $' + r.prices[1] : '未报价'}
                </small>
                <span className="m33-cost">
                  {estimate === null ? '无法估价' : dollars(estimate)}
                  {picked && <CheckCircle2 size={17} />}
                </span>
              </button>
            )
          })}
        </div>
        {profile && !blocked && (
          <div className="ws-row">
            {profile.model !== '' && (
              <button className="ws-btn" aria-pressed={choice === ''} onClick={() => select('')}>
                恢复跟随公司
              </button>
            )}
            {best && best.alias !== current && (
              <button className="ws-btn" onClick={() => select(best.alias)}>
                选择{failed ? '经济备选' : '预估最低价'} · {best.alias}
              </button>
            )}
          </div>
        )}
        {route && key && staff && (
          <div className="m33-confirm ws-stack">
            <b>
              {staff.name} · {current} <ArrowRight size={14} />{' '}
              {choice === '' ? '跟随公司 · ' : '固定使用 '}
              {route.alias}
            </b>
            <p>
              {route.destination} · {route.model}。保留原有权限和提示词。只影响之后新授权的任务。
            </p>
            {zero && <p className="ws-alert">此模型未报价，公司已设金额上限，请先补齐单价。</p>}
            <label>
              <input
                type="checkbox"
                checked={consent?.key === key && currentModel(consent.info)}
                onChange={(e) => authorize(e.target.checked ? { key, info } : undefined)}
              />
              已核对服务地址和费用，仅修改员工设置，不重发任务
            </label>
            <div className="ws-row">
              <button
                className="ws-primary"
                disabled={consent?.key !== key || !currentModel(consent.info)}
                onClick={apply}
              >
                确认切换
              </button>
              <button className="ws-btn" onClick={() => select()}>
                取消
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="ws-alert" role="alert">
            {error}
          </p>
        )}
        {navigate && (
          <div className="ws-row">
            <button className="ws-btn" onClick={() => navigate(30)}>
              查看员工模型与预算 <ArrowRight size={15} />
            </button>
            <small className="ws-muted">查看模型配置、权限和近期调用记录。</small>
          </div>
        )}
      </section>
      <details className="ws-card">
        <summary>管理员环境变量配置</summary>
        {setup}
      </details>
    </div>
  )
}
