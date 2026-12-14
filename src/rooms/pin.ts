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

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

// SHA-256 without Web Crypto. Node 18's jsdom exposes crypto.getRandomValues and not subtle.digest.
function sha256(message: Uint8Array): Uint8Array {
  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const round = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ])
  const bitLength = message.length * 8
  const paddedLength = Math.ceil((message.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLength)
  padded.set(message)
  padded[message.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLength - 4, bitLength, false)

  const words = new Uint32Array(64)
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) words[index] = view.getUint32(offset + index * 4, false)
    for (let index = 16; index < 64; index += 1) {
      const earlier = words[index - 15] ?? 0
      const recent = words[index - 2] ?? 0
      const small = rotateRight(earlier, 7) ^ rotateRight(earlier, 18) ^ (earlier >>> 3)
      const large = rotateRight(recent, 17) ^ rotateRight(recent, 19) ^ (recent >>> 10)
      words[index] = (((words[index - 16] ?? 0) + small + (words[index - 7] ?? 0) + large) >>> 0)
    }
    let a = hash[0] ?? 0
    let b = hash[1] ?? 0
    let c = hash[2] ?? 0
    let d = hash[3] ?? 0
    let e = hash[4] ?? 0
    let f = hash[5] ?? 0
    let g = hash[6] ?? 0
    let h = hash[7] ?? 0
    for (let index = 0; index < 64; index += 1) {
      const upper = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)
      const choice = (e & f) ^ (~e & g)
      const temp1 = (h + upper + choice + (round[index] ?? 0) + (words[index] ?? 0)) >>> 0
      const lower = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)
      const majority = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (lower + majority) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    hash[0] = ((hash[0] ?? 0) + a) >>> 0
    hash[1] = ((hash[1] ?? 0) + b) >>> 0
    hash[2] = ((hash[2] ?? 0) + c) >>> 0
    hash[3] = ((hash[3] ?? 0) + d) >>> 0
    hash[4] = ((hash[4] ?? 0) + e) >>> 0
    hash[5] = ((hash[5] ?? 0) + f) >>> 0
    hash[6] = ((hash[6] ?? 0) + g) >>> 0
    hash[7] = ((hash[7] ?? 0) + h) >>> 0
  }
  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  for (let index = 0; index < 8; index += 1) outView.setUint32(index * 4, hash[index] ?? 0, false)
  return out
}

export function randomSalt(fill: (bytes: Uint8Array) => void = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = new Uint8Array(16)
  fill(bytes)
  return bytesToHex(bytes)
}

export async function hashPin(pin: string, salt = randomSalt()): Promise<string> {
  return `${salt}.${bytesToHex(sha256(new TextEncoder().encode(`${salt}:${pin}`)))}`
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
