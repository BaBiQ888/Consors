import { modelCheck } from '../../../infrastructure/transport/models'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Download, FlaskConical, ShieldCheck } from 'lucide-react'
import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { identity, phases, remaining } from '../../platform/application/duty'
import { gateway, currentModel, type ModelInfo } from '../../employees/application/pi'
import { cases, checkModel, cost, report, steps, type Case, type Check } from '../../../../shared/domain/quality/modelCheck'
import type { ModuleProps } from '../../platform/application/workspace'

function Setup({ hosted }: { hosted: boolean }) {
  return (
    <section className="ws-card ws-stack">
      <h3>{hosted ? '本机服务已启动，待配置模型' : '请从本机服务打开模型验收'}</h3>
      <p className="ws-muted">
        单文件版和独立同步站可以预览样例。要发送模型请求，请在运行 Consors 服务的电脑上配置接口。
      </p>
      <ol>
        <li>
          准备一个兼容 Chat Completions 的接口。在项目根目录复制 .env.example 为
          .env.local，已有配置请直接编辑。
        </li>
        <li>
          填写 CONSORS_BASE_URL 和 CONSORS_MODEL。只有需要密钥的接口才填写
          CONSORS_API_KEY，密钥只放在本机配置中。可同时填写输入、输出单价。
        </li>
        <li>
          在运行包目录执行 make start，或运行 node backend/dist/start.js。服务已启动时请在当前任务结束后重启。用浏览器打开终端显示的地址，在「秘书简报」设置额度。
        </li>
      </ol>
      <small className="ws-muted">
        接口地址填写至版本路径，例如 http://127.0.0.1:11434/v1，服务会追加
        /chat/completions。当前没有发送资料。
      </small>
    </section>
  )
}

function download(records: Check[]) {
  const url = URL.createObjectURL(new Blob([report(records)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'Consors-模型验收.json'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function M30Panel({
  c,
  duty,
  openBudget,
  openStaff,
  canWrite,
  navigate,
}: ModuleProps) {
  const [step, pick] = useState<Case>('draft')
  const [owner, select] = useState(
    () => c.staff.find((s) => gateway(s, 'draft_markdown'))?.id || c.staff[0]?.id || '',
  )
  const [approval, confirm] = useState<{ signature: string; endpoint: ModelInfo }>()
  const [records, show] = useState<Check[]>([])
  const [phase, progress] = useState('')
  const [error, warn] = useState('')
  const control = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      control.current?.abort()
      control.current = null
    },
    [c.id],
  )
  const person = c.staff.find((p) => p.id === owner)
  const config = gateway()
  const endpoint = person && gateway(person)
  const test = cases[step]
  const ledger = c.duty?.ledger
  const budget = ledger?.limits['']
  const left = remaining(c)
  const hosted = !!duty && !!config
  const busy = !!phase
  const costCap = budget?.usd == null ? '未设金额上限' : '上限 $' + (budget.usd / 1e6).toFixed(6)
  function block() {
    if (!hosted) return '请先配置本机模型。'
    if (!person) return '请先选择一名在职员工。'
    if (!endpoint) return '这名员工仅允许本地处理，或选定模型已不可用。请检查 AI 设置。'
    try {
      validateAccess(profileOf(person), step === 'draft' ? 'private' : 'audit', 'model')
    } catch (e) {
      return (e as Error).message
    }
    if (!budget) return '正在等待公司额度同步。请在秘书简报确认服务状态。'
    if (!left) return '公司调用额度不足。请先在秘书简报调整本期上限。'
    return ''
  }
  const blocked = block()
  const signature = JSON.stringify([
    c.id,
    owner,
    step,
    endpoint?.model,
    endpoint?.destination,
    budget?.calls,
    budget?.usd,
  ])
  const authorized =
    signature === approval?.signature && currentModel(approval.endpoint) && !blocked
  const history = records.map((item) => {
    const receipt = ledger?.jobs.find((r) => r.id === item.id)
    return receipt?.actual === undefined ? item : { ...item, actual: receipt.actual }
  })
  function reset() {
    confirm(undefined)
    warn('')
  }
  async function run() {
    if (control.current || !authorized || !approval || !person || !endpoint || !duty) return
    if (canWrite && !canWrite()) {
      confirm(undefined)
      warn('存档已更新，请重新加载当前公司后再授权。')
      return
    }
    const abort = new AbortController()
    control.current = abort
    reset()
    progress('等待本机服务接单')
    try {
      const client = identity()
      const check = await checkModel(
        {
          step,
          company: c.id,
          owner,
          model: endpoint.model,
          profile: profileOf(person),
          authorized,
        },
        modelCheck(approval.endpoint, client, c.id),
        abort.signal,
        (status) => {
          if (control.current === abort) progress(phases[status])
        },
      )
      if (control.current === abort) {
        show((items) => [check, ...items])
        if (check.passed && step !== 'verify') pick(step === 'draft' ? 'missing' : 'verify')
      }
    } catch (e) {
      if (control.current === abort)
        warn((e as Error).message || '连接中断，请先在秘书简报核对本次调用。')
    } finally {
      if (control.current === abort) {
        control.current = null
        progress('')
        duty.check(true)
      }
    }
  }

  return (
    <div className="ws-stack m30">
      <section className="ws-card ws-stack m30-head">
        <div className="ws-row">
          <FlaskConical size={20} />
          <h3>用一份虚构通知验收模型</h3>
        </div>
        <p>
          先核对文本生成，再检查模型能否识别缺失的票价，最后补充原文验证行号。每项单独授权，未授权时不请求模型。
        </p>
        {hosted && (
          <div className="ws-row">
            <label className="ws-field">
              执行员工
              <select
                aria-label="验收员工"
                disabled={busy}
                value={owner}
                onChange={(e) => {
                  reset()
                  select(e.target.value)
                }}
              >
                {!person && <option value="">请选择员工</option>}
                {c.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {gateway(s)?.model ?? '模型不可用'}
                  </option>
                ))}
              </select>
            </label>
            <div className="m30-target">
              <small>模型服务</small>
              <b>{endpoint?.model || '暂无可用模型'}</b>
              <small>{endpoint?.destination || '请选择有模型权限的员工'}</small>
            </div>
            <div className="m30-target">
              <small>公司剩余额度</small>
              <b>{budget ? left + ' 次' : '同步中'}</b>
              <small>{costCap}</small>
            </div>
          </div>
        )}
      </section>
      {!hosted && <Setup hosted={!!duty} />}
      <div className="m30-steps" role="group" aria-label="选择模型验收项">
        {steps.map((key, i) => {
          const last = history.find((v) => v.step === key && v.model === endpoint?.model)
          return (
            <button
              key={key}
              className="ws-btn"
              disabled={busy}
              aria-pressed={step === key}
              onClick={() => {
                reset()
                pick(key)
              }}
              aria-label={cases[key].label}
            >
              <span>
                {i + 1}. {cases[key].label}
              </span>
              <small>
                {last
                  ? last.passed
                    ? '最近通过'
                    : '需复核'
                  : key === 'draft'
                    ? '文本生成'
                    : '工具调用'}
              </small>
            </button>
          )
        })}
      </div>
      <section className="ws-card ws-stack">
        <h3>{test.label}</h3>
        <p>{test.prompt}</p>
        <div className="m30-source">
          <b>开放日通知样例.txt</b>
          {test.text.split('\n').map((s, i) => (
            <div key={i}>
              <small>{i + 1}</small>
              <span>{s}</span>
            </div>
          ))}
        </div>
        <p className="ws-muted">验收标准 · {test.expectation}</p>
        {hosted && (
          <>
            <div className="m30-data">
              <ShieldCheck size={18} />
              <p>
                按所选员工的模型权限执行。只发上面的样例和指令、固定的验收员角色及系统规则
                {step === 'draft' ? '' : '，另发核查工具定义和行号'}
                。不附带员工姓名、自定义提示词或公司资料。已发出的请求可能计费。
              </p>
            </div>
            {blocked && <p className="ws-alert">{blocked}</p>}
            {!busy && !blocked && (
              <label>
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) =>
                    confirm(e.target.checked && endpoint ? { signature, endpoint } : undefined)
                  }
                />
                仅授权本项发送一次模型请求
              </label>
            )}
            <div className="ws-row">
              {busy ? (
                <>
                  <span role="status">{phase}</span>
                  <button className="ws-btn" onClick={() => control.current?.abort()}>
                    停止验收
                  </button>
                </>
              ) : (
                <>
                  <button className="ws-primary" disabled={!authorized} onClick={run}>
                    运行本项 <ArrowRight size={15} />
                  </button>
                  <button className="ws-btn" onClick={openBudget}>
                    查看预算与账单
                  </button>
                  {person && blocked && (
                    <button className="ws-btn" onClick={() => openStaff(person.id)}>
                      员工设置
                    </button>
                  )}
                </>
              )}
            </div>
            {navigate && !busy && (error || (history.length > 0 && !history[0].passed)) && (
              <button className="ws-btn" onClick={() => navigate(33)}>
                模型中心 · 检查备用模型
              </button>
            )}
            {error && (
              <p role="alert" className="ws-alert">
                {error}
              </p>
            )}
          </>
        )}
      </section>
      {history.length > 0 && (
        <section className="ws-card ws-stack" aria-label="模型验收记录" aria-live="polite">
          <div className="ws-row">
            <h3>本页验收记录</h3>
            <button className="ws-btn" onClick={() => download(history)}>
              <Download size={15} />
              下载验收记录
            </button>
          </div>
          <p className="ws-muted">
            下载内容只含验收项、模型名、执行编号、结果状态、时间、用量与费用。切换模块前请下载记录，实际费用可在秘书简报核账。自动核验只覆盖本项标准。
          </p>
          {history.map((item, i) => (
            <article key={item.id} className="m30-record">
              <div className="ws-row">
                <b>{cases[item.step].label}</b>
                <span className={item.passed ? 'm30-pass' : 'm30-warn'}>
                  {item.passed && <CheckCircle2 size={15} />}
                  {item.passed
                    ? '已通过'
                    : phases[item.status] === '已交付'
                      ? '需复核'
                      : phases[item.status]}
                </span>
                <small>
                  {item.model} · {cost(item)}
                </small>
              </div>
              <p>{item.detail}</p>
              <small className="ws-muted">
                输入 {item.input ?? '未知'} / 输出 {item.output ?? '未知'} Token · 执行编号{' '}
                {item.id}
              </small>
              {item.preview && (
                <details open={i === 0}>
                  <summary>结果预览</summary>
                  <pre>{item.preview}</pre>
                </details>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
