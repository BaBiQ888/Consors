import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Download, MessagesSquare, Network, Send } from 'lucide-react'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { gateway } from '../../employees/application/pi'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace } from '../../quality/application/trace'
import {
  advance51,
  advice51,
  alternates51,
  begin51,
  close51,
  current51,
  delivery51,
  labels51,
  leads51,
  maxMembers51,
  messageNames,
  pool51,
  sample51,
  suggest51,
  supplement51,
  topics51,
  type Input51,
  type Team51,
  type Decision51,
} from '../application/negotiation'
import type { ModuleProps } from '../../platform/application/workspace'

const stages = {
  offered: '待答复',
  accepted: '已接单',
  checking: '同事复核中',
  blocked: '待补原文',
  done: '已交稿',
}
const empty: Input51 = { name: '本次材料.txt', text: '', goal: '' }
function explain(error: unknown) {
  return error instanceof Error ? error.message : '未能完成本次通信。'
}

export default function M51Panel(props: ModuleProps) {
  return <Desk key={props.c.id} {...props} />
}

function Desk(props: ModuleProps) {
  const { c, seed, share, model } = props
  const [order, setOrder] = useState<Input51>(() =>
    seed
      ? {
          name: seed.name,
          text: seed.text,
          reference: seed.reference,
          goal: seed.goal ?? '整理工作要点。',
        }
      : empty,
  )
  const [team, show] = useState<Team51>()
  const [consent, authorize] = useState('')
  const [optIn, allowModel] = useState('')
  const [pending, request] = useState(false)
  const [advised, mark] = useState(false)
  const [message, warn] = useState('')
  const [extra, append] = useState('')
  const [topic, focus] = useState('')
  const [recipient, choose] = useState<Record<string, string>>({})
  const panel = useRef<HTMLDivElement>(null)
  const live = useRef(props)
  const controller = useRef<AbortController | null>(null)
  const current = useRef<Team51 | undefined>(undefined)
  useLayoutEffect(() => {
    live.current = props
  })
  useLayoutEffect(
    () => () => {
      controller.current?.abort()
      if (current.current) release(current.current)
    },
    [],
  )
  const leads = leads51(c)
  const lead = leads.find((s) => s.id === (order.lead ?? leads[0]?.id))
  const pool = lead ? pool51(c, lead.id) : []
  const selected = order.pool ?? pool.slice(0, maxMembers51).map((s) => s.id)
  const data = { ...order, lead: lead?.id, pool: selected }
  const topics = topics51(data.goal ?? '')
  const config = lead ? profileOf(lead) : undefined
  const remote =
    lead &&
    model &&
    config?.model !== null &&
    config?.tools.includes('draft_markdown') &&
    gateway(lead)
  const signature = JSON.stringify([
    lead?.id,
    lead?.name,
    lead?.role,
    lead?.dept,
    config,
    pool.map((s) => [s.id, s.name, s.dept, s.role, profileOf(s).tools]),
  ])
  const granted = consent === signature
  const canUse =
    !!lead && !!selected.length && selected.every((id) => pool.some((p) => p.id === id))
  let routing: ReturnType<typeof advice51> | undefined,
    planningError = ''
  if (!team && canUse && data.text && data.goal) {
    try {
      routing = advice51(c, data)
    } catch (err) {
      planningError = explain(err)
    }
  }
  function check() {
    if (live.current.canWrite && !live.current.canWrite())
      throw Error('存档已过期，请核对本地版本。')
  }
  function change(next: Input51, keepSuggestion = false) {
    setOrder(next)
    authorize('')
    allowModel('')
    mark(keepSuggestion)
    warn('')
  }
  function reset(next: Input51) {
    if (team) release(team)
    current.current = undefined
    show(undefined)
    choose({})
    append('')
    focus('')
    change(next)
    panel.current?.scrollIntoView?.({ block: 'start' })
  }
  function release(t: Team51) {
    if (t.status !== 'done') {
      const now = Date.now()
      trace(t.company, {
        module: 51,
        run: t.run,
        step: '结束通信',
        status: 'stopped',
        start: now,
        end: now,
      })
    }
    close51(t)
  }
  function record(t: Team51, start: number) {
    const prior = current.current
    if (
      !prior &&
      seed?.parentRun &&
      seed.name === order.name &&
      seed.text === order.text &&
      seed.reference === order.reference
    )
      linkTrace(c.id, t.run, seed.parentRun)
    const end = Math.max(start, Date.now())
    for (const m of t.messages.slice(prior?.messages.length ?? 0)) {
      trace(c.id, {
        module: 51,
        run: t.run,
        start,
        end,
        step: (m.topic ? labels51[m.topic] + ' · ' : '') + messageNames[m.action],
        owner: m.from,
        status: m.action === 'missing' ? 'blocked' : 'done',
      })
    }
    if (t.status !== 'done')
      trace(c.id, {
        module: 51,
        run: t.run,
        start: end,
        end,
        step: t.status === 'blocked' ? '等待补料' : '等待下一步',
        status: 'blocked',
      })
    current.current = t
    show(t)
    warn('')
    authorize('')
    append('')
    choose({})
  }
  function launch(manual: boolean) {
    if (!granted || pending || current.current || !canUse) return
    const started = Date.now()
    try {
      check()
      const t = begin51(c, data, true)
      record(manual ? t : advance51(c, t), started)
      panel.current?.scrollIntoView?.({ block: 'start' })
    } catch (e) {
      warn(explain(e))
      authorize('')
    }
  }
  function reply(step?: Decision51) {
    if (!team || current.current !== team) return
    const started = Date.now()
    try {
      check()
      if (team.status === 'blocked') {
        const next = supplement51(c, team, extra, granted)
        record(next, started)
        record(advance51(c, next), started)
      } else record(advance51(c, team, step), started)
    } catch (e) {
      warn(explain(e))
      authorize('')
    }
  }
  async function recommend() {
    if (!model || !remote || optIn !== signature || controller.current) return
    const ctrl = (controller.current = new AbortController())
    const event = {
      module: 51 as const,
      run: uid(),
      start: Date.now(),
      step: '主管分工建议',
      owner: lead!.id,
    }
    let status: 'done' | 'failed' | 'stopped' = 'failed'
    let id = ''
    allowModel('')
    authorize('')
    request(true)
    warn('')
    try {
      check()
      id = trace(c.id, { ...event, status: 'running' })
      const choices = await suggest51(
        c,
        data,
        model,
        ctrl.signal,
        true,
        () => live.current.c,
        event.run,
      )
      check()
      status = 'done'
      if (!ctrl.signal.aborted) change({ ...data, choices }, true)
    } catch (e) {
      if (!ctrl.signal.aborted) warn(explain(e))
    } finally {
      if (id)
        trace(c.id, {
          ...event,
          id,
          status: ctrl.signal.aborted ? 'stopped' : status,
          end: Math.max(event.start, Date.now()),
        })
      controller.current = null
      if (!ctrl.signal.aborted) request(false)
    }
  }
  function deliver(download = false) {
    if (!team) return
    try {
      check()
      const file = delivery51(c, team)
      if (!download)
        return share(
          52,
          file.name,
          file.text,
          team.goal,
          undefined,
          team.run,
          file.reference,
          file.authorId,
        )
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([file.text], { type: 'text/markdown;charset=utf-8' }))
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    } catch (e) {
      warn(explain(e))
    }
  }
  const person = (id: string) => team?.agents.find((a) => a.id === id)?.name ?? 'CEO'
  const valid = !!team && current51(c, team)
  const count = team?.tickets.filter((q) => q.state === 'done').length ?? 0
  return (
    <div className="m51 ws-stack" ref={panel}>
      <div className="ws-row m51-heading">
        <MessagesSquare size={22} />
        <h3>{team ? '协作收件箱' : '发起团队通信'}</h3>
        <span className="m51-mark">本机协商 · 单次授权</span>
      </div>
      {message && (
        <p className="m51-alert" role="alert">
          {message}
        </p>
      )}
      {!team ? (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <b>目标与依据</b>
            <button className="ws-btn" disabled={pending} onClick={() => change(sample51)}>
              载入开放日示例
            </button>
            <button
              className="ws-btn"
              disabled={pending}
              onClick={() =>
                change({ ...sample51, text: sample51.text.split('\n').slice(0, -1).join('\n') })
              }
            >
              演练缺少风险
            </button>
          </div>
          <label className="ws-field">
            协作目标
            <input
              aria-label="协作目标"
              maxLength={300}
              disabled={pending}
              placeholder="例如，整理要点、行动分工和风险"
              value={order.goal ?? ''}
              onChange={(e) => change({ ...order, goal: e.target.value, choices: undefined })}
            />
          </label>
          <div className={order.reference !== undefined ? 'ws-grid' : 'ws-stack'}>
            <label className="ws-field">
              {order.reference === undefined ? '核对原文' : '上游初稿'} · {order.name}
              <textarea
                aria-label={order.reference === undefined ? '核对原文' : '上游初稿'}
                maxLength={12000}
                rows={5}
                disabled={pending}
                placeholder="请逐行填写依据，交付稿会引用原文行号。"
                value={order.text}
                onChange={(e) => change({ ...order, text: e.target.value })}
              />
            </label>
            {order.reference !== undefined && (
              <label className="ws-field">
                核对原文 · 以此为准
                <textarea
                  aria-label="核对原文"
                  maxLength={12000}
                  rows={5}
                  disabled={pending}
                  value={order.reference}
                  onChange={(e) => change({ ...order, reference: e.target.value })}
                />
              </label>
            )}
          </div>
          <div className="ws-row">
            <b>主管与执笔人</b>
            <select
              aria-label="通信主管"
              value={lead?.id ?? ''}
              disabled={pending || !leads.length}
              onChange={(e) =>
                change({ ...order, lead: e.target.value, pool: undefined, choices: undefined })
              }
            >
              {!lead && <option value="">请选择主管</option>}
              {leads.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name} · {s.role}
                </option>
              ))}
            </select>
            <span className="ws-muted">
              可协作 {pool.length} 人，最多选 {maxMembers51} 人
            </span>
          </div>
          {!leads.length ? (
            <p className="m51-alert">请安排一位空闲主管，开启「建议分工」和「私聊摘录」。</p>
          ) : (
            <div className="m51-roster">
              {c.staff
                .filter((s) => s.id !== lead?.id)
                .map((s) => {
                  const eligible = pool.some((p) => p.id === s.id)
                  const checked = selected.includes(s.id)
                  return (
                    <label key={s.id} data-muted={!eligible}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={
                          pending || (!checked && (!eligible || selected.length >= maxMembers51))
                        }
                        aria-label={'邀请' + s.name}
                        onChange={() =>
                          change({
                            ...order,
                            pool: checked
                              ? selected.filter((id) => id !== s.id)
                              : [...selected, s.id],
                            choices: undefined,
                          })
                        }
                      />
                      <span>
                        <b>{s.name}</b> · {s.role}
                        <small>
                          {!eligible
                            ? '在忙或缺少私聊摘录权限'
                            : profileOf(s).tools.includes('cite_lines')
                              ? '可接单与复核'
                              : '仅可接单'}
                        </small>
                      </span>
                    </label>
                  )
                })}
            </div>
          )}
          {planningError ? (
            <p className="m51-alert">{planningError}</p>
          ) : !canUse && lead ? (
            <p className="m51-alert">请勾选可用的协作员工，取消已不可用的员工。</p>
          ) : null}
          {routing && (
            <div className="m51-picks">
              {topics.map((k) => (
                <label key={k} className="ws-field">
                  {labels51[k]} · 首选接单人
                  <select
                    aria-label={labels51[k] + '首选接单人'}
                    value={order.choices?.[k] ?? ''}
                    disabled={pending}
                    onChange={(e) =>
                      change({
                        ...order,
                        choices: { ...order.choices, [k]: e.target.value || undefined },
                      })
                    }
                  >
                    <option value="">按专长推荐</option>
                    {routing.options.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          {advised && (
            <p role="status">主管的建议已填入首选接单人。请核对后再授权，尚未发出请求。</p>
          )}
          {routing && remote && (
            <details className="m51-advice">
              <summary>可选 · 让主管用模型推荐接单人</summary>
              <div className="ws-stack">
                <p className="ws-muted">
                  发给 {remote.destination} 的 {remote.model}{' '}
                  的任务资料只有以下目标、分类、候选编号与匹配分。使用该员工已配置的提示词，可能产生费用。
                </p>
                <pre>{routing.data}</pre>
                <label>
                  <input
                    aria-label="授权一次分工建议"
                    type="checkbox"
                    checked={optIn === signature}
                    disabled={pending}
                    onChange={(e) => allowModel(e.target.checked ? signature : '')}
                  />
                  授权主管调用一次模型
                </label>
                <div className="ws-row">
                  {pending ? (
                    <button
                      className="ws-btn"
                      onClick={() => {
                        controller.current?.abort()
                        request(false)
                      }}
                    >
                      停止等待
                    </button>
                  ) : (
                    <button className="ws-btn" disabled={optIn !== signature} onClick={recommend}>
                      获取分工建议
                    </button>
                  )}
                </div>
              </div>
            </details>
          )}
          <p className="ws-muted">
            主管只在勾选范围内委派。接单人有其他分工时可以建议改派，每项请另一人核对。离开模块将清除本轮的正文和对话。
          </p>
          <label>
            <input
              type="checkbox"
              aria-label="授权团队通信"
              checked={granted}
              disabled={pending || !routing}
              onChange={(e) => authorize(e.target.checked ? signature : '')}
            />
            已核对人员和材料，授权团队在本机协作
          </label>
          <div className="ws-row">
            <button
              className="ws-primary"
              disabled={!granted || !routing || pending}
              onClick={() => launch(false)}
            >
              <Send size={15} />
              开始协作通信
            </button>
            <button
              className="ws-btn"
              disabled={!granted || !routing || pending}
              onClick={() => launch(true)}
            >
              逐条协商
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="m51-summary">
            <div>
              <b>{team.goal}</b>
              <p>
                {person(team.authorId)} 负责汇编 · {team.agents.length} 人 · {team.messages.length}{' '}
                条消息
              </p>
            </div>
            <span role="status">
              {count} / {team.tickets.length} 已交稿
            </span>
          </div>
          {!valid && (
            <p role="alert" className="m51-alert">
              成员、权限或空闲状态已变化。请重新核对团队并授权。
            </p>
          )}
          <section className="m51-tickets" aria-label="通信请求">
            {team.tickets.map((q) => {
              const options = alternates51(team, q)
              const next = recipient[q.topic] ?? options[0]?.id
              return (
                <article key={q.topic} data-state={q.state} className="ws-card">
                  <div className="ws-row">
                    <b>{labels51[q.topic]}</b>
                    <span>{stages[q.state]}</span>
                  </div>
                  <p>
                    {person(q.owner)} 接单{q.reviewer && ' · ' + person(q.reviewer) + ' 复核'}
                  </p>
                  {q.declined.length > 0 && (
                    <small>改派前 · {q.declined.map(person).join('、')}</small>
                  )}
                  {q.state === 'offered' && valid && (
                    <>
                      <button
                        className="ws-btn"
                        onClick={() => reply({ topic: q.topic, action: 'accept' })}
                      >
                        接受{labels51[q.topic]}
                      </button>
                      {options.length > 0 && (
                        <div className="m51-swap">
                          <select
                            value={next}
                            aria-label={labels51[q.topic] + '改派给'}
                            onChange={(e) => choose({ ...recipient, [q.topic]: e.target.value })}
                          >
                            {options.map((a) => (
                              <option value={a.id} key={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          <button
                            className="ws-btn"
                            aria-label={'拒绝并改派' + labels51[q.topic]}
                            onClick={() => reply({ topic: q.topic, action: 'decline', to: next })}
                          >
                            拒绝并改派
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  {valid && ['accepted', 'checking'].includes(q.state) && (
                    <button className="ws-btn" onClick={() => reply({ topic: q.topic })}>
                      {q.state === 'accepted' ? '请同事复核' : '答复求助'}
                    </button>
                  )}
                  {q.state === 'done' && valid && (
                    <details>
                      <summary>{q.evidence.length} 条回执依据</summary>
                      {q.evidence.map((x) => (
                        <p key={x.line + x.value}>
                          第 {x.line} 行 · {x.value}
                        </p>
                      ))}
                    </details>
                  )}
                </article>
              )
            })}
          </section>
          {team.status === 'active' && valid && (
            <div className="ws-row">
              <button className="ws-primary" onClick={() => reply()}>
                自动处理余下请求
              </button>
              <button className="ws-btn" onClick={() => reply({})}>
                处理下一条
              </button>
            </div>
          )}
          {team.status === 'blocked' && valid && (
            <section className="ws-card ws-stack">
              <b>
                请补充
                {team.tickets
                  .filter((q) => q.state === 'blocked')
                  .map((q) => labels51[q.topic])
                  .join('、')}
                依据
              </b>
              <label className="ws-field">
                只补做缺项。需要更正已交稿内容时请重新发起。
                <textarea
                  aria-label="补充通信原文"
                  maxLength={12000}
                  value={extra}
                  onChange={(e) => {
                    append(e.target.value)
                    authorize('')
                  }}
                />
              </label>
              <label>
                <input
                  aria-label="授权补充通信"
                  type="checkbox"
                  checked={granted}
                  disabled={!extra.trim()}
                  onChange={(e) => authorize(e.target.checked ? signature : '')}
                />
                同意将补充内容交给本轮团队
              </label>
              <div className="ws-row">
                <button
                  className="ws-primary"
                  onClick={() => reply()}
                  disabled={!granted || !extra.trim()}
                >
                  补充并继续
                </button>
              </div>
            </section>
          )}
          {team.status === 'done' && valid && (
            <section className="ws-card ws-stack m51-result">
              <div className="ws-row">
                <Check size={18} />
                <b>团队协作稿</b>
                <button className="ws-primary" onClick={() => deliver()}>
                  转交质量评估
                  <ArrowRight size={15} />
                </button>
                <button className="ws-btn" onClick={() => deliver(true)}>
                  <Download size={15} />
                  下载协作稿
                </button>
              </div>
              <p className="ws-muted">
                转交会带上本稿、目标、核对原文和执笔人编号。评审需另行授权。
              </p>
              <pre>{team.text}</pre>
            </section>
          )}
          <div className="ws-row">
            <button
              className="ws-btn"
              onClick={() =>
                reset({
                  ...order,
                  ...(team.draft ? { reference: team.source } : { text: team.source }),
                })
              }
            >
              {team.status === 'done' ? '修改并重新发起' : '停止并返回'}
            </button>
            <button className="ws-btn" onClick={() => reset(empty)}>
              清空通信
            </button>
            <button className="ws-btn" onClick={() => share(47, '执行链路', team.run)}>
              <Network size={15} />
              查看执行链路
            </button>
          </div>
          {valid && (
            <details className="ws-card">
              <summary>核对原文 · {team.name}</summary>
              <ol>
                {team.source.split(/\r\n?|\n/).map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              {team.draft && (
                <>
                  <h4>上游初稿</h4>
                  <pre>{team.draft}</pre>
                </>
              )}
            </details>
          )}
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <b>通信记录</b>
              <button className="ws-btn" aria-pressed={!topic} onClick={() => focus('')}>
                全部
              </button>
              {team.tickets.map((q) => (
                <button
                  key={q.topic}
                  className="ws-btn"
                  aria-pressed={topic === q.topic}
                  onClick={() => focus(q.topic)}
                >
                  {labels51[q.topic]}
                </button>
              ))}
            </div>
            <ol className="m51-threads" aria-label="消息往来">
              {team.messages
                .filter((m) => !topic || topic === m.topic)
                .map((m) => (
                  <li key={m.id} data-action={m.action}>
                    <span>#{m.id}</span>
                    <div>
                      <b>
                        {person(m.from)} → {person(m.to)}
                      </b>
                      <small>
                        {m.topic && labels51[m.topic] + ' · '}
                        {messageNames[m.action]}
                        {m.reply ? ' · 回复 #' + m.reply : ''}
                      </small>
                      <p>{m.note}</p>
                    </div>
                  </li>
                ))}
            </ol>
          </section>
        </>
      )}
    </div>
  )
}
