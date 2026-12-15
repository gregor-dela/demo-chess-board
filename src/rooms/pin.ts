const PIN_SPAN = 1_000_000

export function isRoomPin(pin: string): boolean {
  return /^\d{6}$/.test(pin)
}

export function randomPin(sample: () => number = Math.random): string {
  const index = Math.abs(Math.floor(sample() * PIN_SPAN)) % PIN_SPAN
  return String(index).padStart(6, '0')
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function randomSalt(fill: (bytes: Uint8Array) => void = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = new Uint8Array(16)
  fill(bytes)
  return bytesToHex(bytes)
}

export async function hashPin(pin: string, salt = randomSalt()): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`))
  return `${salt}.${bytesToHex(new Uint8Array(digest))}`
}

function timingSafeEqual(left: string, right: string): boolean {
  const length = Math.max(left.length, right.length)
  let diff = left.length ^ right.length
  for (let index = 0; index < length; index += 1) {
    const leftCode = index < left.length ? left.charCodeAt(index) : 0
    const rightCode = index < right.length ? right.charCodeAt(index) : 0
    diff |= leftCode ^ rightCode
  }
  return diff === 0
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const dot = stored.indexOf('.')
  if (dot <= 0 || dot !== stored.lastIndexOf('.')) return false
  const salt = stored.slice(0, dot)
  const expected = stored.slice(dot + 1)
  if (!/^[0-9a-f]+$/.test(salt) || !/^[0-9a-f]+$/.test(expected)) return false
  const actual = await hashPin(pin, salt)
  return timingSafeEqual(actual.slice(salt.length + 1), expected)
}
