// Shared, fully local site. It is mounted into a ShadowRoot in the offline
// panel and provisioned as a separate Chromium document in Playwright mode.
export const head = '场次,展区,余位'
export const initial = head + '\n10:00,主展厅,24\n14:30,创意工坊,8'

export function table(text) {
  if (typeof text === 'string' && text.length <= 4096) {
    const [headers, ...rows] = text.split('\n')
    if (
      headers === head &&
      rows.length >= 1 &&
      rows.length <= 30 &&
      rows.every((row) =>
        /^(?:[01]\d|2[0-3]):[0-5]\d,[\p{L}\p{N}][\p{L}\p{N} _-]{0,29},(?:0|[1-9]\d{0,5})$/u.test(
          row,
        ),
      )
    )
      return rows.map((r) => r.split(','))
  }
  throw Error(
    '请使用“场次,展区,余位”标题和 1 至 30 行数据。时间写作 10:00，展区名以字母、文字或数字开头，余位为 0 至 999999 的整数。',
  )
}

export const markup = `
<style>
  :host {display:block;color:#233f37; font:14px/1.55 system-ui,sans-serif}
  .banner {display:flex;align-items:center;justify-content:space-between;gap:10px;padding:17px;background:#edf3e6}
  .banner strong {font-size:16px;font-weight:650}
  .tag {font-size:12px;background:#fff;border-radius:16px;padding:4px 11px}
  .hint {padding:12px 17px;color:#5c7162}
  .scroll {overflow:auto;max-height:240px}
  table {border-collapse:collapse;text-align:left;width:100%;font:inherit}
  td,th {border-top:1px solid #e2e9dd;padding:9px 17px;overflow-wrap:anywhere}
  td:last-child,th:last-child {text-align:right;font-weight:650}
  th {font-weight:500;color:#536c60;font-size:12px}
</style>
<div class="banner"><strong>森屿会展 · 开放日</strong><span class="tag"></span></div>
<form id="signin"><label>演练账号<input id="guest"></label><button>登录</button></form>
<div class="hint"></div>
<section hidden>
<form id="search"><label>关键词<input id="keyword"></label><button>查询</button></form>
<input type="file" accept=".csv">
<div class="scroll"><table hidden><thead><tr><th>场次</th><th>展区</th><th>余位</th></tr></thead><tbody></tbody></table></div>
<button id="download">下载</button>
</section>`

// Kept self-contained so the local service can embed its own fixed source.
// Data from the user can only reach session fields or textContent.
export function install(root, session, defaultSheet, receive) {
  const $ = (s) => root.querySelector(s)
  const ready = () => {
    const logged = session.member === 'guest'
    $('#signin').hidden = logged
    $('section').hidden = !logged
    $('.tag').textContent = logged ? '演练访客 · 已登录' : '尚未登录'
    $('.hint').textContent = logged
      ? '输入“开放日”查看全部场次，也可以按展区筛选。'
      : '登录演练账号后即可查看余位。'
  }
  $('#signin').onsubmit = (event) => {
    event.preventDefault()
    if ($('#guest').value === 'guest') session.member = 'guest'
    ready()
  }
  let csv
  const render = () => {
    if (!session.member) return
    const [head, ...rows] = (session.sheet || defaultSheet).split('\n')
    const query = $('#keyword').value.trim()
    const chosen = rows.filter((line) => ('开放日,' + line).includes(query))
    csv = [head, ...chosen].join('\n')
    const body = $('tbody')
    body.replaceChildren()
    for (const line of chosen) {
      const row = body.insertRow()
      for (const cell of line.split(',')) row.insertCell().textContent = cell
    }
    body.dataset.ready = 'yes'
    $('table').hidden = chosen.length === 0
    $('.hint').textContent = chosen.length
      ? '已找到 ' + chosen.length + ' 场活动'
      : '没有匹配场次，请更换关键词。'
  }
  $('#search').onsubmit = (event) => {
    event.preventDefault()
    render()
  }
  async function upload(file) {
    if (!session.member) return
    session.sheet = await file.text()
    $('#keyword').value = '开放日'
    render()
    $('tbody').dataset.uploaded = 'yes'
  }
  $('input[type=file]').onchange = (event) => upload(event.target.files[0])
  $('#download').onclick = () => {
    if (!csv || !session.member) return
    const blob = new Blob([csv], { type: 'text/csv' })
    if (receive) return receive(blob)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'sessions.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 500)
  }
  ready()
  return upload
}
