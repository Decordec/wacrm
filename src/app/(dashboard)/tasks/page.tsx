'use client';
// Effects here reset or load state when the dialog opens or the filters change.
/* eslint-disable react-hooks/set-state-in-effect */

// ============================================================
// Tasks & follow-ups — what the team has to do next, by due date.
// Follows the brand picked at the top. Tick to complete.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListChecks, Plus, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { TaskDialog } from '@/components/tasks/task-dialog';
import { TaskList } from '@/components/tasks/task-list';
import { useAuth } from '@/hooks/use-auth';
import { ALL_BRANDS, useBrand } from '@/hooks/use-brand';
import { useCan } from '@/hooks/use-can';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { createClient } from '@/lib/supabase/client';
import { TASK_COLUMNS, bucketFor, type TaskRow } from '@/lib/tasks/tasks';
import { cn } from '@/lib/utils';
import type { AccountMember } from '@/types';

type Who = 'mine' | 'all';
type Show = 'open' | 'done';

export default function TasksPage() {
  const supabase = useMemo(() => createClient(), []);
  const { user } = useAuth();
  const { crmBrandId, crmBrands } = useBrand();
  const canEdit = useCan('send-messages');
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [members, setMembers] = useState<AccountMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [who, setWho] = useState<Who>('mine');
  const [show, setShow] = useState<Show>('open');
  const [q, setQ] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TaskRow | null>(null);

  useEffect(() => {
    fetchAccountMembers().then(setMembers);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('tasks').select(TASK_COLUMNS).eq('status', show);
    if (crmBrandId !== ALL_BRANDS) query = query.or(`brand_id.eq.${crmBrandId},brand_id.is.null`);
    if (who === 'mine' && user) query = query.or(`assigned_to.eq.${user.id},assigned_to.is.null`);
    if (show === 'done') {
      query = query.gte('done_at', new Date(Date.now() - 30 * 86_400_000).toISOString()).order('done_at', { ascending: false });
    } else {
      query = query.order('due_at', { ascending: true, nullsFirst: false });
    }
    const { data } = await query.limit(500);
    setTasks((data as unknown as TaskRow[]) ?? []);
    setLoading(false);
  }, [supabase, show, who, user, crmBrandId]);

  useEffect(() => {
    load();
  }, [load]);

  // Live updates from teammates.
  useEffect(() => {
    const ch = supabase
      .channel('tasks-page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, load]);

  const memberName = useCallback(
    (id: string | null) => {
      if (!id) return null;
      if (id === user?.id) return 'Me';
      const m = members.find((x) => x.user_id === id);
      return m ? memberLabel(m) : null;
    },
    [members, user?.id],
  );
  const brandName = useCallback(
    (id: string | null) => (crmBrandId === ALL_BRANDS ? crmBrands.find((b) => b.id === id)?.name ?? null : null),
    [crmBrands, crmBrandId],
  );

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // Status filter also applies locally so a tick moves the row out of view.
    const list = tasks.filter((t) => t.status === show);
    if (!needle) return list;
    return list.filter((t) =>
      [t.title, t.notes, t.contact?.name, t.contact?.phone, t.contact?.email].some((v) => v?.toLowerCase().includes(needle)),
    );
  }, [tasks, q, show]);

  const counts = useMemo(() => {
    const c = { overdue: 0, today: 0, upcoming: 0 };
    for (const t of tasks) {
      if (t.status !== 'open') continue;
      const b = bucketFor(t);
      if (b === 'overdue') c.overdue++;
      else if (b === 'today') c.today++;
      else c.upcoming++;
    }
    return c;
  }, [tasks]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ListChecks className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight">Tasks & follow-ups</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Calls to make, quotes to send and customers to chase. Tick a task when it&apos;s done.
          </p>
        </div>
        {canEdit && (
          <Button
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> New follow-up
          </Button>
        )}
      </div>

      {show === 'open' && (
        <div className="grid grid-cols-3 gap-3">
          {(
            [
              ['Overdue', counts.overdue, 'text-destructive'],
              ['Due today', counts.today, 'text-primary'],
              ['Coming up', counts.upcoming, 'text-foreground'],
            ] as const
          ).map(([label, n, color]) => (
            <Card key={label}>
              <CardContent className="py-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className={cn('text-2xl font-semibold', color)}>{n}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={who}
          onChange={setWho}
          options={[
            ['mine', 'Mine'],
            ['all', 'Everyone'],
          ]}
        />
        <Segmented
          value={show}
          onChange={setShow}
          options={[
            ['open', 'To do'],
            ['done', 'Done (30 days)'],
          ]}
        />
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search tasks or customers" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : visible.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center">
          <ListChecks className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 font-medium">{show === 'open' ? 'Nothing to do right now' : 'Nothing finished in the last 30 days'}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add follow-ups here, or from a customer&apos;s page under Contacts → Follow-ups.
          </p>
        </div>
      ) : (
        <TaskList
          tasks={visible}
          onChange={(next) => {
            const ids = new Set(visible.map((t) => t.id));
            setTasks((prev) => [...prev.filter((t) => !ids.has(t.id)), ...next]);
          }}
          onEdit={(t) => {
            setEditing(t);
            setDialogOpen(true);
          }}
          memberName={memberName}
          brandName={brandName}
          canEdit={canEdit}
          grouped={show === 'open'}
        />
      )}

      <TaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={editing}
        onSaved={(t) => setTasks((prev) => [t, ...prev.filter((x) => x.id !== t.id)])}
      />
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: (readonly [T, string])[];
}) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn(
            'rounded-md px-3 py-1 text-sm transition-colors',
            value === v ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
