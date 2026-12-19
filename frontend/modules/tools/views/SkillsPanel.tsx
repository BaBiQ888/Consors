import { useEffect, useRef, useState } from 'react'
import {
  Blocks,
  Check,
  ChevronRight,
  FileText,
  Globe2,
  ListChecks,
  Plug,
  ShieldCheck,
  Table2,
  Upload,
  Wrench,
} from 'lucide-react'
import { callTools, type ModuleProps } from '../../platform/application/workspace'
import { gateway } from '../../employees/application/pi'
import {
  authorize,
  adapterExample,
  adapterHelp,
  type LocalAdapter,
  connectorItem,
  fillSkill,
  inspectRevision,
  install,
  localCatalog,
  parseSkill,
  plainPage,
  recordTool,
  revisionChanges,
  runLocalTool,
  sameTool,
  setGrant,
  uninstall,
  type Connector,
  type Definition,
  type Spec,
} from '../../../../shared/domain/tools/skills'

const tags = { local: '内置', web: '网页', app: '应用', mcp: 'MCP', skill: '指令' }
const icons: Record<string, typeof Wrench> = {
  actions: ListChecks,
  mask: ShieldCheck,
  table: Table2,
  html: Globe2,
  web: Globe2,
  app: Plug,
  mcp: Blocks,
  skill: FileText,
}
const samples: Record<string, string> = {
  actions: '阿言负责周四提交首稿。\n阿禾周五前交付封面。\n客户照片尚未授权，存在延期风险。',
  mask: '联络示例（虚构）\n电话 138 0000 0000\n邮箱 demo@example.com',
  table: '项目\t负责人\t状态\n首稿\t阿言\t待审\n封面\t阿禾\t完成',
  html: '<article><h1>本周简报</h1><p>设计组已提交封面。</p><p>编辑组明早校对。</p></article>',
}
type Request = {
  id: string
  key: string
  owner: string
  company: string
  tool: string
  input: object
  schema?: string
}
type Draft = { id: string; owner: string; input: string }
type LocalFile = { name: string; group: string; duplicate: boolean; sha256: string }
const deliveryPath = (file: LocalFile) => '.consors/tool-deliveries/' + file.group + '/' + file.name
type Review = {
  target: string
  summary: string
  body: string
  request?: Request
  nonce?: string
  adapter?: LocalAdapter
}
const message = (e: unknown) => (e instanceof Error ? e.message : '操作未完成')

export default function M14(props: ModuleProps) {
  const { c, mutate, duty } = props
  const installed = c.m14?.installed || []
  const [selection, select] = useState<Definition>(installed[0]?.item || localCatalog[0])
  const [tab, setTab] = useState<'store' | 'mine' | 'connect'>(installed.length ? 'mine' : 'store')
  const [connectors, setConnectors] = useState<Connector[]>()
  const [checks, setChecks] = useState<Record<string, string>>({})
  const [draft, setDraft] = useState<Draft>()
  const [tools, setTools] = useState<Record<string, Definition[]>>({})
  const [incoming, setIncoming] = useState<Definition>()
  const [review, setReview] = useState<ReturnType<typeof inspectRevision>>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const candidate =
    (tab === 'store' && selection.type === 'skill') ||
    (tab === 'connect' && selection.type === 'mcp')
  const match = candidate
    ? installed.find((g) => sameTool(g.item, selection))
    : installed.find((g) => g.item.id === selection.id)
  const update = candidate && match && revisionChanges(match.item, selection).length ? match : undefined
  const grant = update ? undefined : match
  const item = grant?.item || selection
  const owners = grant?.issuer === c.id ? grant.owners : []
  const [remove, setRemove] = useState(false)
  const catalog =
    incoming && !installed.some((x) => x.item.id === incoming.id)
      ? [incoming, ...localCatalog]
      : localCatalog
  const items = tab === 'mine' ? installed.map((g) => g.item) : catalog
  const [busy, setBusy] = useState(false)
  const locked = busy || pending
  const local = connectors?.find((x) => 'key' in item && x.key === item.key)?.adapter
  const archiveKey = connectors?.find((x) => x.adapter === 'archive')?.key
  const archive = installed.find(
    (g) => g.issuer === c.id && g.item.type === 'app' && g.item.key === archiveKey,
  )
  function show(v: Definition) {
    setDraft(undefined)
    setReview(undefined)
    select(v)
    setError('')
    setRemove(false)
  }
  function inspect(id: string, next?: Definition) {
    try {
      setReview(inspectRevision(c, id, next))
      setRemove(false)
      setError('')
    } catch (e) {
      setError(message(e))
    }
  }
  function confirmRevision() {
    if (!review) return
    if (props.canWrite && !props.canWrite()) {
      setReview(undefined)
      setError('存档已有更新，请重新载入后核对版本。')
      return
    }
    if (mutate((live) => review.confirm(live, true), '工具已' + review.action + '，请重新分配权限')) {
      setIncoming(undefined)
      setTab('mine')
      show(review.after)
    } else {
      setReview(undefined)
      setError('未保存变更，请核对当前版本、员工名单与存储空间。')
    }
  }
  function switchTab(next: typeof tab) {
    setTab(next)
    show(next === 'mine' ? installed[0]?.item || localCatalog[0] : catalog[0])
  }
  async function discover(connector?: Connector) {
    if (request.current) return
    // A failed refresh must not leave a previously discovered tool installable.
    if (tab === 'connect') show(localCatalog[0])
    const ctrl = new AbortController()
    request.current = ctrl
    setPending(true)
    setError('')
    try {
      if (connector) {
        if (props.canWrite && !props.canWrite()) throw Error('存档已有更新，请先解决冲突。')
        const key = connector.key
        const isMcp = connector.type === 'mcp'
        const start = Date.now()
        setChecks((x) => ({ ...x, [key]: '' }))
        if (isMcp) setTools((x) => ({ ...x, [key]: [] }))
        const res = await callTools(
          { action: isMcp ? 'list' : 'probe', id: connector.id, key, confirm: true },
          ctrl.signal,
        )
        const tip = isMcp
          ? 'MCP 目录 · 匹配 ' + res.tools.length + ' 项'
          : 'HTTP ' + res.status + ' · 已响应'
        setChecks((x) => ({ ...x, [key]: tip + ' · ' + (Date.now() - start) + ' ms' }))
        if (isMcp) {
          const discovered = res.tools.map((s: Spec) => connectorItem(connector, s)) as Definition[]
          setTools((x) => ({ ...x, [key]: discovered }))
          if (discovered.length) show(discovered[0])
        }
      } else {
        setConnectors(undefined)
        setChecks({})
        setTools({})
        const res = await callTools({ action: 'catalog' }, ctrl.signal)
        setConnectors(res.connectors)
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        if (connector) setChecks((x) => ({ ...x, [connector.key]: '未通过检查' }))
        setError(message(e))
      }
    } finally {
      setPending(false)
      request.current = null
    }
  }
  const button = (v: Definition) => {
    const Icon = icons[v.id] || icons[v.type] || Wrench
    const added = installed.find((x) => sameTool(x.item, v))
    const changed = added && revisionChanges(added.item, v).length > 0
    const count =
      added?.issuer === c.id ? c.staff.filter((s) => added.owners.includes(s.id)).length : 0
    return (
      <button
        key={v.id}
        className="m14-choice"
        aria-pressed={selection.id === v.id}
        disabled={locked}
        onClick={() => show(v)}
      >
        <Icon size={18} />
        <span>
          <b>{v.name}</b>
          <small>
            {tags[v.type]} · {changed ? '可更新' : added ? '已安装 · ' + count + ' 人' : '待安装'}
          </small>
        </span>
        <ChevronRight size={15} />
      </button>
    )
  }
  return (
    <div className="ws-stack m14">
      <div className="ws-row m14-head">
        <div className="m14-tabs">
          {(['store', 'mine', 'connect'] as const).map((k) => (
            <button key={k} disabled={locked} onClick={() => switchTab(k)} aria-pressed={tab === k}>
              {k === 'store'
                ? '技能目录'
                : k === 'mine'
                  ? '已安装 ' + installed.length
                  : '外部连接'}
            </button>
          ))}
        </div>
        <label className="ws-btn m14-file">
          <Upload size={15} /> 导入 SKILL.md
          <input
            type="file"
            accept=".md,text/markdown"
            disabled={locked}
            aria-label="导入 SKILL.md"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try {
                if (file.size > 64000) throw Error('技能文件过大，请精简至 64 KB 以内')
                const next = parseSkill(await file.text())
                setIncoming(next)
                setTab('store')
                show(next)
              } catch (err) {
                setError(message(err))
              }
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="m14-warn">
          {error}
        </p>
      )}
      <div className="m14-layout">
        <div role="group" aria-label="工具列表" className="ws-stack m14-rail">
          {tab !== 'connect' && items.map(button)}
          {tab === 'store' && <small>安装后按员工分配。导入指令会先展示全文，不执行脚本。</small>}
          {tab === 'mine' && !installed.length && (
            <small>还没有安装工具，先从右侧试用第一项。</small>
          )}
          {tab === 'connect' && (
            <>
              <small>只显示本机配置的网页、应用与 MCP 服务。获取配置不会访问外部。</small>
              <button className="ws-btn" disabled={locked || !duty} onClick={() => discover()}>
                {pending ? '正在读取…' : '读取本机配置'}
              </button>
              {!duty && <small>请在完整运行包目录执行 make tools 启动本机工具服务。</small>}
              {duty && !connectors?.some((x) => x.adapter) && (
                <small>试用本机工具可用 npm run tools 启动服务。自定义连接见 docs/M14.md。</small>
              )}
              {connectors?.map((conn) => (
                <div key={conn.key} className="m14-connector ws-stack">
                  <strong>{conn.label}</strong>
                  <small>
                    {conn.origin} · {conn.id}
                  </small>
                  {conn.type !== 'mcp' ? (
                    <>
                      <button className="ws-btn" disabled={locked} onClick={() => discover(conn)}>
                        检查连接
                      </button>
                      <small>
                        {conn.type === 'web' ? 'HEAD' : 'OPTIONS'}{' '}
                        检查，不发送工作资料。服务不支持时检查可能失败。
                      </small>
                      {button(connectorItem(conn))}
                    </>
                  ) : (
                    <>
                      <button className="ws-btn" disabled={locked} onClick={() => discover(conn)}>
                        连接并读取 MCP 目录
                      </button>
                      <small>会连接上方服务，不发送工作资料。</small>
                      {tools[conn.key]?.map(button)}
                    </>
                  )}
                  {checks[conn.key] && (
                    <small className="m14-probe" role="status">
                      {checks[conn.key]}
                    </small>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
        {review ? (
          <section className="ws-card ws-stack" aria-label="工具版本核对">
            <h3>{review.action}「{review.before.name}」</h3>
            <strong>变更内容 · {review.changes.join('、')}</strong>
            <div className="m14-versions">
              {[review.before, review.after].map((v, index) => (
                <div className="ws-stack" key={index}>
                  <b>{index === 0 ? '当前版本' : review.action + '后'}</b>
                  <p>{v.about}</p>
                  {v.type === 'skill' && <pre tabIndex={0}>{v.body}</pre>}
                  {v.type === 'mcp' && (
                    <>
                      <small>连接 {v.connector} · 配置标识 {v.key.slice(0, 12)}</small>
                      <pre tabIndex={0}>{v.schema}</pre>
                    </>
                  )}
                </div>
              ))}
            </div>
            <p role="status" className="m14-warn">
              将收回所有员工对此工具的权限，请重新分配。{review.action === '更新'
                ? '仅保留当前版本供一次回退。'
                : '回退后不再保留被替换的版本。'}
              {review.after.type === 'mcp'
                ? '只修改本机定义。调用前仍需核对当前服务、参数和本次授权。'
                : '指令仅供参考，不能授予工具权限。'}
            </p>
            <div className="ws-row">
              <button className="ws-primary" disabled={locked} onClick={confirmRevision}>
                确认{review.action}并撤权
              </button>
              <button className="ws-btn" disabled={locked} onClick={() => setReview(undefined)}>
                取消变更
              </button>
            </div>
          </section>
        ) : tab === 'connect' && (item.type === 'local' || item.type === 'skill') ? (
          <section className="ws-card ws-stack">
            <h3>让员工使用已配置的服务</h3>
            <p>读取本机配置后，选择网页、应用或 MCP 工具，安装并分配给员工。</p>
            <p className="ws-muted">
              网页读取只提取静态正文。应用接收 JSON，MCP 工具按白名单逐个安装。
              连接检查会使用配置的服务凭据发起请求。执行前必须另行确认发送内容。
            </p>
          </section>
        ) : (
          <section className="ws-card ws-stack" key={item.id}>
            <div className="ws-row m14-head">
              <h3>{item.name}</h3>
              {update ? (
                <button
                  className="ws-primary"
                  disabled={locked}
                  onClick={() => inspect(update.item.id, selection)}
                >
                  核对更新
                </button>
              ) : !grant ? (
                <button
                  className="ws-primary"
                  disabled={locked}
                  onClick={() => {
                    if (mutate((x) => install(x, item), '已安装，请为员工授权')) {
                      setIncoming((v) => (v?.id === item.id ? undefined : v))
                      setError('')
                      setTab('mine')
                    }
                  }}
                >
                  安装技能
                </button>
              ) : (
                <button
                  className="ws-btn"
                  disabled={locked}
                  onClick={() => {
                    if (!remove) return setRemove(true)
                    if (mutate((x) => uninstall(x, item.id), '已卸载并收回权限')) {
                      setTab('store')
                      show(localCatalog[0])
                    }
                  }}
                >
                  {remove ? '确认卸载并撤权' : '卸载'}
                </button>
              )}
            </div>
            {grant?.previous && !remove && (
              <button className="ws-btn" disabled={locked} onClick={() => inspect(item.id)}>
                核对上一版
              </button>
            )}
            {remove && (
              <button className="ws-btn" onClick={() => setRemove(false)}>
                保留技能
              </button>
            )}
            <p className="ws-muted">{item.about}</p>
            {duty && !connectors && item.type !== 'local' && item.type !== 'skill' && (
              <button className="ws-btn" disabled={locked} onClick={() => discover()}>
                读取本机配置
              </button>
            )}
            {local && (
              <div className="m14-local">
                <b>本机工具</b>
                <p>{adapterHelp[local]}</p>
                {!grant && <pre>{adapterExample(local)}</pre>}
              </div>
            )}
            {item.type === 'skill' && (
              <>
                <small>指令原文 · 使用前核对来源。支持一个 {'{{input}}'} 占位符。</small>
                <pre>{item.body}</pre>
              </>
            )}
            {item.type !== 'local' && item.type !== 'skill' && (
              <small>
                {tags[item.type]} · 配置名 {item.connector} · 工具说明来自连接服务，请独立核对。
              </small>
            )}
            {item.type === 'mcp' && (
              <details>
                <summary>参数格式</summary>
                <pre>{item.schema}</pre>
              </details>
            )}
            {!grant && samples[item.id] && (
              <>
                <small>示例输入</small>
                <pre>{samples[item.id]}</pre>
              </>
            )}
            {grant && (
              <>
                <strong>员工权限</strong>
                {!c.staff.length && <p>请先在办公室招聘员工。</p>}
                {grant.issuer !== c.id && <small>导入副本已清除原授权，请重新选择员工。</small>}
                <div className="ws-row">
                  {c.staff.map((s) => {
                    const checked = owners.includes(s.id)
                    return (
                      <button
                        className="m14-permit"
                        disabled={locked}
                        key={s.id}
                        aria-pressed={checked}
                        aria-label={(checked ? '撤销' : '授权') + s.name}
                        onClick={() =>
                          mutate(
                            (x) => setGrant(x, item.id, s.id, !checked),
                            checked ? '已撤销员工权限' : '已授权 ' + s.name,
                          )
                        }
                      >
                        {checked && <Check size={13} />}
                        {s.name}
                      </button>
                    )
                  })}
                </div>
                {!owners.length && <small>点选员工后即可运行。再次点击可撤销。</small>}
                {!!owners.length && (
                  <Workbench
                    key={JSON.stringify([c.id, item, owners])}
                    {...props}
                    item={item}
                    adapter={local}
                    draft={
                      draft?.id === item.id && owners.includes(draft.owner) ? draft : undefined
                    }
                    toArchive={
                      archive && item.id !== archive.item.id
                        ? (owner, output) => {
                            if (!archive.owners.includes(owner)) return false
                            show(archive.item)
                            setDraft({
                              id: archive.item.id,
                              owner,
                              input: JSON.stringify({ title: item.name, body: output }, null, 2),
                            })
                            setTab('mine')
                            return true
                          }
                        : undefined
                    }
                    owners={owners}
                    busy={busy}
                    setBusy={setBusy}
                  />
                )}
              </>
            )}
          </section>
        )}
      </div>
      {!!c.m14?.receipts.length && (
        <details className="ws-card">
          <summary>运行记录 · 最近 {c.m14.receipts.length} 次</summary>
          {c.m14.receipts.map((r, i) => (
            <div key={i} className="m14-record">
              <span>
                {r.employee} · {r.skill}
              </span>
              <small>
                {r.target} · {new Date(r.at).toLocaleString()}
              </small>
              <b>{r.ok ? r.size + ' 字符' : '未取得结果'}</b>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

function Workbench({
  c,
  item,
  owners,
  seed,
  adapter,
  draft,
  toArchive,
  canWrite,
  mutate,
  model,
  share,
  busy,
  setBusy,
}: ModuleProps & {
  item: Definition
  owners: string[]
  draft?: Draft
  adapter?: LocalAdapter
  toArchive?: (owner: string, output: string) => boolean
  busy: boolean
  setBusy: (v: boolean) => void
}) {
  const people = c.staff.filter((s) => owners.includes(s.id))
  const [selected, setSelected] = useState(draft?.owner || '')
  const employee = people.find((s) => s.id === selected) || people[0]
  const [text, setText] = useState(
    item.type === 'mcp' || item.type === 'app' ? draft?.input || '{}' : seed?.text || '',
  )
  const [result, setResult] = useState('')
  const [file, setFile] = useState<LocalFile>()
  const [error, setError] = useState('')
  const [review, setReview] = useState<Review>()
  const ctrl = useRef<AbortController | null>(null)
  useEffect(() => () => ctrl.current?.abort(), [])
  const [useModel, setUseModel] = useState(false)
  const remote = item.type !== 'local' && item.type !== 'skill'
  const info = employee && item.type === 'skill' && model && gateway(employee, 'draft_markdown')
  const needsCheck = remote || (useModel && info)
  if (!employee) return <small>请先分配给在职员工。</small>
  const owner = employee.id
  function reset() {
    setReview(undefined)
    setFile(undefined)
    setResult('')
    setError('')
  }
  function save(ok: boolean, size: number, target: string) {
    return mutate((x) => {
      if (x.id !== c.id) throw Error('已切换公司')
      const current = authorize(x, owner, item.id)
      if (!sameTool(item, current) || revisionChanges(item, current).length)
        throw Error('工具定义已变化，请核对外部回执。')
      recordTool(x, owner, item, target, ok, size)
    })
  }
  async function run() {
    if (ctrl.current) return
    const operation = new AbortController()
    ctrl.current = operation
    const signal = operation.signal
    setBusy(true)
    reset()
    let started = false
    const target = review?.target || '本地'
    try {
      authorize(c, owner, item.id)
      if (needsCheck && canWrite && !canWrite()) throw Error('存档已有更新，请先解决冲突。')
      let output: string
      let localFile: LocalFile | undefined
      if (item.type === 'local') {
        started = true
        output = runLocalTool(c, owner, item.id, text, document)
      } else if (item.type === 'skill') {
        const prepared = fillSkill(item.body, text)
        if (useModel && info && model) {
          if (item.body.length > 1200)
            throw Error('模型指令上限 1,200 字，请缩短指令或改为本地组装')
          if (!review) {
            setReview({
              target: info.destination.slice(0, 300),
              summary: employee.name + ' · ' + info.model + ' · 一次模型请求，计入公司预算',
              body:
                '职位\n' +
                employee.role +
                '\n系统提示词\n' +
                (info.system || '默认') +
                '\n指令\n' +
                item.body.replace('{{input}}', '所附资料') +
                '\n资料\n' +
                text,
            })
            return
          }
          started = true
          output = await model(owner, item.body.replace('{{input}}', '所附资料'), text, signal)
        } else {
          started = true
          output = prepared
        }
      } else {
        if (!review) {
          let input
          try {
            input = item.type === 'web' ? {} : JSON.parse(text)
          } catch {
            throw Error('请使用 JSON 对象，例如 {"topic":"项目复盘"}')
          }
          const request = {
            id: item.connector,
            key: item.key,
            owner,
            company: c.id,
            tool: item.tool,
            input,
            ...(item.type === 'mcp' ? { schema: item.schema } : {}),
          }
          const meta = await callTools({ action: 'prepare', ...request }, signal)
          if (meta.type !== item.type) throw Error('配置已变更，请重新安装')
          setReview({
            request,
            nonce: meta.nonce,
            adapter: meta.adapter,
            target: meta.origin,
            summary: employee.name + ' · ' + meta.label + (item.tool ? ' / ' + item.tool : ''),
            body:
              item.type === 'web'
                ? 'GET 读取网页，不附加工作资料。'
                : JSON.stringify(input, null, 2),
          })
          return
        }
        started = true
        const response = await callTools(
          { action: 'run', ...review.request, nonce: review.nonce },
          signal,
        )
        output = response.html ? plainPage(response.text, document) : response.text
        if (review.adapter === 'calendar' || review.adapter === 'archive') localFile = response.file
      }
      signal.throwIfAborted()
      if (localFile) {
        setFile(localFile)
        setResult(output)
        if (!save(true, output.length, deliveryPath(localFile)))
          setError('文件已生成，运行记录未保存。请核对后再重试。')
      } else if (save(true, output.length, target)) setResult(output)
    } catch (e) {
      if (!signal.aborted && started) save(false, 0, target)
      setError(signal.aborted ? '已停止等待。外部操作可能已执行，请核对后再重试。' : message(e))
    } finally {
      ctrl.current = null
      setBusy(false)
    }
  }
  return (
    <>
      <label className="ws-field">
        执行员工
        <select
          disabled={busy}
          value={owner}
          onChange={(e) => {
            reset()
            if (draft) setText('{}')
            setSelected(e.target.value)
          }}
        >
          {people.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.role}
            </option>
          ))}
        </select>
      </label>
      {item.type === 'skill' &&
        (info ? (
          <label className="m14-model">
            <input
              type="checkbox"
              checked={useModel}
              disabled={busy}
              onChange={(e) => {
                reset()
                setUseModel(e.target.checked)
              }}
            />
            使用 {info.model} 执行指令
          </label>
        ) : (
          <small>本地仅组装指令。配置模型并为员工开启模型写稿后，可选择实际生成。</small>
        ))}
      {item.type !== 'web' && (
        <>
          <div className="ws-row m14-head">
            <strong>{remote ? 'JSON 参数' : item.id === 'html' ? '网页源代码' : '资料原文'}</strong>
            {adapter && (
              <button
                className="ws-btn"
                disabled={busy}
                onClick={() => {
                  reset()
                  setText(adapterExample(adapter))
                }}
              >
                载入参数示例
              </button>
            )}
            {samples[item.id] && (
              <button
                className="ws-btn"
                disabled={busy}
                onClick={() => {
                  reset()
                  setText(samples[item.id])
                }}
              >
                载入示例
              </button>
            )}
            {item.id === 'html' && (
              <label className="ws-btn m14-file">
                读取 HTML
                <input
                  type="file"
                  accept=".html,.htm"
                  disabled={busy}
                  aria-label="读取 HTML"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    try {
                      if (file.size > 120000) throw Error('HTML 超过 120 KB，请精简后再试')
                      const raw = await file.text()
                      if (raw.length > 30000) throw Error('请保留 30,000 字以内的网页片段')
                      reset()
                      setText(raw)
                    } catch (e) {
                      setError(message(e))
                    }
                  }}
                />
              </label>
            )}
          </div>
          <textarea
            aria-label="技能输入"
            value={text}
            disabled={busy}
            rows={5}
            onChange={(e) => {
              reset()
              setText(e.target.value)
            }}
            placeholder={remote ? '请输入 JSON 对象' : '粘贴本次使用的资料'}
          />
        </>
      )}
      {review && (
        <div className="m14-review ws-stack">
          <strong>请核对发送内容</strong>
          <span>{review.summary}</span>
          <small>{review.target}</small>
          <pre>{review.body}</pre>
          <small>
            {review.adapter
              ? adapterHelp[review.adapter]
              : '第三方操作可能收费或立即生效。外部工具费用由服务商结算。'}
          </small>
        </div>
      )}
      <div className="ws-row">
        {busy ? (
          <button className="ws-btn" onClick={() => ctrl.current?.abort()}>
            停止等待
          </button>
        ) : (
          <>
            <button
              className="ws-primary"
              disabled={item.type !== 'web' && !text.trim()}
              onClick={run}
            >
              {review
                ? '确认发送并执行'
                : needsCheck
                  ? '检查发送内容'
                  : item.type === 'skill'
                    ? '组装指令'
                    : '运行技能'}
            </button>
            {review && (
              <button className="ws-btn" onClick={reset}>
                取消发送
              </button>
            )}
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="m14-warn">
          {error}
        </p>
      )}
      {result && (
        <div className="ws-stack m14-result">
          <strong>本次结果 · {result.length} 字符</strong>
          <pre>{result}</pre>
          {file ? (
            <div className="m14-local" role="status">
              <b>{file.duplicate ? '已核对同一文件，未重复写入' : '已写入本机交付目录'}</b>
              <p>{deliveryPath(file)}</p>
              <small>SHA-256 · {file.sha256}</small>
            </div>
          ) : (
            <small>仅保留运行记录。离开前请下载结果，或转交其他模块继续处理。</small>
          )}
          <div className="ws-row">
            <button
              className="ws-btn"
              onClick={() => {
                const a = document.createElement('a')
                a.href = URL.createObjectURL(
                  new Blob([result], {
                    type: file?.name.endsWith('.ics')
                      ? 'text/calendar;charset=utf-8'
                      : file
                        ? 'text/markdown;charset=utf-8'
                        : 'text/plain;charset=utf-8',
                  }),
                )
                a.download =
                  file?.name ?? 'Consors-' + item.name.replace(/[^a-zA-Z0-9一-龥_-]/g, '_') + '.txt'
                a.click()
                setTimeout(() => URL.revokeObjectURL(a.href), 1000)
              }}
            >
              下载结果
            </button>
            {toArchive && !file && (
              <button
                className="ws-btn"
                onClick={() => {
                  if (!toArchive(owner, result)) setError('请先为同一位员工授权归档交付稿。')
                }}
              >
                交给归档工具
              </button>
            )}
            <button className="ws-btn" onClick={() => share(13, item.name, result)}>
              交给团队
            </button>
            <button className="ws-btn" onClick={() => share(15, item.name, result)}>
              转到知识库
            </button>
            <button className="ws-btn" onClick={() => share(18, item.name, result)}>
              转到办公
            </button>
          </div>
        </div>
      )}
    </>
  )
}
