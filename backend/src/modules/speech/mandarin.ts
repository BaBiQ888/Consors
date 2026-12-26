// Kokoro v1.0 Mandarin input uses IPA with a tone token *before* a final nasal.
// Keep tokens in model order: downstream timing is indexed by this exact sequence.
const consonants: Record<string, string> = {
  b: 'p',
  p: 'pʰ',
  m: 'm',
  f: 'f',
  d: 't',
  t: 'tʰ',
  n: 'n',
  l: 'l',
  g: 'k',
  k: 'kʰ',
  h: 'x',
  j: 'ʨ',
  q: 'ʨʰ',
  x: 'ɕ',
  zh: 'ꭧ',
  ch: 'ꭧʰ',
  sh: 'ʂ',
  r: 'ɻ',
  z: 'ʦ',
  c: 'ʦʰ',
  s: 's',
}
const vowels: Record<string, string> = {
  a: 'a',
  ai: 'ai',
  an: 'an',
  ang: 'aŋ',
  ao: 'au',
  e: 'ɤ',
  ei: 'ei',
  en: 'ən',
  eng: 'əŋ',
  er: 'ɚ',
  ê: 'ɛ',
  i: 'i',
  ia: 'ja',
  ian: 'jɛn',
  iang: 'jaŋ',
  iao: 'jau',
  ie: 'je',
  in: 'in',
  ing: 'iŋ',
  iong: 'jʊŋ',
  iu: 'jou',
  // Standalone you, wei and wen expand to their uncontracted finals.
  iou: 'jou',
  uei: 'wei',
  uen: 'wən',
  o: 'wo',
  ong: 'ʊŋ',
  ou: 'ou',
  u: 'u',
  ua: 'wa',
  uai: 'wai',
  uan: 'wan',
  uang: 'waŋ',
  ui: 'wei',
  un: 'wən',
  uo: 'wo',
  ueng: 'wəŋ',
  ü: 'y',
  üe: 'ɥe',
  üan: 'ɥɛn',
  ün: 'yn',
  m: 'm',
  n: 'n',
  ng: 'ŋ',
}
export function syllable(input: string) {
  const tone =
    ({ 1: '→', 2: '↗', 3: '↓', 4: '↘' } as Record<string, string>)[input.slice(-1)] ?? ''
  let p = input.replace(/[0-5]$/, '').replace('v', 'ü')
  if (!/^[a-züê]+$/.test(p)) return ''
  if (/^(m|n|ng)$/.test(p)) return vowels[p] + tone
  p = p
    .replace(/^yu/, 'ü')
    .replace(/^yi/, 'i')
    .replace(/^y/, 'i')
    .replace(/^wu/, 'u')
    .replace(/^w/, 'u')
    .replace(/^([jqx])u/, '$1ü')
  const key = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])(?=.)/.exec(p)?.[0] ?? ''
  const final = p.slice(key.length)
  const core =
    final === 'i' && /^(zh|ch|sh|r|z|c|s)$/.test(key) ? 'ɨ' : p === 'o' ? 'ɔ' : vowels[final]
  if (!core) return ''
  return (consonants[key] ?? '') + core.replace(/([nŋ]?)$/, tone + '$1')
}
const digits = '零一二三四五六七八九'
function numerals(n: string) {
  if (n.length > 4 || n.startsWith('0')) return Array.from(n, (x) => digits[+x]).join('')
  let word = '',
    zero = false
  for (let i = 0; i < n.length; i++) {
    const d = Number(n[i]),
      k = n.length - i - 1
    if (!d) {
      zero = true
      continue
    }
    if (zero) word += '零'
    zero = false
    if (!(k === 1 && !word && d === 1)) word += digits[d]
    word += ['', '十', '百', '千'][k]
  }
  return word
}
const letters =
  '诶 比 西 迪 伊 艾弗 吉 艾尺 爱 杰 开 艾勒 艾姆 恩 欧 皮 丘 阿尔 艾丝 提 优 维 达布留 艾克斯 歪 贼'.split(
    ' ',
  )
const words = new Intl.Segmenter('zh', { granularity: 'word' })
export function transcribe(text: string, pinyin: (s: string) => string[]) {
  const clean = text
    .normalize('NFKC')
    .replace(/(\d+)%/g, '百分之$1')
    .replace(
      /(\d)\.(\d+)/g,
      (_, a: string, b: string) => a + '点' + Array.from(b, (d) => digits[+d]).join(''),
    )
    .replace(/\d+/g, numerals)
    .replace(/[a-z]/gi, (x) => letters[x.toUpperCase().charCodeAt(0) - 65] + ' ')
  const parts: string[] = []
  for (const { segment } of words.segment(clean)) {
    if (/\p{Script=Han}/u.test(segment)) {
      const word = pinyin(segment).map(syllable).join('')
      if (word) parts.push(word)
    } else if (parts.length && /[，。；：、！？,.!?;:\n]/.test(segment)) {
      const i = parts.length - 1
      if (!/[.?!,]$/.test(parts[i]!))
        parts[i] += /[。.!?]/.test(segment)
          ? segment === '?'
            ? '?'
            : segment === '!'
              ? '!'
              : '.'
          : ','
    }
  }
  const line = parts.join(' ')
  return line && !/[.,!?]$/.test(line) ? line + '.' : line
}
