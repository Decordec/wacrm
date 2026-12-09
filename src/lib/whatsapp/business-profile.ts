import type { MetaBusinessProfile } from './meta-api'

/** Meta's business categories ("vertical"). */
export const PROFILE_VERTICALS = [
  'OTHER',
  'RETAIL',
  'APPAREL',
  'BEAUTY',
  'AUTO',
  'EDU',
  'ENTERTAIN',
  'EVENT_PLAN',
  'FINANCE',
  'GROCERY',
  'GOVT',
  'HOTEL',
  'HEALTH',
  'NONPROFIT',
  'PROF_SERVICES',
  'RESTAURANT',
  'TRAVEL',
] as const

export const PROFILE_LIMITS = {
  about: 139,
  address: 256,
  description: 512,
  email: 128,
  website: 256,
  websites: 2,
  photoBytes: 5 * 1024 * 1024,
} as const

export const PROFILE_PHOTO_TYPES = ['image/jpeg', 'image/png'] as const

export type ProfileInput = Required<
  Pick<MetaBusinessProfile, 'about' | 'address' | 'description' | 'email' | 'vertical'>
> & { websites: string[] }

export type ProfileError =
  | 'aboutRequired'
  | 'tooLong'
  | 'emailInvalid'
  | 'websiteInvalid'
  | 'verticalInvalid'

/**
 * Clean and check a profile edit before it goes to Meta. Returns the
 * payload to send, or the first problem found. Empty optional fields
 * are sent as empty strings, which clears them on Meta's side.
 */
export function cleanProfileInput(
  raw: Record<string, unknown>,
): { ok: true; profile: ProfileInput } | { ok: false; error: ProfileError; field: string } {
  const s = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : '')
  const about = s('about')
  const address = s('address')
  const description = s('description')
  const email = s('email')
  const vertical = s('vertical') || 'OTHER'
  const websites = (Array.isArray(raw.websites) ? raw.websites : [])
    .filter((w): w is string => typeof w === 'string')
    .map((w) => w.trim())
    .filter(Boolean)

  if (!about) return { ok: false, error: 'aboutRequired', field: 'about' }
  for (const [field, value] of [
    ['about', about],
    ['address', address],
    ['description', description],
    ['email', email],
  ] as const) {
    if (value.length > PROFILE_LIMITS[field]) return { ok: false, error: 'tooLong', field }
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'emailInvalid', field: 'email' }
  }
  if (websites.length > PROFILE_LIMITS.websites) {
    return { ok: false, error: 'websiteInvalid', field: 'websites' }
  }
  for (const w of websites) {
    if (w.length > PROFILE_LIMITS.website || !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(w)) {
      return { ok: false, error: 'websiteInvalid', field: 'websites' }
    }
  }
  if (!(PROFILE_VERTICALS as readonly string[]).includes(vertical)) {
    return { ok: false, error: 'verticalInvalid', field: 'vertical' }
  }
  return { ok: true, profile: { about, address, description, email, vertical, websites } }
}
