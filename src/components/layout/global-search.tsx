'use client';
// Effects here reset or load state when the dialog opens or the filters change.
/* eslint-disable react-hooks/set-state-in-effect */

// Search everything from the header (Ctrl/⌘ K): customers, deals,
// emails, campaigns and screens.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Briefcase, CornerDownLeft, Inbox, Mail, Search, User } from 'lucide-react';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

interface Hit {
  key: string;
  group: string;
  label: string;
  sub?: string | null;
  href: string;
  icon: typeof User;
}

const SCREENS: { label: string; href: string; words: string }[] = [
  { label: 'Dashboard', href: '/dashboard', words: 'home overview' },
  { label: 'Tasks & follow-ups', href: '/tasks', words: 'todo reminder call back' },
  { label: 'WhatsApp inbox', href: '/inbox', words: 'chat messages conversations' },
  { label: 'Email inbox', href: '/mail', words: 'mailbox emails info' },
  { label: 'Contacts', href: '/contacts', words: 'customers people import export' },
  { label: 'Leads', href: '/leads', words: 'enquiries website forms' },
  { label: 'Pipelines', href: '/pipelines', words: 'deals board stages sales' },
  { label: 'Reports', href: '/reports', words: 'analytics stats numbers conversion win rate csv' },
  { label: 'WhatsApp broadcasts', href: '/broadcasts', words: 'bulk send templates campaign' },
  { label: 'Email campaigns', href: '/campaigns', words: 'newsletter templates bulk email' },
  { label: 'Automations', href: '/automations', words: 'auto reply rules workflow' },
  { label: 'Flows', href: '/flows', words: 'chatbot bot' },
  { label: 'AI agent', href: '/agents', words: 'ai claude chatgpt bot' },
  { label: 'Settings', href: '/settings', words: 'team brands whatsapp profile' },
];

function clean(q: string): string {
  return q.replace(/[%,()*\\]/g, ' ').trim();
}

export function GlobalSearch() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQ('');
      setHits([]);
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    const term = clean(q);
    const lower = term.toLowerCase();
    const screens: Hit[] = SCREENS.filter(
      (s) => lower && (s.label.toLowerCase().includes(lower) || s.words.includes(lower)),
    ).map((s) => ({ key: `s-${s.href}`, group: 'Go to', label: s.label, href: s.href, icon: CornerDownLeft }));
    if (term.length < 2) {
      setHits(screens);
      return;
    }
    let cancelled = false;
    const h = setTimeout(async () => {
      setBusy(true);
      const like = `%${term}%`;
      const [contacts, deals, emails, campaigns] = await Promise.all([
        supabase
          .from('contacts')
          .select('id, name, phone, email, company')
          .or(`name.ilike.${like},phone.ilike.${like},email.ilike.${like},company.ilike.${like}`)
          .limit(6),
        supabase.from('deals').select('id, title, contact_id, value, currency').ilike('title', like).limit(4),
        supabase
          .from('inbox_emails')
          .select('id, subject, from_name, from_email')
          .or(`subject.ilike.${like},from_email.ilike.${like},from_name.ilike.${like}`)
          .order('received_at', { ascending: false })
          .limit(4),
        supabase.from('email_campaigns').select('id, name').ilike('name', like).limit(3),
      ]);
      if (cancelled) return;
      const out: Hit[] = [...screens];
      for (const c of contacts.data ?? [])
        out.push({
          key: `c-${c.id}`,
          group: 'Customers',
          label: c.name || c.phone || c.email || 'Contact',
          sub: [c.phone, c.email, c.company].filter(Boolean).join(' · '),
          href: `/contacts?open=${c.id}`,
          icon: User,
        });
      for (const d of deals.data ?? [])
        out.push({
          key: `d-${d.id}`,
          group: 'Deals',
          label: d.title,
          sub: d.value ? `${d.currency ?? ''} ${Number(d.value).toLocaleString()}`.trim() : null,
          href: d.contact_id ? `/contacts?open=${d.contact_id}` : '/pipelines',
          icon: Briefcase,
        });
      for (const m of emails.data ?? [])
        out.push({
          key: `m-${m.id}`,
          group: 'Emails',
          label: m.subject || '(no subject)',
          sub: m.from_name || m.from_email,
          href: `/mail?open=${m.id}`,
          icon: Inbox,
        });
      for (const c of campaigns.data ?? [])
        out.push({ key: `e-${c.id}`, group: 'Email campaigns', label: c.name, href: `/campaigns/${c.id}`, icon: Mail });
      setHits(out);
      setActive(0);
      setBusy(false);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(h);
    };
  }, [q, supabase]);

  function go(h: Hit) {
    setOpen(false);
    router.push(h.href);
  }

  let lastGroup = '';
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 items-center gap-2 rounded-md border border-border px-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted sm:w-56"
        aria-label="Search the CRM"
      >
        <Search className="h-4 w-4" />
        <span className="hidden sm:inline">Search…</span>
        <kbd className="ml-auto hidden rounded border border-border px-1 text-[10px] sm:inline">Ctrl K</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-[15%] translate-y-0 gap-0 p-0 sm:max-w-xl" showCloseButton={false}>
          <DialogTitle className="sr-only">Search the CRM</DialogTitle>
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, hits.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === 'Enter' && hits[active]) {
                  go(hits[active]);
                }
              }}
              placeholder="Search customers, phone numbers, deals, emails or screens"
              className="h-12 flex-1 bg-transparent text-sm outline-none"
            />
            {busy && <span className="text-xs text-muted-foreground">…</span>}
          </div>
          <div className="max-h-[60vh] overflow-y-auto p-1">
            {hits.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                {clean(q).length < 2 ? 'Type a name, phone number, email or screen.' : 'No matches.'}
              </p>
            ) : (
              hits.map((h, i) => {
                const header = h.group !== lastGroup ? h.group : null;
                lastGroup = h.group;
                return (
                  <div key={h.key}>
                    {header && (
                      <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {header}
                      </p>
                    )}
                    <button
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => go(h)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm',
                        i === active ? 'bg-muted' : 'hover:bg-muted/60',
                      )}
                    >
                      <h.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{h.label}</span>
                      {h.sub && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{h.sub}</span>}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
