import { useEntryMode } from './EntryMode'
import { SupervisorMessage } from './SupervisorPanel'
import { actions, profileOf, toolNames, validateAccess } from '../../../../shared/domain/employees/agent'
import { SystemNotice } from './AgentSettings'
import { SessionNotice } from './SessionNotice'
import { WorkTransfer } from './WorkTransfer'
import { EntryArchive } from './EntryArchive'
import { supportsEntries } from '../hooks/entryClient'
import { employeeVersion } from '../application/entryActor'
import { Waypoints } from 'lucide-react'
import {
  occupiedBy,
  methods,
  styleInstruction,
  personality,
  personalities,
  type Delegation,
  type AssignmentPlan,
} from '../../../../shared/domain/office/people'
import { PlanReceipt } from './Mission'
import { auditPrompt, pack, unpack, type Document } from '../../../../shared/domain/knowledge/audit'
import { AuditFiles, Citations } from '../../knowledge/views/AuditFiles'
import { hosted, runStatus } from '../../platform/application/duty'
import { BudgetNote } from '../../platform/views/Briefing'
import { reserved } from '../../../../shared/domain/collaboration/project'
import { useRef, useState, type FormEvent } from 'react'
import {
  FileText,
  MessageCircle,
  Paperclip,
  CheckCircle2,
  ArrowRight,
  BookOpen,
  FileSearch,
  Cloud,
  ShieldCheck,
  Download,
  Square,
  Send,
  Check,
  FileDown,
  RefreshCcw,
} from 'lucide-react'
import Avatar from '../../office/views/Avatar'
import { uid, type Company, type Task, type Staff } from '../../../../shared/domain/office/model'
import { gateway } from '../application/pi'
import {
  samplePrompt,
  sampleText,
  validateSource,
  limit,
  fileName,
  type Material,
  type Engine,
} from '../../../../shared/domain/platform/work'

const proposalPrompt = '请拆分任务，建议团队分工，整理要点、行动、风险和标题。'
import type {Assignment} from '../application/assignment'
export type {Assignment} from '../application/assignment'
type ComposeProps = {
  company: Company
  mutate: (apply: (draft: Company) => void, message?: string) => boolean
  owner: string
  retry?: Task
  pending?: Material
  send: (a: Assignment) => void
  error: string
}
export function Compose({ company, mutate, owner, retry, pending, send, error }: ComposeProps) {
  const [person, setPerson] = useState(retry?.owner || owner)
  const e = company.staff.find((s) => s.id === person)!
  const profile = profileOf(e)
  const info = gateway(e)
  const [auto, setAuto] = useState(!!retry?.work?.auto)
  const [engine, setEngine] = useState<Engine>(
    retry?.work?.engine === 'model' && info ? 'model' : 'extract',
  )
  const [prompt, setPrompt] = useState(retry?.work?.prompt || '')
  const [audit, setAudit] = useState(!!retry?.work?.audit)
  const [files, setFiles] = useState<Document[]>(() => (audit && pending ? unpack(pending) : []))
  const [source, setSource] = useState((!audit && pending?.text) || '')
  const [name, setName] = useState((!audit && pending?.name) || '')
  const [authorized, authorize] = useState(false)
  const [share, shareStyle] = useState(false)
  const [issue, setIssue] = useState('')
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const mode = useEntryMode('本地演练或单次模型', () => {
    authorize(false)
    shareStyle(false)
    setEngine('extract')
  }, { initialLegacy: !!retry })
  const allowed = toolNames(profile, engine)
  let denied = ''
  try {
    validateAccess(profile, auto ? 'agent' : audit ? 'audit' : 'private', engine)
  } catch (err) {
    denied = (err as Error).message
  }
  const busy = !!reserved(company, person) || company.tasks.some((t) => occupiedBy(t, person))
  function changeMaterial(name: string, text: string) {
    setName(name)
    setSource(text)
    setIssue('')
    authorize(false)
  }
  async function attach(file?: File) {
    if (!file) return
    setLoading(true)
    authorize(false)
    try {
      if (!/\.(txt|md|markdown)$/i.test(file.name) || file.size > limit * 4)
        throw Error('请选择不超过 30,000 字的 UTF-8 文本或 Markdown 文件')
      const raw = await file.text()
      const next = { id: uid(), text: raw, name: file.name.slice(0, 150) }
      validateSource(next)
      changeMaterial(next.name, next.text)
    } catch (err) {
      changeMaterial('', '')
      setIssue((err as Error).message)
    } finally {
      setLoading(false)
    }
  }
  function submit(ev: FormEvent) {
    ev.preventDefault()
    if (mode.autonomous) return
    try {
      if (busy) throw Error('这名员工已有任务，请选择其他员工或等待任务完成')
      if (!prompt.trim()) throw Error('请写下工作要求')
      const entry = { text: source, name: name || '粘贴的资料.txt' }
      const sourceDoc = audit
        ? pack(source.trim() ? [...files, entry] : files, uid())
        : { id: uid(), ...entry }
      validateSource(sourceDoc)
      setIssue('')
      send({
        owner: person,
        auto,
        audit,
        shareStyle: share && !audit && engine === 'model',
        source: sourceDoc,
        engine,
        prompt: prompt.trim(),
        authorized,
      })
    } catch (err) {
      setIssue((err as Error).message)
    }
  }
  const legacy = (
    <form onSubmit={submit} className={audit || auto ? 'work-form is-audit' : 'work-form'}>
      <div className="recipient">
        <Avatar look={e.look} size={46} />
        <div>
          <small>
            {e.dept} · {e.role}
          </small>
          <select
            aria-label="私聊员工"
            disabled={!!retry}
            value={person}
            onChange={(ev) => {
              setPerson(ev.target.value)
              if (audit || auto) setEngine('extract')
              shareStyle(false)
              authorize(false)
            }}
          >
            {company.staff.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <span className="local-badge">Pi · 单人任务</span>
      </div>
      {mode.choice}
      <div className="engines">
        <button
          type="button"
          aria-pressed={!auto && !audit && engine === 'extract'}
          onClick={() => {
            setAuto(false)
            setAudit(false)
            shareStyle(false)
            setEngine('extract')
            authorize(false)
          }}
        >
          <BookOpen />
          {mode.autonomous ? '私聊' : '本地摘录'}
        </button>
        <button
          type="button"
          aria-pressed={audit}
          onClick={() => {
            setAuto(false)
            setAudit(true)
            shareStyle(false)
            setEngine('extract')
            authorize(false)
            setIssue('')
          }}
        >
          <FileSearch />
          资料核查
        </button>
        {!mode.autonomous && (
          <button
            type="button"
            aria-pressed={!auto && !audit && engine === 'model'}
            onClick={() => {
              setAuto(false)
              setAudit(false)
              setEngine('model')
              authorize(false)
            }}
          >
            <Cloud />
            模型写作
          </button>
        )}
        <button
          type="button"
          aria-pressed={auto}
          onClick={() => {
            setAuto(true)
            setAudit(false)
            shareStyle(false)
            setEngine('extract')
            authorize(false)
            setIssue('')
          }}
        >
          <Waypoints />
          自主处理
        </button>
      </div>
      {!mode.autonomous && denied && !auto ? (
        <p className="intro">{denied}</p>
      ) : !mode.autonomous && engine === 'model' && !info ? (
        profile.model ? (
          <p className="intro">员工指定的模型当前不可用，请检查 AI 设置。</p>
        ) : (
          <div className="intro">
            <b>模型服务尚未连接</b>
            <p>
              {hosted() ? '' : '运行 make start，从终端显示的本机网址进入。'}
              打开「经营工作台 → 模型中心」，选择接口协议，填写 Base URL、模型 ID 和所需的 API Key。
            </p>
            <p>
              {hosted()
                ? '可使用本地摘录和资料核查。保存配置后按提示刷新工作台。'
                : '双击版支持本地摘录和资料核查，不会上传内容。'}
            </p>
          </div>
        )
      ) : (
        <>
          <div className="chat-hint">
            <MessageCircle size={17} />
            <span>
              {mode.autonomous ? (
                '员工可依据资料选择工具、请求协作或等待补充证据。'
              ) : auto ? (
                <>
                  {engine === 'model' ? '模型' : '本地规则'}从已授权工具中选一项。
                  <br />
                  {allowed.map((k) => actions[k]).join(' · ')}
                </>
              ) : audit ? (
                engine === 'model' ? (
                  '模型只能选择原文行号或请求补资料。Pi 会核对行号并逐行摘引。'
                ) : (
                  '我会按关键词找原文并标明出处。没有匹配时会请你补充资料。'
                )
              ) : engine === 'extract' ? (
                '本地摘录保留行号。' +
                personalities[personality(e)].habit +
                (e.memory ? ' 已记住「' + methods[e.memory.method] + '」。' : '')
              ) : (
                '我会使用 ' + info!.model + ' 按你的要求写一份 Markdown 稿件。'
              )}
            </span>
          </div>
          <label>
            发给{e.name}的要求
            <textarea
              aria-label="工作要求"
              rows={audit || auto ? 1 : 2}
              value={prompt}
              maxLength={1200}
              onChange={(ev) => {
                setPrompt(ev.target.value)
                authorize(false)
              }}
              placeholder={
                audit
                  ? '例如，谁负责初稿和封面？'
                  : engine === 'extract'
                    ? '例如，整理本周会议的行动项'
                    : '例如，写一篇面向产品经理的首发文章'
              }
            />
          </label>
          <div className="line">
            <h3>参考资料</h3>
            <button
              type="button"
              className="link"
              disabled={loading}
              onClick={() => {
                changeMaterial('选题会记录.md', sampleText)
                if (audit) setFiles([])
                setPrompt(
                  audit || (auto && allowed.includes('cite_lines'))
                    ? auditPrompt
                    : auto && !allowed.includes('build_brief') && allowed.includes('plan_team')
                      ? proposalPrompt
                      : samplePrompt,
                )
              }}
            >
              载入示例
            </button>
            <button
              type="button"
              className="link"
              disabled={loading}
              onClick={() => input.current?.click()}
            >
              <Paperclip />
              选择文件
            </button>
            <input
              type="file"
              hidden
              ref={input}
              aria-label="参考文件"
              accept=".txt,.md,.markdown"
              onChange={(ev) => {
                attach(ev.currentTarget.files?.[0])
                ev.currentTarget.value = ''
              }}
            />
          </div>
          <div className="source-box">
            <textarea
              rows={4}
              value={source}
              disabled={loading}
              aria-label="参考资料"
              placeholder="粘贴内容，或选择一个 .txt / .md 文件"
              onChange={(ev) => changeMaterial('', ev.target.value)}
            />
            <div className="line">
              <small>{name || '粘贴的资料'}</small>
              <small>{source.length.toLocaleString()} / 30,000</small>
            </div>
          </div>
          {audit && (
            <AuditFiles
              company={company}
              files={files}
              hasText={!!source.trim()}
              change={(docs) => {
                setFiles(docs)
                authorize(false)
                setIssue('')
              }}
              add={() => {
                setFiles([...files, { name: name || '粘贴的资料.txt', text: source }])
                changeMaterial('', '')
              }}
            />
          )}
          {auto && (
            <div className="agent-presets">
              <span>试试</span>
              {allowed.includes('cite_lines') && (
                <button
                  type="button"
                  onClick={() => {
                    setPrompt(auditPrompt)
                    authorize(false)
                  }}
                >
                  查证分工
                </button>
              )}
              {allowed.includes('build_brief') && (
                <button
                  type="button"
                  onClick={() => {
                    setPrompt(samplePrompt)
                    authorize(false)
                  }}
                >
                  整理简报
                </button>
              )}
              {allowed.includes('plan_team') && (
                <button
                  type="button"
                  onClick={() => {
                    setPrompt(proposalPrompt)
                    authorize(false)
                  }}
                >
                  建议分工
                </button>
              )}
            </div>
          )}
          {!mode.autonomous && auto && info && (
            <label>
              决策方式
              <select
                aria-label="决策方式"
                value={engine}
                onChange={(e) => {
                  setEngine(e.target.value as Engine)
                  authorize(false)
                  shareStyle(false)
                }}
              >
                <option value="extract">本地规则 · 不调用模型</option>
                <option value="model">{info.model} · 允许一次工具选择</option>
              </select>
            </label>
          )}
          {!mode.autonomous && audit && info && (
            <label>
              核查方式
              <select
                aria-label="核查方式"
                value={engine}
                onChange={(e) => {
                  setEngine(e.target.value as Engine)
                  authorize(false)
                }}
              >
                <option value="extract">本地关键词检索</option>
                <option value="model">模型选择证据 · 需要支持工具调用</option>
              </select>
            </label>
          )}
          {!mode.autonomous && (
            <>
              <SessionNotice
                c={company}
                owner={person}
                kind={auto ? 'agent' : audit ? 'audit' : 'private'}
              />
              {engine === 'model' && <SystemNotice system={info?.system} />}
              {!audit && engine === 'model' && (
                <label className="style-share">
                  <input
                    type="checkbox"
                    aria-label="附上工作风格与经验"
                    checked={share}
                    onChange={(ev) => {
                      shareStyle(ev.target.checked)
                      authorize(false)
                    }}
                  />
                  <span>
                    本次附上工作风格与经验<small>{styleInstruction(e)}</small>
                  </span>
                </label>
              )}
              {hosted() && <BudgetNote c={company} target={retry?.id} />}
              <label className="grant">
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(ev) => authorize(ev.target.checked)}
                />
                <span>
                  {engine === 'model'
                    ? (audit
                        ? '授权本次将职位、问题、所选文件名及全文发到 '
                        : share
                          ? '授权本次将职位、要求、资料及上述风格说明发到 '
                          : '授权本次将职位、要求和资料发到 ') +
                      info!.destination +
                      ' 使用 ' +
                      info!.model +
                      '，可能产生费用。'
                    : audit
                      ? '仅授权' + e.name + '在本次任务中核查所选资料。'
                      : '仅授权' + e.name + '在本次任务中读取这份资料。'}
                </span>
              </label>
              <small className="privacy">
                <ShieldCheck size={15} />
                {auto
                  ? '一次只选一个工具。分工建议需你另外确认，原文不会自动转交团队。'
                  : audit
                    ? '回执保存摘引和出处，任务结束后清理输入快照。未授权时不执行。'
                    : hosted()
                      ? '本机后台暂存本次授权资料，任务结束后清理原文。未勾选时只建待授权任务。'
                      : '保存要求与交付稿，原文仅临时使用。未勾选时只建待授权任务。'}
              </small>
            </>
          )}
          {(issue || error || (!mode.autonomous && (busy || denied))) && (
            <p className="error" role="alert">
              {mode.autonomous ? issue || error : busy ? '这名员工还有未完成的任务。' : denied || issue || error}
            </p>
          )}
          {!mode.autonomous && (
            <button type="submit" className="primary wide" disabled={loading || busy || !!denied}>
              <Send />
              {authorized ? '发送并执行' : '保存为待授权'}
            </button>
          )}
        </>
      )}
    </form>
  )
  if (!supportsEntries()) return legacy
  const kind = auto ? 'agent' : audit ? 'audit' : 'private'
  const versionKey = employeeVersion(company, person, kind)
  const unavailable = !versionKey ? '该员工当前不在岗。' : undefined
  let material = source
  let blocked = loading ? '请等待参考文件读取完成。' : unavailable
  try {
    validateAccess(profile, kind, 'model')
    if (audit && files.length) {
      const pasted = { name: name || '粘贴的资料.txt', text: source }
      material = pack(source.trim() ? [...files, pasted] : files, 'audit').text
    }
  } catch (cause) {
    blocked = (cause as Error).message
  }
  return (
    <>
      {legacy}
      <EntryArchive
        readOnly={mode.followOnly}
        c={company}
        mutate={mutate}
        owner={person}
        origin={{ kind, id: person }}
        goal={prompt.trim()}
        material={material}
        blocked={blocked}
        versionKey={versionKey}
        applyBlocked={unavailable}
        verifyCurrent={(live) => !!versionKey && employeeVersion(live, person, kind) === versionKey}
      />
    </>
  )
}
export function download(t: Task, body = t.work?.body) {
  if (!body) return
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }))
  a.href = url
  a.download = fileName(t.title)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}
export function Reader({ task, save }: { task: Task; save: (body: string) => void }) {
  const [body, setBody] = useState(task.work!.body!)
  const editable = task.state === 'review'
  return (
    <div className="reader">
      <div className="line">
        <FileText size={18} />
        <strong>{fileName(task.title)}</strong>
        <small>{body.length} 字符</small>
      </div>
      <textarea
        value={body}
        aria-label="Markdown 正文"
        readOnly={!editable}
        maxLength={80000}
        onChange={(ev) => setBody(ev.target.value)}
        spellCheck={false}
      />
      <div className="pair">
        <button className="secondary" disabled={!body.trim()} onClick={() => download(task, body)}>
          <Download />
          下载 Markdown
        </button>
        {editable && (
          <button className="primary" disabled={!body.trim()} onClick={() => save(body)}>
            <Check />
            保存修改
          </button>
        )}
      </div>
    </div>
  )
}
export function Receipt({
  company,
  task,
  employee,
  openFile,
  listen,
}: {
  company: Company
  task: Task
  employee: Staff
  openFile: () => void
  listen: () => void
}) {
  const w = task.work!
  const duty = task.state === 'doing' ? runStatus(company, w.attempt) : undefined
  const time = w.finished ? Math.max(0, (w.finished - task.started) / 1000) : null
  // Meeting resolutions, schedules and team runs also have receipts. Only
  // private work has these markers, including local receipts predating style.
  const privateReceipt =
    !w.plan &&
    !w.delegation &&
    !w.collaboration &&
    (w.auto || w.audit || w.style || w.engine === 'model' || w.name === '本地摘录')
  return (
    <>
      <div className="chat-title">
        <Avatar look={employee.look} size={38} />
        <div>
          <strong>{employee.name}</strong>
          <small>
            {employee.role} · {w.name}
          </small>
        </div>
      </div>
      <div className="chat-out">{w.prompt}</div>
      <p className="source-meta">
        <Paperclip size={14} />
        {w.sourceName} · {w.sourceSize.toLocaleString()} 字符
      </p>
      {w.delegation && !['doing', 'stopped'].includes(task.state) ? (
        <SupervisorMessage task={task} listen={listen} />
      ) : (
        <div className="chat-in">
          <strong>{duty?.label || w.step}</strong>
          <p>
            {duty?.text ||
              w.message ||
              (w.body ? '稿件已整理好，请检查正文与引用。' : '正在处理本次任务，请保持页面打开。')}
          </p>
        </div>
      )}
      {w.delegation && task.state === 'doing' && (
        <p className="description">
          主管可调度 {w.delegation.pool.map((x) => x.member.name).join('、')}。收到回执后显示实际分工。
        </p>
      )}
      {w.auto && (
        <div className="agent-choice">
          <b>
            <Waypoints size={16} />
            自主处理 · {w.engine === 'model' ? '模型选择' : '本地规则'}
          </b>
          {w.auto.decision && <strong>{actions[w.auto.decision.tool]}</strong>}
          <small>本次可用工具</small>
          <p>{w.auto.tools.map((k) => actions[k]).join('、')}</p>
        </div>
      )}
      {w.plan && <PlanReceipt t={task} />}
      {w.style && (
        <p className="applied-style">
          {personalities[w.style.persona].name}
          {w.style.method ? ' · ' + methods[w.style.method] : ''}
        </p>
      )}
      {Array.isArray(w.citations) && <Citations quotes={w.citations} />}
      {privateReceipt &&
        (task.state === 'review' ||
          task.state === 'done' ||
          (task.state === 'blocked' && w.step === '待补资料')) && (
          <WorkTransfer
            c={company}
            owner={task.owner}
            origin={{ kind: w.auto ? 'agent' : w.audit ? 'audit' : 'private', id: task.id }}
            goal={w.prompt}
            label="当前交付稿"
            material={w.body}
          />
        )}
      {w.body && (
        <button className="file-card" onClick={openFile}>
          <div>
            <FileText />
            <strong>查看 Markdown</strong>
            <ArrowRight />
          </div>
          <span>{w.body.slice(0, 220)}</span>
          <small>
            {w.body.length.toLocaleString()} 字符 · {task.state === 'review' ? '可编辑' : '已归档'}
          </small>
        </button>
      )}
      <div className="sub divider">
        <h3>执行记录</h3>
        <small>第 {task.round} 次</small>
      </div>
      <div className="work-trace">
        {w.trace.map((s, i) => (
          <div key={i}>
            <CheckCircle2 size={14} />
            {s}
          </div>
        ))}
      </div>
      <div className="usage">
        <div>
          用时{' '}
          <strong>
            {time === null
              ? task.state === 'blocked'
                ? '尚未执行'
                : duty?.label || '执行中'
              : time < 0.01
                ? '小于 0.01 秒'
                : time.toFixed(2) + ' 秒'}
          </strong>
        </div>
        {w.engine === 'extract' ? (
          <div>
            模型调用 <strong>0 次 · 免费</strong>
          </div>
        ) : (
          <>
            <div>
              输入 / 输出 Token{' '}
              <strong>
                {w.usage?.input ?? '未知'} / {w.usage?.output ?? '未知'}
              </strong>
            </div>
            <div>
              费用 <strong>以模型服务账单为准</strong>
            </div>
          </>
        )}
      </div>
    </>
  )
}
export function WorkActions({
  task,
  cancel,
  retry,
  accept,
}: {
  task: Task
  cancel: () => void
  retry: () => void
  accept: () => void
}) {
  if (task.state === 'doing')
    return (
      <button className="secondary wide" onClick={cancel}>
        <Square />
        停止执行
      </button>
    )
  if (task.work?.body)
    return (
      <div className="pair">
        <button className="secondary" onClick={() => download(task)}>
          <FileDown />
          下载 .md
        </button>
        {task.state === 'review' && (
          <button className="primary" onClick={accept}>
            <Check />
            验收通过
          </button>
        )}
      </div>
    )
  return (
    <div className="pair">
      {task.state !== 'stopped' && (
        <button className="secondary" onClick={cancel}>
          取消任务
        </button>
      )}
      <button className="primary" onClick={retry}>
        <RefreshCcw />
        {task.work?.step === '待补资料'
          ? '补充资料'
          : task.state === 'blocked'
            ? '补充授权'
            : '重新提交'}
      </button>
    </div>
  )
}
