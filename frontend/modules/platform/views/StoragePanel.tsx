import { useEffect, useState } from 'react'
import { Archive, Download, RotateCcw, Trash2 } from 'lucide-react'
import type { Save } from '../../../../shared/domain/office/model'
import { type CloudPreview, prepareSnapshot } from '../application/cloud'
import {
  versions,
  versionPrefix,
  storageMessages,
  readVersion,
  saveVersion,
  type StorageState,
} from '../application/storage'

function download(snapshot: CloudPreview) {
  const url = URL.createObjectURL(new Blob([snapshot.raw], { type: 'application/json' }))
  const el = document.createElement('a')
  el.href = url
  el.download =
    'Consors-' + snapshot.name.replace(/[\\/:*?"<>|]/g, '-') + '-' + Date.now() + '.json'
  document.body.appendChild(el)
  el.click()
  el.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function StoragePanel({
  source,
  state,
  retry,
  recover,
  rejected,
  reload,
}: {
  source: Save
  state: StorageState
  retry: () => void
  recover: (raw: string) => void
  rejected: boolean
  reload: () => void
}) {
  const [chosen, pick] = useState(source.active)
  const [rows, list] = useState<ReturnType<typeof versions>>([])
  const [message, note] = useState('')
  const [error, warn] = useState('')
  const [confirm, arm] = useState('')
  const company = source.companies.find((c) => c.id === chosen) ?? source.companies[0]
  function act(fn: () => void) {
    note('')
    warn('')
    arm('')
    try {
      fn()
    } catch (err) {
      warn((err as Error).message)
    }
  }
  function refresh() {
    list(versions(window.localStorage))
  }
  useEffect(() => {
    act(refresh)
    const onChange = (ev: StorageEvent) => {
      if (ev.key === null || ev.key.startsWith(versionPrefix)) act(refresh)
    }
    window.addEventListener('storage', onChange)
    return () => window.removeEventListener('storage', onChange)
  }, [])
  function remove(key: string) {
    if (!key.startsWith(versionPrefix)) return
    localStorage.removeItem(key)
    refresh()
    note('本地历史版本已移除，工作区和下载文件保持不变。')
  }
  return (
    <div className="m28">
      {state !== 'ready' && (
        <section className="m28-alert" role="alert">
          <b>{storageMessages[state]}</b>
          {state === 'quota' ? (
            <>
              <small>
                重试仅保存当前工作区。未创建的公司、未提交的任务请先下载副本，释放空间后重新操作。
              </small>
              <button className="secondary wide" onClick={() => act(retry)}>
                重试保存工作区
              </button>
            </>
          ) : (
            state !== 'damaged' &&
            (confirm === 'reload' ? (
              <>
                <small>重新载入会放弃未保存的改动。请先把需要的公司逐个存为版本或下载。</small>
                <div className="pair">
                  <button className="secondary" onClick={() => arm('')}>
                    返回
                  </button>
                  <button className="secondary" onClick={reload}>
                    确认重新载入
                  </button>
                </div>
              </>
            ) : (
              <button className="secondary wide" onClick={() => arm('reload')}>
                重新载入最新存档
              </button>
            ))
          )}
        </section>
      )}
      {state !== 'damaged' && (
        <>
          <label>
            {rejected ? '本页未写入的公司资料' : '选择要备份的公司'}
            <select
              value={company.id}
              aria-label="备份公司"
              onChange={(ev) => {
                pick(ev.target.value)
                arm('')
                note('')
              }}
            >
              {source.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <small>
            {company.staff.length} 位员工 · {company.tasks.length} 张工作单 ·{' '}
            {company.projects?.length || 0} 个项目
          </small>
          <div className="pair">
            <button
              className="primary"
              disabled={state === 'unavailable'}
              onClick={() =>
                act(() => {
                  saveVersion(localStorage, company)
                  refresh()
                  note('已保存「' + company.name + '」的本地版本。')
                })
              }
            >
              <Archive />
              保存本页版本
            </button>
            <button
              className="secondary"
              onClick={() => act(() => download(prepareSnapshot(company)))}
            >
              <Download />
              下载本页副本
            </button>
          </div>
        </>
      )}
      <p>
        每次备份一家公司，包含正文和批注。值班记录、云端账号、技能授权、长期记忆、调度记录和跨公司合同不随副本恢复。备份留在当前浏览器，清除站点数据会一并移除，请另存重要文件。
      </p>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      <h3>历史版本 · {rows.length} / 12</h3>
      {!rows.length && <p>还没有本地版本。保存后可恢复为独立副本。</p>}
      {rows.map(({ key, preview, timestamp }) => (
        <article key={key}>
          <div className="line">
            <b>{preview?.name ?? '无法读取的版本'}</b>
            <small>
              {timestamp
                ? new Date(timestamp).toLocaleString('zh-CN', { hour12: false })
                : '日期未知'}
            </small>
          </div>
          {preview && (
            <small>
              {preview.staff} 人 · {preview.tasks} 张工作单 · {preview.projects} 个项目 ·{' '}
              {Math.ceil(preview.bytes / 1024)} KiB
            </small>
          )}
          {confirm === key ? (
            <>
              <p>只移除此版本，操作无法撤销。</p>
              <div className="pair">
                <button className="secondary" onClick={() => arm('')}>
                  取消
                </button>
                <button className="secondary" onClick={() => act(() => remove(key))}>
                  确认移除版本
                </button>
              </div>
            </>
          ) : (
            <div className="m28-buttons">
              {preview && (
                <>
                  <button
                    className="link"
                    disabled={state !== 'ready'}
                    onClick={() => act(() => recover(readVersion(localStorage, key).raw))}
                  >
                    <RotateCcw />
                    恢复为副本
                  </button>
                  <button
                    className="link"
                    onClick={() => act(() => download(readVersion(localStorage, key)))}
                  >
                    下载版本
                  </button>
                </>
              )}
              <button className="link danger" onClick={() => arm(key)}>
                <Trash2 />
                移除版本
              </button>
            </div>
          )}
        </article>
      ))}
    </div>
  )
}
