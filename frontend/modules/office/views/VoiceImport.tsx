import { useState, useEffect, useRef } from 'react'
import { AudioLines, Upload } from 'lucide-react'
import { importVoice, localVoiceHost } from '../application/voiceImport'
import { readTone, type Tone } from '../application/voiceStore'

export function VoiceImport({
  id,
  draft,
  change,
  stop,
}: {
  id?: string
  draft?: Tone
  change: (tone?: Tone) => void
  stop: () => void
}) {
  const [consent, check] = useState(false)
  const [busy, wait] = useState(false)
  const [message, warn] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  const current = useRef<AbortController>(undefined)
  useEffect(() => {
    let active = true
    wait(false)
    warn('')
    check(false)
    if (id && !draft)
      void readTone(id).catch(() => {
        if (active) warn('本机缺少音色，请重新上传或移除。')
      })
    return () => {
      active = false
      current.current?.abort()
    }
  }, [id, draft])
  async function select(file: File) {
    stop()
    current.current?.abort()
    const request = (current.current = new AbortController())
    wait(true)
    warn('')
    try {
      const tone = await importVoice(
        file,
        consent,
        AbortSignal.any([request.signal, AbortSignal.timeout(35000)]),
      )
      if (!request.signal.aborted) {
        stop()
        change(tone)
      }
    } catch (e) {
      if (!request.signal.aborted)
        warn(e instanceof Error && !(e instanceof DOMException) ? e.message : '提取失败，请重试。')
    } finally {
      if (!request.signal.aborted) wait(false)
    }
  }
  if (!localVoiceHost()) return <p>克隆音色仅在本机地址可用。</p>
  return (
    <section className="voice-import">
      <h3>
        <span>
          <AudioLines />
          克隆我的音色
        </span>
        <span role="status">
          {busy ? '正在提取…' : id ? (draft ? '待保存' : '已启用') : '仅本机'}
        </span>
      </h3>
      <p>选择 4–15 秒的清晰独白，避免背景音乐和混响。支持 WAV、MP3 等，最大 8 MB。</p>
      <label>
        <input
          type="checkbox"
          checked={consent}
          disabled={busy}
          onChange={(e) => check(e.target.checked)}
        />
        这是我的录音，我同意用于该员工的合成语音
      </label>
      <div className="acting-buttons">
        {busy ? (
          <button
            onClick={() => {
              current.current?.abort()
              wait(false)
            }}
          >
            取消提取
          </button>
        ) : (
          <>
            <button disabled={!consent} onClick={() => ref.current?.click()}>
              <Upload />
              {id ? '更换录音' : '上传录音'}
            </button>
            {id && (
              <button
                onClick={() => {
                  stop()
                  change()
                }}
              >
                移除音色
              </button>
            )}
          </>
        )}
      </div>
      <input
        hidden
        ref={ref}
        type="file"
        accept="audio/*"
        aria-label="本人音色录音"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void select(file)
        }}
      />
      {message && <div role="alert">{message}</div>}
      <p>
        录音仅供本机服务提取，不保存原音。保存形象时，音色特征留在此浏览器，移除后保存即可删除。
      </p>
    </section>
  )
}
