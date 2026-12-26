import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  SlidersHorizontal,
  ChevronRight,
  Dices,
  Sparkles,
  Glasses,
  Palette,
  Redo2,
  ScanFace,
  Scissors,
  Shirt,
  Smile,
  Undo2,
  X,
  PersonStanding,
  Drama,
  Pipette,
} from 'lucide-react'
import {
  appearanceFor,
  variants,
  proportions,
  type Appearance,
  type pigments,
} from '../../../../shared/domain/office/appearance'
import { ActingPanel, useActing } from './ActingPanel'
import { AppearanceStage } from './AppearanceStage'
import { FaceControls, useFaceControls } from './FaceControls'
import { PhotoPanel } from './PhotoPanel'
import { usePhotoFit } from './usePhotoFit'
import type { Surface } from '../application/photo/surface'
import { commitAppearance, type Tone } from '../application/voiceStore'
import { readSurface } from '../application/photo/surfaceStore'
import { Portrait } from './Portrait'

const tabs = [
  ['脸型', ScanFace],
  ['五官', Smile],
  ['发型', Scissors],
  ['配饰', Glasses],
  ['穿搭', Shirt],
  ['体型', PersonStanding],
  ['表情', Drama],
] as const
type Selection = keyof typeof variants
type Color = (typeof pigments)[number]
const labels: Record<Selection, string[]> = {
  face: ['圆脸', '鹅蛋脸', '方脸'],
  hair: ['清爽短发', '波波头', '长发', '卷发', '马尾', '丸子头'],
  fringe: ['斜刘海', '齐刘海', '中分', '露额'],
  eyes: ['杏眼', '圆眼', '笑眼'],
  brows: ['弯眉', '平眉', '挑眉'],
  nose: ['小巧', '圆润', '柔和'],
  mouth: ['微笑', '开怀', '平静'],
  glasses: ['无眼镜', '圆框', '方框'],
  headwear: ['无头饰', '棒球帽', '耳机', '蝴蝶结'],
  earrings: ['无耳饰', '金耳钉', '珍珠'],
  top: ['针织衫', '衬衫', '西装', '卫衣'],
  bottom: ['长裤', '半裙'],
  shoes: ['运动鞋', '乐福鞋'],
}
const skin = [
  '#ffe0bf',
  '#ffd0a8',
  '#ffc198',
  '#edac80',
  '#d08d62',
  '#ad6a49',
  '#874b35',
  '#5d3529',
]
const hair = [
  '#29232a',
  '#392424',
  '#61392b',
  '#9d5433',
  '#d39054',
  '#ebcc98',
  '#bfb8b5',
  '#725675',
]
const eyes = [
  '#2b1a1a',
  '#6c412a',
  '#966535',
  '#324838',
  '#255b6d',
  '#304669',
  '#604c77',
  '#715359',
]
const cloth = [
  '#fff1d6',
  '#f1d5ab',
  '#dda143',
  '#cd5c35',
  '#c37c81',
  '#8d6c92',
  '#6a94ad',
  '#405578',
  '#91b7a2',
  '#3d604f',
  '#665049',
  '#37323a',
]
const choose = <T,>(options: readonly T[]) => options[Math.floor(Math.random() * options.length)]
function shuffle(a: Appearance): Appearance {
  return {
    ...a,
    hair: choose(variants.hair),
    fringe: choose(variants.fringe),
    hairColor: choose(hair),
    top: choose(variants.top),
    bottom: choose(variants.bottom),
    shoes: choose(variants.shoes),
    topColor: choose(cloth),
    bottomColor: choose(cloth),
    shoeColor: choose(cloth),
    accent: choose(cloth),
    headwear: choose(variants.headwear),
    glasses: choose(variants.glasses),
    earrings: choose(variants.earrings),
  }
}
type Props = {
  look: number
  appearance?: Appearance
  cancel: () => void
  apply: (value: Appearance, surface?: Surface, tone?: Tone) => boolean
  pending?: Surface
  pendingTone?: Tone
  name?: string
}
export function AppearanceEditor({
  look,
  appearance,
  apply,
  cancel,
  name,
  pending,
  pendingTone,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [tab, select] = useState(0)
  const [initial] = useState(() => appearance ?? appearanceFor(look))
  const [{ history, index }, setHistory] = useState({
    history: [initial],
    index: 0,
    key: '',
    at: 0,
  })
  const value = history[index]
  const photo = usePhotoFit(value)
  const [tones] = useState(
    () => new Map<string, Tone>(pendingTone ? [[pendingTone.id, pendingTone]] : []),
  )
  const [drafts] = useState(() => new Map<string, Surface>(pending ? [[pending.id, pending]] : []))
  const [saving, busy] = useState(false)
  const [problem, warn] = useState('')
  const [missing, unavailable] = useState(false)
  useLayoutEffect(() => {
    const id = initial.portrait
    if (!id || drafts.has(id)) return
    let active = true
    void readSurface(id).then((s) => {
      if (active) unavailable(!s)
    })
    return () => {
      active = false
    }
  }, [initial, drafts])
  useLayoutEffect(() => {
    for (const id of tones.keys()) if (!history.some((h) => h.voiceprint === id)) tones.delete(id)
    for (const id of drafts.keys()) if (!history.some((h) => h.portrait === id)) drafts.delete(id)
  }, [history, drafts, tones])
  function resource(a: Appearance) {
    return a.portrait
      ? photo.surface?.id === a.portrait
        ? photo.surface
        : drafts.get(a.portrait)
      : undefined
  }
  async function save(a: Appearance) {
    if (saving) return
    warn('')
    const surface = resource(a)
    const tone = a.voiceprint ? tones.get(a.voiceprint) : undefined
    if (!name) {
      apply(a, surface, tone)
      return
    }
    busy(true)
    try {
      await commitAppearance(initial, a, surface, tone, () => !!dialog.current?.open && apply(a))
    } catch {
      warn('无法保存本机形象资源，请检查浏览器存储空间。')
    } finally {
      busy(false)
    }
  }
  const fine = useFaceControls(value, initial, change)
  const acting = useActing(
    tab === 6 && !fine.active && !photo.active,
    look,
    value.voice,
    value.voiceprint,
    value.voiceprint ? tones.get(value.voiceprint) : undefined,
  )
  const shown = !photo.compare && photo.draft ? photo.draft : fine.shown
  function change(patch: Partial<Appearance>, key = '') {
    fine.showOriginal(false)
    const at = performance.now()
    setHistory((current) => {
      const { history, index } = current
      const currentValue = history[index]
      const next = { ...currentValue, ...patch }
      if (!next.voiceprint) delete next.voiceprint
      if (next.voice === undefined) delete next.voice
      if (!next.bodyStyle) delete next.bodyStyle
      if (!next.portrait) delete next.portrait
      if (!next.contour) delete next.contour
      if (!next.sculpt) delete next.sculpt
      if (JSON.stringify(currentValue) === JSON.stringify(next)) return current
      const merge =
        key &&
        index > 0 &&
        key === current.key &&
        (key.startsWith('drag:') || at - current.at < 400)
      const list = [...history.slice(0, merge ? index : index + 1), next].slice(-64)
      return { history: list, index: list.length - 1, key, at }
    })
  }
  function step(delta: number) {
    fine.showOriginal(false)
    setHistory((current) => ({ ...current, index: current.index + delta, key: '' }))
  }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  // Switching panels can remove the focused button. Keep Escape inside
  // the modal instead of letting it trigger the office keyboard shortcuts.
  useLayoutEffect(() => {
    const el = dialog.current!
    if (document.activeElement === document.body) el.focus()
  }, [photo.active, photo.selection, fine.active])
  function options(key: Selection, title: string, icons = false) {
    return (
      <section>
        <h3>{title}</h3>
        <div
          className={'fitting-options' + (icons ? ' with-icons' : '')}
          role="group"
          aria-label={title}
          style={{
            gridTemplateColumns:
              'repeat(' +
              Math.min(4, variants[key].length === 6 ? 3 : variants[key].length) +
              ',1fr)',
          }}
        >
          {variants[key].map((option, i) => (
            <button
              key={option}
              aria-pressed={value[key] === option}
              onClick={() => change({ [key]: option })}
            >
              {icons && (
                <Portrait
                  size={60}
                  value={{
                    ...value,
                    ...(key === 'hair'
                      ? { headwear: 'none' as const, glasses: 'none' as const }
                      : {}),
                    [key]: option,
                  }}
                />
              )}
              {labels[key][i]}
            </button>
          ))}
        </div>
      </section>
    )
  }
  function colors(key: Color, title: string, palette = cloth) {
    return (
      <section>
        <h3>{title}</h3>
        <div className="fitting-colors" role="group" aria-label={title}>
          {palette.map((hex, i) => (
            <button
              key={hex}
              style={{ background: hex }}
              aria-label={title + ' ' + (i + 1)}
              title={hex}
              aria-pressed={value[key] === hex}
              onClick={() => change({ [key]: hex })}
            >
              {value[key] === hex && <Check />}
            </button>
          ))}
          <label
            title={'自选' + title}
            style={{ background: palette.includes(value[key]) ? undefined : value[key] }}
          >
            <Pipette size={16} />
            <input
              type="color"
              value={value[key]}
              aria-label={'自选' + title}
              onChange={(e) => change({ [key]: e.target.value }, key)}
            />
          </label>
        </div>
      </section>
    )
  }
  function slider(key: keyof typeof proportions, title: string) {
    const bound = proportions[key]
    return (
      <section>
        <h3>
          {title}
          <output>{value[key]}%</output>
        </h3>
        <input
          type="range"
          min={100 - bound}
          max={100 + bound}
          value={value[key]}
          aria-label={title}
          onChange={(e) => change({ [key]: Number(e.target.value) }, key)}
        />
      </section>
    )
  }
  function tunePhoto() {
    if (!photo.draft) return
    if (photo.draft.portrait && photo.surface) drafts.set(photo.surface.id, photo.surface)
    change({
      ...photo.draft,
      portrait: photo.draft.portrait,
      sculpt: photo.draft.sculpt,
      contour: photo.draft.contour,
    })
    fine.contouring(photo.multiple)
    photo.reset(false)
    fine.enable(true)
  }
  const enter = (
    <div className="face-entry">
      <button
        className="sculpt-enter photo-enter"
        aria-label="AI 捏脸"
        onClick={() => photo.reset(true)}
      >
        <Sparkles />
        <strong>AI 捏脸</strong>
        <span>多角度照片</span>
        <ChevronRight />
      </button>
      <button className="sculpt-enter" aria-label="精细捏脸" onClick={() => fine.enable(true)}>
        <SlidersHorizontal />
        <strong>精细捏脸</strong>
        <span>手动调整</span>
        <ChevronRight />
      </button>
    </div>
  )
  return createPortal(
    <dialog
      ref={dialog}
      className="fitting"
      aria-busy={saving}
      aria-label="自定义形象"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (photo.active) photo.reset(false)
        else cancel()
      }}
    >
      <div className="fitting-header">
        <h2>
          <Palette size={21} />
          自定义形象
        </h2>
        {!photo.active && (
          <>
            <button
              aria-label="换一套"
              onClick={() => change(shuffle(value))}
              title="随机搭配发型、配饰和穿搭"
            >
              <Dices />
              换一套
            </button>
            <button aria-label="撤销" title="撤销" disabled={index === 0} onClick={() => step(-1)}>
              <Undo2 />
            </button>
            <button
              aria-label="重做"
              title="重做"
              disabled={index === history.length - 1}
              onClick={() => step(1)}
            >
              <Redo2 />
            </button>
          </>
        )}
        <button aria-label="关闭外观编辑器" onClick={cancel}>
          <X />
        </button>
      </div>
      <div className="fitting-body">
        <AppearanceStage
          acting={acting}
          value={shown}
          surface={resource(shown)}
          look={look}
          fine={fine}
          photo={photo.active ? photo : undefined}
        />
        {photo.active ? (
          <PhotoPanel state={photo} />
        ) : fine.active ? (
          <FaceControls state={fine} />
        ) : (
          <div className="fitting-settings">
            <div className="fitting-tabs" role="group" aria-label="外观分类">
              {tabs.map(([title, Icon], i) => (
                <button key={title} aria-pressed={tab === i} onClick={() => select(i)}>
                  <Icon />
                  {title}
                </button>
              ))}
            </div>
            <div className="fitting-scroll" key={tab}>
              {tab === 6 && (
                <ActingPanel
                  state={acting}
                  voiceChange={(tone) => {
                    if (tone) tones.set(tone.id, tone)
                    change({ voiceprint: tone?.id })
                  }}
                  change={(voice) => change({ voice })}
                />
              )}
              {(tab === 0 || tab === 1) && enter}
              {tab === 0 && value.portrait && (
                <div className="photo-local">
                  <span>
                    {missing && initial.portrait === value.portrait
                      ? '此浏览器缺少纹理，已显示原有风格。'
                      : '写实纹理仅保存在本机，切换后保存将删除纹理。'}
                  </span>
                  <button onClick={() => change({ portrait: undefined })}>切回原有风格</button>
                </div>
              )}
              {tab === 0 && (
                <>
                  {options('face', '脸型轮廓', true)}
                  {slider('width', '脸宽')}
                  {colors('skin', '肤色', skin)}
                </>
              )}
              {tab === 1 && (
                <>
                  {options('eyes', '眼睛')}
                  {colors('iris', '瞳色', eyes)}
                  {options('brows', '眉毛')}
                  {options('nose', '鼻子')}
                  {options('mouth', '嘴型')}
                </>
              )}
              {tab === 2 && (
                <>
                  {options('hair', '发型', true)}
                  {options('fringe', '刘海')}
                  {colors('hairColor', '发色', hair)}
                </>
              )}
              {tab === 3 && (
                <>
                  {options('glasses', '眼镜')}
                  {options('headwear', '头饰')}
                  {colors('accent', '头饰颜色')}
                  {options('earrings', '耳饰')}
                </>
              )}
              {tab === 4 && (
                <>
                  {options('top', '上装')}
                  {colors('topColor', '上装颜色')}
                  {options('bottom', '下装')}
                  {colors('bottomColor', '下装颜色')}
                  {options('shoes', '鞋款')}
                  {colors('shoeColor', '鞋子颜色')}
                </>
              )}
              {tab === 5 && (
                <>
                  <section>
                    <h3>身体比例</h3>
                    <div
                      className="fitting-options"
                      role="group"
                      aria-label="身体比例"
                      style={{ gridTemplateColumns: '1fr 1fr' }}
                    >
                      {(['natural', 'classic'] as const).map((style) => (
                        <button
                          key={style}
                          aria-pressed={
                            (value.bodyStyle ?? (value.portrait ? 'natural' : 'classic')) === style
                          }
                          onClick={() => change({ bodyStyle: style })}
                        >
                          {style === 'natural' ? '自然比例' : '原有比例'}
                        </button>
                      ))}
                    </div>
                  </section>
                  {slider('height', '身高')}
                  {slider('build', '胖瘦')}
                  {slider('head', '头部大小')}
                </>
              )}
            </div>
          </div>
        )}
      </div>
      {problem && (
        <p className="photo-error" role="alert">
          {problem}
        </p>
      )}
      <div className="fitting-footer">
        {photo.active ? (
          <>
            <button onClick={() => photo.reset(false)}>取消生成</button>
            <button className="secondary" disabled={photo.blocked || saving} onClick={tunePhoto}>
              <SlidersHorizontal />
              采用并精调
            </button>
            <button
              className="primary"
              disabled={photo.blocked || saving}
              onClick={() => photo.draft && save(photo.draft)}
            >
              <Check />
              {name ? '保存形象' : '应用形象'}
            </button>
          </>
        ) : (
          <>
            <button
              disabled={!index}
              onClick={() =>
                change({
                  ...initial,
                  voice: initial.voice,
                  voiceprint: initial.voiceprint,
                  bodyStyle: initial.bodyStyle,
                  portrait: initial.portrait,
                  sculpt: initial.sculpt,
                  contour: initial.contour,
                })
              }
            >
              还原初始形象
            </button>
            <small>{name ? '正在编辑 ' + name : '应用后，记得提交员工表单'}</small>
            <button className="secondary" onClick={cancel}>
              取消
            </button>
            <button className="primary" disabled={saving} onClick={() => save(value)}>
              <Check />
              {name ? '保存形象' : '应用形象'}
            </button>
          </>
        )}
      </div>
    </dialog>,
    document.body,
  )
}
