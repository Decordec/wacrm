import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { getWhatsAppConfigById } from '@/lib/whatsapp/config-resolver'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  MetaApiError,
  getBusinessProfile,
  updateBusinessProfile,
  uploadResumableMedia,
} from '@/lib/whatsapp/meta-api'
import {
  PROFILE_LIMITS,
  PROFILE_PHOTO_TYPES,
  cleanProfileInput,
} from '@/lib/whatsapp/business-profile'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

/**
 * GET/PUT/POST /api/whatsapp/numbers/:id/profile
 *
 * The WhatsApp Business profile customers see for one number (about,
 * description, address, email, websites, category, photo). GET reads it
 * live from Meta; PUT saves the text fields; POST (multipart, field
 * `photo`) replaces the profile photo. Errors come back as short codes
 * the settings UI translates.
 */

type Ctx = { params: Promise<{ id: string }> }

async function loadNumber(
  supabase: Parameters<typeof getWhatsAppConfigById>[0],
  accountId: string,
  id: string,
) {
  const row = await getWhatsAppConfigById(
    supabase,
    accountId,
    id,
    'id, phone_number_id, access_token, status',
  )
  if (!row || !row.phone_number_id || !row.access_token) return null
  return { phoneNumberId: row.phone_number_id as string, accessToken: decrypt(row.access_token) }
}

function metaFailure(err: unknown, tag: string) {
  console.error(`[numbers/profile] ${tag}:`, err instanceof Error ? err.message : err)
  const detail = err instanceof MetaApiError ? err.details || err.message : null
  return NextResponse.json({ error: 'meta_failed', detail }, { status: 502 })
}

export async function GET(_request: Request, context: Ctx) {
  try {
    const { supabase, accountId, userId } = await getCurrentAccount()
    const limit = checkRateLimit(`whatsapp-health:${userId}`, RATE_LIMITS.whatsappHealth)
    if (!limit.success) return rateLimitResponse(limit)
    const { id } = await context.params
    const number = await loadNumber(supabase, accountId, id)
    if (!number) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    try {
      return NextResponse.json({ profile: await getBusinessProfile(number) })
    } catch (err) {
      return metaFailure(err, 'read failed')
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request, context: Ctx) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)
    const { id } = await context.params
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const cleaned = cleanProfileInput(body ?? {})
    if (!cleaned.ok) {
      return NextResponse.json({ error: cleaned.error, field: cleaned.field }, { status: 400 })
    }
    const number = await loadNumber(supabase, accountId, id)
    if (!number) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    try {
      await updateBusinessProfile({ ...number, profile: cleaned.profile })
    } catch (err) {
      return metaFailure(err, 'update failed')
    }
    return NextResponse.json({ ok: true, profile: cleaned.profile })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request, context: Ctx) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)
    const { id } = await context.params

    const form = await request.formData().catch(() => null)
    const file = form?.get('photo')
    if (!file || typeof file === 'string') {
      return NextResponse.json({ error: 'photo_required' }, { status: 400 })
    }
    if (!(PROFILE_PHOTO_TYPES as readonly string[]).includes(file.type)) {
      return NextResponse.json({ error: 'photo_type' }, { status: 400 })
    }
    if (file.size === 0 || file.size > PROFILE_LIMITS.photoBytes) {
      return NextResponse.json({ error: 'photo_size' }, { status: 400 })
    }
    const appId = process.env.META_APP_ID
    if (!appId) return NextResponse.json({ error: 'app_id_missing' }, { status: 503 })

    const number = await loadNumber(supabase, accountId, id)
    if (!number) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    try {
      const { handle } = await uploadResumableMedia({
        appId,
        accessToken: number.accessToken,
        fileName: file.name || 'profile.jpg',
        mimeType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })
      await updateBusinessProfile({ ...number, profile: { profile_picture_handle: handle } })
      const profile = await getBusinessProfile(number).catch(() => null)
      return NextResponse.json({ ok: true, profile_picture_url: profile?.profile_picture_url ?? null })
    } catch (err) {
      return metaFailure(err, 'photo failed')
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
