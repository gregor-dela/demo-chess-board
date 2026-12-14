export const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function isRoomCode(code: string): boolean {
  return code.length === 6 && [...code].every((char) => ROOM_ALPHABET.includes(char))
}

export function randomRoomCode(sample: () => number = Math.random): string {
  let code = ''
  for (let index = 0; index < 6; index += 1) {
    const raw = Math.abs(Math.floor(sample() * ROOM_ALPHABET.length)) % ROOM_ALPHABET.length
    code += ROOM_ALPHABET[raw]
  }
  return code
}
