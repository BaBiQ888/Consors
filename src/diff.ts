export type Delta = { kind: 'same' | 'add' | 'remove'; left?: number; right?: number; value: string }
// Keep shared edges and use a bounded longest common subsequence for the
// middle. A 30,000-line input should never allocate a quadratic table.
export function compareLines(before: string, after: string): Delta[] {
  const a = before.split('\n'),
    b = after.split('\n'),
    out: Delta[] = []
  let i = 0,
    j = 0,
    x = a.length,
    y = b.length
  const same = () => out.push({ kind: 'same', value: a[i], left: ++i, right: ++j })
  const remove = () => out.push({ kind: 'remove', value: a[i], left: ++i })
  const add = () => out.push({ kind: 'add', value: b[j], right: ++j })
  while (i < x && j < y && a[i] === b[j]) same()
  while (x > i && y > j && a[x - 1] === b[y - 1]) {
    x--
    y--
  }
  const start = i,
    rows = x - i,
    cols = y - j,
    stride = cols + 1
  if (rows && cols && rows * cols <= 1200000) {
    const lcs = new Uint16Array((rows + 1) * stride)
    const pos = (u: number, v: number) => (u - start) * stride + (v - start)
    for (let u = x - 1; u >= i; u--)
      for (let v = y - 1; v >= j; v--) {
        lcs[pos(u, v)] =
          a[u] === b[v] ? 1 + lcs[pos(u + 1, v + 1)] : Math.max(lcs[pos(u + 1, v)], lcs[pos(u, v + 1)])
      }
    while (i < x && j < y) {
      if (a[i] === b[j]) same()
      else if (lcs[pos(i + 1, j)] >= lcs[pos(i, j + 1)]) remove()
      else add()
    }
  }
  while (i < x) remove()
  while (j < y) add()
  while (i < a.length) same()
  return out
}
