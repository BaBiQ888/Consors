import { useEffect, useState } from 'react'
import { HardDrive, RotateCcw, Trash2 } from 'lucide-react'
import type { DesktopWorkspace, RecoverySet } from '../../infrastructure/transport/desktop'
import { Modal } from './display'

type Choice = { op: 'backup' } | { op: 'restore' | 'remove'; item: RecoverySet }
const size = (bytes: number) => bytes < 1048576
  ? Math.ceil(bytes / 1024) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB'

export function DesktopStorage({ workspace, count, writable }: {
  workspace: DesktopWorkspace
  count: number
  writable: () => boolean
}) {
  const [open, show] = useState(false)
  const [sets, list] = useState<RecoverySet[]>()
  const [choice, choose] = useState<Choice>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    if (!open) return
    let mounted = true
    void workspace.list().then(items => { if (mounted) list(items) })
      .catch(() => { if (mounted) warn('无法读取备份列表。') })
    return () => { mounted = false }
  }, [workspace, open])
  function close() {
    if (busy) return
    show(false)
    warn('')
    choose(undefined)
    list(undefined)
  }
  async function apply() {
    if (!choice || busy || !writable()) return
    wait(true)
    warn('')
    try {
      await workspace.maintain(choice.op, 'item' in choice ? choice.item.slot : undefined)
      if (choice.op === 'remove') {
        list(await workspace.list())
        choose(undefined)
        wait(false)
      }
    } catch (error) {
      wait(false)
      const message = error instanceof Error ? error.message : '操作未确认，请重新打开核对。'
      try { workspace.inspect(); warn(message) }
      catch { warn(message + ' 请关闭此面板，再选择「重新连接工作台」。') }
    }
  }
  return <>
    <button className="secondary wide" onClick={() => show(true)}>
      <HardDrive />工作区备份与恢复
    </button>
    {open && <Modal title="工作区备份与恢复" close={close}>
      <div className="ws-stack">
        <p className="description">
          本机共 {count} 家公司。备份包含员工、项目、工单、费用和工作文件。
          模型密钥、登录会话、同步站和单独保存的版本不在其中。仅供本机恢复，可创建 12 份备份。升级后可额外创建首份新版备份。
        </p>
        {!choice && <>
          <button className="primary wide" disabled={!sets} onClick={() => choose({ op: 'backup' })}>
            创建整套备份
          </button>
          <h3>已保存的工作区{sets && ' · ' + sets.length}</h3>
          {sets?.length === 0 && <p className="description">还没有备份。建议在升级或批量修改前保存一份。</p>}
          {sets?.map(item => <section key={item.slot} className="ws-card ws-stack">
            <strong>{item.name} · 共 {item.count} 家公司</strong>
            <small>{new Date(item.created).toLocaleString()} · {size(item.size)} · v{item.build}</small>
            <div className="pair">
              <button className="secondary" onClick={() => choose({ op: 'restore', item })}>
                <RotateCcw />恢复这份
              </button>
              <button className="secondary" disabled={sets.length < 2} onClick={() => choose({ op: 'remove', item })}>
                <Trash2 />移除
              </button>
            </div>
          </section>)}
        </>}
        {choice && <>
          {'item' in choice && <strong>{choice.item.name} · {new Date(choice.item.created).toLocaleString()} · {size(choice.item.size)}</strong>}
          {choice.op === 'remove' ? <p>移除后无法再用这份备份恢复，当前公司不受影响。</p> : <>
            <p>{choice.op === 'restore'
              ? '将保留当前工作区，再整体切换到所选时间点。备份以后的外部操作和真实费用不会撤回，请勿重复派工。'
              : '将备份所有公司和对应的服务记录。备份可能包含私人资料，请勿分享。'}</p>
            <p className="description">请先保存草稿、结束运行中的工作并暂停定时计划。确认后会暂时停止本机服务，再重新打开办公室。</p>
          </>}
          <div className="pair">
            <button className="secondary" disabled={busy} onClick={() => { choose(undefined); warn('') }}>取消</button>
            <button className="primary" disabled={busy} onClick={apply}>
              {busy ? '正在处理…' : choice.op === 'remove' ? '确认移除' : choice.op === 'restore' ? '确认恢复工作区' : '确认备份'}
            </button>
          </div>
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>}
  </>
}
