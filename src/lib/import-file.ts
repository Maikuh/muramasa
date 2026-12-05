const maxImportBytes = 2 * 1024 * 1024

export async function readImportFile(file: File) {
  if (file.size > maxImportBytes) throw new Error('Choose a tone or backup file no larger than 2 MiB.')
  return file.text()
}
