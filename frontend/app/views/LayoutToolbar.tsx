import { Box, PenTool, Redo2, Undo2 } from 'lucide-react'
import { type ShellState } from '../hooks/useShell'

export function LayoutToolbar({
  c,
  drawing,
  future,
  history,
  isBuild,
  rewind,
  setDrawing,
}: Pick<ShellState, 'c' | 'drawing' | 'future' | 'history' | 'isBuild' | 'rewind' | 'setDrawing'>) {
  return (
    <>
      {isBuild && (
        <div className="build-controls">
          <div className="build-tabs">
            <button aria-pressed={!drawing} onClick={() => setDrawing(false)}>
              <Box />
              3D 布置
            </button>
            <button aria-pressed={drawing} onClick={() => setDrawing(true)}>
              <PenTool />
              平面建造
            </button>
          </div>
          <div className="build-log">
            <span>
              {c.layout?.areas.length ?? 0} 个房间 ·{' '}
              {c.items.filter((i) => i.kind === 'desk').length} 个工位
            </span>
            <button
              disabled={!history.length}
              aria-label="撤销"
              title="撤销"
              onClick={() => rewind()}
            >
              <Undo2 />
            </button>
            <button
              disabled={!future.length}
              aria-label="重做"
              title="重做"
              onClick={() => rewind(true)}
            >
              <Redo2 />
            </button>
          </div>
        </div>
      )}
    </>
  )
}
