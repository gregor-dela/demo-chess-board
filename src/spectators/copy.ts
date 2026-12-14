export async function copyText(text: string, writeText?: (value: string) => Promise<void>): Promise<boolean> {
  try {
    if (writeText) {
      await writeText(text)
    } else if (typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(text)
    } else {
      throw new Error('clipboard unavailable')
    }
    return true
  } catch {
    return false
  }
}
