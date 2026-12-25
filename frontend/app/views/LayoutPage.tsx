import { InteriorEditor } from '../../modules/office/views/InteriorEditor'
import { editable } from '../../../shared/domain/office/fittings'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  LampFloor,
  Leaf,
  LibraryBig,
  Monitor,
  RotateCw,
  Shapes,
  Sofa,
  Trash2,
  UserRoundPlus,
} from 'lucide-react'
import { FloorResize } from '../../modules/office/views/FloorResize'
import { amenities, fixtures, home, selectedAmenity } from '../../../shared/domain/office/floor'
import { Builder } from '../../modules/office/views/Builder'
import { type Item, decor } from '../../../shared/domain/office/model'
import { empty } from './display'
import { type ShellState } from '../hooks/useShell'

const itemIcons = {
  desk: Monitor,
  plant: Leaf,
  lamp: LampFloor,
  stool: Shapes,
  sofa: Sofa,
  shelf: LibraryBig,
}

export function LayoutPage({
  add,
  arrange,
  board,
  c,
  cardItem: furniture,
  selected,
  hire,
  inPlan,
  isBuild,
  move,
  occupied,
  open,
  setDrawing,
  setSelected,
  staffPage,
  toast,
}: Pick<
  ShellState,
  | 'add'
  | 'arrange'
  | 'board'
  | 'c'
  | 'cardItem'
  | 'selected'
  | 'hire'
  | 'inPlan'
  | 'isBuild'
  | 'move'
  | 'occupied'
  | 'open'
  | 'setDrawing'
  | 'setSelected'
  | 'staffPage'
  | 'toast'
>) {
  const cardItem = selectedAmenity(selected, c.layout) || furniture
  return (
    <>
      {inPlan && board.current && (
        <Builder
          c={c}
          host={board.current}
          arrange={arrange}
          preview={() => setDrawing(false)}
          message={toast}
        />
      )}
      {isBuild && !inPlan && (
        <>
          <InteriorEditor
            c={c}
            arrange={arrange}
            initial={
              cardItem && 'facility' in cardItem && editable(cardItem.facility)
                ? cardItem.facility
                : 'meeting'
            }
          />
          <FloorResize c={c} arrange={arrange} />
          <div className="sub divider">
            <h3>添加家具</h3>
          </div>
          <div className="furniture">
            {(Object.keys(decor) as Item['kind'][]).map((kind) => {
              const Icon = itemIcons[kind]
              return (
                <button key={kind} onClick={() => add(kind)} aria-label={'添加' + decor[kind]}>
                  <Icon />
                  {decor[kind]}
                </button>
              )
            })}
          </div>
          <div className="sub divider">
            <h3>调整家具与公共设施</h3>
          </div>
          <select
            aria-label="选择家具"
            value={cardItem ? cardItem.id : ''}
            onChange={(evt) => setSelected(evt.target.value)}
          >
            {!cardItem && <option value="">选择家具或公共设施</option>}
            <optgroup label="公共设施">
              {amenities(c.layout).map((a) => (
                <option value={a.id} key={a.id}>
                  {fixtures[a.facility].name}
                </option>
              ))}
            </optgroup>
            <optgroup label="家具">
              {c.items.map((v, n) => (
                <option value={v.id} key={v.id}>
                  {v.kind === 'desk'
                    ? v.id + ' 工位 · ' + (occupied(v.id)?.name || '空闲')
                    : decor[v.kind] + ' ' + (n + 1)}
                </option>
              ))}
            </optgroup>
          </select>
          {cardItem ? (
            <>
              {'facility' in cardItem && (
                <div className="facility-caption">
                  <span>公共设施 · {(cardItem.rotation ?? 0) * 90}°</span>
                  <button onClick={() => move(home(cardItem.facility, c.layout))}>恢复原位</button>
                </div>
              )}
              <button
                className="secondary wide rotate-piece"
                onClick={() => move({ ...cardItem, rotation: ((cardItem.rotation ?? 0) + 1) % 4 })}
              >
                <RotateCw />
                旋转 90°
              </button>
              <div className="pad">
                {(
                  [
                    ['向上', 0, -1, ArrowUp],
                    ['向左', -1, 0, ArrowLeft],
                    ['向下', 0, 1, ArrowDown],
                    ['向右', 1, 0, ArrowRight],
                  ] as const
                ).map(([label, x, z, Icon]) => (
                  <button
                    className="secondary"
                    key={label}
                    aria-label={label}
                    title={label}
                    onClick={() =>
                      move({
                        ...cardItem,
                        x: cardItem.x + 0.25 * x,
                        z: cardItem.z + 0.25 * z,
                      })
                    }
                  >
                    <Icon />
                  </button>
                ))}
              </div>
              <p className="description center">
                拖动家具或公共设施，方向键可微调。
                <br />
                绿色可放置，红色表示位置冲突。
              </p>
              {'kind' in cardItem &&
                cardItem.kind === 'desk' &&
                (occupied(cardItem.id) ? (
                  <button
                    className="secondary wide"
                    onClick={() => staffPage(occupied(cardItem.id)!.id)}
                  >
                    查看{occupied(cardItem.id)?.name}的档案
                    <ChevronRight />
                  </button>
                ) : (
                  <button className="secondary wide" onClick={() => hire(cardItem.id)}>
                    <UserRoundPlus />
                    招聘到此工位
                  </button>
                ))}
              {'kind' in cardItem && !occupied(cardItem.id) && (
                <button className="link danger" onClick={() => open('remove')}>
                  <Trash2 />
                  移除{decor[cardItem.kind]}
                </button>
              )}
            </>
          ) : (
            empty('可以拖动公共设施或添加家具')
          )}
        </>
      )}
    </>
  )
}
