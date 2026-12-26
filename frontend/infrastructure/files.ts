// The single place the page hands a file to the browser. Panels pass the bytes
// and a name; a desktop host can later route this to its own save dialog here
// instead of in every panel.
export function downloadFile(
  name: string,
  data: Blob | BlobPart | BlobPart[],
  type = 'text/plain;charset=utf-8',
) {
  const blob = data instanceof Blob ? data : new Blob(Array.isArray(data) ? data : [data], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  // Some browsers ignore a click on a detached link.
  document.body?.appendChild(link)
  try {
    link.click()
  } catch (error) {
    // Nothing was handed to the browser. Release the blob now.
    URL.revokeObjectURL(url)
    throw error
  } finally {
    link.remove()
  }
  // The browser reads the URL when the click starts the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
