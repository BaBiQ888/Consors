import { MessageSquarePlus } from 'lucide-react'

// Render Markdown as inert text blocks. Input never creates remote images,
// embedded HTML, navigable links, or code in the review window.
export function Article({ body, comment }: { body: string; comment?: (line: number) => void }) {
  const lines = body.split('\n')
  return (
    <article className="article-preview" aria-label="正文预览">
      {lines.map((raw, i) => {
        const line = raw.trim()
        if (!line) return null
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
