import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import type { Suite } from '../../../../shared/domain/office/fittings'
import { fixtures } from '../../../../shared/domain/office/floor'
import type { Layout } from '../../../../shared/domain/office/layout'
import { free } from '../../../demos/fixtures'
import { positionCamera } from '../application/office'
import { loadStudio } from '../application/showroom/geometry'
import { interior } from '../application/showroom/world'

// Draw only on change. A draft never touches the live scene or actor state.
export function RoomPreview({ suite, layout }: { suite: Suite; layout: Layout }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const draw = useRef<(p: Layout) => void>(() => {})
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    const node = canvas.current!
    const context = node.getContext('webgl2', { antialias: true, alpha: true })
    if (!context) {
      setOffline(true)
      return
    }
    const renderer = new T.WebGLRenderer({ canvas: node, context, alpha: true, antialias: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1.5))
    renderer.toneMapping = T.AgXToneMapping
    renderer.toneMappingExposure = 1.35
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    const studio = loadStudio(),
      room = interior(studio),
      camera = new T.OrthographicCamera(-8, 8, 6, -6, 0.1, 110)
    studio.illuminate('day')
    room.front.visible = suite !== 'meeting'
    const { x, z, w, d } = fixtures[suite]
    for (const [f, unit] of room.units) unit.visible = f === suite
    let spin = d > w ? 1.17 : 0.24
    function paint() {
      const width = node.clientWidth,
        height = node.clientHeight
      if (!width || !height) return
      renderer.setSize(width, height, false)
      positionCamera(
        camera,
        width,
        height,
        spin,
        1.11,
        0,
        0,
        'all',
        undefined,
        '',
        { x, z, width: w, depth: d },
        0.59,
      )
      renderer.render(studio.scene, camera)
    }
    draw.current = (p) => {
      room.arrange({ ...p, expanded: false, strips: undefined, placements: undefined })
      room.wing.visible = suite === 'ceo' || suite === 'wash'
      paint()
    }
    const observer = new ResizeObserver(paint)
    observer.observe(node)
    node.onpointerdown = (e) => node.setPointerCapture(e.pointerId)
    node.onpointermove = (e) => {
      if (!node.hasPointerCapture(e.pointerId)) return
      spin -= e.movementX * 0.011
      paint()
    }
    return () => {
      observer.disconnect()
      node.onpointerdown = node.onpointermove = null
      free(room.root)
      studio.dispose()
      renderer.dispose()
    }
  }, [suite])
  useEffect(() => draw.current(layout), [layout, suite])
  return offline ? (
    <p>此设备无法预览三维画面，请切回平面布置。</p>
  ) : (
    <canvas ref={canvas} aria-label="拖动查看房间角度" />
  )
}
