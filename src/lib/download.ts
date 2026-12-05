export function download(contents: string, filename: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
