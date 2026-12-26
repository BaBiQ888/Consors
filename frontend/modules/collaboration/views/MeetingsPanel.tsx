import { VoiceBar } from '../../office/views/VoiceBar'
import { useEntryMode } from '../../employees/views/EntryMode'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, MessageSquareText, Plus } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { fileName } from '../../../../shared/domain/platform/work'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { currentModel, gateway } from '../../employees/application/pi'
import { employeeVersion } from '../../employees/application/entryActor'
import { remaining as availableCalls } from '../../platform/application/duty'
import { SessionNotice } from '../../employees/views/SessionNotice'
import { supportsEntries } from '../../employees/hooks/entryClient'
import { EntryWork } from '../../employees/views/EntryWork'
import { quoted, quoteTopic, topicSource } from '../application/entryNotes'
import { WorkTransfer } from '../../employees/views/WorkTransfer'
import {
  beginTurn,
  convene,
  decide,
  excerpts,
  findMeeting,
  finishTurn,
  formats,
  interject,
  isFree,
  meetingAccess,
  minutes,
  reference,
  remainingSpeakers,
  stances,
  type Format,
  type Meeting,
  type Stance,
  type Turn,
} from '../../../../shared/domain/collaboration/meetings'

type RoomProps = ModuleProps & { m: Meeting }

function speakers(c: ModuleProps['c'], m: Meeting) {
  return m.members.map((s) => {
    const staff = c.staff.find((p) => p.id === s.id)
    const version = employeeVersion(c, s.id, 'meeting')
    const access = meetingAccess(c, s.id)
    const active = staff && version && staff.role === s.role && staff.name === s.name && access.available
    const route = active && staff ? gateway(staff, 'meeting') : null
    return {
      ...s,
      local: !!active && access.assignable && !!staff && profileOf(staff).tools.includes('build_brief'),
      route,
      version,
    }
  })
}

function consentKey(people: ReturnType<typeof speakers>) {
  return JSON.stringify(people.map((p) => [p.version, p.route?.model, p.route?.destination]))
}

function Setup({ c, seed, mutate, model, enter }: ModuleProps & { enter: (id: string) => void }) {
  const [name, setName] = useState(seed?.name.slice(0, 60) || '')
  const [topics, setTopics] = useState('')
  const [source, setSource] = useState(seed?.text || '')
  const [origin, setOrigin] = useState(seed?.name.slice(0, 120) || '会前资料')
  const [members, setMembers] = useState(
    c.staff
      .filter((s) => isFree(c, s.id))
      .slice(0, 4)
      .map((s) => s.id),
  )
  const [accepted, setAccepted] = useState(false)
  const agenda = useMemo(
    () =>
      topics
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    [topics],
  )
  const preview = useMemo(() => {
    if (!source) return []
    try {
      return excerpts(source, agenda)
    } catch (e) {
      return (e as Error).message
    }
  }, [source, agenda])
  function start() {
    let key = ''
    if (
      accepted &&
      mutate((team) => {
        key = convene(team, {
          title: name,
          topics: agenda,
          source,
          sourceName: origin,
          members,
          // Meeting storage bounds are separate from each topic's explicit model permission.
          rounds: 3,
          limit: 12,
        })
      })
    )
      enter(key)
  }
  return (
    <div className="ws-stack">
      <section className="ws-card ws-stack" onChange={() => setAccepted(false)}>
        <div className="ws-row m16-between">
          <h3>准备会议</h3>
        </div>
        <div className="m16-columns">
          <div className="ws-stack">
            <label className="ws-field">
              会议名称
              <input
                aria-label="会议名称"
                value={name}
                maxLength={60}
                placeholder="例如，产品上线评审"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="ws-field">
              议题 · 每行一项，最多 4 项
              <textarea
                rows={4}
                aria-label="议题"
                value={topics}
                maxLength={404}
                placeholder="哪些风险会影响上线时间？"
                onChange={(e) => setTopics(e.target.value)}
              />
            </label>
          </div>
          <div className="ws-stack">
            <label className="ws-field">
              资料名称
              <input
                aria-label="资料名称"
                value={origin}
                maxLength={120}
                onChange={(e) => setOrigin(e.target.value)}
              />
            </label>
            <label className="ws-field">
              会前资料 · {source.length.toLocaleString()} / 30,000 字
              <textarea
                rows={4}
                aria-label="会前资料"
                value={source}
                maxLength={30000}
                placeholder="粘贴相关记录，保留原始换行"
                onChange={(e) => setSource(e.target.value)}
              />
            </label>
          </div>
        </div>
        {typeof preview === 'string' ? (
          <p className="m16-note">{preview}</p>
        ) : (
          preview.length > 0 && (
            <details className="m16-details">
              <summary>核对将共享的 {preview.length} 条摘录及原文行号</summary>
              {preview.map((e, n) => (
                <p key={n}>{reference(e)}</p>
              ))}
            </details>
          )
        )}
        <div>
          <h4>邀请员工 · 已选 {members.length} / 6</h4>
          <div className="m16-people">
            {c.staff.map((s) => {
              const selected = members.includes(s.id)
              const access = meetingAccess(c, s.id)
              const local = profileOf(s).tools.includes('build_brief')
              return (
                <button
                  key={s.id}
                  className="m16-member"
                  aria-pressed={selected}
                  disabled={!selected && (!access.available || members.length >= 6)}
                  onClick={() => {
                    setAccepted(false)
                    setMembers(selected ? members.filter((k) => k !== s.id) : [...members, s.id])
                  }}
                >
                  <b>
                    {s.name}
                    {selected && <Check size={14} />}
                  </b>
                  <span>
                    {s.role} · {access.reason || (local ? '可摘录' : '无摘录权')}
                  </span>
                </button>
              )
            })}
          </div>
          {c.staff.length < 2 && <p className="ws-muted">请先到员工页招聘至少两名员工。</p>}
        </div>
      </section>
      <div className="ws-row m16-between">
        <label className="m16-consent">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
          />
          允许参会人使用本次摘录，并将摘录和纪要保存在公司存档中。
        </label>
        <button
          className="ws-primary"
          disabled={
            !accepted ||
            !name.trim() ||
            !agenda.length ||
            members.length < 2 || members.some((id) => !isFree(c, id)) ||
            typeof preview === 'string' ||
            !preview.length
          }
          onClick={start}
        >
          召开会议
        </button>
      </div>
      <p className="ws-muted">
        召开会议只保存资料和议题。
        {model
          ? '使用模型须在每个议题单独启用，仍受公司预算限制。'
          : '连接模型后才能请员工发言。你可以先记录意见或暂缓议题。'}
      </p>
    </div>
  )
}

function Topic({
  c,
  m,
  index,
  model,
  mutate,
  notify,
  openTask,
  openBudget,
}: RoomProps & { index: number }) {
  const issue = m.issues[index]
  const d = issue.resolution
  const remaining = remainingSpeakers(m, issue)
  const [by, setBy] = useState('')
  const [stance, setStance] = useState<Stance | ''>('')
  const [comment, setComment] = useState('')
  const [note, setNote] = useState('')
  const [due, setDue] = useState('')
  const [owner, setOwner] = useState(
    m.members.find((s) => {
      const staff = c.staff.find((x) => x.id === s.id)
      return staff && meetingAccess(c, s.id).assignable && profileOf(staff).tools.includes('build_brief')
    })?.id || '',
  )
  const [format, setFormat] = useState<Format>('执行清单')
  const [approval, setApproval] = useState('')
  const [busy, setBusy] = useState(false)
  const entry = topicSource(c, m, index)
  const mode = useEntryMode('按人发言 · 使用员工模型', () => {
    setApproval('')
    setBy('')
  }, { enabled: !d && !!entry.members.length, busy })
  const [error, setError] = useState('')
  const controller = useRef<AbortController | undefined>(undefined)
  const room = useRef<HTMLDivElement>(null)
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (room.current) room.current.scrollTop = room.current.scrollHeight
  }, [issue.posts.length])
  const people = speakers(c, m)
  const approvalKey = consentKey(people)
  const authorized = approvalKey === approval
  const voices = people.filter((p) => remaining.some((s) => p.id === s.id))
  const allowed = new Set(people.filter((p) => p.route).map((p) => p.id))
  const blocked = !model
    ? '请先连接员工模型。仍可记录意见或暂缓本题。'
    : !voices.some((p) => p.route && (!by || p.id === by))
      ? '没有可发言的员工，请核对模型连接、权限和在岗状态。'
      : m.calls >= m.limit
        ? '本场模型预算已用完，请直接决策或暂缓本题。'
        : !availableCalls(c, m.id)
          ? '公司或会议模型额度不足。'
          : undefined
  const latest = issue.posts.filter((p) => p.by)
  function pause() {
    controller.current?.abort()
    controller.current = undefined
    setBusy(false)
  }
  async function speak(auto: boolean) {
    if (mode.autonomous || controller.current || !model || !authorized || blocked) return
    function checkApproval(team: ModuleProps['c']) {
      const live = findMeeting(team, m.id)
      if (
        consentKey(speakers(team, live)) !== approval ||
        people.some((p) => p.route && !currentModel(p.route))
      )
        throw Error('参会人、权限或模型已变化，请重新核对。')
    }
    const runner = new AbortController()
    controller.current = runner
    setBusy(true)
    setError('')
    let first = true
    try {
      while (!runner.signal.aborted) {
        let turn!: Turn
        let next = false
        if (
          !mutate((team) => {
            checkApproval(team)
            if (!availableCalls(team, m.id)) throw Error('公司或会议模型额度不足。')
            turn = beginTurn(
              team,
              m.id,
              index,
              'model',
              first && by ? by : undefined,
              first && stance ? stance : undefined,
              allowed,
            )
          })
        )
          break
        const result = await model(turn.by, turn.prompt, turn.source, runner.signal, 'reply', m.id)
        if (
          runner.signal.aborted ||
          !mutate((team) => {
            checkApproval(team)
            next = finishTurn(team, turn, result)
          })
        )
          break
        setBy('')
        setStance('')
        if (!next || !auto) break
        first = false
        await new Promise((resolve) => setTimeout(resolve, 1050))
      }
    } catch (e) {
      if (!runner.signal.aborted) {
        setApproval('')
        setError((e as Error).message)
      }
    } finally {
      if (controller.current === runner && !runner.signal.aborted) pause()
    }
  }
  async function spoken(text: string, signal: AbortSignal) {
    pause()
    if (!mutate((team) => interject(findMeeting(team, m.id), index, text))) throw Error()
    setError('')
    setApproval('')
    // Only the already authorized per-speaker path may take a response.
    if (authorized && !mode.autonomous && !blocked && !signal.aborted) {
      signal.addEventListener('abort', pause, { once: true })
      try { await speak(false) } finally { signal.removeEventListener('abort', pause) }
    }
    return undefined
  }
  function insert() {
    pause()
    if (mutate((team) => interject(findMeeting(team, m.id), index, comment))) {
      setComment('')
      setApproval('')
      setError('')
    }
  }
  function vote(dispatch: boolean) {
    pause()
    if (
      mutate((team) => {
        decide(team, m.id, index, note, dispatch ? { owner, due: due.trim(), format } : undefined)
      })
    )
      notify(dispatch ? '已生成交付文件，请打开任务验收。' : '已记录暂缓原因。')
  }
  const nameOf = (id: string) => m.members.find((x) => x.id === id)?.name || 'CEO'
  const lead = d?.owner || by || (mode.autonomous
    ? entry.members[0] : owner || entry.members[0]) || ''
  const inProgress = busy ? '请先暂停讨论或等待当前发言结束。' : undefined
  return (
    <div className="m16-discussion">
      <section className="ws-card ws-stack">
        <div className="ws-row m16-between">
          <h3>{issue.title}</h3>
          <span className="m16-tag">
            {d ? '已结束' : remaining.length ? '讨论中' : '等待决策'}
          </span>
        </div>
        {mode.choice}
        <div ref={room} className="m16-feed" role="log" aria-label="发言记录">
          {!issue.posts.length && (
            <div className="m16-empty">
              <MessageSquareText size={23} />
              {mode.autonomous ? (
                <span>选一名参会人负责本题，员工可按需要向获准的同事咨询。</span>
              ) : (
                <>
                  <b>等待发言</b>
                  <span>你可以先记录意见。员工只会在授权后使用模型发言。</span>
                </>
              )}
            </div>
          )}
          {issue.posts.map((p, n) => (
            <div className={'m16-post m16-' + p.mode} key={n}>
              <div>
                <b>{nameOf(p.by)}</b>{' '}
                <span className={p.kind === '反驳' ? 'm16-opposition' : ''}>
                  {p.kind}
                  {p.by && (p.mode === 'local' ? ' · 历史本地发言' : ' · 模型')}
                </span>
                <time>
                  {new Date(p.at).toLocaleTimeString('zh-CN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </time>
              </div>
              <p>{p.text}</p>
            </div>
          ))}
        </div>
        {mode.autonomous && (
          <label>
            议题负责人
            <select aria-label="点名发言" value={lead} onChange={(e) => setBy(e.target.value)}>
              {m.members.filter((person) => entry.members.includes(person.id)).map((person) => (
                <option key={person.id} value={person.id}>{person.name} · {person.role}</option>
              ))}
            </select>
          </label>
        )}
        {!d && (!mode.autonomous || busy) && !!remaining.length && (
          <>
            <div className="ws-row m16-speaker">
              <select
                aria-label="点名发言"
                value={by}
                disabled={busy}
                onChange={(e) => setBy(e.target.value)}
              >
                <option value="">按岗位自动点名</option>
                {voices.map((s) => (
                  <option key={s.id} value={s.id} disabled={!s.route}>
                    {s.name} · {s.role}
                  </option>
                ))}
              </select>
              <select
                aria-label="发言方式"
                value={stance}
                disabled={busy || !latest.length}
                onChange={(e) => setStance(e.target.value as Stance | '')}
              >
                <option value="">自动安排立场</option>
                {stances.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <SessionNotice
              c={c}
              owner={by || [...allowed]}
              kind="reply"
            />
            {model && (
              <div className="m16-note">
                <label className="m16-consent">
                  <input
                    type="checkbox"
                    disabled={busy || !!blocked}
                    checked={authorized}
                    onChange={(e) => setApproval(e.target.checked ? approvalKey : '')}
                  />
                  授权本题使用模型发言，可能产生费用
                </label>
                <p>
                  每位发言人的模型只接收该员工的已确认偏好，以及会议名、议题、本人信息与提示词、
                  资料摘录和最近 6 条本题发言。停止或失败仍可能产生费用。
                </p>
                <p>
                  {people
                    .filter((p) => p.route)
                    .map((s) => s.name + ' · ' + s.route?.model + ' · ' + s.route?.destination)
                    .join('，') || '没有可用的模型发言人。'}
                </p>
                <button onClick={openBudget}>查看公司与会议预算</button>
              </div>
            )}
            <div className="ws-row">
              {busy ? (
                <button className="ws-btn" onClick={pause}>
                  暂停讨论
                </button>
              ) : (
                <>
                  <button className="ws-primary" disabled={!!blocked || !authorized} onClick={() => void speak(true)}>
                    自动讨论本题
                  </button>
                  <button className="ws-btn" disabled={!!blocked || !authorized} onClick={() => void speak(false)}>
                    发言一次
                  </button>
                </>
              )}
              {!busy && blocked && <span className="ws-muted" role="status">{blocked}</span>}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="m16-note">
            {error}
          </p>
        )}
        {!d && (
          <VoiceBar
            key={JSON.stringify([c.id, m.id, index])}
            company={c.id}
            room={'agenda/' + m.id}
            listeners={m.members.map((s) => s.id)}
            limit={400}
            canSubmit={!comment.trim()}
            interrupt={pause}
            replyApproved={!!(authorized && !mode.autonomous && !blocked)}
            draft={(text) => {
              if (comment.trim()) return false
              setComment(text)
              return true
            }}
            submit={spoken}
          />
        )}
        {!d && (
          <div className="ws-row m16-comment">
            <input
              value={comment}
              maxLength={400}
              aria-label="CEO 意见"
              placeholder="CEO 插话，提出质疑或补充条件"
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                if (comment.trim() && e.key === 'Enter' && !e.nativeEvent.isComposing) insert()
              }}
            />
            <button className="ws-btn" onClick={insert} disabled={!comment.trim()}>
              插话
            </button>
          </div>
        )}
      </section>
      <section className="ws-card ws-stack">
        <h3>{d ? (d.task ? '已拍板' : '已暂缓') : 'CEO 决策'}</h3>
        {!d && supportsEntries() && (
          <small className="ws-muted">
            自主工作须另行授权，受公司和会议预算约束。引用稿件会新增一条 CEO
            意见，拍板仍由你决定。
          </small>
        )}
        <EntryWork
          {...entry}
          readOnly={mode.followOnly}
          c={c}
          owner={lead}
          goal={comment.trim() ? issue.title + ' · ' + comment.trim() : issue.title}
          blocked={
            entry.blocked ||
            inProgress ||
            (!entry.members.includes(lead) ? '请指定有会议发言和模型写稿权限的参会人。' : undefined)
          }
          applyLabel="引用到本题（含编号最多 400 字）"
          applyBlocked={inProgress || entry.applyBlocked}
          applied={(item) => quoted(issue.posts, item.id)}
          onApply={(item) => {
            if (controller.current) throw Error('请先暂停讨论。')
            if (
              !mutate((team) => {
                quoteTopic(team, findMeeting(team, m.id), index, entry.versionKey, item)
              })
            )
              throw Error('议题已变化或保存失败，请重新核对。')
            setApproval('')
          }}
        />
        <WorkTransfer
          c={c}
          owner={d?.owner || by || owner}
          origin={{ kind: 'meeting', id: m.id }}
          goal={issue.title}
          label="本议题最后一条发言"
          material={issue.posts.at(-1)?.text}
          blocked={
            busy
              ? '请先暂停讨论或等待当前发言结束。'
              : !d && (comment || note || due)
                ? '离开会议会丢失未提交的文字。请先处理插话、决定或期限。'
                : undefined
          }
        />
        {d ? (
          <>
            <p className="m16-resolution">{d.note}</p>
            {d.task && (
              <>
                <b>
                  {nameOf(d.owner!)} · {d.format}
                </b>
                <span className="ws-muted">期限　{d.due || '待确认'}</span>
                <button className="ws-primary" onClick={() => openTask(d.task!)}>
                  查看交付任务
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <label className="ws-field">
              决定或暂缓原因
              <textarea
                rows={4}
                maxLength={480}
                value={note}
                placeholder="明确下一步和验收要求"
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <label className="ws-field">
              负责人
              <select value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">选择负责人</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id} disabled={!p.local}>
                    {p.name} · {p.local ? p.role : '不可用'}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-field">
              交付文件
              <select value={format} onChange={(e) => setFormat(e.target.value as Format)}>
                {formats.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <label className="ws-field">
              期限（选填）
              <input
                value={due}
                maxLength={60}
                placeholder="例如，周五 16:00"
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
            <p className="ws-muted">
              派工后，负责人用本题记录和共享摘录在本机整理一份 Markdown 文件，交给你验收。
              {!people.some((p) => p.local) && '当前没有可派工的成员，请核对项目占用或摘录权限。'}
            </p>
            <button
              className="ws-primary"
              disabled={!note.trim() || !people.some((p) => p.id === owner && p.local) || !latest.length}
              onClick={() => vote(true)}
            >
              拍板并派工
            </button>
            <button className="ws-btn" disabled={!note.trim()} onClick={() => vote(false)}>
              暂缓本题，不派工
            </button>
          </>
        )}
      </section>
    </div>
  )
}

function Room(props: RoomProps & { leave: () => void }) {
  const { m, mutate, share, leave } = props
  const [index, setIndex] = useState(
    Math.max(
      0,
      m.issues.findIndex((i) => !i.resolution),
    ),
  )
  const [remove, setRemove] = useState(false)
  const name = fileName(m.title + ' · 会议纪要')
  const contents = minutes(m)
  function download() {
    const url = URL.createObjectURL(new Blob([contents], { type: 'text/markdown;charset=utf-8' }))
    const a = document.createElement('a')
    a.download = name
    a.href = url
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  function forget() {
    if (
      mutate((team) => {
        const meeting = findMeeting(team, m.id)
        if (meeting.issues.some((i) => !i.resolution)) throw Error('请先处理全部议题。')
        team.m16!.meetings = team.m16!.meetings.filter((x) => x.id !== m.id)
      })
    )
      leave()
  }
  return (
    <div className="ws-stack">
      <details className="m16-details">
        <summary>
          {m.members.map((p) => p.name).join('、')}　·　{m.evidence.length}{' '}
          条摘录
        </summary>
        <b>{m.sourceName}</b>
        {m.evidence.map((e, n) => (
          <p key={n}>{reference(e)}</p>
        ))}
      </details>
      <div className="m16-agenda">
        {m.issues.map((i, n) => (
          <button key={n} aria-pressed={n === index} onClick={() => setIndex(n)}>
            <span>
              议题 {n + 1}　
              {!i.resolution
                ? i.posts.length
                  ? '待拍板'
                  : '待讨论'
                : i.resolution.task
                  ? '已派工'
                  : '已暂缓'}
            </span>
            <b>{i.title}</b>
          </button>
        ))}
      </div>
      <Topic key={index} {...props} index={index} />
      <div className="ws-row">
        <button className="ws-btn" onClick={download}>
          <Download size={15} />
          下载纪要
        </button>
        <button className="ws-btn" onClick={() => share(15, name, contents)}>
          存入知识库
        </button>
        <button className="ws-btn" onClick={() => share(13, name, contents)}>
          交给协作团队
        </button>
        <button className="ws-btn" onClick={() => share(18, name, contents)}>
          送到专业办公
        </button>
      </div>
      <details className="ws-card">
        <summary>完整会议纪要</summary>
        <pre>{contents}</pre>
        {m.issues.every((i) => i.resolution) && (
          <div className="ws-row">
            {remove ? (
              <>
                <span>仅移除本场会议记录，已派任务保留。此操作无法撤销。</span>
                <button className="ws-btn" onClick={forget}>
                  确认移除
                </button>
                <button className="ws-btn" onClick={() => setRemove(false)}>
                  取消
                </button>
              </>
            ) : (
              <button className="ws-btn" onClick={() => setRemove(true)}>
                移除会议记录
              </button>
            )}
          </div>
        )}
      </details>
    </div>
  )
}

export default function M16(props: ModuleProps) {
  const list = props.c.m16?.meetings || []
  const link = props.seed?.transfer
  const linked = link?.company === props.c.id && link.origin.kind === 'meeting'
    ? list.find((m) => m.id === link.origin.id)?.id
    : undefined
  const [id, enter] = useState(linked || (props.seed ? '' : list[0]?.id || ''))
  const current = list.find((m) => m.id === id)
  return (
    <div className="ws-stack m16">
      {!!list.length && (
        <div className="ws-row">
          <select aria-label="选择会议" value={id} onChange={(e) => enter(e.target.value)}>
            <option value="">新建会议</option>
            {list.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} · {m.issues.filter((i) => i.resolution).length}/{m.issues.length} 已处理
              </option>
            ))}
          </select>
          <button className="ws-btn" onClick={() => enter('')} disabled={!current}>
            <Plus size={15} />
            新建会议
          </button>
        </div>
      )}
      {current ? (
        <Room key={current.id} {...props} m={current} leave={() => enter('')} />
      ) : (
        <Setup {...props} seed={link ? undefined : props.seed} enter={enter} />
      )}
    </div>
  )
}
