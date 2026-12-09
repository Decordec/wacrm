'use client';

// "Activity" tab of the contact sheet: one feed of everything that
// happened with this contact across brands.

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatDistanceToNow } from 'date-fns';
import {
  Ban,
  Briefcase,
  Loader2,
  Megaphone,
  MessageCircle,
  StickyNote,
  UserPlus,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useBrand } from '@/hooks/use-brand';
import { getDateLocale } from '@/i18n/date-locale';
import { buildContactTimeline, type TimelineEvent } from '@/lib/contacts/timeline';

const ICONS: Record<TimelineEvent['kind'], typeof Ban> = {
  created: UserPlus,
  conversation: MessageCircle,
  broadcast: Megaphone,
  deal: Briefcase,
  note: StickyNote,
  opt_out: Ban,
};

export function ContactTimeline({ contactId }: { contactId: string }) {
  const t = useTranslations('Contacts.timeline');
  const dateLocale = getDateLocale(useLocale());
  const { labelFor, multiBrand } = useBrand();
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const db = createClient();
    // Each source is best-effort: a missing table (e.g. opt-outs before
    // migration 063) just leaves its events out.
    const rows = async <T,>(p: PromiseLike<{ data: T[] | null; error: unknown }>) => {
      try {
        const { data, error } = await p;
        return error ? [] : data ?? [];
      } catch {
        return [];
      }
    };
    (async () => {
      const [contact, conversations, recipients, deals, notes, optOuts] = await Promise.all([
        rows(db.from('contacts').select('*').eq('id', contactId).limit(1)),
        rows(db.from('conversations').select('id, created_at, whatsapp_config_id, status').eq('contact_id', contactId)),
        rows(
          db
            .from('broadcast_recipients')
            .select('status, sent_at, created_at, error_message, broadcast:broadcasts(name, whatsapp_config_id, created_at)')
            .eq('contact_id', contactId)
            .order('created_at', { ascending: false })
            .limit(50),
        ),
        rows(db.from('deals').select('created_at, title, status, stage:pipeline_stages(name)').eq('contact_id', contactId)),
        rows(db.from('contact_notes').select('created_at, note_text').eq('contact_id', contactId)),
        rows(db.from('contact_opt_outs').select('created_at, whatsapp_config_id, reason, keyword').eq('contact_id', contactId)),
      ]);
      if (cancelled) return;
      setEvents(
        buildContactTimeline({
          contact: (contact[0] as { created_at: string; source?: string | null }) ?? null,
          conversations: conversations as never,
          recipients: recipients as never,
          deals: deals as never,
          notes: notes as never,
          optOuts: optOuts as never,
        }),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [contactId]);

  if (!events) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="size-5 animate-spin text-primary" />
      </div>
    );
  }
  if (events.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('empty')}</p>;
  }

  const brand = (id: string | null) => (multiBrand && id ? labelFor(id) : null);

  function describe(e: TimelineEvent): { title: string; detail?: string | null } {
    switch (e.kind) {
      case 'created':
        return {
          title: t('created'),
          detail: e.source && t.has(`sources.${e.source}`) ? t(`sources.${e.source}`) : null,
        };
      case 'conversation':
        return {
          title: brand(e.brandId) ? t('conversationBrand', { brand: brand(e.brandId)! }) : t('conversation'),
          detail: t.has(`conversationStatus.${e.status}`) ? t(`conversationStatus.${e.status}`) : e.status,
        };
      case 'broadcast':
        return {
          title: t('broadcast', { name: e.name }),
          detail: [
            t.has(`recipientStatus.${e.status}`) ? t(`recipientStatus.${e.status}`) : e.status,
            brand(e.brandId),
            e.error,
          ]
            .filter(Boolean)
            .join(' · '),
        };
      case 'deal':
        return { title: t('deal', { title: e.title }), detail: [e.stage, e.status].filter(Boolean).join(' · ') };
      case 'note':
        return { title: t('note'), detail: e.text };
      case 'opt_out':
        return {
          title: brand(e.brandId) ? t('optOutBrand', { brand: brand(e.brandId)! }) : t('optOut'),
          detail: e.keyword ? t('optOutKeyword', { keyword: e.keyword }) : t('optOutManual'),
        };
    }
  }

  return (
    <ol className="relative space-y-3 border-l border-border pl-4">
      {events.map((e, i) => {
        const Icon = ICONS[e.kind];
        const { title, detail } = describe(e);
        return (
          <li key={i} className="relative">
            <span className="absolute -left-[25px] top-0.5 flex size-4 items-center justify-center rounded-full bg-muted">
              <Icon className="size-2.5 text-muted-foreground" />
            </span>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm text-foreground">{title}</p>
              <span className="shrink-0 text-[10px] text-muted-foreground">
                {formatDistanceToNow(new Date(e.at), { locale: dateLocale, addSuffix: true })}
              </span>
            </div>
            {detail && <p className="text-xs text-muted-foreground line-clamp-2">{detail}</p>}
          </li>
        );
      })}
    </ol>
  );
}
