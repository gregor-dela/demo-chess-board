import { parseWatchRoute, watchUrl } from '../route'

describe('parseWatchRoute', () => {
  it('reads a watch id and ignores a pin', () => {
    expect(parseWatchRoute('http://localhost:3000/watch/abcd1234')).toEqual({ gameId: 'abcd1234' })
    const withPin = parseWatchRoute('/watch/abcd1234?pin=123456')
    expect(withPin).toEqual({ gameId: 'abcd1234' })
    expect(withPin && 'pin' in withPin).toBe(false)
  })

  it('rejects other paths and malformed ids', () => {
    expect(parseWatchRoute('/game/abcd1234')).toBeNull()
    expect(parseWatchRoute('/watch/short')).toBeNull()
    expect(parseWatchRoute('/watch/abcd1234/extra')).toBeNull()
    expect(parseWatchRoute('not a url')).toBeNull()
    expect(parseWatchRoute('http://[')).toBeNull()
    expect(parseWatchRoute('/watch/ABCD1234')).toBeNull()
  })
})

describe('watchUrl', () => {
  it('builds a link without a pin', () => {
    expect(watchUrl('http://localhost:3000', 'abcd1234')).toBe('http://localhost:3000/watch/abcd1234')
  })
})
