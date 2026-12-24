'use client';

import Link from 'next/link';
import { toast } from 'sonner';
import { CalendarClock, Pencil, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { createClient } from '@/lib/supabase/client';
import { BUCKET_LABEL, KIND_LABEL, bucketFor, groupTasks, type TaskRow } from '@/lib/tasks/tasks';

function dueText(iso: string | null): string {
  if (!iso) return 'No date';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function TaskList({
  tasks,
  onChange,
  onEdit,
  memberName,
  brandName,
  canEdit,
  showContact = true,
  grouped = true,
}: {
  tasks: TaskRow[];
  onChange: (next: TaskRow[]) => void;
  onEdit: (t: TaskRow) => void;
  memberName?: (id: string | null) => string | null;
  brandName?: (id: string | null) => string | null;
  canEdit: boolean;
  showContact?: boolean;
  grouped?: boolean;
}) {
  const supabase = createClient();

  async function toggle(t: TaskRow) {
    const status = t.status === 'done' ? 'open' : 'done';
    onChange(tasks.map((x) => (x.id === t.id ? { ...x, status, done_at: status === 'done' ? new Date().toISOString() : null } : x)));
    const { error } = await supabase.from('tasks').update({ status }).eq('id', t.id);
    if (error) {
      toast.error(error.message);
      onChange(tasks);
    } else if (status === 'done') {
      toast.success('Done');
    }
  }

  async function remove(t: TaskRow) {
    if (!window.confirm(`Delete "${t.title}"?`)) return;
    const { error } = await supabase.from('tasks').delete().eq('id', t.id);
    if (error) toast.error(error.message);
    else onChange(tasks.filter((x) => x.id !== t.id));
  }

  const sections = grouped ? groupTasks(tasks) : [{ bucket: null, tasks }];

  return (
    <div className="space-y-5">
      {sections.map((s) => (
        <div key={s.bucket ?? 'all'}>
          {s.bucket && (
            <h3
              className={cn(
                'mb-2 text-xs font-semibold uppercase tracking-wide',
                s.bucket === 'overdue' ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              {BUCKET_LABEL[s.bucket]} · {s.tasks.length}
            </h3>
          )}
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {s.tasks.map((t) => {
              const overdue = bucketFor(t) === 'overdue';
              const who = memberName?.(t.assigned_to);
              const brand = brandName?.(t.brand_id);
              return (
                <li key={t.id} className="flex items-start gap-3 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label={t.status === 'done' ? 'Mark as not done' : 'Mark as done'}
                    className="mt-1 h-4 w-4 cursor-pointer accent-primary"
                    checked={t.status === 'done'}
                    disabled={!canEdit}
                    onChange={() => toggle(t)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-sm font-medium', t.status === 'done' && 'text-muted-foreground line-through')}>
                      {t.title}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-destructive')}>
                        <CalendarClock className="h-3 w-3" />
                        {dueText(t.due_at)}
                      </span>
                      <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                        {KIND_LABEL[t.kind]}
                      </Badge>
                      {t.priority === 'high' && (
                        <Badge className="h-5 bg-destructive/10 px-1.5 text-[10px] text-destructive">High</Badge>
                      )}
                      {brand && <span>{brand}</span>}
                      {who && <span>· {who}</span>}
                      {showContact && t.contact && (
                        <Link href={`/contacts?open=${t.contact.id}`} className="text-primary hover:underline">
                          {t.contact.name || t.contact.phone || t.contact.email}
                        </Link>
                      )}
                    </div>
                    {t.notes && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.notes}</p>}
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        aria-label="Edit task"
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => onEdit(t)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete task"
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => remove(t)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
