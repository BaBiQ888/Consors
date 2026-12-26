import { useLayoutEffect, useRef, useState } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { callHarness, supportsEntryWork } from '../../platform/application/workspace'
import { knowledgeBinding, knowledgeProjects } from '../../employees/application/companyKnowledge'
import { activeStaff } from '../../../../shared/domain/office/journal'

type Reader = { owner: string; session: string }
type Source = { id: string; title: string; revision: string; project: string; version: string; readers: number; expires?: number }
type Catalog = { items: Source[]; readers: Reader[] }
type Mode = 'put' | 'delete' | 'revoke'
const labels = { put: '收录新版', revoke: '撤销全部读者', delete: '永久删除' }

function readCatalog(result: Catalog) {
  if (!Array.isArray(result?.items) || result.items.length > 32 ||
    !result.items.every((s) => typeof s?.title === 'string' && /^[a-f0-9]{32}$/.test(s.revision) &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(s.id) && typeof s.project === 'string' &&
      typeof s.version === 'string' && Number.isSafeInteger(s.readers) &&
      (s.expires === undefined || (Number.isSafeInteger(s.expires) && s.expires >= 0 && s.expires <= 8640000000000000))) ||
    !Array.isArray(result.readers) || !result.readers.every((r) =>
      typeof r?.owner === 'string' && typeof r.session === 'string')) throw Error()
  return result
}

export function ServerLibrary({ c }: { c: Company }) {
  const [catalog, show] = useState<Catalog>()
  const [busy, wait] = useState(false)
  const [message, tell] = useState('')
  const credential = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const [selected, select] = useState<Source>()
  const [mode, change] = useState<Mode>('put')
  const [id, identify] = useState('')
  const [title, name] = useState('')
  const [body, write] = useState('')
  const [owners, pick] = useState<string[]>([])
  const [projectId, limit] = useState('')
  const [approval, sign] = useState('')
  useLayoutEffect(() => () => request.current?.abort(), [])
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)

  const staff = activeStaff(c).filter((s) =>
    profileOf(s).tools.includes('cite_lines') && profileOf(s).model !== null &&
    catalog?.readers.some((r) => r.owner === s.id))
  const readers = catalog?.readers.filter((r) => owners.includes(r.owner) && staff.some((s) => s.id === r.owner)) ?? []
  const projects = knowledgeProjects(c)
  const expires = selected?.expires
  const project = projects.find((p) => p.id === projectId)
  const ready = mode !== 'put' || (/^[a-zA-Z0-9_-]{1,128}$/.test(id) && !!title.trim() &&
    !!body.trim() && body.split('\n').length <= 48 && readers.length > 0 && readers.length <= 16 &&
    readers.length === owners.length && (!projectId || !!project) && (!expires || expires > Date.now()))
  const version = JSON.stringify([mode, selected?.revision, id, title, body, readers, project?.key, expires])
  const current = useRef('')
  useLayoutEffect(() => { current.current = version })
  useLayoutEffect(() => { sign('') }, [version])
  if (!local || !supportsEntryWork()) return <p>请从本机服务打开工作台，再使用管理员凭据连接。离线知识台账可独立使用。</p>
  function reset(next?: Source, op: Mode = 'put') {
    select(next)
    change(op)
    identify(next?.id ?? '')
    name(next?.title ?? '')
    write('')
    pick([])
    limit(next?.project ?? '')
    sign('')
  }
  async function run(save: boolean) {
    const secret = credential.current?.value ?? ''
    if (!/^[a-f0-9]{64}$/.test(secret)) return tell('请输入本机管理员设置的 64 位小写十六进制凭据。')
    if (request.current || (save && (!ready || approval !== version))) return
    const controller = new AbortController()
    request.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
    const send = (input: object) => callHarness(c.id, { op: 'knowledgeAdmin', credential: secret, input }, signal)
    wait(true)
    tell('')
    sign('')
    let sent = false
    try {
      if (save) {
        const bound = project ? await knowledgeBinding(c.id, project) : null
        signal.throwIfAborted()
        if (current.current !== version) throw Error()
        const command = { op: mode, id, expected: selected?.revision ?? null, approved: true }
        sent = true
        const receipt = await send(mode === 'put'
          ? { ...command, title: title.trim(), body, readers, project: bound, ...(expires ? { expires } : {}) } : command)
        if (receipt?.id !== id || (mode === 'put' ? !/^[a-f0-9]{32}$/.test(receipt.revision)
          : receipt.status !== (mode === 'delete' ? 'deleted' : 'revoked'))) throw Error()
      }
      const result = readCatalog(await send({ op: 'list' }))
      signal.throwIfAborted()
      reset()
      show(result)
      tell(save ? '已更新服务端知识库。' : '目录已刷新。')
    } catch {
      if (controller.signal.aborted) return
      tell(sent ? '请刷新目录核对版本与权限，操作未自动重发。' : '连接失败，请检查知识库配置、管理凭据与本机服务版本。')
    } finally {
      request.current = null
      if (!controller.signal.aborted) wait(false)
    }
  }
  return (
    <section className="ws-card ws-stack" aria-label="服务端知识库管理">
      <h3>服务端知识库</h3>
      <small>仅本机管理员可用。需设置 CONSORS_KNOWLEDGE_DB 和 CONSORS_KNOWLEDGE_ADMIN_TOKEN。浏览器台账不会自动上传。离开此页会清空管理凭据与草稿。</small>
      <fieldset className="ws-stack" disabled={busy}>
        <label className="ws-field">管理凭据
          <input type="password" autoComplete="off" ref={credential} maxLength={64}
            onChange={() => { show(undefined); reset(); tell('') }} />
        </label>
        <div className="ws-row">
          <button type="button" className="ws-btn" onClick={() => void run(false)}>{catalog ? '放弃草稿并刷新目录' : '连接知识库'}</button>
          {catalog && <button type="button" className="ws-btn" onClick={() => {
            if (credential.current) credential.current.value = ''
            show(undefined); reset(); tell('')
          }}>断开连接</button>}
        </div>
        <small role="status">{busy ? '正在核对…' : message}</small>
        {catalog && <>
          <strong>本公司 · {catalog.items.length} / 32 份</strong>
          {catalog.items.map((s) => (
            <div className="ws-card ws-stack" key={s.id}>
              <strong>{s.title} · {s.id}</strong>
              <small>版本 {s.revision.slice(0, 8)} · {s.readers ? s.readers + ' 位读者' : '已撤权'} · {s.project ? '项目 ' + s.project + ' / ' + s.version.slice(0, 8) : '不限项目'}</small>
              {!!s.expires && <small>{s.expires <= Date.now() ? '已过期' : '授权截止'} · {new Date(s.expires).toLocaleString()}</small>}
              <div className="ws-row">
                {(['put', 'revoke', 'delete'] as const).map((op) =>
                  <button key={op} type="button" className="ws-btn" disabled={op === 'revoke' && !s.readers}
                    onClick={() => reset(s, op)}>{labels[op]}</button>)}
              </div>
            </div>
          ))}
          <strong>{selected ? labels[mode] + ' · ' + selected.title : '新增资料'}</strong>
          {selected && <button type="button" className="link" onClick={() => reset()}>取消并返回新增</button>}
          {mode === 'put' && <>
            <label className="ws-field">资料编号（字母、数字、下划线或短横线）
              <input aria-label="服务端资料编号" value={id} disabled={!!selected} maxLength={128} onChange={(e) => identify(e.target.value)} />
            </label>
            <label className="ws-field">标题<input aria-label="服务端标题" value={title} maxLength={80} onChange={(e) => name(e.target.value)} /></label>
            <label className="ws-field">完整原文 · {body.length} / 4096 字，最多 48 行
              <textarea aria-label="服务端原文" rows={6} value={body} maxLength={4096} onChange={(e) => write(e.target.value)} />
            </label>
            <label className="ws-field">项目范围
              <select value={projectId} onChange={(e) => limit(e.target.value)}>
                <option value="">所选读者的全部获准工作</option>
                {projectId && !project && <option value={projectId} disabled>原项目不可用，请重新选择</option>}
                {projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            {!!expires && <small>保留原期限 · {new Date(expires).toLocaleString()}。续期或修改期限请使用公司助手。</small>}
            <strong>指定读者 · {readers.length} / 16</strong>
            <small>仅列出已有会话且具备模型和原文核查权限的在岗员工。更新需重填原文并重新授权。</small>
            {staff.map((s) => <label key={s.id}>
              <input type="checkbox" checked={owners.includes(s.id)}
                disabled={owners.length >= 16 && !owners.includes(s.id)}
                onChange={(e) => pick(e.target.checked ? [...owners, s.id] : owners.filter((x) => x !== s.id))} />
              {s.name} · {s.dept}
            </label>)}
          </>}
          <label><input type="checkbox" checked={approval === version} disabled={!ready}
            onChange={(e) => sign(e.target.checked ? version : '')} />
            {mode === 'put' ? '确认收录并允许所选员工模型按范围读取，旧引用将失效' :
              mode === 'revoke' ? '确认撤销所有读者，保留原文' : '确认永久删除原文及授权，无法撤回已发送的内容'}
          </label>
          <button type="button" className="ws-primary" disabled={!ready || approval !== version}
            onClick={() => void run(true)}>确认{selected ? labels[mode] : '新增资料'}</button>
        </>}
      </fieldset>
    </section>
  )
}
