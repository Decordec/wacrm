'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ListChecks } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { ALL_BRANDS, useBrand } from '@/hooks/use-brand';
import { createClient } from '@/lib/supabase/client';
import { KIND_LABEL, TASK_COLUMNS, bucketFor, type TaskRow } from '@/lib/tasks/tasks';
import { cn } from '@/lib/utils';

/** Dashboard: my follow-ups that are overdue or due today. */
export function FollowUpsCard() {
  const supabase = useMemo(() => createClient(), []);
  const { user } = useAuth();
  const { crmBrandId } = useBrand();
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);

  useEffect(() => {
    if (!user) return;
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    let q = supabase
      .from('tasks')
      .select(TASK_COLUMNS)
      .eq('status', 'open')
      .lte('due_at', end.toISOString())
      .or(`assigned_to.eq.${user.id},assigned_to.is.null`)
      .order('due_at', { ascending: true })
      .limit(50);
    if (crmBrandId !== ALL_BRANDS) q = q.or(`brand_id.eq.${crmBrandId},brand_id.is.null`);
    q.then(({ data }) => setTasks((data as unknown as TaskRow[]) ?? []));
  }, [supabase, user, crmBrandId]);

  const overdue = tasks?.filter((t) => bucketFor(t) === 'overdue').length ?? 0;
  const today = (tasks?.length ?? 0) - overdue;

  return (
    <Card>
      <CardContent className="py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-primary" />
            <p className="text-sm font-medium">
              {tasks == null ? 'Loading…' : tasks.length === 0 ? 'No follow-ups due today' : (
                <>
                  {overdue > 0 && <span className="text-destructive">{overdue} overdue</span>}
                  {overdue > 0 && today > 0 && ' · '}
                  {today > 0 && <span>{today} due today</span>}
                </>
              )}
            </p>
          </div>
          <Link href="/tasks" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
            All tasks <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        {tasks && tasks.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {tasks.slice(0, 5).map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">
                  <span className="mr-2 text-xs text-muted-foreground">{KIND_LABEL[t.kind]}</span>
                  {t.title}
                  {t.contact && <span className="ml-2 text-xs text-muted-foreground">{t.contact.name || t.contact.phone}</span>}
                </span>
                <span
                  className={cn(
                    'shrink-0 text-xs',
                    bucketFor(t) === 'overdue' ? 'text-destructive' : 'text-muted-foreground',
                  )}
                >
                  {t.due_at ? new Date(t.due_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
