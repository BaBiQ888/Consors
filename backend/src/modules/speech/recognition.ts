// One stream per utterance. Only feature state stays live between chunks.
// The caller owns a random capability and must send contiguous packet numbers.
export type Packet = { stream: string; part: number; pcm: string; final: boolean }
export type Decode = (samples: Float32Array, final: boolean) => string
type Channel = { next: number; size: number; decode: Decode; expiry: NodeJS.Timeout }
export class Recognition {
  private active = new Map<string, Channel>()
  private ready?: Promise<() => Decode>
  private waiting = 0
  constructor(
    private readonly load: () => Promise<() => Decode>,
    private readonly ttl = 8000,
  ) {}
  close(id: string) {
    const channel = this.active.get(id)
    if (channel) clearTimeout(channel.expiry)
    this.active.delete(id)
  }
  prepare() {
    return (this.ready ??= this.load().catch(() => {
      this.ready = undefined
      throw Error('请安装本机语音识别资源。')
    }))
  }
  async listen(packet: Packet, signal: AbortSignal) {
    const { stream, part, pcm, final } = packet
    signal.throwIfAborted()
    if (this.waiting >= 4) throw Error('语音识别繁忙。')
    this.waiting++
    try {
      const bytes = Buffer.from(pcm, 'base64')
      if (
        bytes.toString('base64') !== pcm ||
        bytes.length % 2 ||
        bytes.length > 16384 ||
        (!final && bytes.length < 2048)
      )
        throw Error('无效音频。')
      const open = await this.prepare()
      signal.throwIfAborted()
      let state = this.active.get(stream)
      if (!state) {
        if (part || this.active.size >= 4) throw Error('语音已过期或繁忙。')
        const decode = open()
        const expiry = setTimeout(() => this.close(stream), this.ttl).unref()
        state = { next: 0, size: 0, decode, expiry }
        this.active.set(stream, state)
      }
      const samples = Float32Array.from(
        { length: bytes.length / 2 },
        (_, i) => bytes.readInt16LE(i * 2) / 32768,
      )
      if (part !== state.next || state.size + samples.length > 16000 * 25)
        throw Error('语音分段不连续或过长。')
      state.next++
      state.size += samples.length
      state.expiry.refresh()
      const text = state.decode(samples, final)
      if (final) this.close(stream)
      signal.throwIfAborted()
      return { text, part, final }
    } catch (error) {
      this.close(stream)
      throw error
    } finally {
      this.waiting--
    }
  }
}
