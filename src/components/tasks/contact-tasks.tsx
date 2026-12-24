'use client';
// Effects here reset or load state when the dialog opens or the filters change.
/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import { TASK_COLUMNS, type TaskRow } from '@/lib/tasks/tasks';
import { TaskDialog } from './task-dialog';
import { TaskList } from './task-list';

/** Follow-ups tab inside a contact: list + add. */
export function ContactTasks({
  contact,
}: {
  contact: { id: string; name: string | null; phone: string | null; email: string | null };
}) {
  const supabase = useMemo(() => createClient(), []);
  const canEdit = useCan('send-messages');
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<TaskRow | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from('tasks')
      .select(TASK_COLUMNS)
      .eq('contact_id', contact.id)
      .order('due_at', { ascending: true, nullsFirst: false })
      .limit(100);
    setTasks((data as unknown as TaskRow[]) ?? []);
    setLoading(false);
  }, [supabase, contact.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Calls, quotes and reminders for this customer.</p>
        {canEdit && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Follow-up
          </Button>
        )}
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : tasks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          No follow-ups yet.
        </p>
      ) : (
        <TaskList
          tasks={tasks}
          onChange={setTasks}
          onEdit={(t) => {
            setEditing(t);
            setOpen(true);
          }}
          canEdit={canEdit}
          showContact={false}
        />
      )}
      <TaskDialog
        open={open}
        onOpenChange={setOpen}
        task={editing}
        contact={contact}
        onSaved={(t) => setTasks((prev) => [t, ...prev.filter((x) => x.id !== t.id)])}
      />
    </div>
  );
}
