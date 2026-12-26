import { useLayoutEffect, useRef, useState } from 'react'
import { mark, refresh, useInbox } from '../../collaboration/views/InboxBell'
import { ArrowUp, Paperclip, Settings2, Square } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { remaining } from '../../platform/application/duty'
import { gateway } from '../application/pi'
import { planCompanyRequest, type CompanyResult, type Completed, type ManagementPorts, type Proposal } from '../application/companyAssistant'
import { activeStaff } from '../../../../shared/domain/office/journal'
import { autonomyOf, forget, rememberConsent, rememberFree } from '../../../../shared/application/autonomy'

type Props = {
  c: Company
  ready: boolean
  connect: () => void
  budget: () => void
  manual?: (owner: string, goal: string) => void
  hire?: () => void
  showWork: (id: string) => void
  ports: (signal: AbortSignal) => ManagementPorts
}
type Exchange = { goal: string; result: CompanyResult; details: string[] }
// One click raises the company allowance by this many model calls.
const raises = [100, 300]

export function CompanyAssistant({ c, ready, connect, budget, manual, hire, showWork, ports }: Props) {
  const [fileName, setFileName] = useState('')
  const [text, edit] = useState('')
  const [owner, assign] = useState('')
  const staff = activeStaff(c)
  const person = staff.find(s => s.id === owner)
  const [rows, update] = useState<Exchange[]>([])
  const [progress, report] = useState('')
  const [warning, warn] = useState('')
  const [proposal, review] = useState<Proposal>()
  const active = useRef<AbortController | undefined>(undefined)
  const completed = useRef<Completed[]>([])
  const log = useRef<HTMLDivElement>(null)
  const lifetime = useRef(new AbortController())
  const inbox = useInbox(c)
  const latest = useRef(inbox)
  latest.current = inbox
  const modelKey = useRef<HTMLInputElement>(null)
  const attachment = useRef<HTMLInputElement>(null)
  const account = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const invite = useRef<HTMLInputElement>(null)
  function clearInputs() {
    completed.current = []
    setFileName('')
    for (const input of [attachment, account, password, invite, modelKey, secret]) if (input.current) input.current.value = ''
  }
  const secret = useRef<HTMLInputElement>(null)
  const model = gateway()
  const left = remaining(c)
  const available = !!model && ready && left > 0
  const busy = !!progress
  const [raising, setRaising] = useState(false)
  const remembered = autonomyOf(c)
  // Owner-only company settings. The model never writes them.
  function remember(edit: (company: Company) => void) {
    try {
      if (ports(lifetime.current.signal).write(edit)) return true
    } catch { /* Reported below. */ }
    warn('没有保存这项设置，请稍后再试。')
    return false
  }
  // An owner's click. Returns whether the service confirmed the new allowance.
  async function raise(calls: number) {
    const ledger = c.duty?.ledger
    const cap = ledger?.limits['']
    if (!ledger || !cap) {
      budget()
      return false
    }
    setRaising(true)
    warn('')
    try {
      const request = ports(lifetime.current.signal).request
      if (!request) {
        budget()
        return false
      }
      const next = Math.min(100000, Math.max(cap.calls, ledger.totals.used + ledger.totals.held) + calls)
      if (await request({ action: 'limit', target: '', calls: next, usd: cap.usd })) return true
      warn('后台没有确认额度变更，请在详细设置里核对。')
    } catch {
      warn('后台没有确认额度变更，请在详细设置里核对。')
    } finally {
      setRaising(false)
    }
    return false
  }
  // Raising covers a company call shortage. A project limit is set in the details.
  async function raiseFor(plan: Proposal, calls: number) {
    if (!await raise(calls)) return
    const next = { ...plan, reasons: plan.reasons.filter(r => r.kind !== 'calls') }
    if (!next.reasons.length) void send(next)
    else review(next)
  }
  function markFree(alias: string) {
    if (!proposal || !remember(company => rememberFree(company, alias))) return
    const next = { ...proposal, reasons: proposal.reasons.filter(r => !(r.kind === 'price' && r.route === alias)) }
    // Nothing left to decide: run it as an automatic step.
    if (!next.reasons.length) void send(next)
    else review(next)
  }
  function confirm(plan: Proposal) {
    const destinations = plan.reasons.flatMap(r => r.kind === 'consent' ? [r.destination] : [])
    if (destinations.length && !remember(company => destinations.forEach(d => rememberConsent(company, d)))) return
    void send(plan)
  }
  const handoff = !available && !proposal && staff.length > 0 && manual
  useLayoutEffect(() => {
    if (lifetime.current.signal.aborted) lifetime.current = new AbortController()
    return () => { active.current?.abort(); lifetime.current.abort() }
  }, [])
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = proposal ? 0 : log.current.scrollHeight
  }, [rows, proposal, progress])
  function stop() {
    clearInputs()
    active.current?.abort()
    active.current = undefined
    review(undefined)
    report('')
    warn('已停止。已发出的模型请求可能计费，请按回执核对已提交操作。')
  }
  async function send(approved?: Proposal) {
    if (!text.trim() || (!approved && (!available || active.current))) return
    const controller = approved ? active.current : new AbortController()
    if (!controller) return
    if (!approved) completed.current = []
    active.current = controller
    review(undefined)
    warn('')
    report(approved ? '正在提交' : '正在理解需求')
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(240000)])
      const goal = person ? person.name + '负责 · ' + text.trim() : text.trim()
      const prepare = () => planCompanyRequest({ ...ports(signal), assignmentOwner: owner || undefined,
        session: lifetime.current, lifetime: lifetime.current.signal,
        inbox: () => ({ ...latest.current, mark, refresh, toggle: latest.current.toggleWithReceipt }),
        modelKey: () => modelKey.current?.value.trim() ?? '',
        attachment: attachment.current?.files?.[0],
        cloudAuth: () => ({ username: account.current?.value.trim() ?? '', password: password.current?.value ?? '',
          invite: invite.current?.value.trim() || undefined }),
        credential: () => secret.current?.value ?? '' }, text.trim(),
        rows.slice(-2).flatMap(({ goal, result }) => [goal, result.warning
          ? '上次操作未确认，请先核对记录。'
          : (result.operation ? '已收到操作回执 ' + result.operation + '。提交前说明为 ' : '') + result.message]),
        signal, report, completed.current)
      let plan = approved ?? await prepare()
      while (!controller.signal.aborted) {
        if (plan !== approved && plan.review) {
          review(plan)
          return
        }
        const result = await plan.submit()
        if (controller.signal.aborted) return
        const details = [...new Set([...result.records, ...plan.changes])]
        update(prev => [...prev.slice(-7), { goal, result, details }])
        if (result.warning || !plan.followUp) break
        completed.current.push(plan.followUp)
        report('已收到回执，正在核对下一步')
        plan = await prepare()
      }
      if (controller.signal.aborted) return
      clearInputs()
      assign('')
      edit('')
    } catch (err) {
      if (controller.signal.aborted) return
      warn(err instanceof Error && err.name !== 'TimeoutError' ? err.message : '请求超时，请核对回执。')
    } finally {
      if (active.current === controller) {
        report('')
        if (controller.signal.aborted) active.current = undefined
      }
    }
  }
  useLayoutEffect(() => {
    if (!busy && !proposal) active.current = undefined
  }, [busy, proposal, warning, rows])
  return (
    <div className="company-assistant" data-review={proposal ? true : undefined}>
      <div className="ca-manager">
        {staff.length > 0 ? (
          <label>
            <select aria-label="指定负责人" value={owner} disabled={busy || !!proposal}
              onChange={e => assign(e.target.value)}>
              <option value="">{available ? '由总经理安排' : '选择员工'}</option>
              {owner && !person && <option value={owner} disabled>已离岗，请重选</option>}
              {staff.map(s => <option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}
            </select>
          </label>
        ) : hire && <button className="link" disabled={busy || !!proposal} onClick={hire}>招聘第一位员工</button>}
      </div>
      <div className="ca-log" ref={log} role="log" aria-label="公司助手对话">
        {rows.map(({ goal, result, details }, index) => (
          <section key={index}>
            <p className="ca-goal">{goal}</p>
            {details.length > 0 && <details className="ca-record">
              <summary>办理明细 · {details.length}</summary>
              {details.map((r, i) => <p key={i}>{r}</p>)}
            </details>}
            {!!result.root && <button className="link" onClick={() => showWork(result.root!)}>
              已接单 · 查看工作进度
            </button>}
            {result.warning && <p className="warn">{result.warning}</p>}
            {!result.warning && <p>{result.message}</p>}
          </section>
        ))}
        {proposal && <section className="ca-changes" aria-label="需要你确认">
          <b>需要你确认</b>
          <ul className="ca-reasons">
            {proposal.reasons.map((r, i) => <li key={i} data-kind={r.kind}>
              <span>{r.text}</span>
              {r.kind === 'price' && <button className="link" type="button" onClick={() => markFree(r.route)}>
                标为免费或本地
              </button>}
              {r.kind === 'calls' && r.raisable && raises.map(n => <button key={n} className="link" type="button" disabled={raising}
                onClick={() => void raiseFor(proposal, n)}>增加 {n} 次</button>)}
            </li>)}
          </ul>
          {proposal.reasons.some(r => r.kind === 'consent') &&
            <small>确认后记住该服务商，以后不再问。可在「模型与授权」里撤回。</small>}
          <details>
            <summary>办理明细 · {proposal.changes.length}</summary>
            {proposal.changes.map((s, i) => <p key={i}>{s}</p>)}
          </details>
          <div className="line">
            <button className="secondary" onClick={stop}>放弃草稿</button>
            <button className="primary" onClick={() => confirm(proposal)}>确认执行</button>
          </div>
        </section>}
      </div>
      {busy && <small role="status">{progress} · 正在处理</small>}
      {warning && <p role="alert" className="warn">{warning}</p>}
      {!available && !proposal && !busy && (
        !ready ? !handoff && <small>请连接本机服务并同步预算。</small>
          : !model ? <button className="link" onClick={connect}>连接公司模型</button>
            : <section className="ca-budget" aria-label="调用额度">
              <b>{c.duty?.ledger?.totals.used ? '调用额度已用完' : '先给公司设一个调用额度'}</b>
              <small>额度内的工作会自动办理，用完再问你。</small>
              <div className="line">
                {raises.map(n => <button key={n} className="secondary" disabled={raising} onClick={() => void raise(n)}>
                  增加 {n} 次
                </button>)}
                <button className="link" disabled={raising} onClick={budget}>详细设置</button>
              </div>
            </section>
      )}
      <form onSubmit={e => { e.preventDefault(); void send() }}>
        <textarea id="company-request" aria-label="描述公司需求" rows={2} maxLength={1200}
          placeholder={person ? '想让' + person.name + '交付什么？' : handoff ? '写下工作要求…'
            : staff.length ? '想让团队做什么？' : '想组建怎样的团队？'}
          value={text} disabled={busy || !!proposal}
          onChange={e => edit(e.target.value)}
          onKeyDown={e => {
            if (available && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }} />
        {busy ? <button type="button" className="secondary" onClick={stop}><Square size={14} />停止</button>
          : handoff ? <button type="button" className="primary" disabled={!person || !!fileName}
              onClick={() => person && handoff(person.id, text.trim())}>填写交付单</button>
          : <button type="submit" className="primary" disabled={!available || !text.trim() || !!proposal || (!!owner && !person)}>
            <ArrowUp size={16} />发送
          </button>}
      </form>
      {handoff && fileName && <small>请先移除附件，在交付单中重新选择。</small>}
      {model && <div className="ca-options">
        <div className="ca-file">
          <button className="link" type="button" aria-label="添加附件" title="添加附件" disabled={busy || !!proposal}
            onClick={() => attachment.current?.click()}><Paperclip size={16} /></button>
          <input hidden aria-label="本次附件" ref={attachment} type="file" disabled={busy || !!proposal}
            onChange={event => setFileName(event.target.files?.[0]?.name ?? '')} />
          {fileName && <button className="link" disabled={busy || !!proposal} type="button"
            onClick={() => {
              if (attachment.current) attachment.current.value = ''
              setFileName('')
            }}>移除 {fileName}</button>}
        </div>
        {fileName && <small>助手只收到文件类型和大小。处理内容前需授权。</small>}
        <details>
          <summary title={model.destination}><Settings2 size={14} />模型与授权 · 按量计费</summary>
          <small>{model.model} · {model.destination} 可接收需求、近期对话和相关组织信息。发送即委托总经理处理，可能多次调用模型。额度内自动办理；超出额度、费用未知、对外发送、删除或改动权限时先问你。剩余 {left} 次调用。</small>
          {(remembered.providers.length > 0 || remembered.free.length > 0) && <ul className="ca-remembered" aria-label="已记住的授权">
            {remembered.providers.map(d => <li key={'p:' + d}>
              <span>工作资料可发给 {d}</span>
              <button className="link" type="button" disabled={busy || !!proposal}
                onClick={() => remember(company => forget(company, { destination: d }))}>撤回</button>
            </li>)}
            {remembered.free.map(a => <li key={'f:' + a}>
              <span>{a} 按免费或本地处理</span>
              <button className="link" type="button" disabled={busy || !!proposal}
                onClick={() => remember(company => forget(company, { alias: a }))}>撤回</button>
            </li>)}
          </ul>}
          <label>新模型密钥<input ref={modelKey} type="password" autoComplete="off" disabled={busy || !!proposal} /></label>
          <small>仅在本人确认模型服务地址后保存。不会作为对话发给模型。</small>
          <label>云端账号<input ref={account} autoComplete="off" disabled={busy || !!proposal} /></label>
          <label>云端密码<input ref={password} type="password" autoComplete="off" disabled={busy || !!proposal} /></label>
          <label>注册邀请码<input ref={invite} type="password" autoComplete="off" disabled={busy || !!proposal} /></label>
          <small>仅在授权登录或注册时使用。不要在需求中填写这些信息。</small>
          <details>
            <summary>连接本机知识库</summary>
            <label>管理员凭据<input ref={secret} type="password" autoComplete="off" disabled={busy || !!proposal} /></label>
            <small>仅供本次对话连接本机知识服务，不发送给模型。请勿在需求中填写凭据。</small>
          </details>
        </details>
      </div>}
    </div>
  )
}
