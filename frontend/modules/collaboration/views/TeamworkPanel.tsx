import { useEntryMode } from '../../employees/views/EntryMode'
import { researchRoute } from '../../../contracts/navigation'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  Download,
  FileText,
  GitBranch,
  Plus,
  Square,
  Upload,
} from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { attachRoutine, verifyRoutine, routineTitle } from '../../../../shared/domain/projects/procedures'
import { firstOrder } from '../../../../shared/domain/office/industries'
import {
  collaborate,
  exampleGoal,
  maxCalls,
  maxWorkers,
  saveRun,
  type Run,
  type Order,
} from '../../../../shared/domain/collaboration/teamwork'
import { teamTicket, type TeamStatus } from '../../../../shared/domain/platform/backgroundTeams'
import { authorizedLocalTools } from '../../../../shared/domain/tools/skills'
import { candidates, relations, supervisors } from '../../../../shared/domain/employees/supervision'
import { uid } from '../../../../shared/domain/office/journal'
import { sampleText, validateSource } from '../../../../shared/domain/platform/work'
import { gateway } from '../../employees/application/pi'
import { remaining } from '../../platform/application/duty'
import { download } from '../../employees/views/Delivery'
import { EntryArchive } from '../../employees/views/EntryArchive'
import { transition, type Company } from '../../../../shared/domain/office/model'
import Avatar from '../../office/views/Avatar'

const labels = { review: '待验收', stopped: '已停止', failed: '未完成', blocked: '待补充' }
const formatTime = (n: number) =>
  new Date(n).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })

function preferred(c: Company, leadId?: string) {
  const s = supervisors(c).find((p) => p.id === leadId)
  return s
    ? candidates(c, s)
        .filter((p) => p.relation !== 'partner')
        .slice(0, maxWorkers)
        .map((p) => p.member.id)
    : []
}

function Timeline({ steps }: { steps: Run['steps'] }) {
  return (
    <ol className="m13-steps">
      {steps.map((s, i) => (
        <li key={i}>
          <span>{i + 1}</span>
          <div>
            <strong>
              {s.name} · {s.action}
            </strong>
            <p>{s.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function BackgroundTeam({
  job,
  c,
  duty,
  openBudget,
  select,
}: Pick<ModuleProps, 'c' | 'duty' | 'openBudget'> & {
  job: TeamStatus
  select: (id: string) => void
}) {
  const [pending, wait] = useState(false)
  const [verified, confirm] = useState(false)
  const interrupted = job.status === 'interrupted'
  async function command(operation: 'resume' | 'stop') {
    if (pending || !duty) return
    wait(true)
    try {
      await duty.request(c.id, {
        action: 'team',
        operation,
        id: job.id,
        confirmation: verified ? job.confirmation : undefined,
      })
      confirm(false)
    } finally {
      wait(false)
    }
  }
  return (
    <section className="ws-card ws-stack m29-progress" aria-label="后台协作">
      <div className="ws-row">
        <span className="m13-tag">本机已接单</span>
        <small>{formatTime(job.created)}</small>
        <button className="ws-btn m13-right" onClick={() => select('')}>
          返回新协作
        </button>
      </div>
      <h3>{job.goal}</h3>
      <p>
        {job.members.map((id) => c.staff.find((s) => s.id === id)?.name).join('、')} · {job.source}
      </p>
      <div className="m29-summary">
        <strong aria-live="polite">{job.phase}</strong>
        <span>
          {job.engine === 'model'
            ? '已发出 ' + job.calls + ' 次请求，已保存 ' + job.cached + ' 份响应'
            : '本地 Pi · 无模型请求'}
        </span>
      </div>
      <p className="ws-muted">
        可切换模块或关闭网页。请保持电脑唤醒、本机服务运行，回到同一浏览器查看交付。
      </p>
      {job.message && (
        <p role="alert" className="m13-alert">
          {job.message}
        </p>
      )}
      {interrupted && (
        <label className="m13-check">
          <input type="checkbox" checked={verified} onChange={(e) => confirm(e.target.checked)} />
          已核对已发出的请求，允许重试未完成的步骤，可能再次计费。
        </label>
      )}
      <div className="ws-row">
        {job.status !== 'running' && (
          <>
            <button className="ws-btn" onClick={openBudget}>
              核对预算
            </button>
            <button
              className="ws-primary"
              disabled={pending || !duty || (interrupted && !verified)}
              onClick={() => command('resume')}
            >
              从断点继续
            </button>
          </>
        )}
        <button className="ws-btn" disabled={pending || !duty} onClick={() => command('stop')}>
          <Square size={14} />
          停止协作
        </button>
      </div>
      <Timeline steps={job.steps} />
    </section>
  )
}

export default function M13({
  c,
  mutate,
  notify,
  model,
  duty,
  seed,
  share,
  openTask,
  openBudget,
}: ModuleProps) {
  const managers = supervisors(c)
  const [routine, setRoutine] = useState(seed?.routine)
  const [lead, setLead] = useState(seed?.lead || managers[0]?.id || '')
  const manager = managers.find((p) => p.id === lead)
  const pool = manager ? candidates(c, manager) : []
  const [selected, select] = useState<string[]>(() => preferred(c, lead))
  const [useModel, chooseModel] = useState(false)
  const [skills, allowSkills] = useState(false)
  const [goal, setGoal] = useState(seed?.goal ?? '')
  const [source, setSource] = useState(
    seed ? { name: seed.name, text: seed.text } : { name: '粘贴资料.md', text: '' },
  )
  const first = firstOrder(c)
  const [authorized, authorize] = useState(false)
  const [error, setError] = useState('')
  const mode = useEntryMode('本地演练或分步协作', () => {
    authorize(false)
    allowSkills(false)
    chooseModel(false)
  }, { enabled: !routine })
  const teams = c.duty?.ledger?.teams ?? []
  const [current, view] = useState((!seed && teams[0]?.id) || '')
  const active = teams.find((j) => j.id === current)
  const [phase, show] = useState('')
  const [steps, showSteps] = useState<Run['steps']>([])
  const session = useRef<AbortController | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const runs = c.m13?.runs ?? []
  const result = runs.find((r) => r.id === current)
  const task = result && c.tasks.find((t) => t.id === result.id)
  const checklist = task && c.m27?.links.find((link) => link.task === task.id)
  const team = c.staff.filter((s) => selected.includes(s.id) || lead === s.id)
  const missing = useModel && team.find((s) => !gateway(s, 'draft_markdown'))
  const tools = team
    .filter((s) => s.id !== lead)
    .flatMap((s) => authorizedLocalTools(c, s.id).map((t) => s.name + ' · ' + t.name))
  const available = !!model && !!gateway()
  const statusOf = (r: Run) =>
    c.tasks.find((t) => t.id === r.id)?.state === 'done' ? '已验收' : labels[r.status]
  const possible =
    !!manager &&
    !!goal.trim() &&
    !!source.text.trim() &&
    selected.length > 0 &&
    selected.every((id) => pool.some((p) => p.member.id === id)) &&
    (!useModel || (available && !missing))
  const update = () => {
    authorize(false)
    setError('')
  }
  const jump = (id: string) => {
    view(id)
    top.current?.scrollIntoView?.({ block: 'start' })
  }
  useEffect(
    () => () => {
      session.current?.abort()
      session.current = null
    },
    [c.id],
  )

  async function start() {
    if (mode.autonomous || !possible || !authorized || session.current) return
    const control = new AbortController()
    session.current = control
    setError('')
    showSteps([])
    show(duty ? '正在确认本机接单' : '核对本次授权')
    authorize(false)
    jump('')
    try {
      if (routine) verifyRoutine(c, routine, lead)
      const order: Order = {
        lead,
        pool: selected,
        goal: goal.trim(),
        engine: useModel ? 'model' : 'extract',
        source: { ...source, id: uid() },
        allowSkills: skills,
        authorized: true,
      }
      if (duty) {
        const ticket = teamTicket(c, order, routine)
        const accepted = await duty.request(c.id, { action: 'team', operation: 'create', ticket })
        if (session.current !== control) return
        if (!accepted) {
          setError('未能确认接单。请先同步并核对最近的协作，再决定是否重新授权。')
          duty.check(true)
          return
        }
        jump(ticket.id)
        setRoutine(undefined)
        setSource({ name: '粘贴资料.md', text: '' })
        notify('本机已接单，保持服务运行即可关闭页面。')
        return
      }
      const output = await collaborate(c, order, control.signal, model, (events, action) => {
        if (session.current === control) {
          showSteps(events)
          show(action)
        }
      })
      if (session.current !== control) return
      const saved = mutate((company) => {
        saveRun(company, output)
        if (output.task && routine) attachRoutine(company, routine, output.task.id)
      })
      if (saved) {
        jump(output.run.id)
        if (output.task) {
          setRoutine(undefined)
          notify('协作成果已进入文件中心')
          setSource({ name: '粘贴资料.md', text: '' })
        }
      } else setError('本轮记录未保存，请检查公司和存储空间。')
    } catch (e) {
      if (session.current === control) setError((e as Error).message)
    } finally {
      if (session.current === control) {
        session.current = null
        show('')
      }
    }
  }

  function example() {
    setRoutine(undefined)
    update()
    chooseModel(false)
    allowSkills(false)
    setGoal(first?.goal ?? exampleGoal)
    setSource(
      first ? { name: first.name, text: first.text } : { name: '选题会记录.md', text: sampleText },
    )
    select(first ? preferred(c, lead) : pool.slice(0, 3).map((v) => v.member.id))
  }

  const limit = useModel || mode.autonomous ? 12000 : 30000
  return (
    <div className="m13 ws-stack" ref={top}>
      {!phase &&
        teams
          .filter((job) => job !== active)
          .map((job) => (
            <button
              key={job.id}
              className="ws-card m13-record"
              onClick={() => {
                update()
                jump(job.id)
              }}
            >
              <span className="m13-tag">后台协作</span>
              <span>{job.goal}</span>
              <small>{job.phase}</small>
              <ArrowRight size={15} />
            </button>
          ))}
      {phase ? (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <GitBranch size={19} />
            <h3 aria-live="polite">{phase}</h3>
            {!duty && (
              <button className="ws-btn" onClick={() => session.current?.abort()}>
                <Square size={14} />
                停止协作
              </button>
            )}
          </div>
          <p>{goal}</p>
          <p className="ws-muted">
            {duty
              ? '请等候本机确认。此时离开可能无法看到接单结果。'
              : '请保持此页打开。离开将停止后续步骤，已发出的请求仍可能计费。'}
          </p>
          <Timeline steps={steps} />
        </section>
      ) : active ? (
        <BackgroundTeam
          key={active.id + (active.confirmation ?? '')}
          c={c}
          job={active}
          duty={duty}
          openBudget={openBudget}
          select={jump}
        />
      ) : result ? (
        <>
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <span className="m13-tag">{statusOf(result)}</span>
              <span className="ws-muted">
                {result.engine === 'model' ? result.calls + ' 次请求尝试' : '本地 Pi'} ·{' '}
                {formatTime(result.created)}
              </span>
              <button
                className="ws-btn m13-right"
                onClick={() => {
                  setGoal('')
                  setRoutine(undefined)
                  update()
                  jump('')
                }}
              >
                <Plus size={16} />
                新协作
              </button>
            </div>
            <h3>{result.goal}</h3>
            <small>
              {result.source} · {result.size.toLocaleString()} 字符
            </small>
            {task?.work?.body ? (
              <>
                <div className="ws-row">
                  {task.state === 'review' && (
                    <button
                      className="ws-primary"
                      onClick={() =>
                        mutate((company) => {
                          const target = company.tasks.find((t) => t.id === result.id)
                          if (!target?.work || target.state !== 'review')
                            throw Error('任务状态已变化')
                          transition(company, target, 'accept', Date.now())
                        }, '成果已归档')
                      }
                    >
                      <Check size={16} />
                      验收通过
                    </button>
                  )}
                  {checklist && (
                    <button className="ws-btn" onClick={() => share(27, '任务编号', task.id)}>
                      查看流程清单
                    </button>
                  )}
                  <button className="ws-btn" onClick={() => share(26, '任务编号', task.id)}>
                    工作复盘
                  </button>
                  <button className="ws-btn" onClick={() => openTask(task.id)}>
                    查看工作单
                    <ArrowRight size={15} />
                  </button>
                  <button className="ws-btn" onClick={() => download(task)}>
                    <Download size={15} />
                    下载 Markdown
                  </button>
                </div>
                {checklist && (
                  <p className="ws-muted">
                    沿用「{routineTitle(c, checklist)}」v{checklist.version} · 清单已核对{' '}
                    {checklist.checked.length} 项
                  </p>
                )}
                <pre className="m13-file">{task.work.body}</pre>
                <div className="ws-row">
                  <button
                    className="ws-btn"
                    onClick={() => share(18, task.title + '.md', task.work!.body!)}
                  >
                    <FileText size={15} />
                    送到专业办公
                  </button>
                  <button
                    className="ws-btn"
                    onClick={() => share(researchRoute, task.title, task.work!.body!)}
                  >
                    生成调研报告与 PPT
                  </button>
                  <button
                    className="ws-btn"
                    onClick={() => share(15, task.title + '.md', task.work!.body!)}
                  >
                    <BookOpen size={15} />
                    送到知识库
                  </button>
                </div>
              </>
            ) : (
              <>
                <p role="alert" className="m13-alert">
                  {result.message}
                </p>
                <div className="ws-row">
                  <button
                    className="ws-btn"
                    onClick={() => {
                      setGoal(result.goal)
                      update()
                      jump('')
                    }}
                  >
                    调整后重新授权
                  </button>
                  {result.engine === 'model' && (
                    <button className="ws-btn" onClick={openBudget}>
                      核对预算
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
          {result.steps.length > 0 && (
            <section className="ws-card">
              <h3>分工与交接记录</h3>
              <Timeline steps={result.steps} />
            </section>
          )}
        </>
      ) : (
        <>
          {routine ? (
            <div className="ws-practice">
              <div>
                <b>
                  {routineTitle(c, routine)} · v{routine.version}
                </b>
                <p>交付后按这个版本逐项核对。未带入上一单原文和授权。</p>
              </div>
              <button
                className="ws-btn"
                onClick={() => {
                  setRoutine(undefined)
                  update()
                }}
              >
                取消流程关联
              </button>
            </div>
          ) : first && source.name === first.name && source.text === first.text ? (
            <p className="ws-demo-label">
              行业首单示例 · 资料可修改。勾选本次授权并开始协作，交付验收后可复盘。
            </p>
          ) : null}
          {mode.choice}
          <div className="m13-compose">
            <section className="ws-card ws-stack">
              <div className="ws-row">
                <h3>这次要交付什么？</h3>
                <button className="ws-btn m13-right" disabled={!!routine} onClick={example}>
                  {first ? '载入行业示例' : '载入本地示例'}
                </button>
              </div>
              <textarea
                aria-label="协作目标"
                rows={3}
                maxLength={300}
                value={goal}
                placeholder={useModel ? '描述成果、范围和验收要求' : exampleGoal}
                onChange={(e) => {
                  update()
                  setGoal(e.target.value)
                }}
              />
              <div className="ws-row">
                <b>本次资料</b>
                <button className="ws-btn m13-right" onClick={() => file.current?.click()}>
                  <Upload size={14} />
                  选择文本
                </button>
                <input
                  type="file"
                  hidden
                  ref={file}
                  aria-label="协作资料"
                  accept=".md,.txt,.markdown,text/plain,text/markdown"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (!f) return
                    update()
                    try {
                      if (f.size > 120000 || f.name.length > 150)
                        throw Error('请选择较短的 TXT 或 Markdown 文件')
                      const data = { name: f.name, text: await f.text() }
                      validateSource({ ...data, id: 'source' })
                      update()
                      setSource(data)
                    } catch (err) {
                      setError((err as Error).message)
                    }
                  }}
                />
              </div>
              <textarea
                aria-label="协作原文"
                rows={7}
                placeholder="粘贴资料，或从知识库转入摘录"
                value={source.text}
                onChange={(e) => {
                  update()
                  setSource({ name: '粘贴资料.md', text: e.target.value })
                }}
              />
              <small>
                {source.name} · {source.text.length.toLocaleString()} / {limit.toLocaleString()}{' '}
                字符{useModel && ' · 最多 240 行'}
              </small>
            </section>
            <section className="ws-card ws-stack">
              <h3>选择主管与协作范围</h3>
              <select
                aria-label="协作主管"
                disabled={!!routine}
                value={lead}
                onChange={(e) => {
                  update()
                  setLead(e.target.value)
                  select(preferred(c, e.target.value))
                }}
              >
                {!manager && <option value="">请选择主管</option>}
                {managers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.role}
                  </option>
                ))}
              </select>
              {!manager ? (
                <p className="ws-muted">需要一名已开启「建议分工」的空闲主管或有直属下属的员工。</p>
              ) : !pool.length ? (
                <p className="ws-muted">
                  {mode.autonomous ? '主管可独立执行本单。' : '请至少安排一名空闲且开启「私聊摘录」的员工。'}
                </p>
              ) : (
                <>
                  <small>候选人 · 最多 {maxWorkers} 人。{mode.autonomous
                    ? '仅设置候选范围，参与本单仍需逐人授权。' : '主管只会选派勾选的成员。'}</small>
                  <div className="m13-team">
                    {pool.map((p) => {
                      const s = c.staff.find((s) => s.id === p.member.id)!
                      const on = selected.includes(s.id)
                      return (
                        <label className="m13-person" key={s.id}>
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={!on && selected.length >= maxWorkers}
                            onChange={() => {
                              update()
                              select(on ? selected.filter((v) => v !== s.id) : [...selected, s.id])
                            }}
                          />
                          <Avatar look={s.look} size={31} />
                          <span>
                            <b>{s.name}</b> · {s.role}
                            <small>
                              {s.dept} · {relations[p.relation]}
                            </small>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </>
              )}
            </section>
          </div>
          {mode.autonomous && error && <p role="alert" className="m13-alert">{error}</p>}
          <EntryArchive
            readOnly={mode.followOnly}
            c={c}
            mutate={mutate}
            origin={{ kind: 'team', id: 'collaboration' }}
            versionKey={JSON.stringify(['team', c.id, 'collaboration'])}
            owner={lead}
            members={[lead, ...selected.filter((id) => pool.some((p) => p.member.id === id))]}
            goal={goal}
            material={source.text}
            blocked={
              routine
                ? '本单关联了指定流程版本。请沿用下方协作流程，或先取消关联再单独授权。'
                : !manager || selected.some((id) => !pool.some((p) => p.member.id === id))
                  ? '请重新核对主管和候选成员的范围。'
                  : undefined
            }
          />
          {!mode.autonomous && (
            <section className="ws-card ws-stack">
              <div className="ws-row">
                <label className="m13-check">
                  <input
                    type="radio"
                    name="m13-mode"
                    checked={!useModel}
                    onChange={() => {
                      update()
                      chooseModel(false)
                    }}
                  />
                  本地 Pi
                </label>
                <label className="m13-check">
                  <input
                    type="radio"
                    name="m13-mode"
                    checked={useModel}
                    disabled={!available}
                    onChange={() => {
                      update()
                      chooseModel(true)
                    }}
                  />
                  多员工模型协作
                </label>
                {useModel && (
                  <button className="ws-btn m13-right" onClick={openBudget}>
                    剩余 {remaining(c)} 次 · 查看预算
                  </button>
                )}
              </div>
              {useModel ? (
                <>
                  <p className="ws-muted">
                    主管规划 1 至 4
                    项工作，不同员工可并行处理独立项。退回时只重做受影响的工作。本轮最多 {maxCalls}{' '}
                    次请求，额度不足{duty ? '会暂停等待确认。' : '会停止。'}
                  </p>
                  <small>
                    {team
                      .map((s) => {
                        const route = gateway(s, 'draft_markdown')
                        return (
                          s.name +
                          ' · ' +
                          (route ? route.model + ' · ' + route.destination : '模型不可用')
                        )
                      })
                      .join('，')}
                  </small>
                  {!!tools.length && (
                    <label className="m13-check">
                      <input
                        type="checkbox"
                        checked={skills}
                        onChange={(e) => {
                          update()
                          allowSkills(e.target.checked)
                        }}
                      />
                      允许员工调用已授权的本地技能（{tools.join('，')}）
                    </label>
                  )}
                  {missing && (
                    <p className="m13-alert">
                      {missing.name} 的模型或「模型写稿与返工」权限不可用，请调整 AI 设置。
                    </p>
                  )}
                </>
              ) : (
                <p className="ws-muted">
                  依据岗位和经历分工，按原文摘编要点、行动、风险和标题，不调用模型。
                  {!available && '启用独立推理与修订需通过已配置模型的本机服务打开。'}
                </p>
              )}
              {duty && (
                <p className="ws-muted">
                  本机服务将在后台使用本次授权快照，资料和员工配置暂存至本轮结束。改动权限前，请先停止执行。
                </p>
              )}
              <label className="m13-check">
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) => authorize(e.target.checked)}
                />
                {useModel
                  ? '授权本次将目标、资料、岗位、员工提示词及各轮交付发往 ' +
                    [...new Set(team.map((s) => gateway(s)?.destination).filter(Boolean))].join(
                      '、',
                    ) +
                    '。主管读取全文，员工可收到指定行、上游成果与复核意见，可能产生费用。'
                  : '仅授权本次主管读取原文，并向选中的员工分发相关摘录。'}
              </label>
              {error && (
                <p role="alert" className="m13-alert">
                  {error}
                </p>
              )}
              <div className="ws-row">
                <button className="ws-primary" disabled={!possible || !authorized} onClick={start}>
                  <GitBranch size={16} />
                  开始协作
                </button>
                <small>
                  {duty
                    ? '确认接单后可关闭页面。交付后由 CEO 验收。'
                    : '运行中请保持此页打开。交付后由 CEO 验收。'}
                </small>
              </div>
            </section>
          )}
        </>
      )}
      {!phase && !!runs.length && (
        <section className="ws-card">
          <h3>最近的协作</h3>
          {runs.map((r) => (
            <button
              className="m13-record"
              key={r.id}
              onClick={() => {
                update()
                jump(r.id)
              }}
            >
              <span className="m13-tag">{statusOf(r)}</span>
              <span>{r.goal}</span>
              <small>{formatTime(r.created)}</small>
              <ArrowRight size={15} />
            </button>
          ))}
        </section>
      )}
    </div>
  )
}
