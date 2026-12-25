import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

// The local inference kernels support exactly these two graphs.
export async function photoModels() {
  const sources = {
    face_detection_short_range: '3bc182eb9f33925d9e58b5c8d59308a760f4adea8f282370e428c51212c26633',
    face_landmark: 'c603fa6149219a3e9487dc9abd7a0c24474c77263273d24868378cdf40aa26d1',
  }
  const encoded = []
  for (const [name, digest] of Object.entries(sources)) {
    const bytes = await readFile('vendor/mediapipe/' + name + '.tflite')
    if (createHash('sha256').update(bytes).digest('hex') !== digest)
      throw Error('Unexpected MediaPipe model: ' + name)
    encoded.push(bytes.toString('base64'))
  }
  return encoded
}
