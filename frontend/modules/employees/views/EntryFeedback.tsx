import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import { employeeVersion } from '../application/entryActor'
import { currentModel, gateway, type ModelInfo } from '../application/pi'
import { EntryContext, type EntryItem } from '../hooks/entryClient'
import { canReadWait, readWait, sendEvidence, validEvidence, type EntryWait } from '../hooks/entryFeedback'

type Props = {
  c: Company
  item: EntryItem
  refresh: () => void
  notify: (message: string) => void
}

export function EntryFeedback(props: Props) {
  const { c, item } = props
  if (!canReadWait(item)) return null
  const staff = c.staff.find((s) => s.id === item.owner)
  let actor: string
  let model: ModelInfo | null | undefined
  try {
    actor = employeeVersion(c, item.owner, item.origin.kind)
    model = staff && gateway(staff, 'draft_markdown')
  } catch {
    return <small>请先核对员工配置。</small>
  }
  if (!staff || !actor || !model) return <small>请先核对员工及模型权限。</small>
  const key = JSON.stringify([actor, item.id, item.origin.version, item.updated, item.wake?.expires,
    item.wake?.quiet, model.model, model.destination])
  return <Evidence key={key} {...props} name={staff.name} model={model} actor={actor} />
}

function Evidence({ c, item, refresh, notify, name, model, actor }: Props & {
  name: string; model: ModelInfo; actor: string
}) {
  const { canWrite } = useContext(EntryContext)
  const [wait, setWait] = useState<EntryWait>()
  const [draft, edit] = useState('')
  const [approved, approve] = useState<ModelInfo>()
  const [busy, work] = useState(false)
  const [warning, warn] = useState('')
  const [sent, finish] = useState(false)
  const flight = useRef<AbortController | null>(null)
  const eventId = useRef('')
  const valid = validEvidence(draft)
  useLayoutEffect(() => () => flight.current?.abort(), [])
  useLayoutEffect(() => {
    if (!wait) return
    const timer = setTimeout(() => {
      setWait(undefined)
      edit('')
      approve(undefined)
      warn('等待已到期，请刷新进度。')
    }, Math.max(0, wait.expires - Date.now()))
    return () => clearTimeout(timer)
  }, [wait])

  async function act() {
    if (flight.current || sent) return
    if (wait && (!approved || !valid)) return
    const controller = new AbortController()
    flight.current = controller
    work(true)
    warn('')
    approve(undefined)
    try {
      if ((canWrite && !canWrite()) || !currentModel(approved ?? model) ||
        employeeVersion(c, item.owner, item.origin.kind) !== actor || !canReadWait(item)) {
        setWait(undefined)
        edit('')
        warn('来源或授权已变化，请先刷新进度。')
        return
      }
      if (!wait) {
        const request = await readWait(c.id, item, controller.signal)
        if (!controller.signal.aborted && currentModel(model) && (!canWrite || canWrite()))
          setWait(request)
        else if (!controller.signal.aborted) warn('授权已变化，请先刷新进度。')
        return
      }
      // A lost response must not silently authorize another observation.
      eventId.current ||= crypto.randomUUID()
      const duplicate = await sendEvidence(c.id, item, wait, eventId.current, draft, controller.signal)
      if (controller.signal.aborted) return
      finish(true)
      edit('')
      setWait(undefined)
      notify(duplicate ? '本次补证已收到，没有重复提交。' :
        wait.quiet ? '已收证据，仍处于静默状态。请在工作单恢复唤醒。' : '已收证据，员工将根据新材料继续判断。')
      refresh()
    } catch {
      if (!controller.signal.aborted) {
        warn(wait ? '补证结果待核对，请先查看工作单。未自动重发。' : '无法核对等待项，请刷新进度或查看工作单。')
        refresh()
      }
    } finally {
      if (!controller.signal.aborted) {
        flight.current = null
        work(false)
      }
    }
  }

  if (sent) return null
  return (
    <section className="ws-stack" aria-label={name + '的本单补证'} data-unsaved={!!draft}>
      {!wait ? (
        <div className="entry-tools">
          <button type="button" className="ws-btn" disabled={busy} onClick={() => void act()}>
            {busy ? '正在核对…' : '查看问题并补证'}
          </button>
        </div>
      ) : (
        <>
          <p>员工提问 · {wait.reason}</p>
          {wait.quiet && <small>当前已静默，补证后需在工作单恢复唤醒。</small>}
          <label className="ws-field">
            给{name}补充证据 · {draft.length} / 1,200
            <textarea maxLength={1200} value={draft} disabled={busy}
              onChange={(e) => {
                edit(e.target.value)
                approve(undefined)
                eventId.current = ''
                warn('')
              }}
            />
          </label>
          {draft && !valid && <small role="alert">请填写有效证据，最多 1,200 字。</small>}
          <label>
            <input type="checkbox" aria-label="确认本单补证" checked={!!approved}
              disabled={!valid || busy} onChange={(e) => approve(e.target.checked ? model : undefined)} />
            已核对证据，允许{name}在本单使用 {model.model} 处理，接收方为 {model.destination}。
            每次等待仅收一次，后续决策沿用本单额度，可能计费。
          </label>
          <div className="entry-tools">
            <button type="button" className="ws-primary" disabled={!approved || !valid || busy}
              onClick={() => void act()}>提交证据</button>
            <button type="button" className="link" disabled={busy} onClick={() => {
              setWait(undefined)
              edit('')
              approve(undefined)
              eventId.current = ''
              warn('')
            }}>取消填写</button>
          </div>
        </>
      )}
      {warning && <p role="alert">{warning}</p>}
    </section>
  )
}
