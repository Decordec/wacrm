import { describe, expect, it } from 'vitest'
import { cleanProfileInput } from './business-profile'

describe('cleanProfileInput', () => {
  it('trims and defaults', () => {
    const r = cleanProfileInput({ about: '  Rugs & decor ', websites: [' https://rmc.example ', ''] })
    expect(r).toEqual({
      ok: true,
      profile: {
        about: 'Rugs & decor',
        address: '',
        description: '',
        email: '',
        vertical: 'OTHER',
        websites: ['https://rmc.example'],
      },
    })
  })
  it('requires about and enforces limits', () => {
    expect(cleanProfileInput({})).toMatchObject({ ok: false, error: 'aboutRequired' })
    expect(cleanProfileInput({ about: 'x'.repeat(140) })).toMatchObject({ ok: false, field: 'about' })
  })
  it('checks email, websites and vertical', () => {
    expect(cleanProfileInput({ about: 'a', email: 'nope' })).toMatchObject({ error: 'emailInvalid' })
    expect(cleanProfileInput({ about: 'a', websites: ['ftp://x.com'] })).toMatchObject({ error: 'websiteInvalid' })
    expect(cleanProfileInput({ about: 'a', websites: ['https://a.com', 'https://b.com', 'https://c.com'] })).toMatchObject({ error: 'websiteInvalid' })
    expect(cleanProfileInput({ about: 'a', vertical: 'CASINO' })).toMatchObject({ error: 'verticalInvalid' })
    expect(cleanProfileInput({ about: 'a', vertical: 'RETAIL' })).toMatchObject({ ok: true })
  })
})
