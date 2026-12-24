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
import { emptyLayout } from '../../../shared/domain/office/layout'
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
  cardItem,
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
          <div className="sub">
            <div className="line">
              <h3>添加家具</h3>
              {c.layout?.expanded ? (
                <small>南区已扩建 · 84 m²</small>
              ) : (
                <button
                  className="link"
                  onClick={() =>
                    arrange(
                      { items: c.items, layout: { ...(c.layout ?? emptyLayout), expanded: true } },
                      '南区已扩建 84 平方米，可添加工位或划分房间',
                    )
                  }
                >
                  扩建南区 +84 m²
                </button>
              )}
            </div>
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
            <h3>调整位置</h3>
          </div>
          {cardItem ? (
            <>
              <select
                aria-label="选择家具"
                value={cardItem.id}
                onChange={(evt) => setSelected(evt.target.value)}
              >
                {c.items.map((v, n) => (
                  <option value={v.id} key={v.id}>
                    {v.kind === 'desk'
                      ? v.id + ' 工位 · ' + (occupied(v.id)?.name || '空闲')
                      : decor[v.kind] + ' ' + (n + 1)}
                  </option>
                ))}
              </select>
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
                选中后拖动家具，或按方向键微调。
                <br />
                绿色可放置，红色表示位置冲突。
              </p>
              {cardItem.kind === 'desk' &&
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
              {!occupied(cardItem.id) && (
                <button className="link danger" onClick={() => open('remove')}>
                  <Trash2 />
                  移除{decor[cardItem.kind]}
                </button>
              )}
            </>
          ) : (
            empty('先添加一件家具')
          )}
        </>
      )}
    </>
  )
}
