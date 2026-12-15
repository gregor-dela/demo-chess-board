import { copyText } from '../copy'

describe('copyText', () => {
  it('writes the watch link', async () => {
    let written = ''
    await expect(copyText('http://localhost/watch/abcd1234', async (value) => {
      written = value
    })).resolves.toBe(true)
    expect(written).toBe('http://localhost/watch/abcd1234')
  })

  it('reports a clipboard failure', async () => {
    await expect(copyText('link', async () => {
      throw new Error('denied')
    })).resolves.toBe(false)
  })

  it('uses navigator.clipboard when no writer is passed', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(copyText('link')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('link')
    vi.unstubAllGlobals()
  })

  it('fails when the clipboard API is missing', async () => {
    vi.stubGlobal('navigator', {})
    await expect(copyText('link')).resolves.toBe(false)
    vi.unstubAllGlobals()
  })
})
