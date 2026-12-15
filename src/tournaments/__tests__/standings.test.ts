import { describe, expect, it } from 'vitest'
import { standings } from '../standings'

const players = [
  { id: 'a', seed: 0 },
  { id: 'b', seed: 1 },
  { id: 'c', seed: 2 },
  { id: 'd', seed: 3 },
]

describe('standings', () => {
  it('ranks a win above a draw and breaks equal points with Buchholz', () => {
    const rows = standings(players, [
      { whiteId: 'a', blackId: 'b', result: 'white' },
      { whiteId: 'a', blackId: 'c', result: 'white' },
      { whiteId: 'b', blackId: 'd', result: 'white' },
      { whiteId: 'd', blackId: 'c', result: 'white' },
    ], [])

    expect(rows.map((row) => [row.playerId, row.points, row.buchholz, row.rank])).toEqual([
      ['a', 2, 1, 1],
      ['b', 1, 3, 2],
      ['d', 1, 1, 3],
      ['c', 0, 3, 4],
    ])
  })

  it('scores a draw as half a point for each player', () => {
    const rows = standings(players.slice(0, 2), [
      { whiteId: 'a', blackId: 'b', result: 'draw' },
    ], [])

    expect(rows.map((row) => [row.playerId, row.points, row.buchholz])).toEqual([
      ['a', 0.5, 0.5],
      ['b', 0.5, 0.5],
    ])
  })

  it('scores a bye as a point and leaves it out of Buchholz', () => {
    const rows = standings(players.slice(0, 3), [
      { whiteId: 'a', blackId: 'b', result: 'white' },
    ], ['c'])

    expect(rows.map((row) => [row.playerId, row.points, row.buchholz, row.rank])).toEqual([
      ['a', 1, 0, 1],
      ['c', 1, 0, 2],
      ['b', 0, 1, 3],
    ])
  })

  it('ignores a game that has no result yet', () => {
    const rows = standings(players.slice(0, 2), [
      { whiteId: 'a', blackId: 'b', result: null },
    ], [])

    expect(rows.map((row) => [row.playerId, row.points, row.buchholz])).toEqual([
      ['a', 0, 0],
      ['b', 0, 0],
    ])
  })
})
