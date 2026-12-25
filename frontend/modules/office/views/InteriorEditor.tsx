import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  Armchair,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  Copy,
  Footprints,
  Plus,
  Redo2,
  RotateCw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { uid } from '../../../../shared/domain/office/journal'
import { fixtures } from '../../../../shared/domain/office/floor'
import {
  catalogue,
  choices,
  sixSeats,
  conversation,
  fittings,
  furnish,
  layer,
  size,
  suites,
  type Fitting,
  type Kind,
  type Suite,
} from '../../../../shared/domain/office/fittings'
import { conflict, seating } from '../../../../shared/domain/office/seating'
import {
  designError,
  emptyLayout,
  type Layout,
  type Snapshot,
} from '../../../../shared/domain/office/layout'
import { FittingPlan } from './FittingPlan'
import { RoomPreview } from './RoomPreview'

type Props = { c: Company; initial: Suite; arrange: (s: Snapshot, message?: string) => boolean }
const keys = [
  ['ArrowLeft', '向左', -1, 0, ArrowLeft],
  ['ArrowUp', '向上', 0, -1, ArrowUp],
  ['ArrowDown', '向下', 0, 1, ArrowDown],
  ['ArrowRight', '向右', 1, 0, ArrowRight],
] as const
export function InteriorEditor(props: Props) {
  const [open, toggle] = useState(false)
  return (
    <>
      <button className="open-interior" onClick={() => toggle(true)}>
        <Armchair size={17} />
        布置内部家具
      </button>
      {open &&
        createPortal(
          <Editor key={props.c.id} {...props} close={() => toggle(false)} />,
          document.body,
        )}
    </>
  )
}
type Draft = { layout: Layout; suite: Suite; id: string }
function Editor({ c, initial, arrange, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    if (node.showModal) node.showModal()
    else node.setAttribute('open', '')
    return () => node.close?.()
  }, [])
  const [state, set] = useState<Draft>({
    layout: c.layout ?? emptyLayout,
    suite: initial,
    id: fittings(initial, c.layout)[0]?.id ?? '',
  })
  const [past, undo] = useState<Draft[]>([]),
    [future, redo] = useState<Draft[]>([])
  const [preview, show] = useState(false),
    [paths, display] = useState(true),
    [drag, stage] = useState<Fitting>()
  const { suite: f, id } = state,
    room = fixtures[f],
    base = fittings(f, state.layout)
  const replace = (q: Fitting) =>
    furnish(
      state.layout,
      f,
      base.map((v) => (v.id === q.id ? q : v)),
    )
  const plan = drag ? replace(drag) : state.layout
  const list = fittings(f, plan),
    q = list.find((v) => v.id === id),
    rect = q && size(q)
  const next = { layout: plan, items: c.items }
  const issue = designError(next, c)
  const [notice, tell] = useState('')
  const capacity = f === 'meeting' ? seating(plan).count : 0
  const vertical = room.d > room.w * 1.5
  const choose = (id: string) => {
    set({ ...state, id })
    tell('')
  }
  function save(layout: Layout, item = id) {
    undo([...past.slice(-39), state])
    redo([])
    set({ suite: f, layout, id: item })
    stage(undefined)
    tell('')
  }
  function rewind(forward = false) {
    const list = forward ? future : past,
      back = list.at(-1)
    if (!back) return
    undo(forward ? [...past, state] : past.slice(0, -1))
    redo(forward ? future.slice(0, -1) : [...future, state])
    set(back)
    stage(undefined)
    tell('')
  }
  function add(kind: Kind, source?: Fitting) {
    if (list.length >= 32) return tell('本区域已放满 32 件家具')
    // A new piece is selected even in a full room. It can be moved again
    // before applying, or undone in one step without losing previous edits.
    const item = { id: uid(), kind, x: 0, z: 0, rotation: source?.rotation ?? (vertical ? 3 : 0) }
    const { w, d } = size(item)
    let best = Infinity
    for (let z = -room.d / 2 + d / 2; z <= room.d / 2 - d / 2 + 0.001; z += 0.05) {
      for (let x = -room.w / 2 + w / 2; x <= room.w / 2 - w / 2 + 0.001; x += 0.05) {
        const distance = Math.hypot(x - (source?.x ?? 0), z - (source?.z ?? 0))
        if (distance >= best) continue
        const p = { ...item, x: +x.toFixed(3), z: +z.toFixed(3) }
        if (!conflict(f, list, p)) {
          Object.assign(item, p)
          best = distance
        }
      }
    }
    save(furnish(plan, f, [...list, item]), item.id)
  }
  function shift(x: number, z: number) {
    if (!q) return
    const dx = vertical ? -z : x,
      dz = vertical ? x : z
    save(replace({ ...q, x: +(q.x + dx * 0.05).toFixed(3), z: +(q.z + dz * 0.05).toFixed(3) }))
  }
  function rotate() {
    if (!q) return
    const turned = { ...q, rotation: (q.rotation + 1) % 4 }
    const r = size(turned)
    const fit = (v: number, b: number) => Math.max(-b, Math.min(b, v))
    save(
      replace({
        ...turned,
        x: fit(q.x, Math.max(0, (room.w - r.w) / 2)),
        z: fit(q.z, Math.max(0, (room.d - r.d) / 2)),
      }),
    )
  }
  function remove() {
    const result = list.filter((v) => v.id !== id)
    save(furnish(plan, f, result), result[0]?.id ?? '')
  }
  function keyboard(e: KeyboardEvent) {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (drag || e.target instanceof HTMLSelectElement) return
    const dir = keys.find(([key]) => e.key === key)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      rewind(e.shiftKey)
    } else if (dir) {
      e.preventDefault()
      shift(dir[2], dir[3])
    } else if (q && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault()
      remove()
    } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) rotate()
  }
  const label =
    f === 'meeting'
      ? capacity + ' 个可达座位' + (capacity < 4 ? ' · ' + (4 - capacity) + ' 个站位' : '')
      : f === 'tea' && !list.some((v) => v.kind === 'coffee')
        ? '未放置咖啡机台，仍可两人茶歇'
        : f === 'wash' && !list.some((v) => v.kind === 'vanity')
          ? '没有洗手台，暂停洗手活动'
          : list.length + ' 件家具'
  return (
    <dialog
      ref={dialog}
      className="interior-editor"
      onKeyDown={keyboard}
      onCancel={close}
      aria-label="布置内部家具"
    >
      <header>
        <strong>
          <Armchair />
          布置内部家具
        </strong>
        <select
          aria-label="选择设施内部"
          value={f}
          onChange={(e) => {
            const suite = e.target.value as Suite
            set({ suite, layout: state.layout, id: fittings(suite, state.layout)[0]?.id ?? '' })
            tell('')
            e.target.blur()
          }}
        >
          {suites.map((s) => (
            <option value={s} key={s}>
              {fixtures[s].name}
            </option>
          ))}
        </select>
        <div className="interior-history">
          <button
            aria-label="撤销内部调整"
            title="撤销"
            disabled={!past.length}
            onClick={() => rewind()}
          >
            <Undo2 />
          </button>
          <button
            aria-label="重做内部调整"
            title="重做"
            disabled={!future.length}
            onClick={() => rewind(true)}
          >
            <Redo2 />
          </button>
          <button aria-label="放弃内部调整" onClick={close}>
            <X />
          </button>
        </div>
      </header>
      <div className="interior-work">
        <div className="interior-space">
          <div className="interior-tabs">
            <button aria-pressed={!preview} onClick={() => show(false)}>
              平面布置
            </button>
            <button aria-pressed={preview} onClick={() => show(true)}>
              <Box />
              3D 预览
            </button>
            {f === 'tea' &&
              !preview &&
              (['地面', '墙面', '灯具'] as const).map((l) => {
                const piece = list.find((v) => layer(v.kind) === l)
                return (
                  <button
                    key={l}
                    disabled={!piece}
                    aria-pressed={q && layer(q.kind) === l}
                    onClick={() => piece && choose(piece.id)}
                  >
                    {l}
                  </button>
                )
              })}
            {f === 'meeting' && !preview && (
              <button aria-pressed={paths} onClick={() => display(!paths)}>
                <Footprints />
                动线
              </button>
            )}
          </div>
          {preview ? (
            <RoomPreview suite={f} layout={plan} />
          ) : (
            <FittingPlan
              suite={f}
              layout={plan}
              id={id}
              select={choose}
              stage={stage}
              finish={() => {
                if (drag) save(plan, drag.id)
              }}
              showPaths={paths}
            />
          )}
          <small>
            {room.w} × {room.d} 米　{preview ? '左右拖动查看角度' : '拖动摆放，方向键微调 5 厘米'}
          </small>
        </div>
        <div className="interior-tools">
          <h3>调整家具</h3>
          <select
            aria-label="选择内部家具"
            value={id}
            disabled={!list.length}
            onChange={(e) => {
              choose(e.target.value)
              e.target.blur()
            }}
          >
            {!list.length && <option value="">从下方添加家具</option>}
            {list.map((v) => (
              <option key={v.id} value={v.id}>
                {catalogue[v.kind][0]} {list.filter((y) => y.kind === v.kind).indexOf(v) + 1} ·{' '}
                {layer(v.kind)}
              </option>
            ))}
          </select>
          {q && rect && (
            <>
              <div className="interior-measure">
                <span>
                  {rect.w} × {rect.d} 米
                </span>
                <span>{q.rotation * 90}°</span>
              </div>
              <div className="interior-pad">
                {keys.map(([key, title, x, z, Icon]) => (
                  <button
                    key={key}
                    aria-label={'内部家具' + title}
                    title={title + ' 5 厘米'}
                    onClick={() => shift(x, z)}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
              <div className="interior-actions">
                <button onClick={rotate} title="R">
                  <RotateCw />
                  旋转 90°
                </button>
                <button onClick={() => add(q.kind, q)}>
                  <Copy />
                  复制
                </button>
                <button onClick={remove}>
                  <Trash2 />
                  删除
                </button>
              </div>
            </>
          )}
          <h3>添加家具</h3>
          <div className="interior-palette">
            {choices[f].map((k) => (
              <button key={k} onClick={() => add(k)} aria-label={'添加' + catalogue[k][0]}>
                <Plus />
                {catalogue[k][0]}
              </button>
            ))}
          </div>
          <div className="interior-presets">
            {f === 'tea' &&
              list.some((v) => v.kind === 'coffee') &&
              list.some((v) => v.kind === 'fridge') && (
                <button
                  onClick={() => {
                    const coffee = list.find((v) => v.kind === 'coffee')!,
                      fridge = list.find((v) => v.kind === 'fridge')!
                    save(
                      furnish(
                        plan,
                        f,
                        list.map((v) =>
                          v === coffee
                            ? { ...v, x: fridge.x, z: fridge.z }
                            : v === fridge
                              ? { ...v, x: coffee.x, z: coffee.z }
                              : v,
                        ),
                      ),
                      coffee.id,
                    )
                  }}
                >
                  对调咖啡机和冰箱
                </button>
              )}
            {f === 'meeting' && (
              <>
                <button onClick={() => save(furnish(plan, f, conversation), conversation[0].id)}>
                  换成围坐布局
                </button>
                <button onClick={() => save(furnish(plan, f, sixSeats), sixSeats[0].id)}>
                  六人长桌
                </button>
              </>
            )}
            <button onClick={() => save(furnish(plan, f, fittings(f)), fittings(f)[0].id)}>
              恢复本区默认
            </button>
          </div>
        </div>
      </div>
      <footer>
        <span role="status" className={issue || notice ? 'interior-error' : ''}>
          {notice || issue || label}
        </span>
        <button onClick={close}>取消</button>
        <button
          className="primary"
          disabled={!!issue || !!drag}
          onClick={() => {
            if (!past.length || arrange(next, '内部家具已更新')) close()
            else tell('保存失败，请检查当前布局')
          }}
        >
          <Check />
          应用布置
        </button>
      </footer>
    </dialog>
  )
}
