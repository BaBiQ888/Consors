import { useLayoutEffect, useRef, useState } from 'react'
import { mark, refresh, useInbox } from '../../collaboration/views/InboxBell'
import { ArrowUp, Paperclip, Settings2, Square } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { remaining } from '../../platform/application/duty'
import { gateway } from '../application/pi'
import { planCompanyRequest, type CompanyResult, type Completed, type ManagementPorts, type Proposal } from '../application/companyAssistant'

type Props = {
  c: Company
  ready: boolean
  connect: () => void
  budget: () => void
  showWork: (id: string) => void
  ports: (signal: AbortSignal) => ManagementPorts
}
type Exchange = { goal: string; result: CompanyResult }

const hintKey = 'consors:assistant:example:v1'
function showExample() {
  try {
    return localStorage.getItem(hintKey) !== '1'
  } catch {
    return false
  }
}

export function CompanyAssistant({ c, ready, connect, budget, showWork, ports }: Props) {
  const [first] = useState(showExample)
  const [fileName, setFileName] = useState('')
  useLayoutEffect(() => {
    try {
      localStorage.setItem(hintKey, '1')
    } catch {
      // The example remains available on demand without preference storage.
    }
  }, [])
  const [text, edit] = useState('')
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
  const available = !!model && ready && remaining(c) > 0
  const busy = !!progress
  useLayoutEffect(() => {
    if (lifetime.current.signal.aborted) lifetime.current = new AbortController()
    return () => { active.current?.abort(); lifetime.current.abort() }
  }, [])
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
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
      const prepare = () => planCompanyRequest({ ...ports(signal),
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
        update(prev => [...prev.slice(-7), { goal: text.trim(), result }])
        if (result.warning || !plan.followUp) break
        completed.current.push(plan.followUp)
        report('已收到回执，正在核对下一步')
        plan = await prepare()
      }
      if (controller.signal.aborted) return
      clearInputs()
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
    <div className="company-assistant">
      <div className="ca-log" ref={log} role="log" aria-label="公司助手对话">
        {!rows.length && !text && <details className="ca-example" open={first}>
          <summary>试试这样说</summary>
          <button type="button" disabled={busy || !!proposal}
            onClick={() => edit('成立售后部，招一名售后质检员小岚，给她开启文档脱敏。')}>
            成立售后部，招一名售后质检员小岚，给她开启文档脱敏。
          </button>
        </details>}
        {rows.map(({ goal, result }, index) => (
          <section key={index}>
            <p className="ca-goal">{goal}</p>
            {result.records.length > 0 && <details className="ca-changes">
              <summary>执行记录 · {result.records.length}</summary>
              {result.records.map((r, i) => <p key={i}>{r}</p>)}
            </details>}
            {!!result.root && <button className="link" onClick={() => showWork(result.root!)}>
              已接单 · 查看工作进度
            </button>}
            {result.warning && <p className="warn">{result.warning}</p>}
            {!result.warning && <p>{result.message}</p>}
          </section>
        ))}
        {proposal && <section className="ca-changes">
          <b>请核对本次变更</b>
          {proposal.changes.map((s, i) => <p key={i}>{s}</p>)}
          <div className="line">
            <button className="secondary" onClick={stop}>放弃草稿</button>
            <button className="primary" onClick={() => void send(proposal)}>确认执行</button>
          </div>
        </section>}
      </div>
      {busy && <small role="status">{progress} · 正在处理</small>}
      {warning && <p role="alert" className="warn">{warning}</p>}
      {!available && !proposal && !busy && (
        !ready ? <p>请从本机服务打开可写的公司，并等待预算同步。</p>
          : !model ? <button className="link" onClick={connect}>连接支持工具调用的公司模型</button>
            : <button className="link" onClick={budget}>设置公司模型预算</button>
      )}
      <form onSubmit={e => { e.preventDefault(); void send() }}>
        <textarea id="company-request" aria-label="描述公司需求" rows={3} maxLength={1200}
          placeholder="想让团队做什么？" value={text} disabled={busy || !!proposal}
          onChange={e => edit(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }} />
        {busy ? <button type="button" className="secondary" onClick={stop}><Square size={14} />停止</button>
          : <button type="submit" className="primary" disabled={!available || !text.trim() || !!proposal}>
            <ArrowUp size={16} />发送
          </button>}
      </form>
      {model && <div className="ca-options">
        <div className="ca-file">
          <button className="link" type="button" disabled={busy || !!proposal}
            onClick={() => attachment.current?.click()}><Paperclip size={15} />添加附件</button>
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
          <summary><Settings2 size={15} />连接与授权</summary>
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
      {model && <small>发送即委托助手按需求管理本公司。{model.model} · {model.destination} 可接收需求、近期对话和相关组织信息，多次调用会计费。敏感操作另行确认。</small>}
    </div>
  )
}
