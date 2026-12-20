import { zipSync, strToU8 } from 'fflate/browser'
import {
  calculate,
  col,
  formula,
  numeric,
  validDraft,
  type Draft,
  type Sheet,
  type Slide,
} from './documents'

const mime = 'application/vnd.openxmlformats-officedocument.'
export const mimeType = {
  docx: mime + 'wordprocessingml.document',
  xlsx: mime + 'spreadsheetml.sheet',
  pptx: mime + 'presentationml.presentation',
}
const ns = 'http://schemas.openxmlformats.org/'
const r = ns + 'officeDocument/2006/relationships'
const a = ns + 'drawingml/2006/main'
const p = ns + 'presentationml/2006/main'
const x = ns + 'spreadsheetml/2006/main'
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
function esc(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
    .replaceAll('\r', '&#13;')
}
class Parts {
  files: Record<string, Uint8Array> = {}
  overrides: string[] = []
  add(path: string, type: string, data: string) {
    // ZIP distinguishes directories from byte arrays using instanceof. Normalize
    // TextEncoder output when a browser shell supplies it from another realm.
    this.files[path] = new Uint8Array(strToU8(xml + data))
    if (type)
      this.overrides.push(`<Override PartName="/${path}" ContentType="${mime + type}+xml"/>`)
  }
  links(owner: string, refs: [string, string][]) {
    const name = owner.replace(/([^/]*)$/, '_rels/$1.rels')
    this.add(
      name,
      '',
      `<Relationships xmlns="${ns}package/2006/relationships">` +
        refs
          .map(
            ([type, target], i) =>
              `<Relationship Id="rId${i + 1}" Type="${r}/${type}" Target="${target}"/>`,
          )
          .join('') +
        '</Relationships>',
    )
  }
  pack(main: string) {
    this.links('', [['officeDocument', main]])
    this.add(
      '[Content_Types].xml',
      '',
      `<Types xmlns="${ns}package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        this.overrides.join('') +
        '</Types>',
    )
    return zipSync(this.files, { level: 6 })
  }
}
function word(text: string) {
  const parts = new Parts()
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((s) => {
      const h = s.match(/^(#{1,3}) /)?.[1].length || 0
      const body = s
        .slice(h ? h + 1 : 0)
        .split('\t')
        .map((v) => `<w:t xml:space="preserve">${esc(v)}</w:t>`)
        .join('<w:tab/>')
      return `<w:p><w:pPr>${h ? '<w:keepNext/>' : ''}<w:spacing w:before="${h ? 240 : 0}" w:after="120" w:line="360" w:lineRule="auto"/>${h ? '<w:outlineLvl w:val="' + (h - 1) + '"/>' : ''}</w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Microsoft YaHei" w:hAnsi="Calibri"/>${h ? '<w:b/>' : ''}
      <w:color w:val="${h ? '1D604D' : '1E3834'}"/><w:sz w:val="${[23, 42, 34, 29][h]}"/></w:rPr>${body}</w:r></w:p>`
    })
    .join('')
  parts.add(
    'word/document.xml',
    'wordprocessingml.document.main',
    `<w:document xmlns:w="${ns}wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr>
    <w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1250" w:right="1300" w:bottom="1280" w:left="1300" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr></w:body></w:document>`,
  )
  return parts.pack('word/document.xml')
}
const excelStyles = `<styleSheet xmlns="${x}">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF235B4C"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
// SpreadsheetML readers interpret _xHHHH_ inside text. Escape the leading
// underscore, including overlapping sequences such as _x005F_x0041_.
function sheetText(text: string) {
  return esc(text.replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_'))
}
function excel(sheets: Sheet[], preserveNumericText: boolean) {
  const parts = new Parts()
  parts.add(
    'xl/workbook.xml',
    'spreadsheetml.sheet.main',
    `<workbook xmlns="${x}" xmlns:r="${r}"><sheets>` +
      sheets
        .map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('') +
      '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>',
  )
  const refs: [string, string][] = []
  sheets.forEach(({ rows }, index) => {
    const results = calculate(rows)
    const cols = rows[0]
      .map((_, i) => {
        const width = Math.min(
          48,
          Math.max(12, ...rows.map((row) => row[i].replace(/[^\x00-\x7f]/g, '**').length + 3)),
        )
        return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`
      })
      .join('')
    const data = rows
      .map((row, y) => {
        const cells = row
          .map((s, i) => {
            const ref = `<c r="${col(i)}${y + 1}" s="${y ? 0 : 1}"`
            if (formula.test(s)) {
              const result = results[y][i]
              if (result.startsWith('#')) throw Error(col(i) + (y + 1) + ' 的公式需要修正。')
              return ref + `><f>${s.slice(1).toUpperCase()}</f><v>${result}</v></c>`
            }
            if (numeric(s) && (!preserveNumericText || String(Number(s)) === s))
              return ref + `><v>${s}</v></c>`
            return ref + ` t="inlineStr"><is><t xml:space="preserve">${sheetText(s)}</t></is></c>`
          })
          .join('')
        return `<row r="${y + 1}"${y ? '' : ' ht="24" customHeight="1"'}>${cells}</row>`
      })
      .join('')
    const path = 'worksheets/sheet' + (index + 1) + '.xml'
    parts.add(
      'xl/' + path,
      'spreadsheetml.worksheet',
      `<worksheet xmlns="${x}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="18"/><cols>${cols}</cols><sheetData>${data}</sheetData></worksheet>`,
    )
    refs.push(['worksheet', path])
  })
  parts.add('xl/styles.xml', 'spreadsheetml.styles', excelStyles)
  refs.push(['styles', 'styles.xml'])
  parts.links('xl/workbook.xml', refs)
  return parts.pack('xl/workbook.xml')
}

const pptNS = `xmlns:a="${a}" xmlns:p="${p}" xmlns:r="${r}"`
const tree = `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
  <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`
const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
const fonts =
  '<a:latin typeface="Calibri"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface="Arial"/>'
const palette = {
  dk1: '193B33',
  lt1: 'FFFFFF',
  dk2: '305F50',
  lt2: 'F7F5ED',
  accent1: '226453',
  accent2: 'EC9861',
  accent3: '587FAB',
  accent4: 'DC7773',
  accent5: '998CC4',
  accent6: 'D5A343',
  hlink: '006054',
  folHlink: '587FAB',
}
const theme = `<a:theme xmlns:a="${a}" name="Consors"><a:themeElements><a:clrScheme name="Consors">${Object.entries(
  palette,
)
  .map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`)
  .join(
    '',
  )}</a:clrScheme><a:fontScheme name="Consors"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme>
<a:fmtScheme name="Consors"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst>
<a:lnStyleLst>${[6350, 12700, 19050].map((n) => `<a:ln w="${n}">${fill}<a:prstDash val="solid"/></a:ln>`).join('')}</a:lnStyleLst>
<a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst>
<a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
function textBox(title: boolean, text: string) {
  // The reader treats the first paragraph as the title. Keep title line
  // breaks inside that paragraph, separate from the body paragraphs.
  const run = (line: string) => `<a:r><a:rPr lang="zh-CN" sz="${title ? 3400 : 2000}" b="${title ? 1 : 0}"><a:solidFill><a:srgbClr val="${title ? '1D604D' : '304541'}"/></a:solidFill>${fonts}</a:rPr><a:t>${esc(line)}</a:t></a:r>`
  const lines = text.split('\n').map(run)
  const paragraphs = (title ? [lines.join('<a:br/>')] : lines)
    .map((runs) => `<a:p><a:pPr><a:spcAft><a:spcPts val="900"/></a:spcAft></a:pPr>${runs}</a:p>`)
    .join('')
  return `<p:sp><p:nvSpPr><p:cNvPr id="${title ? 2 : 3}" name="${title ? '标题' : '正文'}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr><a:xfrm><a:off x="760000" y="${title ? 590000 : 2020000}"/><a:ext cx="10670000" cy="${title ? 1300000 : 4330000}"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
    <p:txBody><a:bodyPr wrap="square" anchor="${title ? 'ctr' : 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`
}
// Native editable rows keep the same reading order as the Office editor.
// Initial decks have at most four short rows. A longer user revision falls
// back to the free-form body instead of squeezing arbitrary text into bands.
function researchLayout(slide: Slide, index: number, total: number) {
  const lines = slide.body.split('\n')
  if (lines.length > 4 || lines.some((line) => line.length > 132) || slide.title.length > 32) return
  const cover = index === 0
  let id = 1
  const shape = (
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
    fill: string,
    text?: string,
    size = 1800,
    ink = '21433A',
    bold = false,
  ) => {
    // Use points for layout, convert only at the DrawingML boundary.
    const pt = (v: number) => Math.round(v * 12700)
    const body =
      text === undefined
        ? ''
        : `<p:txBody><a:bodyPr wrap="square" anchor="ctr" lIns="203200" rIns="203200" tIns="50800" bIns="50800"><a:normAutofit/></a:bodyPr><a:lstStyle/>
      <a:p><a:pPr algn="l"/><a:r><a:rPr lang="zh-CN" sz="${size}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${ink}"/></a:solidFill>${fonts}</a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></p:txBody>`
    return `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="${pt(x)}" y="${pt(y)}"/><a:ext cx="${pt(width)}" cy="${pt(height)}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>${body}</p:sp>`
  }
  const bg = cover ? '153F36' : 'F6F6EE'
  const layout = [
    shape('底色', 0, 0, 960, 540, bg),
    shape(
      '标题',
      44,
      36,
      872,
      88,
      bg,
      slide.title,
      slide.title.length > 20 ? 2550 : 3280,
      cover ? 'F8FAEE' : '153F36',
      true,
    ),
  ]
  const step = 322 / lines.length
  lines.forEach((line, n) => {
    const color = cover ? (n === 0 ? 'CDECB7' : '205447') : n % 2 ? 'E4EEE6' : 'FFFFFF'
    const ink = cover && n > 0 ? 'F4F8F3' : '173E34'
    const y = 140 + n * step
    const size = lines.length < 3 ? 2150 : lines.length === 3 ? 1870 : 1680
    layout.push(
      shape('正文 ' + (n + 1), 60, y, 840, step - 10, color, line, size, ink, cover && n === 0),
    )
    layout.push(shape('标记 ' + (n + 1), 55, y, 5, step - 10, n % 2 ? 'D39253' : '74AD8D'))
  })
  layout.push(shape('进度底线', 55, 497, 845, 3, cover ? '386A60' : 'DEE4D9'))
  layout.push(shape('页序', 55, 496, (845 * (index + 1)) / total, 5, cover ? 'CDECB7' : '2B6F56'))
  return layout.join('')
}

function powerpoint(slides: Slide[], research: boolean) {
  const parts = new Parts()
  const master = 'ppt/slideMasters/slideMaster1.xml',
    layout = 'ppt/slideLayouts/slideLayout1.xml'
  const main = 'ppt/presentation.xml'
  parts.add(
    main,
    'presentationml.presentation.main',
    `<p:presentation ${pptNS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
    <p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${2 + i}"/>`).join('')}</p:sldIdLst>
    <p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  )
  parts.add('ppt/theme/theme1.xml', 'theme', theme)
  parts.add(
    master,
    'presentationml.slideMaster',
    `<p:sldMaster ${pptNS}><p:cSld>${tree}</p:spTree></p:cSld>
    <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
    <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
    <p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`,
  )
  parts.links(master, [
    ['slideLayout', '../slideLayouts/slideLayout1.xml'],
    ['theme', '../theme/theme1.xml'],
  ])
  parts.add(
    layout,
    'presentationml.slideLayout',
    `<p:sldLayout ${pptNS} type="blank" preserve="1"><p:cSld name="Consors">${tree}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
  )
  parts.links(layout, [['slideMaster', '../slideMasters/slideMaster1.xml']])
  const refs: [string, string][] = [['slideMaster', 'slideMasters/slideMaster1.xml']]
  slides.forEach((s, i) => {
    const path = 'slides/slide' + (i + 1) + '.xml'
    const artwork =
      (research && researchLayout(s, i, slides.length)) ||
      textBox(true, s.title) + textBox(false, s.body)
    parts.add(
      'ppt/' + path,
      'presentationml.slide',
      `<p:sld ${pptNS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="F8F6ED"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
      ${tree}${artwork}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    )
    parts.links('ppt/' + path, [['slideLayout', '../slideLayouts/slideLayout1.xml']])
    refs.push(['slide', path])
  })
  parts.links(main, refs)
  return parts.pack(main)
}
export function writeOffice(draft: Draft, { preserveNumericText = false } = {}) {
  if (!validDraft(draft)) throw Error('请先检查文件名、工作表名称及内容长度。')
  const c = draft.content
  return c.kind === 'docx'
    ? word(c.text)
    : c.kind === 'xlsx'
      ? excel(c.sheets, preserveNumericText)
      : powerpoint(c.slides, draft.source.startsWith('调研交付 · '))
}
