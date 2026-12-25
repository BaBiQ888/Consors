import { SystemNotice } from '../../employees/views/AgentSettings'
import { occupiedBy } from '../../../../shared/domain/office/people'
import { activePreference, openings, preferenceSource } from '../../../../shared/domain/projects/review'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, CheckCircle2, Paperclip, ShieldCheck, UsersRound } from 'lucide-react'
import Avatar from '../../office/views/Avatar'
import { uid, type Company } from '../../../../shared/domain/office/model'
import { validateSource, limit } from '../../../../shared/domain/platform/work'
import { gateway } from '../../employees/application/pi'
import { prepare } from '../../collaboration/application/team'
import { supportsEntryFeedback, type ModuleProps } from '../../platform/application/workspace'
import { GoalProjectForm } from './GoalProject'
import {
  roles,
  duties,
  routes,
  cases,
  requiresCase,
  insufficientEvidence,
  meeting,
  reserved,
  type Project,
  type Role,
  type Decision,
  type Route,
} from '../../../../shared/domain/collaboration/project'

export type Launch = (choice: Omit<Decision, 'time'> | null, model: boolean) => void
function defaults(c: Company) {
  const pool = c.staff.filter((s) => !reserved(c, s.id) && !c.tasks.some((t) => occupiedBy(t, s.id)))
  const members = {} as Record<Role, string>
  for (const key of roles) {
    const match = pool.findIndex((s) => s.role.includes(duties[key]))
    if (match >= 0) members[key] = pool.splice(match, 1)[0].id
  }
  for (const key of roles) members[key] ??= pool.shift()?.id || ''
  return members
}
type ArticleProps = {
  c: Company
  create: (commit: (c: Company) => Project) => void
  error: string
}
export function ProjectForm(props: ArticleProps & Pick<ModuleProps, 'mutate'> & {
  opened: (id: string) => void
}) {
  const [article, chooseArticle] = useState(false)
  const live = props.c.projects?.find(meeting)
  if (!supportsEntryFeedback()) return (
    <>
      <p className="description">当前仅支持首发文章模板。按目标协作请连接支持自主执行的本机服务。</p>
      <ArticleForm {...props} />
    </>
  )
  return (
    <>
      <div className="engines" role="group" aria-label="项目类型">
        <button type="button" aria-pressed={!article} onClick={() => chooseArticle(false)}>按目标协作</button>
        <button type="button" aria-pressed={article} onClick={() => chooseArticle(true)}>首发文章模板</button>
      </div>
      <GoalProjectForm {...props} active={!article} />
      {article && (live
        ? <p className="description">选题会「{live.title}」还未结束，请先完成讨论或选择按目标协作。</p>
        : <ArticleForm {...props} />)}
    </>
  )
}

function ArticleForm({ c, create, error }: ArticleProps) {
  const [ids, setIds] = useState(() => defaults(c))
  const [title, setTitle] = useState(''),
    [goal, setGoal] = useState(''),
    [due, setDue] = useState('明早 9 点')
  const [text, setText] = useState(''),
    [name, setName] = useState(''),
    [authorized, authorize] = useState(false)
  const [issue, setIssue] = useState(''),
    [loading, wait] = useState(false)
  const pref = activePreference(c, c.staff.find((y) => y.id === ids.editor)?.dept || '')
  const [skipPreference, skip] = useState(false)
  const file = useRef<HTMLInputElement>(null),
    abort = useRef(new AbortController())
  useEffect(() => () => abort.current.abort(), [])
  function change(content: string, filename: string) {
    setName(filename)
    setText(content)
    authorize(false)
    setIssue('')
  }
  async function attach(f?: File) {
    if (!f) return
    change('', '')
    wait(true)
    try {
      if (!/\.(txt|md|markdown)$/i.test(f.name) || f.size > limit * 4)
        throw Error('请选择 30,000 字以内的 TXT 或 Markdown 文件')
      const content = await f.text()
      validateSource({ text: content, name: f.name, id: uid() })
      change(content, f.name.slice(0, 150))
    } catch (err) {
      setIssue((err as Error).message)
    } finally {
      wait(false)
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (loading) return
    setIssue('')
    wait(true)
    try {
      const commit = await prepare(
        c,
        {
          ids,
          title,
          goal,
          due,
          limit: 3,
          skipPreference,
          authorized,
          source: { id: uid(), name: name || '项目资料.txt', text },
        },
        abort.current.signal,
      )
      if (!abort.current.signal.aborted) create(commit)
    } catch (err) {
      setIssue((err as Error).message)
    } finally {
      wait(false)
    }
  }
  if (c.staff.length < 4 || new Set(c.staff.map((e) => e.dept)).size < 2)
    return (
      <div className="intro">
        跨部门项目需要至少两个部门、四位员工。请先到“员工”招聘，或创建一家带四人团队的工作室。
      </div>
    )
  return (
    <form className="work-form pitch" onSubmit={submit}>
      <div className="line">
        <span className="local-badge">首发文章 · 仅送审</span>
      </div>
      <div className="pitch-grid">
        <label>
          项目标题
          <input
            name="projectTitle"
            aria-label="项目标题"
            required
            maxLength={48}
            placeholder="例  让灵感走到首稿"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          截止时间
          <input
            required
            name="due"
            maxLength={40}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
      </div>
      <label>
        交给秘书的目标
        <textarea
          name="projectGoal"
          aria-label="项目目标"
          required
          maxLength={600}
          rows={2}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="介绍产品和读者，说明希望交付什么。"
        />
      </label>
      <div className="line">
        <h3>项目组</h3>
      </div>
      <div className="crew-select">
        {roles.map((k) => {
          const employee = c.staff.find((s) => s.id === ids[k])
          return (
            <label key={k}>
              {employee && <Avatar look={employee.look} appearance={employee.appearance} size={32} />}
              <span>{duties[k]}</span>
              <select
                value={ids[k]}
                aria-label={duties[k]}
                onChange={(e) => {
                  const next = { ...ids },
                    used = roles.find((r) => ids[r] === e.target.value)
                  if (used) next[used] = ids[k]
                  next[k] = e.target.value
                  setIds(next)
                  skip(false)
                  authorize(false)
                }}
              >
                <option value="" disabled>
                  选择成员
                </option>
                {c.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.dept}
                  </option>
                ))}
              </select>
            </label>
          )
        })}
      </div>
      {pref && (
        <label className="preference-pick">
          <input
            type="checkbox"
            checked={!skipPreference}
            onChange={(e) => {
              skip(!e.target.checked)
              authorize(false)
            }}
          />
          <span>
            沿用{pref.dept}的「{openings[pref.style]}」
            <small>依据 {preferenceSource(c, pref)}，只复用写法。</small>
          </span>
        </label>
      )}
      <div className="line">
        <h3>项目资料</h3>
        <button className="link" type="button" onClick={() => file.current?.click()} disabled={loading}>
          <Paperclip />
          选择文件
        </button>
        <input
          type="file"
          hidden
          ref={file}
          aria-label="选择项目资料"
          accept=".txt,.md,.markdown"
          onChange={(e) => {
            attach(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      <div className="source-box">
        <textarea
          rows={3}
          disabled={loading}
          required
          maxLength={limit}
          aria-label="项目资料"
          value={text}
          onChange={(e) => change(e.target.value, '')}
          placeholder="粘贴资料，或选择 UTF-8 文本、Markdown 文件。"
        />
        <div className="line">
          <small>{name || '粘贴的文字'}</small>
          <small>{text.length} / 30,000</small>
        </div>
      </div>
      <label className="grant">
        <input type="checkbox" checked={authorized} onChange={(e) => authorize(e.target.checked)} />
        允许秘书读取此资料，向项目组共享摘录。摘录、群聊和交付物保存在本地。立项不会触发员工发言，使用模型需另行授权。
      </label>
      {(issue || error) && (
        <p className="error" role="alert">
          {issue || error}
        </p>
      )}
      <button className="primary wide" disabled={loading || !authorized}>
        <UsersRound />
        立项并开会
      </button>
    </form>
  )
}

export function DecisionForm({
  c,
  p,
  launch,
  error,
}: {
  c: Company
  p: Project
  launch: Launch
  error: string
}) {
  const needsCase = requiresCase(p)
  const [waivedCase, waive] = useState(false)
  const [route, choose] = useState<Route>(p.decision?.route || (needsCase ? 'story' : 'feature'))
  const [reason, setReason] = useState(''),
    [evidence, setEvidence] = useState(''),
    [model, setModel] = useState(false)
  const info = gateway(
      c.staff.find((s) => s.id === p.members.editor.id),
      'draft_markdown',
    ),
    retry = p.stage === 'failed',
    designOnly = !!p.tasks?.editor.output
  const defaultReason =
    route === 'feature' ? '让首次接触产品的读者先看懂使用步骤。' : '从读者的具体困难切入，再讲解决办法。'
  return (
    <form
      className="work-form"
      onSubmit={(e) => {
        e.preventDefault()
        launch(
          retry ? null : { route, reason: reason.trim() || defaultReason, evidence, waivedCase },
          model,
        )
      }}
    >
      {retry ? (
        <p className="intro">
          {p.error} 只重试
          {designOnly ? '封面排版，已提交的正文保留。' : '未完成的正文。不会新增项目任务。'}
        </p>
      ) : (
        <>
          <div className="description">
            {p.title} · 确认后结束会议，依次派发正文和封面。
          </div>
          {(['feature', 'story'] as const).map((k) => (
            <button
              type="button"
              key={k}
              className="choice"
              aria-pressed={route === k}
              onClick={() => {
                choose(k)
                waive(false)
                setReason('')
                setModel(false)
              }}
            >
              <div>
                <b>{routes[k]}</b>
                <small>
                  {k === 'feature'
                    ? '先解释功能，以步骤卡片做封面。'
                    : '从案例切入，以人物和对话做封面。'}
                </small>
              </div>
              <CheckCircle2 size={20} />
            </button>
          ))}
          {needsCase && route === 'feature' && (
            <label className="grant">
              <input
                type="checkbox"
                checked={waivedCase}
                onChange={(e) => {
                  waive(e.target.checked)
                  setModel(false)
                }}
              />
              确认本次取消真实案例要求，仅介绍产品功能。变更会记入纪要。
            </label>
          )}
          {route === 'story' && (
            <>
              <label>
                案例与出处
                <textarea
                  aria-label="案例与出处"
                  required
                  maxLength={800}
                  rows={3}
                  value={evidence}
                  onChange={(e) => {
                    setEvidence(e.target.value)
                    setModel(false)
                  }}
                  placeholder="请补充可引用的案例和来源，或改选功能拆解。"
                />
              </label>
              {needsCase && <small>请核对场景、结果与出处。虚构或待核实的内容不能作为真实案例。</small>}
              {cases(p).length > 0 ? (
                <details open className="candidate">
                  <summary>核对候选案例 · 点击采用</summary>
                  {cases(p).map((item, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setEvidence(item)
                        setModel(false)
                      }}
                    >
                      {item}
                    </button>
                  ))}
                </details>
              ) : (
                <small>项目摘录中没找到明确案例。不会自动编造用户经历。</small>
              )}
            </>
          )}
          <label>
            决策依据
            <textarea
              rows={2}
              maxLength={260}
              aria-label="决策依据"
              placeholder={defaultReason}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                setModel(false)
              }}
            />
          </label>
        </>
      )}
      {!designOnly && <SystemNotice system={info?.system} />}
      {!designOnly &&
        (info ? (
          <label className="grant">
            <input type="checkbox" checked={model} onChange={(e) => setModel(e.target.checked)} />
            允许编辑将目标、项目摘录、写法要求及决策发送给 {info.destination}，调用一次 {info.model}{' '}
            撰稿，可能产生费用。不勾选则本地摘编。
          </label>
        ) : (
          <p className="privacy">
            <ShieldCheck size={17} />
            正文由 Pi 在本地摘编，封面按模板排版。不会联网或发布。
          </p>
        ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary wide"
        disabled={
          !retry &&
          (route === 'story'
            ? !evidence.trim() || (needsCase && insufficientEvidence(evidence))
            : needsCase && !waivedCase)
        }
      >
        <Check />
        {retry ? '确认重试' : '确认并派工'}
      </button>
    </form>
  )
}
