// Only the two build-pinned MediaPipe FlatBuffers are read here. User files
// supply pixels, never graphs. Batch 1, square NHWC tensors, OHWI filters.
type Tensor = Float32Array

function convolve(
  input: Tensor,
  weights: Tensor,
  bias: Tensor,
  out: Tensor,
  width: number,
  size: number,
  channels: number,
  kernel: number,
  stride: number,
  depthwise: boolean,
) {
  const padding = Math.max(0, Math.floor(((size - 1) * stride + kernel - width) / 2))
  const filters = bias.length
  for (let y = 0, pos = 0; y < size; y++) {
    for (let x = 0; x < size; x++, pos += filters) {
      const row = y * stride - padding,
        col = x * stride - padding
      if (kernel === 1) {
        const from = (row * width + col) * channels
        for (let f = 0, w = 0; f < filters; f++) {
          let sum = bias[f]
          for (let c = 0; c < channels; c++) sum += input[from + c] * weights[w++]
          out[pos + f] = sum
        }
        continue
      }
      out.set(bias, pos)
      for (let i = 0; i < kernel; i++) {
        if (row + i < 0 || row + i >= width) continue
        for (let j = 0; j < kernel; j++) {
          if (col + j < 0 || col + j >= width) continue
          const from = ((row + i) * width + col + j) * channels
          let w = (i * kernel + j) * channels
          if (depthwise) {
            for (let c = 0; c < channels; c++) out[pos + c] += input[from + c] * weights[w + c]
          } else {
            for (let f = 0; f < filters; f++, w += kernel * kernel * channels) {
              let sum = 0
              for (let c = 0; c < channels; c++) sum += input[from + c] * weights[w + c]
              out[pos + f] += sum
            }
          }
        }
      }
    }
  }
}

function half(bits: number) {
  const exponent = (bits >> 10) & 31
  const mantissa = bits & 1023
  return (
    (bits & 32768 ? -1 : 1) *
    (exponent === 0 ? mantissa * 2 ** -24 : (1024 + mantissa) * 2 ** (exponent - 25))
  )
}

// TFLite schema fields are addressed by index in the table's vtable.
function graphReader(model: string) {
  const bytes = Uint8Array.from(atob(model), (c) => c.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  const int = (p: number) => view.getInt32(p, true)
  const short = (p: number) => view.getUint16(p, true)
  const offset = (p: number) => p + int(p)
  function field(table: number, id: number) {
    const vt = table - int(table)
    const entry = 4 + id * 2
    const delta = entry < short(vt) ? short(vt + entry) : 0
    return delta ? table + delta : 0
  }
  const scalar = (table: number, id: number) => {
    const p = field(table, id)
    return p ? int(p) : 0
  }
  const byte = (table: number, id: number) => {
    const p = field(table, id)
    return p ? bytes[p] : 0
  }
  function vector(table: number, id: number, read = int) {
    const start = offset(field(table, id))
    return Array.from({ length: int(start) }, (_, i) => read(start + 4 + 4 * i))
  }
  const modelTable = int(0)
  const graph = vector(modelTable, 2, offset)[0]
  const codes = vector(modelTable, 1, offset).map((t) => byte(t, 0))
  const buffers = vector(modelTable, 4, offset)
  const tensors = vector(graph, 0, offset)
  const shapes = tensors.map((t) => vector(t, 0))
  function weights(id: number) {
    const p = offset(field(buffers[scalar(tensors[id], 2)], 0))
    const result = new Float32Array(int(p) / 2)
    for (let i = 0; i < result.length; i++) result[i] = half(short(p + 4 + 2 * i))
    return result
  }
  const ops = vector(graph, 3, offset).map((op) => {
    const code = codes[scalar(op, 0)]
    const [a, b, c] = vector(op, 1)
    const target = vector(op, 2)[0]
    const stride = code === 3 || code === 4 ? scalar(offset(field(op, 4)), 1) : 1
    return { code, a, b, c, target, stride }
  })
  return { ops, weights, shapes, outputs: vector(graph, 2) }
}

export function predict(model: string, input: Tensor) {
  const { ops, weights, shapes, outputs } = graphReader(model)
  const values: Tensor[] = [input]
  for (const { code, a, b, c, target, stride } of ops) {
    if (code === 6) {
      values[target] = weights(a)
      continue
    } // constant fp16 dequantization
    const x = values[a],
      other = values[b]
    if (code === 22) {
      values[target] = x
      continue
    } // reshape
    const shape = shapes[target]
    const out = (values[target] = new Float32Array(shape.reduce((n, d) => n * d, 1)))
    const n = out.length,
      channels = shapes[a][3]
    switch (code) {
      case 0:
        for (let i = 0; i < n; i++) out[i] = x[i] + other[i]
        break
      case 2:
        out.set(x)
        out.set(other, x.length)
        break // join anchor scales
      case 3:
      case 4:
        convolve(
          x,
          other,
          values[c],
          out,
          shapes[a][1],
          shape[1],
          channels,
          shapes[b][1],
          stride,
          code === 4,
        )
        break
      case 17: {
        // 2x2 max pool, stride 2
        const row = shapes[a][1] * channels
        for (let i = 0, k = 0; i < x.length; i += 2 * row) {
          for (let j = i; j < i + row; j += 2 * channels) {
            for (let p = j; p < j + channels; p++)
              out[k++] = Math.max(x[p], x[p + channels], x[p + row], x[p + row + channels])
          }
        }
        break
      }
      case 19:
        for (let i = 0; i < n; i++) out[i] = Math.max(x[i], 0)
        break
      case 34: // zero pad high channels
        for (let i = 0, j = 0; i < x.length; i += channels, j += shape[3])
          for (let k = 0; k < channels; k++) out[j + k] = x[i + k]
        break
      case 54:
        for (let i = 0; i < n; i++) out[i] = x[i] < 0 ? x[i] * other[i % channels] : x[i]
        break
      default:
        throw Error('Unsupported photo model')
    }
  }
  return outputs.map((i) => values[i])
}
