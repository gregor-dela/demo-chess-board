import type { RoomErrorCode } from './types'

const MESSAGES: Record<RoomErrorCode, string> = {
  not_found: 'This room does not exist.',
  bad_pin: 'That pin does not match this room.',
  full: 'Both seats are already taken.',
  not_seated: 'Take a seat before moving.',
  not_your_turn: 'Wait for the other player to move.',
  illegal: 'That move is not legal.',
  conflict: 'The board changed. The latest position is showing.',
  waiting: 'Waiting for the other player.',
  bad_request: 'The room request was not valid.',
  unavailable: 'A room could not be created. Try again.',
  offline: 'The room server could not be reached.',
}

export function roomErrorMessage(code: RoomErrorCode): string {
  return MESSAGES[code]
}
