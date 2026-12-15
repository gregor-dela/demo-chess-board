import { describe, expect, test } from 'vitest'
import { roomTurnBody } from '../roomTurn'

describe('room turn notice', () => {
  test('uses the sentence for the room where it is your turn', () => {
    expect(roomTurnBody({
      roomId: 'X',
      opponent: 'Y',
      clock: '2:15',
      yourTurn: true,
    })).toBe('Tvoj turn je v igri X proti Y (potek 2:15) - naredi potezo')
  })

  test('uses the trimmed room id', () => {
    expect(roomTurnBody({
      roomId: ' 482913 ',
      opponent: 'Ana',
      clock: '2:15',
      yourTurn: true,
    })).toBe('Tvoj turn je v igri 482913 proti Ana (potek 2:15) - naredi potezo')
  })

  test('says nothing when it is not your turn', () => {
    expect(roomTurnBody({
      roomId: '100001',
      opponent: 'Ana',
      clock: '2:15',
      yourTurn: false,
    })).toBeNull()
  })

  test('says nothing when the room id is blank', () => {
    expect(roomTurnBody({
      roomId: '  ',
      opponent: 'Y',
      clock: '2:15',
      yourTurn: true,
    })).toBeNull()
  })
})
