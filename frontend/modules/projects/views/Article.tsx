import { MessageSquarePlus } from 'lucide-react'

function cells(line: string) {
  return line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/)
    .map((s) => s.trim().replace(/\\\|/g, '|'))
}

function tableAt(lines: string[], start: number) {
  if (!lines[start].includes('|') || !lines[start + 1]?.includes('|')) return
  const divider = cells(lines[start + 1])
  if (!divider.every((s) => /^:?-+:?$/.test(s))) return
  const header = cells(lines[start])
  if (header.length !== divider.length) return
  const rows: string[][] = []
  let end = start + 2
  while (lines[end]?.includes('|')) {
    const row = cells(lines[end])
    if (row.length !== header.length) break
    rows.push(row)
    end++
  }
  return { header, rows, end }
}

// Render Markdown as inert text blocks. Input never creates remote images,
// embedded HTML, navigable links, or code in the review window.
export function Article({ body, comment }: { body: string; comment?: (line: number) => void }) {
  const lines = body.split('\n')
  let next = 0
  return (
    <article className="article-preview" aria-label="正文预览">
      {lines.map((raw, i) => {
        if (i < next) return null
        const line = raw.trim()
        if (!line) return null
        // The review editor needs a separate comment target for every source line.
        if (!comment) {
          const fence = line.match(/^(`{3,}|~{3,})/)?.[1]
          if (fence && (fence[0] === '~' || !line.includes('`', fence.length))) {
            next = i + 1
            while (next < lines.length) {
              const end = lines[next].trim()
              if (end.startsWith(fence) && /^(`+|~+)$/.test(end)) break
              next++
            }
            const code = lines.slice(i + 1, next).join('\n')
            next++
            return <pre key={i}><code>{code}</code></pre>
          }
          const table = tableAt(lines, i)
          if (table) {
            next = table.end
            return (
              <div key={i} className="prose-table" tabIndex={0} role="region" aria-label="正文表格">
                <table>
                  <thead><tr>{table.header.map((s, j) => <th key={j} scope="col">{s}</th>)}</tr></thead>
                  <tbody>
                    {table.rows.map((row, j) => (
                      <tr key={j}>{row.map((s, k) => <td key={k}>{s}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        }
        const heading = line.match(/^(#{1,6})\s+(.+)/)
        const bullet = line.match(/^(?:[-*+] |(\d+\.) )(.+)/)
        const value = heading?.[2] || bullet?.[2] || line.replace(/^>\s?/, '')
        const chunks = value.split(/(〔第 \d+ 行〕)/g)
        const words = chunks.map((s, k) => (k % 2 ? <small key={k}>{s}</small> : s))
        return (
          <div className="prose-line" key={i}>
            {heading ? (
              heading[1] === '#' ? (
                <h2>{words}</h2>
              ) : (
                <h3>{words}</h3>
              )
            ) : line.startsWith('>') ? (
              <blockquote>{words}</blockquote>
            ) : (
              <p>
                {bullet && <b>{bullet[1] || '•'} </b>}
                {words}
              </p>
            )}
            {comment && (
              <button
                className="comment-line"
                aria-label={'批注第 ' + (i + 1) + ' 行'}
                title={'批注第 ' + (i + 1) + ' 行'}
                onClick={() => comment(i + 1)}
              >
                <MessageSquarePlus size={15} />
              </button>
            )}
          </div>
        )
      })}
    </article>
  )
}
