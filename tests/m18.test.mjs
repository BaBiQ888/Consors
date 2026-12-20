import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { unzipSync, strFromU8, strToU8, zipSync } from 'fflate'
import { load } from './load.mjs'
const w = new JSDOM('').window
globalThis.DOMParser = w.DOMParser
const { readFile, delimited } = await load('frontend/modules/projects/application/documentsRead.ts')
const { writeOffice } = await load('shared/domain/projects/documentsWrite.ts')
const desk = await load('shared/domain/projects/documents.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const doc = { kind: 'docx', text: '# 审阅稿\n  副标题 & <资料>\t报价 \n\n下一行' }
const sheet = {
  kind: 'xlsx',
  sheets: [
    {
      name: '总表',
      rows: [
        ['成员', '数据'],
        ['小满_x0041_', '21.8'],
        ['002', '7'],
        ['总计', '=SUM(B2:B3)'],
      ],
    },
    { name: '第二张', rows: [['换行\n文本', '=HYPERLINK("external")']] },
  ],
}
const slides = {
  kind: 'pptx',
  slides: [
    { title: '第一张', body: '甲 & 乙\n丙' },
    { title: '第二张\n标题续行 & <备注>', body: '单独的正文' },
    { title: '复盘', body: '行动一\n\n行动二' },
  ],
}
for (const content of [doc, sheet, slides]) {
  test('M18 Office 内容、内部链接和 XML 往返 · ' + content.kind, () => {
    const data = writeOffice({ title: '资料', source: '', content })
    const files = unzipSync(data)
    assert.ok(files['[Content_Types].xml'])
    for (const [name, bytes] of Object.entries(files)) {
      const xml = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
      assert.equal(xml.querySelector('parsererror'), null, name)
      for (const rel of xml.getElementsByTagNameNS('*', 'Relationship')) {
        const base = name.replace(/_rels\/[^/]+$/, '')
        const path = new URL(rel.getAttribute('Target'), 'https://local/' + base).pathname.slice(1)
        assert.ok(files[path], path)
      }
    }
    if (content.kind === 'xlsx') {
      assert.match(strFromU8(files['xl/worksheets/sheet1.xml']), /<v>28.8<\/v>/)
      assert.doesNotMatch(strFromU8(files['xl/worksheets/sheet2.xml']), /<f>/)
    }
    assert.deepEqual(readFile('测试.' + content.kind, data).content, content)
  })
}
test('M18 Excel 按关系解析工作表，读取共享字符串、空单元格及不受支持公式的缓存值', () => {
  const data = zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="urn:r"><sheet name="表格" r:id="rId2"/></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId2" Target="/xl/worksheets/sheet5.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet5.xml': strToU8(
      '<worksheet><row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2"><f>FOO()</f><v>42</v></c></row></worksheet>',
    ),
    'xl/sharedStrings.xml': strToU8('<sst><si><r><t>金</t></r><r><t>额_x005F_x0041_</t></r></si></sst>'),
  })
  assert.deepEqual(readFile('表.xlsx', data).content.sheets[0].rows, [
    ['', '', ''],
    ['', '金额_x0041_', '42'],
  ])
})
test('M18 CSV、公式范围和循环引用，拒绝畸形文档', () => {
  assert.deepEqual(delimited('"甲,乙","""一"""\n"丙\n丁",4\n', ','), [
    ['甲,乙', '"一"'],
    ['丙\n丁', '4'],
  ])
  assert.throws(() => delimited('"bad', ','))
  assert.throws(() =>
    readFile('test.docx', zipSync({ 'word/document.xml': strToU8('<!DOCTYPE test><test/>') })),
  )
  assert.throws(() => readFile('test.xlsx', new Uint8Array(100)))
  assert.throws(() => delimited('a,'.repeat(30), ','))
  const rs = desk.calculate([['=SUM(B1:B1)', '=SUM(A1:A1)', '=COUNT(A9:A22)']])
  assert.deepEqual(rs[0], ['#CYCLE!', '#CYCLE!', '#REF!'])
  assert.deepEqual(desk.calculate([['1', '2', '=AVERAGE(A1:B1)', '=COUNT(A1:C1)']])[0], [
    '1',
    '2',
    '1.5',
    '3',
  ])
})
test('M18 按公司隔离、保留历史、阻止旧版本覆盖，批注和还原可随存档恢复', () => {
  const c = makeCompany('测试', true),
    b = makeCompany('另一个', true)
  const draft = { title: '例会', source: '会议', content: doc }
  const id = desk.saveRevision(c, draft)
  assert.throws(() => desk.saveRevision(b, draft, id, 1))
  desk.saveRevision(c, { ...draft, title: '例会反馈' }, id, 1)
  assert.throws(() => desk.saveRevision(c, draft, id, 1))
  desk.saveRevision(c, draft, id, 2, 1)
  desk.addNote(c, id, 1, c.staff[0].id, '注意时间')
  desk.toggleNote(c, id, c.m18.files[0].notes[0].id)
  assert.equal(c.m18.files[0].notes[0].resolved, true)
  assert.equal(c.m18.files[0].versions[2].parent, 1)
  assert.deepEqual(restore(backup(c), []).m18, c.m18)
  c.m18.files[0].versions[1].parent = 2
  assert.equal(desk.validM18(c.m18, c), false)
  assert.throws(() => restore(backup(c), []))
})

test('M18 编辑器可保存、恢复、批注、传递会议内容，并下载可重新打开的 Office 文件', async (t) => {
  const { build } = await import('esbuild')
  const { run, wait } = await import('./browser-fixture.mjs')
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
      import {useState} from 'react'
      import {createRoot} from 'react-dom/client'
      import M18 from './frontend/modules/projects/views/DocumentsPanel'
      import {makeCompany} from './shared/domain/office/model'
      function Root(){
        const [c,set]=useState(() => makeCompany('公司',true))
        return <M18 c={c} notify={(s)=>window.msg=s}
          mutate={fn=>{const next=structuredClone(c);fn(next);set(next);return true}}
          share={(...a)=>window.shared=a}/>
      }
      createRoot(document.getElementById('app')).render(<Root/>)
      requestAnimationFrame(() => {})
    `,
    },
    jsx: 'automatic',
    bundle: true,
    write: false,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const html =
    '<div id="app"></div><script>' +
    bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') +
    '</script>'
  const ui = await run(t, undefined, { html })
  const { d, click, downloads } = ui
  const field = (label) => d.querySelector('[aria-label="' + label + '"]')
  async function fill(label, value) {
    const el = field(label)
    assert.ok(el, label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new d.defaultView.Event('input', { bubbles: true }))
    el.dispatchEvent(new d.defaultView.Event('change', { bubbles: true }))
    await wait()
  }
  await fill('文档正文', '初稿')
  assert.ok(d.querySelector('[data-unsaved=true]'))
  await click('保存版本')
  await fill('文档正文', '再版')
  await click('保存版本')
  await fill('查看版本', '0')
  await click('恢复为新版')
  assert.equal(field('文档正文').value, '初稿')
  await fill('批注', '请复核')
  await click('添加批注')
  await click('带入会议与待处理批注')
  assert.equal(d.defaultView.shared[0], 16)
  assert.match(d.defaultView.shared[2], /初稿.*请复核/s)
  await click('下载 DOCX')
  await click('新建表格')
  await fill('A1', '10')
  await fill('A2', '20')
  await fill('A3', '=SUM(A1:A2)')
  assert.equal(field('A3').value, '30')
  await click('保存版本')
  await click('下载 XLSX')
  await click('新建演示')
  await fill('幻灯片标题', '我的演示')
  await click('＋ 新建页')
  await fill('幻灯片标题', '第二页')
  await click('下载 PPTX')
  assert.equal(downloads.length, 3)
  const results = await Promise.all(
    downloads.map(
      async ({ blob, name }) => readFile(name, new Uint8Array(await blob.arrayBuffer())).content,
    ),
  )
  assert.equal(results[0].text, '初稿')
  assert.equal(results[1].sheets[0].rows[2][0], '=SUM(A1:A2)')
  assert.equal(results[2].slides[1].title, '第二页')
  await click('保存版本')
  const upload = async (name, blob) => {
    const input = field('导入办公文件')
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [{ name, size: blob.size, arrayBuffer: () => blob.arrayBuffer() }],
    })
    input.dispatchEvent(new d.defaultView.Event('change', { bubbles: true }))
    await wait()
  }
  await upload('测试.pdf', new Blob(['%PDF-1.7']))
  assert.equal(d.querySelector('.m18 a[target="_blank"]').href, 'blob:local-file')
  await upload(
    '预览.png',
    new Blob([
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aU7sAAAAASUVORK5CYII=',
        'base64',
      ),
    ]),
  )
  await click('旋转')
  assert.equal(d.querySelector('.m18 img').style.transform, 'rotate(90deg)')
  await click('新建审阅笔记')
  assert.match(field('文档正文').value, /预览.png/)
  await click('保存版本')
  await upload(downloads[0].name, downloads[0].blob)
  assert.equal(field('文档正文').value, '初稿')
  let paper
  d.defaultView.print = () => {
    paper = d.querySelector('body > .m18-print')?.textContent
    d.defaultView.dispatchEvent(new d.defaultView.Event('afterprint'))
  }
  await click('打印 / 存为 PDF')
  assert.equal(paper, '初稿')
})
