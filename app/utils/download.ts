export function downloadBlob(blob: Blob, headers: Pick<Headers, 'get'>, fallbackName: string) {
  const objectUrl = URL.createObjectURL(blob)
  const contentDisposition = headers.get('content-disposition') || ''
  const fileNameMatch = contentDisposition.match(/filename="([^"]+)"/i)
  const fileName = fileNameMatch?.[1] || fallbackName
  const link = document.createElement('a')

  link.href = objectUrl
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(objectUrl)
}
