import { useRef, useState } from 'react'
import {
  ArrowLeft,
  ImagePlus,
  ShieldCheck,
  Sparkles,
  Trash2,
  ScanFace,
  Plus,
  LoaderCircle,
} from 'lucide-react'
import { angles } from '../application/photo/views'
import { type PhotoState, labels } from './usePhotoFit'

export function PhotoPanel({ state: p }: { state: PhotoState }) {
  const input = useRef<HTMLInputElement>(null)
  const [drag, highlight] = useState(false)
  const { progress, errors, notice, previews, current } = p.selection!
  const ready = !!p.draft
  const count = Object.keys(previews).length
  function pick() {
    input.current?.click()
  }
  function edit() {
    p.show(false)
    p.solo(false)
  }
  function slider(name: string, value: number, set: (n: number) => void) {
    return (
      <label className="photo-strength">
        <span>{name}</span>
        <input
          type="range"
          min={0}
          max={140}
          step={5}
          aria-label={name}
          value={value}
          onChange={(e) => {
            edit()
            set(e.target.valueAsNumber)
          }}
        />
        <output>{value}%</output>
      </label>
    )
  }
  return (
    <div
      className="photo-panel fitting-scroll"
      onDragOver={(e) => {
        e.preventDefault()
        highlight(true)
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
          highlight(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        highlight(false)
        void p.select(e.dataTransfer.files)
      }}
    >
      <div className="photo-heading">
        <button onClick={() => p.reset(false)}>
          <ArrowLeft />
          返回
        </button>
        <h3>
          <Sparkles />
          AI 捏脸
        </h3>
        {count > 0 && <button onClick={() => p.reset(true)}>清空照片</button>}
      </div>
      <input
        hidden
        multiple
        type="file"
        ref={input}
        accept="image/jpeg,image/png,image/webp"
        aria-label="上传人像照片"
        onChange={(e) => {
          if (e.target.files) void p.select(e.target.files)
          e.target.value = ''
        }}
      />
      {current ? (
        <div className="photo-reference">
          <img src={previews[current]} alt={labels[current] + '参考照'} />
          <div>
            <strong role="status">
              {!ready ? '请补充正脸' : p.multiple ? count + ' 个角度已融合' : '正脸已生成'}
            </strong>
            <p>{notice ?? (ready ? '点缩略图切换视角' : '已保留侧面参考')}</p>
            <div className="photo-actions">
              <button onClick={pick} disabled={!!progress}>
                <ImagePlus />
                {count === 5 ? '更换照片' : '添加或替换'}
              </button>
              <button onClick={() => p.remove(current)} disabled={!!progress}>
                <Trash2 />
                移除{labels[current]}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button className="photo-upload" onClick={pick} disabled={!!progress}>
          <ImagePlus />
          <strong>选择照片</strong>
          <span>拖入或多选 1–5 张 · JPG、PNG、WebP · 每张 ≤ 10 MB</span>
        </button>
      )}
      {drag && <div className="photo-drop">松开以分析照片</div>}
      {progress && (
        <div role="status" className="photo-progress">
          <LoaderCircle />
          {progress}
        </div>
      )}
      <div className="photo-angles" role="group" aria-label="照片视角">
        {angles.map((key) => {
          const filled = !!previews[key]
          return (
            <button
              key={key}
              disabled={!!progress}
              aria-pressed={current === key}
              aria-label={(filled ? '查看' : '添加') + labels[key]}
              onClick={() => (filled ? p.view(key) : pick())}
            >
              {filled ? (
                <img alt="" src={previews[key]} />
              ) : (
                <span>{key === 'front' ? <ScanFace /> : <Plus />}</span>
              )}
              {labels[key]}
            </button>
          )
        })}
      </div>
      {errors && errors.length > 0 && (
        <div role="alert">
          {errors.map((e, i) => (
            <p key={i} className="photo-error">
              {e}
            </p>
          ))}
        </div>
      )}
      {ready ? (
        <div className="photo-match">
          {p.surface && (
            <div className="photo-style" role="group" aria-label="生成风格">
              <button
                aria-pressed={p.realistic}
                onClick={() => {
                  edit()
                  p.realism(true)
                }}
              >
                照片写实
              </button>
              <button
                aria-pressed={!p.realistic}
                onClick={() => {
                  edit()
                  p.realism(false)
                }}
              >
                原有风格
              </button>
            </div>
          )}
          {slider('五官调整幅度', p.strength, p.adjust)}
          {p.multiple && slider('轮廓立体感', p.depth, p.scale)}
          <div className="photo-checks">
            <label>
              <input
                type="checkbox"
                checked={p.refined}
                onChange={(e) => {
                  edit()
                  p.refine(e.target.checked)
                }}
              />
              细致五官
            </label>
            <label>
              <input
                type="checkbox"
                checked={p.hair}
                onChange={(e) => {
                  edit()
                  p.match(e.target.checked)
                }}
              />
              匹配发型与发色
            </label>
            <label>
              <input
                type="checkbox"
                checked={p.accessories}
                onChange={(e) => {
                  edit()
                  p.keep(e.target.checked)
                }}
              />
              保留原配饰
            </label>
          </div>
          <p>
            {p.multiple
              ? '按照片中鼻尖的朝向分组，同角度的新照片会替换旧照。'
              : '添加同一人的斜侧或侧面照，进一步调整鼻梁、唇部与下颌。'}
          </p>
        </div>
      ) : (
        <div className="photo-tips">
          <strong>一张正脸即可生成，侧脸可选</strong>
          <p>
            使用同一个人的单人照，尽量保持表情和光线一致。自动识别朝向，建议先补充左右约 45°
            的斜侧照。
          </p>
        </div>
      )}
      <div className="photo-privacy">
        <ShieldCheck />
        {p.draft?.portrait
          ? '原照不上传。可辨认的写实纹理仅存于此浏览器，不随存档导出。'
          : '仅在本机处理。照片不会上传，也不会写入存档。'}
      </div>
    </div>
  )
}
