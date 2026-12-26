import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { base, files } from './kokoro.ts'
import type { Decode } from './recognition.ts'

interface Stream {
  acceptWaveform(input: { sampleRate: number; samples: Float32Array }): void
  inputFinished(): void
}
interface OnlineModel {
  createStream(): Stream
  isReady(stream: Stream): boolean
  decode(stream: Stream): void
  getResult(stream: Stream): { text: string }
}
const resources = {
  'encoder.int8.onnx': '5ac51e27981bb4dab01bb9be4958453ba50c3b61c063ddda0eab23fd3671aa4f',
  'decoder.onnx': '06522ad63cec0fdf6809f4e1db9bb4f7d710c34582e3b35db62ac60eccafac7e',
  'joiner.int8.onnx': 'b34584dc6f561089e1d747fedebb3765f2caa72c927ef54d7ca55e5ae40a814b',
  'tokens.txt': '6193c7ea1c96d0d9a1e9652789b40d13a8a913b434a5451e93158f5a09fd6652',
}
export async function zipformer(): Promise<() => Decode> {
  const path = (name: string) => fileURLToPath(new URL('listen/' + name, files))
  // The native engine expects valid transducer files. Check the entire set
  // before constructing a recognizer, including the vocabulary.
  for (const [name, hash] of Object.entries(resources)) {
    if (
      createHash('sha256')
        .update(await readFile(path(name)))
        .digest('hex') !== hash
    )
      throw Error('语音识别资源不匹配。')
  }
  const { OnlineRecognizer }: { OnlineRecognizer: new (config: object) => OnlineModel } =
    createRequire(new URL('package.json', base))('sherpa-onnx-node')
  const model = new OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: path('encoder.int8.onnx'),
        decoder: path('decoder.onnx'),
        joiner: path('joiner.int8.onnx'),
      },
      tokens: path('tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
      debug: 0,
    },
    decodingMethod: 'modified_beam_search',
    maxActivePaths: 4,
  })
  return () => {
    const stream = model.createStream()
    return (samples, final) => {
      if (samples.length) stream.acceptWaveform({ samples, sampleRate: 16000 })
      if (final) {
        stream.acceptWaveform({ samples: new Float32Array(6400), sampleRate: 16000 })
        stream.inputFinished()
      }
      while (model.isReady(stream)) model.decode(stream)
      return model.getResult(stream).text.trim().slice(0, 400)
    }
  }
}
