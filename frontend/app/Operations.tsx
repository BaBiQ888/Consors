import { WorkEntryProvider } from './workbench/WorkEntryProvider'
import { transferSeed, type WorkTransferDraft } from '../modules/employees/hooks/workTransfer'
import { ClipboardList, PanelsTopLeft, X } from 'lucide-react'
import { DeliveryToolbar } from '../modules/projects/views/DeliveryHub'
import { HarnessDesk } from '../modules/employees/views/HarnessDesk'
import M42Bell from '../modules/collaboration/views/InboxBell'
import { PanelExtras } from './workbench/PanelExtras'
import { PanelHost } from './workbench/Panel'
import { WorkbenchHome } from './workbench/WorkbenchHome'
import { type WorkbenchProps } from './workbench/contracts'
import { badge, lookupModule, modules } from './workbench/registry'
import { gateway } from '../modules/employees/application/pi'
import { remaining } from '../modules/platform/application/duty'
import { useWorkbench } from './workbench/useWorkbench'

export function Operations(props: WorkbenchProps) {
  const { c, duty, openBudget } = props
  const controller = useWorkbench(props, lookupModule, modules[0])
  const {
    area,
    dialog,
    active,
    selected,
    user,
    change,
    leave,
    guard,
    delivering,
    pick,
    harness,
    context,
    deferred,
    defer,
  } = controller
  const model = gateway()
  const remote = !duty && !!document.querySelector('meta[name=consors-cloud]')
  function prepare(draft: WorkTransferDraft) {
    const seed = transferSeed(c, draft)
    if (!seed || (props.canWrite && !props.canWrite()))
      return props.notify('当前公司或人员已变化，请重新核对。')
    change(71, seed)
  }
  return (
    <WorkEntryProvider prepare={prepare} canWrite={props.canWrite} openWork={context.openWork}>
      <dialog
        ref={dialog}
        aria-label="经营工作台"
        className="operations"
        onCancel={(e) => {
          e.preventDefault()
          leave()
        }}
      >
        <div className="ws-shell">
          <div className="ws-rail">
            <div className="ws-sign">
              <PanelsTopLeft size={22} />
              <div>
                经营工作台<small>{c.name}</small>
              </div>
            </div>
            <div role="navigation" className="ws-menu" aria-label="经营模块">
              {modules.map(({ id, name, Icon }) => (
                <button
                  key={id}
                  data-module={id}
                  aria-label={name}
                  aria-current={active.id === id ? 'page' : undefined}
                  onClick={() => change(id)}
                >
                  <Icon size={18} />
                  {name}
                  <small>{badge(id)}</small>
                </button>
              ))}
            </div>
            <div className="ws-connection">
              <b>{duty ? '本机服务版' : remote ? '独立同步站' : '离线单文件版'}</b>
              {duty
                ? model
                  ? '可用 ' + remaining(c) + ' 次模型请求'
                  : '模型未配置'
                : remote
                  ? '快照、后台任务与协作'
                  : '关页运行需本机服务'}
            </div>
          </div>
          <div className="ws-stage">
            <div className="ws-bar">
              <h2>{active.name}</h2>
              <select
                aria-label="切换经营模块"
                className="ws-compact-menu"
                value={active.id}
                onChange={(e) => change(Number(e.target.value))}
              >
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {badge(m.id)} · {m.name}
                  </option>
                ))}
              </select>
              <span className="ws-kicker">{badge(active.id)}</span>
              <M42Bell c={c} open={() => change(42)} compact />
              {duty && (
                <button className="link" onClick={() => guard(openBudget)}>
                  <ClipboardList size={16} />
                  秘书简报
                </button>
              )}
              <button className="icon" onClick={leave} aria-label="关闭工作台" title="返回办公室">
                <X />
              </button>
            </div>
            {props.volatile && (
              <div role="alert" className="ws-alert">
                浏览器空间不足。请勿关闭页面，请先导出公司存档。
              </div>
            )}
            <div
              className="ws-body"
              ref={area}
              data-panel={active.id}
              onChangeCapture={deferred ? () => defer(undefined) : undefined}
              onClickCapture={
                deferred
                  ? (e) => {
                      if (!(e.target as Element).closest('[data-leave]')) defer(undefined)
                    }
                  : undefined
              }
            >
              {deferred && (
                <div className="dp-confirm" data-leave="" role="alert">
                  <strong>当前修改还没保存，离开会丢失本次编辑。</strong>
                  <div className="ws-row">
                    <button className="ws-btn" onClick={() => defer(undefined)}>
                      继续编辑
                    </button>
                    <button
                      className="ws-btn"
                      onClick={() => {
                        defer(undefined)
                        deferred.action()
                      }}
                    >
                      放弃修改并离开
                    </button>
                  </div>
                </div>
              )}
              {delivering && (
                <DeliveryToolbar
                  key={selected.key + '-' + c.portfolio?.active}
                  c={c}
                  id={active.id}
                  open={change}
                  pick={pick}
                />
              )}

              {active.id === 12 && <WorkbenchHome props={props} change={change} user={user} />}
              <PanelExtras c={c} {...controller} />
              {harness ? (
                <HarnessDesk key={c.id} module={active.id} {...context} />
              ) : (
                <PanelHost key={selected.key} info={active} context={context} read={props.read} />
              )}
            </div>
            <div role="status" className={'ws-notice' + (props.notice ? ' show' : '')}>
              {props.notice}
            </div>
          </div>
        </div>
      </dialog>
    </WorkEntryProvider>
  )
}
