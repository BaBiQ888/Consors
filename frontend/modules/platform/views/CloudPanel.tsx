import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Building2,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  LogOut,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import CloudRun from './CloudRun'
import DeviceWork from './DeviceWork'
import { hosted } from '../application/duty'
import M31Merge, { type Compare } from './SyncMerge'
import { planMerge } from '../application/sync'
import type { Company } from '../../../../shared/domain/office/model'
import {
  checkItem,
  CloudError,
  cloudPost,
  cloudToken,
  currentSession,
  exportSnapshot,
  inspectSnapshot,
  linkedSnapshot,
  pushCommand,
  readLink,
  saveLink,
  setSession,
  type CloudItem,
  type CloudPreview,
  type CloudSession,
} from '../application/cloud'
import type { ModuleProps } from '../application/workspace'

type Preview = { action: 'push' | 'pull' | 'restore'; snap: CloudPreview; item?: CloudItem }
type Device = { id: string; device: string; created: number; expires: number; current: boolean }
type RecordData = { item: CloudItem; raw: string }

function size(bytes: number) {
  return bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? (bytes / 1024).toFixed(1) + ' KiB'
      : (bytes / 1048576).toFixed(2) + ' MiB'
}
function when(ms: number) {
  return new Date(ms).toLocaleString('zh-CN', {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function SignIn({
  busy,
  submit,
}: {
  busy: string
  submit: (form: HTMLFormElement, register: boolean) => void
}) {
  const [register, swap] = useState(false)
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    submit(event.currentTarget, register)
  }
  return (
    <div className="ws-grid m22-entry">
      <form className="ws-card" onSubmit={send}>
        <div className="m22-switch">
          <button
            type="button"
            disabled={!!busy}
            aria-pressed={!register}
            onClick={() => swap(false)}
          >
            已有账号
          </button>
          <button
            type="button"
            disabled={!!busy}
            aria-pressed={register}
            onClick={() => swap(true)}
          >
            注册账号
          </button>
        </div>
        <label>
          账号
          <input
            name="username"
            autoComplete="username"
            required
            disabled={!!busy}
            placeholder="2 至 32 位字母、汉字、数字或 . _ -"
          />
        </label>
        <label>
          密码
          <input
            name="password"
            type="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            required
            disabled={!!busy}
            placeholder="10 至 128 个字符"
          />
        </label>
        <label>
          设备备注（同账号可见）
          <input
            name="device"
            autoComplete="off"
            disabled={!!busy}
            maxLength={24}
            placeholder="例如，家里的 Mac"
          />
        </label>
        {register && (
          <label>
            注册码（服务要求时填写）
            <input type="password" name="invite" autoComplete="off" disabled={!!busy} />
          </label>
        )}
        <button className="ws-primary" type="submit" disabled={!!busy}>
          {register ? '注册并登录' : '登录'}
        </button>
      </form>
      <section className="m22-guide">
        <div className="ws-row">
          <Cloud size={22} />
          <h3>在另一台设备继续工作</h3>
        </div>
        <ol>
          <li>两台设备先点「核对同步站」，确认连接码相同。</li>
          <li>
            {['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
              ? '本机可另开浏览器用户登录同一账号。跨设备需要共用一台已部署的同步服务。'
              : '换一台设备，打开同一服务地址，登录同一账号。'}
          </li>
          <li>
            为两台设备分别填备注。拉取副本，完成工作后手动更新。如遇冲突，可对比并合并到新副本。
          </li>
        </ol>
        <p className="ws-muted">
          账号用于服务端快照、云端任务、协作单、企业组织、调度、账单和消息。浏览器里的公司由这个浏览器的用户共用，请在自己的设备上操作。刷新或关闭页面后需要重新登录。
        </p>
      </section>
    </div>
  )
}

function Confirmation({
  preview,
  username,
  disabled,
  cancel,
  submit,
}: {
  preview: Preview
  username: string
  disabled: boolean
  cancel: () => void
  submit: () => void
}) {
  const [checked, check] = useState(false)
  const { snap, item, action } = preview
  const push = action === 'push'
  const prompt = useRef<HTMLElement>(null)
  useEffect(() => {
    prompt.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  return (
    <section
      ref={prompt}
      className="m22-confirm ws-stack"
      aria-label={push ? '上传前核对' : '导入前核对'}
    >
      <h3>
        {push ? '上传前核对' : '导入前核对'} · {snap.name}
      </h3>
      <p>
        {snap.staff} 人 · {snap.tasks} 项任务 · {snap.projects} 个项目 · {size(snap.bytes)}
      </p>
      {push ? (
        <>
          <p>
            发往{' '}
            <b>
              {location.host} / {username}
            </b>
            。
            {item
              ? '将「' +
                item.name +
                '」的 v' +
                item.version +
                ' 替换为 v' +
                (item.version + 1) +
                '。同意在服务保留旧版，每家公司最多 8 份历史，账号历史总量限 64 MiB。'
              : '新建独立快照，不覆盖同名公司。'}
          </p>
          <p>
            包含人员资料、工作原文、知识库、文件、交付项目的资料与各版成果、审批意见和收支记录。请检查正文中是否有敏感内容。上传的是当前预览副本，后续修改需再次上传。
          </p>
        </>
      ) : action === 'restore' ? (
        <p>
          从 {username} 的历史 v{item?.version}{' '}
          恢复一份独立公司。当前云端版本和本地公司都保留，恢复结果不会自动关联或上传。
        </p>
      ) : (
        <p>
          来自 <b>{username}</b> 的 v{item?.version}
          。导入后将切换到新的本地副本，原公司不变。副本可继续更新这份快照。
        </p>
      )}
      <label>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => check(e.currentTarget.checked)}
        />
        {push ? '已核对账号、公司和资料范围，同意上传' : '已核对来源，同意在此浏览器保存副本'}
      </label>
      <div className="ws-row">
        <button className="ws-primary" disabled={disabled || !checked} onClick={submit}>
          {push ? '确认上传' : '确认导入副本'}
        </button>
        <button className="ws-btn" disabled={disabled} onClick={cancel}>
          取消
        </button>
      </div>
    </section>
  )
}

export default function M22Panel({ c, importSnapshot, notify, canWrite }: ModuleProps) {
  const online = !!cloudToken()
  const [account, sign] = useState(() => (online ? currentSession() : undefined))
  const [items, replace] = useState<CloudItem[]>()
  const [link, bind] = useState(() => readLink(c.id))
  const [preview, review] = useState<Preview>()
  const [compare, setCompare] = useState<Compare>()
  const [history, setHistory] = useState<{ id: string; items: CloudItem[] }>()
  const [devices, setDevices] = useState<Device[]>()
  const [disconnect, askDisconnect] = useState('')
  const [station, setStation] = useState('')
  const [busy, wait] = useState('')
  const [error, warn] = useState('')
  const [message, info] = useState('')
  const controller = useRef<AbortController | null>(null)
  const bound = items?.find((x) => x.id === link?.id)
  const stale = !!(bound && link && bound.version !== link.version)
  const locked = !!busy || !!preview || !!compare
  function writable() {
    if (!canWrite || canWrite()) return true
    warn('本页存档已过期，请先核对本地版本。')
    return false
  }
  const clear = () => {
    warn('')
    info('')
  }
  function reset() {
    setSession()
    clearAccount()
  }
  function clearAccount() {
    sign(undefined)
    replace(undefined)
    review(undefined)
    setCompare(undefined)
    setDevices(undefined)
    setHistory(undefined)
    askDisconnect('')
    clear()
  }
  useLayoutEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (!account) return
    const timer = window.setTimeout(
      () => {
        controller.current?.abort()
        reset()
        warn('登录已到期，请重新登录。')
      },
      Math.max(0, account.expires - Date.now()),
    )
    function revoked() {
      if (!currentSession()) {
        controller.current?.abort()
        clearAccount()
        warn('登录已失效，请重新登录。')
      }
    }
    revoked()
    window.addEventListener('consors:session', revoked)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('consors:session', revoked)
    }
  }, [account])

  async function run(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return
    const abort = (controller.current = new AbortController())
    clear()
    wait(label)
    const timer = window.setTimeout(() => abort.abort(), 45000)
    try {
      await work(abort.signal)
    } catch (e) {
      if (account && !currentSession()) {
        clearAccount()
        warn('登录已失效，请重新登录。')
      } else if (abort.signal.aborted) {
        warn('等待超时或操作已中止，请刷新列表检查结果。')
      } else if (e instanceof CloudError && e.status === 409 && account) {
        review(undefined)
        warn('云端已有更新，本地副本已保留。请刷新列表，核对并合并修改。')
      } else warn((e as Error).message)
    } finally {
      clearTimeout(timer)
      wait('')
      controller.current = null
    }
  }

  async function refresh(user: CloudSession, signal: AbortSignal) {
    const result = await cloudPost<{ items: CloudItem[] }>(
      { action: 'list', session: user.session },
      signal,
    )
    if (signal.aborted) return
    if (!Array.isArray(result.items)) throw Error('无法读取公司列表。')
    replace(result.items.map(checkItem))
    setHistory(undefined)
  }
  useEffect(() => {
    if (account) void run('正在获取公司列表…', (s) => refresh(account, s))
  }, [])

  function auth(form: HTMLFormElement, register: boolean) {
    const data = new FormData(form)
    const command = {
      action: register ? 'register' : 'login',
      username: data.get('username'),
      password: data.get('password'),
      invite: data.get('invite') || undefined,
      device: String(data.get('device') || '').trim() || undefined,
    }
    void run(register ? '正在注册…' : '正在登录…', async (signal) => {
      const user = await cloudPost<CloudSession>(command, signal)
      if (signal.aborted) return
      form.reset()
      sign(setSession(user))
      await refresh(user, signal)
    })
  }
  function logout() {
    if (!account) return
    const session = account.session
    reset()
    void run('正在退出…', async (signal) => {
      try {
        await cloudPost({ action: 'logout', session }, signal)
        info('已退出登录。浏览器里的公司仍在本机。')
      } catch {
        warn('本页已退出，未能确认服务端会话是否已撤销。')
      }
    })
  }
  function put(item: CloudItem) {
    setHistory(undefined)
    replace((old) =>
      old?.some((x) => x.id === item.id)
        ? old.map((x) => (x.id === item.id ? item : x))
        : [item, ...(old || [])],
    )
  }
  function confirmPush() {
    clear()
    if (!writable()) return
    try {
      review({ action: 'push', snap: linkedSnapshot(c, link), item: bound })
    } catch (e) {
      warn((e as Error).message)
    }
  }

  function verifyStation() {
    setStation('')
    void run('正在核对同步站…', async (signal) => {
      const result = await cloudPost<{ station: string }>({ action: 'station' }, signal)
      if (signal.aborted) return
      if (!/^[a-f0-9]{12}$/.test(result.station)) throw Error('无法核对同步站。')
      setStation(result.station)
    })
  }
  function manageDevices(id?: string) {
    if (!account) return
    void run(id ? '正在撤销登录…' : '正在检查登录记录…', async (signal) => {
      const result = await cloudPost<{ devices: Device[] }>(
        { action: id ? 'disconnect' : 'devices', session: account.session, id },
        signal,
      )
      if (signal.aborted) return
      if (!Array.isArray(result.devices) || !result.devices.some((d) => d.current))
        throw Error('登录记录不完整。')
      setDevices(result.devices)
      askDisconnect('')
      if (id) info('已撤销该次登录。对应浏览器已保存的本地副本仍会保留。')
    })
  }
  function revisions(record: CloudItem) {
    if (!account) return
    void run('正在获取版本记录…', async (signal) => {
      const result = await cloudPost<{ items: CloudItem[]; current: number }>(
        { action: 'history', session: account.session, id: record.id },
        signal,
      )
      if (signal.aborted) return
      if (result.current !== record.version) throw new CloudError('请刷新列表。', 409)
      if (
        !Array.isArray(result.items) ||
        result.items.some((x) => checkItem(x).id !== record.id || x.version >= record.version)
      )
        throw Error('历史版本信息不符，请刷新列表。')
      setHistory({ id: record.id, items: result.items })
    })
  }

  function merge() {
    if (!account || !link || !bound || !stale || !importSnapshot || !writable()) return
    void run('正在核对本地、云端及共同版本…', async (signal) => {
      const local = linkedSnapshot(c, link).raw
      const params = { id: link.id, session: account.session }
      const base = await cloudPost<RecordData>(
        { ...params, action: 'revision', version: link.version },
        signal,
      )
      if (signal.aborted) return
      const latest = await cloudPost<RecordData>({ ...params, action: 'pull' }, signal)
      if (signal.aborted) return
      if (
        checkItem(base.item).id !== link.id ||
        base.item.version !== link.version ||
        checkItem(latest.item).id !== link.id ||
        latest.item.version <= link.version
      )
        throw Error('快照版本与所选公司不一致，请重新拉取。')
      inspectSnapshot(base.raw, base.item)
      inspectSnapshot(latest.raw, latest.item)
      const plan = planMerge(base.raw, local, latest.raw)
      put(latest.item)
      setCompare({ plan, base: link.version, local, current: latest.item })
    })
  }

  function loadCopy(record: CloudItem, historical = false) {
    if (!account || !importSnapshot) return
    void run('正在读取云端快照…', async (signal) => {
      const { item, raw } = await cloudPost<RecordData>(
        {
          action: historical ? 'revision' : 'pull',
          session: account.session,
          id: record.id,
          version: historical ? record.version : undefined,
        },
        signal,
      )
      if (signal.aborted) return
      if (checkItem(item).id !== record.id || (historical && item.version !== record.version))
        throw Error('获取的快照与所选公司不一致，已停止导入。')
      const snap = inspectSnapshot(raw, item)
      if (!historical) put(item)
      review({ action: historical ? 'restore' : 'pull', snap, item })
    })
  }

  function createCopy(snap: CloudPreview, item?: CloudItem) {
    if (!account || account !== currentSession() || !importSnapshot || !writable()) return
    try {
      if (compare && compare.local !== linkedSnapshot(c, link).raw) {
        setCompare(undefined)
        throw Error('预览后本地公司已有变更，请重新核对合并。')
      }
      let local: Company | undefined
      const localId = importSnapshot(snap.raw, (fresh) => {
        local = fresh
      })
      if (!localId) throw Error('未导入副本，原公司已保留。请核对存档和浏览器空间。')
      if (item && !saveLink(localId, item, local, snap.name))
        notify('已导入。浏览器空间不足，关联只在当前页面有效。')
      review(undefined)
      setCompare(undefined)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  function submit() {
    if (!preview || !account || busy) return
    if (account !== currentSession()) {
      reset()
      warn('请重新登录。')
      return
    }
    const { item, snap, action } = preview
    if (action !== 'push') return createCopy(snap, action === 'pull' ? item : undefined)
    if (!writable()) return
    // A lost reply must not leave a checked upload form ready for a blind retry.
    review(undefined)
    void run('正在上传已确认的副本…', async (signal) => {
      const command = pushCommand(account.session, snap.raw, link, item)
      const result = await cloudPost<{ item: CloudItem }>({ ...command, retain: !!item }, signal)
      if (signal.aborted) return
      const uploaded = checkItem(result.item)
      if (
        (link && uploaded.id !== link.id) ||
        uploaded.version !== command.base + 1 ||
        uploaded.bytes !== snap.bytes ||
        uploaded.name !== snap.name
      )
        throw Error('服务端回执与上传内容不符，请刷新列表核对。')
      put(uploaded)
      if (!writable()) return
      const saved = saveLink(c.id, uploaded, c)
      bind(readLink(c.id))
      review(undefined)
      info(
        '「' +
          uploaded.name +
          '」已上传至 ' +
          account.username +
          '，当前为 v' +
          uploaded.version +
          '。' +
          (saved ? '' : '浏览器空间不足，关联只在本次打开期间有效。'),
      )
    })
  }

  return (
    <div className="m22 ws-stack" aria-busy={!!busy}>
      <div className="ws-row m22-account">
        {online ? <Cloud size={21} /> : <CloudOff size={21} />}
        <div className="m22-grow">
          <b>{account?.username || (online ? '连接同步服务' : '离线单文件版')}</b>
          <p>
            {online ? location.host : '可导出快照，保存在本机'}
            {account && ' · 登录有效至 ' + when(account.expires)}
          </p>
          {station && (
            <p>
              本站连接码 <strong>{station}</strong> · 重启后更换
            </p>
          )}
        </div>
        {online && (
          <button className="ws-btn" disabled={locked} onClick={verifyStation}>
            核对同步站
          </button>
        )}
        {account && (
          <button className="ws-btn" disabled={locked} onClick={() => manageDevices()}>
            登录设备
          </button>
        )}
        {account && (
          <button className="ws-btn" disabled={!!busy} onClick={logout}>
            <LogOut />
            退出登录
          </button>
        )}
      </div>
      {online && !account && <SignIn busy={busy} submit={auth} />}
      {busy && (
        <p role="status" className="m22-status">
          {busy}
        </p>
      )}
      {error && (
        <div className="m22-error ws-row" role="alert">
          <TriangleAlert size={17} />
          <p className="m22-grow">{error}</p>
        </div>
      )}
      {message && (
        <p role="status" className="m22-status">
          {message}
        </p>
      )}
      {account && hosted() && (
        <DeviceWork key={account.session + c.id} account={account} company={c.id}
          disabled={locked} canWrite={canWrite} />
      )}
      {account && devices && (
        <section className="ws-card ws-stack" aria-label="账号登录记录">
          <div className="ws-row">
            <h3 className="m22-grow">有效登录 · {devices.length}</h3>
            <button
              className="ws-btn"
              disabled={locked}
              onClick={() => {
                setDevices(undefined)
                askDisconnect('')
              }}
            >
              收起记录
            </button>
          </div>
          <p className="ws-muted">
            备注由登录者填写，每条记录代表一次登录。撤销后该会话不能再访问云端，本地公司仍保留。
          </p>
          {devices.map((row) => (
            <div className="ws-row m31-session" key={row.id}>
              <div className="m22-grow">
                <b>{row.device}</b>
                {row.current && <span className="m22-version">当前登录</span>}
                <p className="ws-muted">
                  {when(row.created)} 登录 · {when(row.expires)} 到期
                </p>
              </div>
              {!row.current &&
                (disconnect === row.id ? (
                  <>
                    <button className="ws-btn" disabled={locked} onClick={() => askDisconnect('')}>
                      先不撤销
                    </button>
                    <button
                      className="ws-btn"
                      disabled={locked}
                      onClick={() => manageDevices(row.id)}
                    >
                      确认撤销登录
                    </button>
                  </>
                ) : (
                  <button
                    className="ws-btn"
                    disabled={locked}
                    onClick={() => askDisconnect(row.id)}
                  >
                    撤销登录
                  </button>
                ))}
            </div>
          ))}
        </section>
      )}
      <section className="ws-stack ws-card" aria-label="本地公司">
        <div className="ws-row">
          <div className="m22-symbol">
            <HardDrive size={22} />
          </div>
          <div className="m22-grow">
            <h3>{c.name}</h3>
            <p className="ws-muted">
              本地公司 · {c.staff.length} 人 · {c.tasks.length} 项任务
              {account && bound && link && ' · 基于 v' + link.version}
            </p>
          </div>
          <button
            className="ws-btn"
            disabled={locked}
            onClick={() => {
              clear()
              try {
                exportSnapshot(c)
                info('已生成本地 JSON，请在浏览器下载中查看。')
              } catch (e) {
                warn((e as Error).message)
              }
            }}
          >
            <Download />
            导出本地 JSON
          </button>
          {account && (
            <button
              className="ws-primary"
              disabled={locked || !items || (!!link && !bound) || stale}
              onClick={confirmPush}
            >
              <ArrowUpFromLine />
              {link ? '更新云端快照' : '新建云端快照'}
            </button>
          )}
        </div>
        {account && items && link && !bound && (
          <p className="m22-error">
            当前账号下没有这家公司的关联快照。请核对账号，或拉取本账号的公司副本。
          </p>
        )}
        {stale && bound && (
          <div className="m22-error ws-row">
            <p className="m22-grow">
              云端已是 v{bound.version}。可核对并合并，或拉取独立副本。旧版不能覆盖新版。
            </p>
            <button className="ws-btn" disabled={locked || !importSnapshot} onClick={merge}>
              核对并合并
            </button>
          </div>
        )}
        {compare && (
          <M31Merge
            compare={compare}
            save={(snap) => createCopy(snap, compare.current)}
            cancel={() => {
              setCompare(undefined)
              clear()
            }}
          />
        )}
        <div className="m22-privacy">
          <ShieldCheck size={17} />
          <p>
            仅手动传输。快照不含值班账本、后台任务授权、工具授权、长期记忆、调度记录及跨公司协作记录。导入后需要重新授权。
          </p>
        </div>
        {preview?.action === 'push' && (
          <Confirmation
            preview={preview}
            username={account!.username}
            submit={submit}
            disabled={!!busy}
            cancel={() => {
              review(undefined)
              clear()
            }}
          />
        )}
      </section>
      {!online && (
        <section className="ws-card ws-stack">
          <h3>启用跨设备同步</h3>
          <p>
            在运行包目录执行 make start 启动本机服务，或在受信任的设备上打开同一台已部署的服务。登录后可上传快照、拉取副本。
          </p>
          <p className="ws-muted">
            单文件版与服务版使用不同的浏览器存储。需要迁移时，先导出
            JSON，再从服务版的公司菜单导入。
          </p>
        </section>
      )}
      {account && (
        <section className="ws-card" aria-label="云端公司">
          <div className="ws-row">
            <h3 className="m22-grow">云端公司{items && ' · ' + items.length + ' / 32'}</h3>
            <button
              disabled={locked}
              className="ws-btn"
              onClick={() => run('正在刷新…', (signal) => refresh(account, signal))}
            >
              <RefreshCw />
              刷新列表
            </button>
          </div>
          {items?.length === 0 && (
            <p className="m22-empty">这个账号暂无快照。选择本地公司，点击「新建云端快照」。</p>
          )}
          {items?.map((item) => (
            <div className="m22-row" key={item.id}>
              <div className="ws-row">
                <Building2 size={20} />
                <div className="m22-grow">
                  <h3>
                    {item.name} <span className="m22-version">v{item.version}</span>{' '}
                    {item.id === link?.id && <span className="m22-version">当前关联</span>}
                  </h3>
                  <p className="ws-muted">
                    {when(item.updated)} · {size(item.bytes)} · 编号 {item.id.slice(-8)}
                    {item.device && ' · ' + item.device}
                  </p>
                </div>
                {item.version > 1 && (
                  <button
                    className="ws-btn"
                    disabled={locked}
                    onClick={() =>
                      history?.id === item.id ? setHistory(undefined) : revisions(item)
                    }
                  >
                    {history?.id === item.id ? '收起历史' : '查看历史'}
                  </button>
                )}
                <button
                  className="ws-btn"
                  disabled={locked || !importSnapshot}
                  onClick={() => loadCopy(item)}
                >
                  <ArrowDownToLine />
                  拉取副本
                </button>
              </div>
              {history?.id === item.id && (
                <div className="m31-history ws-stack">
                  <p className="ws-muted">
                    最多保留 8
                    份历史。达到账号历史总量上限后，最早的版本会清理。恢复时另建独立公司。
                  </p>
                  {!history.items.length && <p>当前没有可恢复的历史版本。</p>}
                  {history.items.map((old) => (
                    <div className="ws-row" key={old.version}>
                      <div className="m22-grow">
                        <b>
                          v{old.version} · {old.name}
                        </b>
                        <p className="ws-muted">
                          {when(old.updated)} · {size(old.bytes)}
                          {old.device && ' · ' + old.device}
                        </p>
                      </div>
                      <button
                        className="ws-btn"
                        disabled={locked || !importSnapshot}
                        onClick={() => loadCopy(old, true)}
                      >
                        恢复 v{old.version} 副本
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {(preview?.action === 'pull' || preview?.action === 'restore') &&
                preview.item?.id === item.id && (
                  <Confirmation
                    preview={preview}
                    username={account.username}
                    submit={submit}
                    disabled={!!busy}
                    cancel={() => {
                      review(undefined)
                      clear()
                    }}
                  />
                )}
            </div>
          ))}
          <p className="ws-muted">
            每份最多 8 MiB，账号共 64 MiB。退出登录后，本地公司仍可在此浏览器打开。
          </p>
        </section>
      )}
      {account && !!items?.length && (
        <CloudRun
          key={account.session}
          session={account.session}
          items={items}
          canWrite={canWrite}
        />
      )}
    </div>
  )
}
