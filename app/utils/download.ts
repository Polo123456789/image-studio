export function downloadBlob(blob: Blob, headers: Headers, fallbackName: string) {
  const link = document.createElement('a')
  link.download = headers.get('content-disposition')?.match(/filename="([^"]+)"/i)?.[1] || fallbackName
  const url = URL.createObjectURL(blob)
  try {
    link.href = url
    document.body.appendChild(link)
    link.click()
  }
  finally {
    link.remove()
    URL.revokeObjectURL(url)
  }
}
