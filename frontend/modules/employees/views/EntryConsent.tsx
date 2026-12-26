import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { entryBudgetTarget } from '../../../../shared/contracts/work-status'
import type { WorkOrigin } from '../../../../shared/contracts/handoff'
import type { Company } from '../../../../shared/domain/office/model'
import { uid } from '../../../../shared/domain/office/journal'
import { pluginSelectionIssue } from '../../tools/application/plugins'
import { autonomousTurnLimit } from '../application/executionPolicy'
import { currentModel, gateway, type ModelInfo } from '../application/pi'
import { hosted, remaining } from '../../platform/application/duty'
import { callHarness } from '../../platform/application/workspace'
import { automaticPairs, marker68, toolSelectionKey, useToolRevision } from '../hooks/harnessClient'
import { useMemoryIndex } from '../hooks/useMemoryIndex'
import type { ExperienceGrant } from '../hooks/useExperience'
import { ExperienceChoice } from './ExperienceDesk'
import { MemoryChoice } from './MemoryChoice'
import { readEntry, supportsEntries } from '../hooks/entryClient'
import {
  clearPending,
  entryRoster,
  pair,
  pendingId,
  rememberPending,
  toggle,
  useEntrySessions,
  type EntryOrder,
} from '../hooks/entryConsent'

export type { EntryOrder }
type Props = {
  c: Company
  owner: string
  origin: WorkOrigin
  goal: string
  material?: string
  members?: string[]
  officePartner?: string
  fixedGoal?: boolean
  follow?: { id: string; deliveryVersion?: string }
  blocked?: string
  canWrite?: () => boolean
  onSubmitted: (id: string, reconciled?: boolean) => void
  schedule?: { summary: string; submit: (order: EntryOrder) => Promise<void> }
}
const invalid = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u

// An order is local to one source revision. Only its opaque pending id may
// survive a change of view. Never carry roster, tools or text to a new origin.
export function EntryConsent(props: Props) {
  const { c, owner, origin, members, schedule } = props
  if (!hosted() || !supportsEntries()) return null
  const key = JSON.stringify([c.id, origin.kind, origin.id, origin.topic])
  const draft = JSON.stringify([key, owner, members, !!schedule])
  return <Consent key={draft} {...props} scope={key} />
}

function Consent(props: Props & { scope: string }) {
  const { c, owner, origin, material = '', members, blocked, onSubmitted, schedule, scope } = props
  const { follow } = props
  const [feedback, comment] = useState('')
  const [includeDraft, allowDraft] = useState(false)
  const [goal, setGoal] = useState(props.goal)
  const [content, setContent] = useState(material)
  const [attach, include] = useState(!!schedule || !!follow)
  const { officePartner } = props
  function rosterIds() {
    // A room prepares the draft. Sending still requires this order's consent.
    const room = origin.kind === 'team' && c.m21?.projectRooms?.find(r => r.project === origin.id)
    if (room && !schedule && !follow && members && room.members.includes(owner))
      return [owner, ...room.members.filter(id => id !== owner && members.includes(id))]
    return !schedule && officePartner && officePartner !== owner && members?.includes(officePartner)
      ? [owner, officePartner]
      : [owner]
  }
  const [selected, select] = useState(rosterIds)
  const [permissions, permit] = useState<string[]>([])
  const [consent, sign] = useState<{ signature: string; model: ModelInfo }>()
  const [warning, warn] = useState('')
  const [busy, work] = useState(false)
  const [id, renew] = useState(() => (schedule ? origin.id : uid()))
  const [pending, mark] = useState(() => {
    if (schedule) return ''
    try {
      return pendingId(scope) || ''
    } catch {
      return ''
    }
  })
  const alive = useRef(true)
  const lock = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  // Changes in the source form invalidate this grant. Do not restart the
  // session read on every keystroke if the selected roster stays the same.
  useLayoutEffect(() => {
    setGoal(props.goal)
    setContent(material)
    include(!!schedule || !!follow)
    select(rosterIds())
    permit([])
    sign(undefined)
  }, [owner, officePartner, props.goal, material, origin.version, schedule?.summary])
  const source = attach ? content : ''
  const snapshot = () => entryRoster(c, members, selected, permissions, !!schedule)
  let roster: ReturnType<typeof snapshot> | undefined
  try {
    roster = snapshot()
  } catch {
    // Never use a fallback roster after a plugin or employee record fails validation.
  }
  const { candidates = [], employees = [], routes = [], grants = [], tools = [] } = roster ?? {}
  const revision = useToolRevision(c.id)
  const definitions = toolSelectionKey(tools)
  // A reinstalled grant can keep its public id. Forget previous ticks even
  // if an administrator later selects the very same person again.
  useLayoutEffect(() => {
    if (schedule) return
    permit(automaticPairs(tools))
    sign(undefined)
  }, [revision, definitions, !!schedule, origin.version, props.goal, material, JSON.stringify(selected)])
  const eligible = employees.length === selected.length && routes.every((route) => !!route.alias)
  const { sessions, error, refresh } = useEntrySessions(c.id, selected, !pending && eligible)
  const preferences = employees.map(({ id }) => ({
    owner: id,
    text: sessions?.find((s) => s.owner === id)?.preference || '',
  }))
  const readers = schedule ? [] : (sessions ?? []).filter((s) =>
    typeof s.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s.id))
  const readScope = JSON.stringify([scope, id, origin.version, props.goal, material, selected, routes,
    readers.map((s) => [s.owner, s.id])])
  const [access, setAccess] = useState<{ scope: string; experience: ExperienceGrant[] }>()
  const reviewing = !!readers.length && access?.scope === readScope
  const experience = reviewing ? access.experience : []
  const names = (worker: string) => employees.find((e) => e.id === worker)?.name || worker
  const memory = useMemoryIndex({
    company: c.id, draftKey: readScope, scope, cycle: 0, enabled: reviewing, optIn: true,
    members: readers.map((s) => ({ owner: s.owner, session: s.id })),
  })
  useLayoutEffect(() => {
    if (access && !reviewing) {
      setAccess(undefined)
      sign(undefined)
    }
  }, [access, reviewing])
  const order: EntryOrder = {
    id,
    engine: 'model',
    owner,
    employees,
    goal,
    limit: autonomousTurnLimit,
    source,
    grants,
    ...(memory.grants.length ? { memories: memory.grants } : {}),
    ...(experience.length ? { experience } : {}),
    preferences,
    routes,
    origin,
    approved: true,
  }
  const action = follow?.deliveryVersion
    ? { op: 'rework', reworkOf: follow.id, deliveryVersion: follow.deliveryVersion, feedback: feedback.trim(),
        ...(includeDraft ? { includeDraft: true } : {}) }
    : follow ? { op: 'continue', continuedFrom: follow.id } : { op: 'submit' }
  const signature = JSON.stringify([order, schedule?.summary, action])
  function problem() {
    if (blocked) return blocked
    if (follow?.deliveryVersion && (!feedback.trim() || invalid.test(feedback))) return '请填写返工反馈。'
    if (follow && !follow.deliveryVersion && !source.trim()) return '请填写补充后的完整资料。'
    if (memory.issue) return memory.issue
    if (!roster) return '请先核对员工配置和插件目录。'
    if (!schedule && !origin.version) return '工作来源尚未核对。'
    if (employees.length !== selected.length) return '员工已离岗、停用或不在本单范围内。'
    if (!gateway()) return '请在本机服务配置模型并重启。'
    if (routes.some((r) => !r.alias)) return '请核对参与人的模型和自主接单权限。'
    if (!sessions) return error || '正在核对员工偏好…'
    if (!goal.trim() || goal.length > 1200 || invalid.test(goal))
      return '请填写 1 至 1,200 字的目标。'
    if (source.length > 12000 || invalid.test(source)) return '请核对资料，限 12,000 字。'
    if (grants.length > 16) return '每单最多选择 16 项工具。'
    const dependencyIssue = pluginSelectionIssue(grants)
    if (dependencyIssue) return dependencyIssue
    // A new schedule already has a budget key before the server issues its version.
    const target = schedule ? origin.id : entryBudgetTarget(origin)
    if (!remaining(c, target)) return '本单模型额度不足，请在秘书简报核对公司及项目预算。'
    return ''
  }
  const issue = problem()
  const approved =
    !!consent && !issue && consent.signature === signature && currentModel(consent.model)
  useEffect(() => {
    if (!approved) sign(undefined)
  }, [approved])

  function complete(accepted: string, reconciled = false) {
    if (!schedule) {
      renew(uid())
      select([owner])
      permit(automaticPairs(tools))
      include(false)
    }
    onSubmitted(accepted, reconciled)
  }

  async function submit() {
    if (lock.current || !approved || !consent || pending) return
    lock.current = true
    work(true)
    warn('')
    sign(undefined)
    let sent = false
    try {
      if (props.canWrite && !props.canWrite()) throw Error('当前页面没有派工权限。')
      const fresh = snapshot()
      const current = {
        ...order,
        employees: fresh.employees,
        routes: fresh.routes,
        grants: fresh.grants,
      }
      if (
        !supportsEntries() ||
        !currentModel(consent.model) ||
        JSON.stringify([current, schedule?.summary, action]) !== consent.signature
      )
        throw Error('员工、模型或工具已变化，请重新核对。')
      localStorage.setItem(marker68(c.id), '1')
      if (schedule) {
        await schedule.submit(order)
      } else {
        rememberPending(scope, id)
        sent = true
        const ack = await callHarness(c.id, { ...order, ...action }, AbortSignal.timeout(10000))
        if (ack?.accepted !== true || ack.id !== id ||
            (follow && (follow.deliveryVersion ? ack.reworkOf : ack.continuedFrom) !== follow.id)) throw Error('接单回执不匹配。')
        clearPending(scope, id)
      }
      sent = false
      if (alive.current) complete(id)
    } catch (e) {
      if (alive.current) {
        if (sent) mark(id)
        warn((e as Error).message || '未能核对本次授权。')
      }
    } finally {
      lock.current = false
      if (alive.current) work(false)
    }
  }

  async function checkPending() {
    if (!pending || lock.current) return
    lock.current = true
    work(true)
    try {
      const result = await readEntry(c.id, origin, { id: pending })
      if (!alive.current) return
      const received = result.items.some((item) => item.id === pending)
      if (!received && (result.unchanged || result.items.length || result.more))
        throw Error('无法确认接单状态。')
      clearPending(scope, pending)
      mark('')
      if (received) {
        warn('')
        complete(pending, true)
      } else {
        renew(pending)
        warn('暂未查到该单。如需再试，请重新授权，提交仍沿用原编号。')
      }
    } catch {
      if (alive.current) warn('暂时无法核对接单状态，请稍后再查。')
    } finally {
      lock.current = false
      if (alive.current) work(false)
    }
  }

  return (
    <section className="ws-stack" aria-label="本次自主授权">
      {warning && (
        <p className="ws-alert" role="alert">
          {warning}
        </p>
      )}
      {pending ? (
        <>
          <p role="status">
            接单结果未知，请先核对原单 <code>{pending}</code>。不会自动重发。
          </p>
          <button type="button" className="ws-btn" disabled={busy} onClick={checkPending}>
            核对接单
          </button>
        </>
      ) : (
        <>
          {follow && <small>新单单独授权和计费。原单资料与工具不会自动转交，请在下方填写本次完整资料。</small>}
          {follow?.deliveryVersion && (
            <>
              <label className="ws-field">返工反馈
                <textarea aria-label="返工反馈" value={feedback} rows={3} maxLength={800}
                  disabled={busy} onChange={(e) => comment(e.target.value)} />
              </label>
              <label><input type="checkbox" checked={includeDraft} disabled={busy}
                onChange={(e) => allowDraft(e.target.checked)} />允许负责人按需查阅本版旧稿</label>
            </>
          )}
          {schedule && <strong>{schedule.summary}</strong>}
          <label className="ws-field">
            工作目标
            <textarea
              aria-label="自主工作目标"
              rows={2}
              value={goal}
              disabled={busy}
              readOnly={!!schedule || props.fixedGoal}
              onChange={(e) => setGoal(e.target.value)}
            />
          </label>
          {!schedule && !!material && (
            <label>
              <input
                type="checkbox"
                aria-label="附带本次资料"
                checked={attach}
                disabled={busy}
                onChange={(e) => include(e.target.checked)}
              />
              附带本次资料（{content.length} 字）
            </label>
          )}
          {attach && (
            <label className="ws-field">
              仅将以下资料交给参与人
              <textarea
                aria-label="本次自主资料"
                rows={4}
                value={content}
                disabled={busy}
                readOnly={!!schedule}
                onChange={(e) => setContent(e.target.value)}
              />
            </label>
          )}
          {!schedule && candidates.some((s) => s.id !== owner) && (
            <div className="ws-row">
              <strong>可协作的同事</strong>
              {candidates
                .filter((p) => p.id !== owner)
                .map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      aria-label={'允许' + p.name + '参与本单'}
                      disabled={busy || (selected.length >= 8 && !selected.includes(p.id))}
                      checked={selected.includes(p.id)}
                      onChange={() => {
                        select(toggle(selected, p.id))
                        permit([])
                      }}
                    />
                    {p.name}
                  </label>
                ))}
            </div>
          )}
          {!schedule && selected.length > 1 && (
            <small>
              员工可查看本单成员和工作进度。直接委派或复核会共享本单资料。若先发协作邀请，对方可拒绝或另提建议，接受后才能在该分项查阅资料。同事回应也可能产生费用。
            </small>
          )}
          {employees.map((e, i) => (
            <div key={e.id} className="ws-stack">
              <strong>
                {e.id === owner ? '负责人' : '可协作'} · {e.name} · {e.role}
              </strong>
              <details>
                <summary>模型 · {routes[i].model || '模型不可用'}</summary>
                <small>服务地址 · {routes[i].destination}</small>
              </details>
              {e.profile.system && <small>岗位说明 · {e.profile.system}</small>}
              {preferences[i].text && <small>已确认偏好 · {preferences[i].text}</small>}
            </div>
          ))}
          {!!readers.length && (
            <label>
              <input type="checkbox" aria-label="选择本单记忆和经验" checked={reviewing} disabled={busy}
                onChange={(e) => {
                  sign(undefined)
                  setAccess(e.target.checked ? { scope: readScope, experience: [] } : undefined)
                }} />
              选择本单记忆和经验
            </label>
          )}
          {reviewing && (
            <div className="ws-stack">
              <MemoryChoice index={memory} names={names} busy={busy} onChange={() => sign(undefined)} />
              <small>每人可另选一条已确认经验，内容可能发给本人的模型。更换参与人后需重新选择。</small>
              {readers.map((s) => (
                <ExperienceChoice key={s.id} company={c.id} session={s} name={names(s.owner)} busy={busy}
                  value={experience.find((g) => g.owner === s.owner)?.id || ''}
                  choose={(value) => {
                    sign(undefined)
                    const next = experience.filter((g) => g.owner !== s.owner)
                    if (value) next.push({ owner: s.owner, session: s.id, id: value })
                    setAccess({ scope: readScope, experience: next })
                  }} />
              ))}
            </div>
          )}
          {!!tools.length && (
            <details open={tools.some((g) => g.kind === 'local')}>
              <summary>选用扩展工具 · 已选 {grants.length} 项</summary>
              <small>持续授权已自动勾选，可按单取消。勾选后仅供指定员工在本单按需使用。内置工具处理本单文字，导入的技能提供指引，MCP 每次调用都需要你确认。</small>
              {tools.map((g) => (
                <div key={g.id} className="ws-stack">
                  <strong>
                    {g.item.name} · {g.kind === 'local' ? '内置工具' :
                      g.kind === 'mcp' ? 'MCP' : g.kind === 'skill' ? '技能指引' : '插件'}
                  </strong>
                  <small>{g.about}</small>
                  <details>
                    <summary>核对定义</summary>
                    <pre>{JSON.stringify(g.item, null, 2)}</pre>
                  </details>
                  {employees
                    .filter((p) => g.owners.includes(p.id))
                    .map((e) => {
                      const k = pair(g.id, e.id)
                      return (
                        <label key={k}>
                          <input
                            type="checkbox"
                            aria-label={g.item.name + '授权给' + e.name}
                            disabled={busy}
                            checked={permissions.includes(k)}
                            onChange={() => permit(toggle(permissions, k))}
                          />
                          {g.item.name}授权给{e.name}
                        </label>
                      )
                    })}
                </div>
              ))}
            </details>
          )}
          <small className="ws-muted">
            员工会根据进展自主执行，可能多次调用模型并产生费用。模型会收到目标、岗位说明、已确认偏好、获准工具和本单观察，
            可按需查阅本单资料{selected.length > 1 && '、委派或请求复核'}
            。{memory.grants.length || experience.length
              ? '仅允许本人按需查阅所选记忆或经验，不附带其他会话记录。'
              : '本单不附带长期记忆或其他会话记录。'}
            {grants.some((g) => g.kind === 'mcp') && 'MCP 操作仍需逐次确认。'}
          </small>
          {issue && <p role="status">{issue}</p>}
          {error && (
            <button type="button" className="ws-btn" onClick={refresh}>
              重新核对偏好
            </button>
          )}
          <label>
            <input
              type="checkbox"
              aria-label="授权本次自主工作"
              disabled={!!issue || busy}
              checked={approved}
              onChange={(e) => {
                const model = gateway()
                sign(e.target.checked && model ? { signature, model } : undefined)
              }}
            />
            我已核对参与人、模型、资料和费用范围，授权{schedule ? '本计划' : '本单'}
          </label>
          <button type="button" className="ws-btn" disabled={!approved || busy} onClick={submit}>
            {busy ? '正在提交…' : schedule ? '授权并创建自主计划' : follow?.deliveryVersion ? '授权并退回返工' : follow ? '授权并补料续办' : '授权并自主执行'}
          </button>
        </>
      )}
    </section>
  )
}
