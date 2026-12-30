'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowRight, MessageCircle } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatCurrency } from '@/lib/currency'
import { ratio, type DashboardOverview } from '@/lib/dashboard/overview'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { BrandLogo } from '@/components/brand/brand-logo'
import { brandForLabel } from '@/lib/brand-assets'
import { useBrand } from '@/hooks/use-brand'
import { brandScopedHref, pipelineHref } from '@/lib/dashboard/brand-links'
import { Skeleton } from './skeleton'

interface NumberRow {
  id: string
  label: string | null
  phone_number_id: string | null
  pipeline_id: string | null
  auto_create_deal: boolean | null
}

interface PeriodCounts {
  newDeals: Record<string, number>
  chats: Record<string, number>
}

/**
 * One card per pipeline (one per brand/site), so each business can be read
 * on its own: new leads and WhatsApp chats in the chosen period, open value,
 * where its open deals sit by stage, and which WhatsApp number feeds it.
 */
export function PipelinesOverview({
  data,
  currency,
}: {
  data: DashboardOverview | null
  currency: string
}) {
  const t = useTranslations('Dashboard.overview.pipelines')
  const format = useFormatter()
  const [numbers, setNumbers] = useState<NumberRow[] | null>(null)
  const [counts, setCounts] = useState<PeriodCounts | null>(null)

  const { crmBrand, crmBrands } = useBrand()
  const allPipelines = data?.pipeline.pipelines ?? []
  // With a brand picked in the header, show only that brand's pipeline.
  const pipelines =
    crmBrand?.pipeline_id && allPipelines.some((p) => p.id === crmBrand.pipeline_id)
      ? allPipelines.filter((p) => p.id === crmBrand.pipeline_id)
      : allPipelines
  const pipelineKey = pipelines.map((p) => p.id).join(',')
  const periodStart = data?.periodStart ?? null

  useEffect(() => {
    let cancelled = false
    createClient()
      .from('whatsapp_config')
      .select('id, label, phone_number_id, pipeline_id, auto_create_deal')
      .order('created_at', { ascending: true })
      .then(({ data: rows, error }) => {
        if (cancelled) return
        if (error) console.error('[dashboard] numbers failed:', error)
        setNumbers((rows as NumberRow[] | null) ?? [])
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!periodStart || !pipelineKey || numbers === null) return
    let cancelled = false
    const db = createClient()
    const ids = pipelineKey.split(',')
    ;(async () => {
      const newDeals: Record<string, number> = {}
      const chats: Record<string, number> = {}
      await Promise.all(
        ids.map(async (pid) => {
          const { count } = await db
            .from('deals')
            .select('id', { count: 'exact', head: true })
            .eq('pipeline_id', pid)
            .gte('created_at', periodStart)
          newDeals[pid] = count ?? 0
          const numberIds = numbers.filter((n) => n.pipeline_id === pid).map((n) => n.id)
          if (numberIds.length === 0) {
            chats[pid] = 0
            return
          }
          const { count: chatCount } = await db
            .from('conversations')
            .select('id', { count: 'exact', head: true })
            .in('whatsapp_config_id', numberIds)
            .gte('created_at', periodStart)
          chats[pid] = chatCount ?? 0
        }),
      )
      if (!cancelled) setCounts({ newDeals, chats })
    })().catch((err) => {
      console.error('[dashboard] pipeline counts failed:', err)
      if (!cancelled) setCounts({ newDeals: {}, chats: {} })
    })
    return () => {
      cancelled = true
    }
  }, [periodStart, pipelineKey, numbers])

  if (!data) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-72 w-full rounded-xl" />
        ))}
      </div>
    )
  }

  if (pipelines.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {t('noPipelines')}{' '}
          <Link href="/pipelines" className="font-medium text-primary hover:underline">
            {t('createPipeline')}
          </Link>
        </CardContent>
      </Card>
    )
  }

  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-4',
        pipelines.length === 2 && 'lg:grid-cols-2',
        pipelines.length >= 3 && 'lg:grid-cols-2 xl:grid-cols-3',
      )}
    >
      {pipelines.map((p) => {
        const stages = data.pipeline.stages.filter((s) => s.pipelineId === p.id)
        const openDeals = stages.reduce((sum, s) => sum + s.dealCount, 0)
        const openValue = stages.reduce((sum, s) => sum + s.totalValue, 0)
        const stats = data.pipeline.stats.find((s) => s.pipelineId === p.id) ?? null
        const won = stats?.won ?? 0
        const lost = stats?.lost ?? 0
        const winRate = ratio(won, won + lost)
        const linked = (numbers ?? []).filter((n) => n.pipeline_id === p.id)

        return (
          <Card key={p.id} className="h-full" data-brand={brandForLabel(p.name)?.key}>
            <CardHeader>
              <CardTitle className="brand-heading flex items-center gap-2 text-base">
                {brandForLabel(p.name) ? <BrandLogo label={p.name} height={16} /> : null}
                {p.name}
              </CardTitle>
              <div className="mt-1 text-xs">
                {numbers === null ? (
                  <Skeleton className="h-4 w-40" />
                ) : linked.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-status-good/10 px-2 py-0.5 font-medium text-status-good">
                    <MessageCircle className="size-3.5" aria-hidden />
                    {t('whatsappLinked', {
                      name: linked.map((n) => n.label || n.phone_number_id || '').join(', '),
                    })}
                  </span>
                ) : (
                  <Link
                    href={brandScopedHref('/settings?tab=whatsapp', p.id, crmBrands)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-status-serious/10 px-2 py-0.5 font-medium text-status-serious hover:underline"
                  >
                    <MessageCircle className="size-3.5" aria-hidden />
                    {t('whatsappMissing')}
                  </Link>
                )}
              </div>
              <CardAction>
                <Link
                  href={pipelineHref(p.id, crmBrands)}
                  className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                  aria-label={t('openPipeline', { name: p.name })}
                >
                  {t('open')}
                  <ArrowRight aria-hidden />
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              <dl className="grid grid-cols-3 gap-2">
                <Stat label={t('newLeads')} hint={t('inPeriod')}>
                  {counts ? format.number(counts.newDeals[p.id] ?? 0) : '…'}
                </Stat>
                <Stat label={t('whatsappChats')} hint={t('inPeriod')}>
                  {counts ? format.number(counts.chats[p.id] ?? 0) : '…'}
                </Stat>
                <Stat label={t('openValue')} hint={t('openDeals', { count: openDeals })}>
                  {formatCurrency(openValue, currency)}
                </Stat>
              </dl>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{t('byStage')}</p>
                {openDeals === 0 ? (
                  <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    {t('noOpenDeals')}
                  </p>
                ) : (
                  <>
                    <div
                      className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
                      role="img"
                      aria-label={stages.map((s) => `${s.name}: ${s.dealCount}`).join(', ')}
                    >
                      {stages
                        .filter((s) => s.dealCount > 0)
                        .map((s) => (
                          <div
                            key={s.id}
                            className="h-full border-r border-background last:border-r-0"
                            style={{ width: `${(s.dealCount / openDeals) * 100}%`, backgroundColor: s.color }}
                            title={`${s.name}: ${s.dealCount}`}
                          />
                        ))}
                    </div>
                    <ul className="space-y-1">
                      {stages.map((s) => (
                        <li key={s.id} className="flex items-center gap-2 text-xs">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                          <span className="min-w-0 flex-1 truncate text-foreground">{s.name}</span>
                          <span className="tabular-nums text-muted-foreground">{s.dealCount}</span>
                          <span className="w-24 text-right tabular-nums text-foreground">
                            {formatCurrency(s.totalValue, currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>

              <div className="mt-auto space-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                  <span>
                    {t('won')} <b className="font-semibold text-status-good tabular-nums">{won}</b>
                  </span>
                  <span>
                    {t('lost')} <b className="font-semibold text-foreground tabular-nums">{lost}</b>
                  </span>
                  <span>
                    {t('winRate')}{' '}
                    <b className="font-semibold text-foreground tabular-nums">
                      {winRate == null ? '—' : format.number(winRate, { style: 'percent' })}
                    </b>
                  </span>
                </div>
                {stats && stats.idleDeals > 0 ? (
                  <Link href={pipelineHref(p.id, crmBrands)} className="flex items-center gap-1.5 text-status-serious hover:underline">
                    <AlertTriangle className="size-3.5" aria-hidden />
                    {t('idle', { count: stats.idleDeals })}
                  </Link>
                ) : null}
              </div>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

function Stat({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/50 px-2.5 py-2">
      <dt className="truncate text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-base font-semibold text-foreground tabular-nums">{children}</dd>
      <dd className="truncate text-[10px] text-muted-foreground">{hint}</dd>
    </div>
  )
}
