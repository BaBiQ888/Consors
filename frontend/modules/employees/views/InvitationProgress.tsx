import { decisionLabels, type Invitation, type invitationThreads } from '../hooks/invitations'
import { phases68 } from '../hooks/harnessClient'

type Thread = ReturnType<typeof invitationThreads>[number]

function status({ reply, received }: Invitation, stopped: boolean) {
  if (reply?.outcome === 'withheld') return '权限变化，未转交'
  if (reply?.outcome === 'done') return '已完成分项'
  if (reply?.outcome === 'stopped') return '已停止'
  if (reply?.outcome === 'help') {
    if (reply.decision && reply.decision !== 'accept') return decisionLabels[reply.decision]
    return reply.decision === 'accept' ? '已接受，需帮助' : '需要帮助'
  }
  if (received?.phase === 'uncertain') return phases68.uncertain
  if (stopped || received?.phase === 'stopped') return phases68.stopped
  if (received?.phase === 'done' || received?.phase === 'help') return '等待核对回信'
  if (received?.accepted) return '已接受 · ' + phases68[received.phase]
  return '等待回应'
}

function next(thread: Thread, items: Invitation[]) {
  if (thread.historical) return '上级分项已改派，这些邀请只保留为历史记录。'
  if (thread.phase === 'stopped') return '发起任务已停止，请核对已发送请求的回执。'
  if (thread.phase === 'uncertain' || items.some((a) => a.received?.phase === 'uncertain'))
    return '请先核对未决回执，避免重复执行。'
  if (thread.phase === 'approval' || items.some((a) => a.received?.phase === 'approval'))
    return '请核对本单待确认的工具调用。'
  if (thread.phase === 'help') return '发起人已求助，请核对工作记录中的分歧和所需资料。'
  if (items.some((a) => !a.reply)) return '等待分项回信。接受邀请后仍需完成工作。'
  if (items.some((a) => a.reply?.outcome !== 'done'))
    return thread.rounds.length === 3
      ? '邀请已达三版，仍有分歧。请核对发起人的后续说明。'
      : '仍有未解决的分项。发起人可核对建议、调整邀请或求助。'
  return '分项均已交回，最终交稿和验收请看工作单。'
}

export function InvitationProgress({
  threads,
  names,
  stamp,
}: {
  threads: Thread[]
  names: (id: string) => string
  stamp: (at: number) => string
}) {
  return threads.map((thread) => {
    const { rounds, current, subject, owner, phase, id } = thread
    const latest = rounds[rounds.length - 1]
    const items = Array.from(current.values())
    const done = items.filter((a) => a.reply?.outcome === 'done').length
    const title =
      (thread.historical ? '历史 · ' : '') +
      names(owner) +
      '发起的协作邀请' +
      (subject ? ' · ' + subject : '')
    return (
      <section key={id} className="ws-card ws-stack hr-invites" aria-label={title}>
        <div className="hr-between">
          <h3>{title}</h3>
          <b role="status">
            已完成 {done} / {items.length} 项
          </b>
        </div>
        <progress aria-label={title + '完成进度'} value={done} max={items.length} />
        <p>
          第 {latest.version} 版 · {latest.reason}
        </p>
        <p className="hr-meta">{next(thread, items)}</p>
        {items.map((item) => {
          const { part, version, previous, peer, request, reply, expires, received } = item
          const change =
            version < latest.version
              ? '沿用第 ' + version + ' 版'
              : previous === peer
                ? '重新邀请'
                : previous
                  ? '原受邀人 · ' + names(previous) + '，本版改派'
                  : '第 ' + version + ' 版'
          const tone = reply?.outcome === 'done' ? 'done' : reply ? 'help' : ''
          return (
            <article className="hr-capability" key={part}>
              <div className="hr-between">
                <b>
                  {part} · {names(peer)}
                </b>
                <span className={'hr-tag ' + tone}>{status(item, phase === 'stopped')}</span>
              </div>
              <p className="hr-meta">
                {change} · {request}
              </p>
              {!reply && !received?.accepted && phase === 'waiting' && expires && (
                <small className="hr-meta">回应截止 {stamp(expires)}，以服务回执为准</small>
              )}
              {reply?.text && <pre tabIndex={0}>{reply.text}</pre>}
            </article>
          )
        })}
        {rounds.length > 1 && (
          <details className="hr-invite-past">
            <summary>查看此前的邀请与答复</summary>
            {rounds.slice(0, -1).map((round) => (
              <div key={round.call}>
                <b>
                  第 {round.version} 版 · {round.reason}
                </b>
                {round.changes.map((item) => (
                  <div key={item.part}>
                    <p>
                      {item.part} · {names(item.peer)} ·{' '}
                      {current.get(item.part) === item
                        ? '沿用至今'
                        : '已替换 · ' + status(item, false)}
                    </p>
                    {current.get(item.part) !== item && (
                      <>
                        <p className="hr-meta">{item.request}</p>
                        {item.reply?.text && <pre tabIndex={0}>{item.reply.text}</pre>}
                      </>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </details>
        )}
      </section>
    )
  })
}
