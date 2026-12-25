import { InteriorEditor } from './InteriorEditor'
import { editable } from '../../../../shared/domain/office/fittings'
import { FloorResize } from './FloorResize'
import {
  amenities,
  bounds,
  count,
  directions,
  sides,
  fixtures,
  home,
} from '../../../../shared/domain/office/floor'
import { useState, useRef, useEffect, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  PencilRuler,
  MousePointer2,
  BrickWall,
  Armchair,
  Box,
  Trash2,
  Check,
  RotateCw,
  Plus,
  Minus,
  LayoutGrid,
  MapPin,
} from 'lucide-react'
import {
  uid,
  decor,
  type Company,
  type Item,
  type Point,
} from '../../../../shared/domain/office/model'
import {
  areaAt,
  designError,
  doors,
  drawPart,
  emptyLayout,
  freshItem,
  sampleLayout,
  snap,
  styles,
  tones,
  updatePart,
  translated,
  type Area,
  type Part,
  type Snapshot,
  type Wall,
} from '../../../../shared/domain/office/layout'
import { Blueprint, planPoint, type Scope } from './Blueprint'

const tools = [
  ['select', '选择', MousePointer2],
  ['area', '房间', PencilRuler],
  ['wall', '隔断', BrickWall],
  ['place', '家具', Armchair],
] as const
type Tool = (typeof tools)[number][0]
const toneNames = {
  mint: '薄荷绿',
  ocean: '海蓝',
  honey: '蜜糖黄',
  rose: '陶土红',
  lilac: '丁香紫',
}
const hints = {
  select: '点选对象，拖动移位或拉动方块调整大小',
  area: '拖出矩形，或依次点击两个对角',
  wall: '拖出直线，或依次点击起点和终点',
  place: '选好家具，在图上点击放置',
}
type Gesture = { base: Part; mode: 'new' | 'move' | 'resize'; origin: Point; pointer: number }
function label(p: Part) {
  if ('facility' in p) return fixtures[p.facility].name
  if ('kind' in p) return p.kind === 'desk' ? p.id + ' 工位' : decor[p.kind]
  if ('axis' in p) return styles[p.style] + ' · ' + p.length + ' m' + (p.door ? ' · 有门' : '')
  return p.name + ' · ' + Number((p.w * p.d).toFixed(2)) + ' m²'
}
function newArea(c: Company, start: Point): Area {
  const areas = c.layout?.areas ?? []
  let n = areas.length + 1
  while (areas.some((a) => a.name === '房间 ' + n)) n++
  return {
    ...start,
    id: uid(),
    name: '房间 ' + n,
    w: 0,
    d: 0,
    door: 'open',
    style: 'oak',
    tone: (Object.keys(tones) as Area['tone'][])[areas.length % 5],
    dept: '',
  }
}
function describe(p: Part) {
  if ('facility' in p) return fixtures[p.facility].name + ' · ' + (p.rotation ?? 0) * 90 + '°'
  if ('kind' in p) return decor[p.kind] + ' · ' + (p.rotation ?? 0) * 90 + '°'
  if ('axis' in p) return styles[p.style] + ' · ' + p.length + ' m'
  return p.w + ' × ' + p.d + ' m · ' + Number((p.w * p.d).toFixed(2)) + ' m²'
}

export function Builder({
  c,
  arrange,
  host,
  preview,
  message,
}: {
  c: Company
  arrange: (next: Snapshot, notice?: string) => boolean
  host: HTMLElement
  preview: () => void
  message: (text: string) => void
}) {
  const plan = c.layout ?? emptyLayout
  const [scope, setScope] = useState<Scope>('all')
  const size = bounds(plan)
  const expanded = directions.filter((side) => count(side, plan) > 0)
  useEffect(() => {
    if (scope !== 'all' && scope !== 'wing' && !count(scope, plan)) setScope('all')
  }, [plan, scope])
  const parts: Part[] = [...plan.areas, ...plan.walls, ...c.items, ...amenities(plan)]
  const [id, select] = useState(''),
    [tool, setTool] = useState<Tool>('select'),
    [kind, setKind] = useState<Item['kind']>('desk')
  const [anchor, setAnchor] = useState<Point>(),
    [draft, setDraft] = useState<Part>()
  const drag = useRef<Gesture | undefined>(undefined)
  const picked = parts.find((p) => p.id === id)
  const active = draft ?? picked
  const snapshot = draft ? updatePart(c, draft) : c
  const error = draft ? designError(snapshot, c) : ''
  const occupant = picked && c.staff.find((e) => e.seat === picked.id)
  function cancel() {
    drag.current = undefined
    setAnchor(undefined)
    setDraft(undefined)
  }
  function choose(next: Tool, part = '') {
    cancel()
    setTool(next)
    select(part)
  }
  function save(part: Part) {
    if (arrange(updatePart(c, part))) {
      choose('select', part.id)
      return true
    }
    return false
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || drag.current) return
    const p = planPoint(e, plan, scope)
    const target = e.target as Element
    const hit = parts.find(
      (o) => o.id === target.closest('[data-object]')?.getAttribute('data-object'),
    )
    if (tool === 'select') {
      select(hit?.id ?? '')
      if (!hit) return
      drag.current = {
        origin: p,
        mode: target.closest('[data-resize]') ? 'resize' : 'move',
        base: hit,
        pointer: e.pointerId,
      }
    } else {
      const start = anchor ?? p
      const base =
        tool === 'area'
          ? newArea(c, start)
          : tool === 'place'
            ? freshItem(c.items, kind, start)
            : ({ ...start, id: uid(), axis: 'x', length: 0, style: 'oak', door: false } as Wall)
      drag.current = { origin: start, mode: 'new', base, pointer: e.pointerId }
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function at(g: Gesture, p: Point) {
    const a = g.base
    if (g.mode === 'move' && ('facility' in a || 'kind' in a))
      return translated(a, p.x - g.origin.x, p.z - g.origin.z)
    if (g.mode === 'move')
      return { ...a, x: snap(a.x + p.x - g.origin.x), z: snap(a.z + p.z - g.origin.z) }
    if ('kind' in a || 'facility' in a) return { ...a, ...p }
    return drawPart(a, g.mode === 'resize' ? a : g.origin, p)
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const g = drag.current
    if (g && g.pointer === e.pointerId) setDraft(at(g, planPoint(e, plan, scope)))
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    const g = drag.current
    if (!g || e.pointerId !== g.pointer) return
    const point = planPoint(e, plan, scope)
    const same = point.x === g.origin.x && point.z === g.origin.z
    cancel()
    if (same && g.mode !== 'new') return
    if (same && g.mode === 'new' && !('kind' in g.base)) {
      setAnchor(point)
      return
    }
    save(at(g, point))
  }
  function remove(p: Part) {
    if ('facility' in p) return message('公共设施可移动、旋转或恢复原位')
    if (arrange(updatePart(c, p, true), '已移除，可撤销')) choose('select')
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target instanceof Element && e.target.matches('input,select,textarea')) ||
        document.querySelector('dialog[open]')
      )
        return
      if (e.key === 'Escape') {
        choose('select')
        return
      }
      if (!picked || e.metaKey || e.ctrlKey || e.altKey || drag.current) return
      const dirs: Record<string, Point> = {
        ArrowUp: { x: 0, z: -0.25 },
        ArrowDown: { x: 0, z: 0.25 },
        ArrowLeft: { x: -0.25, z: 0 },
        ArrowRight: { x: 0.25, z: 0 },
      }
      const d = dirs[e.key]
      if (d) {
        e.preventDefault()
        save({ ...picked, x: picked.x + d.x, z: picked.z + d.z })
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        remove(picked)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function changeSize(p: Area | Wall, key: 'w' | 'd' | 'length', n: number) {
    if ('axis' in p) save({ ...p, length: p.length + n })
    else if (key !== 'length') save({ ...p, [key]: p[key] + n })
  }
  function ruler(p: Area | Wall, key: 'w' | 'd' | 'length', name: string) {
    return (
      <div className="ruler">
        <span>{name}</span>
        <button aria-label={'减小' + name} onClick={() => changeSize(p, key, -0.25)}>
          <Minus />
        </button>
        <b>{'axis' in p ? p.length : key === 'd' ? p.d : p.w} m</b>
        <button aria-label={'增加' + name} onClick={() => changeSize(p, key, 0.25)}>
          <Plus />
        </button>
      </div>
    )
  }
  const seats =
    picked && 'w' in picked
      ? c.items.filter((i) => i.kind === 'desk' && areaAt(plan, i)?.id === picked.id)
      : []
  return (
    <div className="builder">
      {createPortal(
        <div className={'drawing glass draw-' + tool}>
          <div className="drawing-bar">
            <b>
              <LayoutGrid size={16} />
              办公区平面图
            </b>
            <span>
              {size.width} × {size.depth} m
            </span>
            <div className="focus-tabs" aria-label="平面图范围">
              {(['all', 'wing', ...expanded] as const).map((k) => (
                <button
                  key={k}
                  aria-pressed={scope === k}
                  onClick={() => {
                    cancel()
                    setScope(k)
                  }}
                >
                  {k === 'all' ? '全图' : k === 'wing' ? '含东翼' : sides[k] + '区'}
                </button>
              ))}
            </div>
            <button onClick={preview}>
              <Box size={15} />
              3D 预览
            </button>
          </div>
          <Blueprint
            scope={scope}
            draft={snapshot}
            c={c}
            active={active}
            invalid={!!error}
            anchor={anchor}
            down={down}
            move={move}
            up={up}
            cancel={cancel}
          />
          <div className={'drawing-note ' + (error ? 'bad' : '')} role="status">
            <span>
              {error || (draft ? describe(draft) : anchor ? '已选起点，请点终点' : hints[tool])}
            </span>
            <small>每格 0.5 m · 可拖动公共设施</small>
          </div>
        </div>,
        host,
      )}
      <div className="plan-tools">
        {tools.map(([k, name, Icon]) => (
          <button key={k} aria-pressed={tool === k} onClick={() => choose(k)}>
            <Icon />
            {name}
          </button>
        ))}
      </div>
      {tool === 'place' && (
        <div className="place-list">
          {(Object.keys(decor) as Item['kind'][]).map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {decor[k]}
            </button>
          ))}
        </div>
      )}
      {tool === 'select' && (
        <select
          aria-label="选择布置对象"
          value={picked?.id ?? ''}
          onChange={(e) => {
            const id = e.target.value
            if (id === '@ceo' || id === '@wash') setScope('wing')
            else if (id.startsWith('@')) setScope('all')
            choose('select', id)
          }}
        >
          <option value="">选择房间、隔断、家具或公共设施</option>
          {parts.map((p, index) => (
            <option key={p.id} value={p.id}>
              {index + 1}. {label(p)}
            </option>
          ))}
        </select>
      )}
      {picked && (
        <div className="part-controls">
          {'w' in picked && (
            <>
              <label>
                房间名称
                <input
                  key={picked.id + picked.name}
                  aria-label="房间名称"
                  defaultValue={picked.name}
                  maxLength={20}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') {
                      e.currentTarget.value = picked.name
                      e.currentTarget.blur()
                    }
                  }}
                  onBlur={(e) => {
                    const v = e.currentTarget.value.trim()
                    if (!v) {
                      message('请输入房间名称')
                      e.currentTarget.value = picked.name
                    } else if (v !== picked.name && !save({ ...picked, name: v }))
                      e.currentTarget.value = picked.name
                  }}
                />
              </label>
              <label>
                所属部门
                <select
                  aria-label="所属部门"
                  value={picked.dept}
                  onChange={(e) => save({ ...picked, dept: e.target.value })}
                >
                  <option value="">公共区域</option>
                  {c.depts.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
              <small className="seat-roll">
                {seats.length
                  ? seats
                      .map(
                        (i) => i.id + ' ' + (c.staff.find((e) => e.seat === i.id)?.name ?? '空闲'),
                      )
                      .join(' · ')
                  : '暂无工位，可用家具工具放置'}
              </small>
              <div className="swatches">
                {(Object.keys(tones) as Area['tone'][]).map((k) => (
                  <button
                    key={k}
                    title={toneNames[k]}
                    aria-label={toneNames[k]}
                    aria-pressed={picked.tone === k}
                    style={{ background: tones[k] }}
                    onClick={() => save({ ...picked, tone: k })}
                  >
                    {picked.tone === k && <Check />}
                  </button>
                ))}
              </div>
              <label>
                围墙与入口
                <select
                  aria-label="围墙与入口"
                  value={picked.door}
                  onChange={(e) => save({ ...picked, door: e.target.value as Area['door'] })}
                >
                  {Object.entries(doors).map(([k, d]) => (
                    <option value={k} key={k}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {'axis' in picked && (
            <button
              className="door-switch"
              aria-label={picked.door ? '封上门洞' : '开门洞'}
              aria-pressed={picked.door}
              onClick={() => save({ ...picked, door: !picked.door })}
            >
              {picked.door ? '封上门洞' : '开门洞'}
              <span>1.5 m</span>
            </button>
          )}
          {!('kind' in picked) && !('facility' in picked) && (
            <>
              {picked.door !== 'open' && (
                <div className="style-list">
                  {(Object.keys(styles) as Wall['style'][]).map((k) => (
                    <button
                      key={k}
                      aria-pressed={picked.style === k}
                      onClick={() => save({ ...picked, style: k })}
                    >
                      {styles[k]}
                    </button>
                  ))}
                </div>
              )}
              {'axis' in picked ? (
                ruler(picked, 'length', '长度')
              ) : (
                <>
                  {ruler(picked, 'w', '宽度')}
                  {ruler(picked, 'd', '进深')}
                </>
              )}
            </>
          )}
          {'facility' in picked && (
            <>
              {editable(picked.facility) && (
                <InteriorEditor c={c} arrange={arrange} initial={picked.facility} />
              )}
              <div className="facility-caption">
                <span>{describe(picked)}</span>
                <button className="link" onClick={() => save(home(picked.facility, plan))}>
                  恢复原位
                </button>
              </div>
              <button
                className="secondary wide"
                onClick={() => save({ ...picked, rotation: ((picked.rotation ?? 0) + 1) % 4 })}
              >
                <RotateCw />
                旋转 90°
              </button>
              <small>拖动整组设施，方向键微调。请给标出的入口和活动位置留出空间。</small>
            </>
          )}
          {'kind' in picked && (
            <>
              <p className="seat-roll">
                <MapPin size={14} />
                {areaAt(plan, picked)?.name || '开放区'} · {occupant?.name || decor[picked.kind]}
              </p>
              <button
                className="secondary wide"
                onClick={() => save({ ...picked, rotation: ((picked.rotation ?? 0) + 1) % 4 })}
              >
                <RotateCw />
                旋转 90°
              </button>
            </>
          )}
          {!occupant && !('facility' in picked) && (
            <button className="link danger" onClick={() => remove(picked)}>
              <Trash2 />
              {'w' in picked ? '删除房间，保留家具' : 'axis' in picked ? '移除隔断' : '移除家具'}
            </button>
          )}
        </div>
      )}
      {!picked && (
        <>
          <p className="plan-copy">
            {tool === 'area'
              ? '先画区域，再指定部门、地毯和开门方向。员工保留原来的座位。'
              : tool === 'wall'
                ? '拖动画出横向或纵向隔断。长度达到 2.5 米后可以开门。'
                : tool === 'place'
                  ? '在图中点击放置，或按住拖动预览位置。'
                  : '拖动会议室、茶水间等公共设施，点「含东翼」可选取东侧设施。'}
          </p>
          <div className="expansion">
            <FloorResize
              c={c}
              arrange={arrange}
              plan
              onChange={() => {
                choose('select')
                setScope('all')
              }}
            />
            {!plan.expanded && (
              <button
                className="secondary wide"
                onClick={() => {
                  if (arrange(sampleLayout(c), '南区已增设两间工作室和两个空工位')) {
                    choose('select')
                    setScope('all')
                  }
                }}
              >
                <LayoutGrid size={16} />
                扩建并布置两间工作室
              </button>
            )}
          </div>
          <small>布局自动保存，支持撤销和重做。</small>
        </>
      )}
    </div>
  )
}
