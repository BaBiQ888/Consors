import { selectedAmenity } from '../../../shared/domain/office/floor'
import { type Item, decor, newItem } from '../../../shared/domain/office/model'
import {
  type Snapshot,
  designError,
  type Movable,
  updatePart,
} from '../../../shared/domain/office/layout'
import { useState } from 'react'
import { type Session } from './useSession'
import { type Navigation } from './useNavigation'

export function useLayout({
  c,
  mutate,
  selected,
  setSelected,
  toast,
}: Pick<Session & Navigation, 'c' | 'mutate' | 'selected' | 'setSelected' | 'toast'>) {
  const [history, setHistory] = useState<Snapshot[]>([]),
    [future, setFuture] = useState<Snapshot[]>([])
  const snapshot = (): Snapshot => ({ items: c.items, layout: c.layout })
  function remember() {
    setHistory((s) => [...s.slice(-23), snapshot()])
    setFuture([])
  }
  function arrange(next: Snapshot, message = '布局已保存') {
    const issue = designError(next, c)
    if (issue) {
      toast(issue)
      return false
    }
    if (
      !mutate((x) => {
        x.items = next.items
        x.layout = next.layout
      }, message)
    )
      return false
    remember()
    if (!selectedAmenity(selected) && !next.items.some((i) => i.id === selected))
      setSelected(next.items[0]?.id ?? '')
    return true
  }
  function rewind(redo = false) {
    const next = (redo ? future : history).at(-1)
    if (!next) return
    if (
      !mutate(
        (x) => {
          x.items = next.items
          x.layout = next.layout
        },
        redo ? '已重做' : '已撤销',
      )
    )
      return
    if (redo) {
      setHistory((h) => [...h, snapshot()])
      setFuture((f) => f.slice(0, -1))
    } else {
      setFuture((f) => [...f, snapshot()])
      setHistory((h) => h.slice(0, -1))
    }
    if (!selectedAmenity(selected) && !next.items.some((i) => i.id === selected))
      setSelected(next.items[0]?.id ?? '')
  }
  function move(i: Movable) {
    const old = selectedAmenity(i.id, c.layout) ?? c.items.find((y) => y.id === i.id)
    if (!old || (old.x === i.x && old.z === i.z && old.rotation === i.rotation)) return
    if (arrange(updatePart(c, i))) setSelected(i.id)
  }
  function add(kind: Item['kind']) {
    try {
      const next = newItem(c.items, kind, c.layout)
      if (
        arrange(
          { items: [...c.items, next], layout: c.layout },
          '已放置' + decor[kind] + '，可拖动调整',
        )
      )
        setSelected(next.id)
    } catch (error) {
      toast((error as Error).message)
    }
  }

  function resetLayout() {
    setHistory([])
    setFuture([])
  }

  return { history, future, remember, arrange, rewind, move, add, resetLayout }
}
export type Layout = ReturnType<typeof useLayout>
