import { verifyMarket, type MarketProof } from '../../../infrastructure/transport/execution'
import { hasLocalService } from '../../../infrastructure/transport/http'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Building,
  ChevronDown,
  CircleCheck,
  FileText,
  Laptop,
  ReceiptText,
  ServerCog,
  Store,
} from 'lucide-react'
import { launchInput } from '../../../../shared/domain/projects/launch'
import { modules } from '../../quality/application/traces'
import type { Seed } from '../../platform/application/workspace'

const route = [
  { id: 58, Icon: FileText },
  { id: 59, Icon: Building },
  { id: 60, Icon: ServerCog },
  { id: 61, Icon: ReceiptText },
  { id: 62, Icon: Laptop },
] as const

type Props = { local: boolean; change: (id: number, seed?: Seed) => void }
export function MarketHome({ local, change }: Props) {
  const [expanded, toggle] = useState(false)
  const [approved, grant] = useState(false)
  const [busy, setBusy] = useState(false)
  const [proof, show] = useState<MarketProof>()
  const [error, warn] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      controller.current?.abort()
      controller.current = null
    },
    [],
  )
  async function verify() {
    if (!local || !approved || controller.current) return
    if (!hasLocalService()) return warn('请从本机服务打开后重试。')
    const live = new AbortController()
    controller.current = live
    setBusy(true)
    show(undefined)
    warn('')
    grant(false)
    try {
      const result = await verifyMarket(live.signal)
      if (!live.signal.aborted) show(result)
    } catch {
      if (!live.signal.aborted) warn('联测未通过。请在完整运行包目录执行 make check-market 查看具体步骤。')
    } finally {
      if (controller.current === live) {
        controller.current = null
        setBusy(false)
      }
    }
  }
  return (
    <section className="market-home" aria-label="春日市集交付">
      <div className="market-top">
        <div className="market-intro">
          <Store size={26} aria-hidden="true" />
          <div>
            <h3>春日市集交付</h3>
            <p>核对两厅的预约名额，分清可预约席位与现场留座。</p>
          </div>
        </div>
        <div className="ws-row">
          <button
            className="market-link"
            aria-expanded={expanded}
            aria-controls="market-check"
            onClick={() => toggle(!expanded)}
          >
            {local ? '本机联测' : '联测说明'} <ChevronDown size={15} />
          </button>
          <button className="market-start" onClick={() => change(58, launchInput)}>
            制作市集文稿 <ArrowRight size={15} />
          </button>
        </div>
      </div>
      <div className="market-path">
        {route.map(({ id, Icon }) => (
          <button key={id} aria-label={'打开' + modules[id]} onClick={() => change(id)}>
            <Icon size={16} aria-hidden="true" />
            {modules[id]}
          </button>
        ))}
      </div>
      <div className="market-info" id="market-check" hidden={!expanded}>
        {local ? (
          <>
            <p>
              用虚构资料创建临时站点和两个测试账号，启动两个本机工作进程。模拟首个节点超时，检查接管、撤权和用量。结束后清理临时数据，不会打开应用或扣款。
            </p>
            <div className="ws-row">
              <label>
                <input
                  type="checkbox"
                  aria-label="授权市集联测"
                  checked={approved}
                  disabled={busy}
                  onChange={(e) => grant(e.target.checked)}
                />
                允许本次隔离联测
              </label>
              <button className="ws-primary" disabled={!approved || busy} onClick={verify}>
                {busy ? '正在核验…' : '开始联测'}
              </button>
              {busy && (
                <button className="ws-btn" onClick={() => controller.current?.abort()}>
                  停止联测
                </button>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            {proof && (
              <div className="market-proof" role="status">
                <div>
                  <strong>
                    <CircleCheck size={16} /> 联测通过
                  </strong>
                  <pre>{proof.text}</pre>
                  <b>
                    {proof.attempts} 次领取 · {proof.units} 单用量 · 预估 $
                    {(proof.estimateCents / 100).toFixed(2)}
                  </b>
                </div>
                <ol>
                  {proof.checks.map((message, i) => (
                    <li key={i}>{message}</li>
                  ))}
                </ol>
              </div>
            )}
          </>
        ) : (
          <p>
            当前可以制作、预览和下载 Word 或
            Excel。要在临时环境验收两个工作进程，请在完整运行包目录执行 make check-market，需 Node.js
            22.13 或更高版本。
          </p>
        )}
        <p>
          使用自己的组织时，先在「云端同步」登录，再到「企业组织」创建或加入组织。转交时需核对组织和授权范围。
        </p>
      </div>
    </section>
  )
}
