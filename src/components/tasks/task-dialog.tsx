'use client';
// Effects here reset or load state when the dialog opens or the filters change.
/* eslint-disable react-hooks/set-state-in-effect */

// Create or edit a task / follow-up. Optionally pinned to a contact
// (from the contact screen) so the contact picker is hidden.

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import { ALL_BRANDS, useBrand } from '@/hooks/use-brand';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { createClient } from '@/lib/supabase/client';
import {
  TASK_COLUMNS,
  TASK_KINDS,
  fromLocalInput,
  presetDue,
  toLocalInput,
  type TaskKind,
  type TaskPriority,
  type TaskRow,
} from '@/lib/tasks/tasks';
import type { AccountMember } from '@/types';

export const selectClass =
  'h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50';

interface ContactHit {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
}

export function TaskDialog({
  open,
  onOpenChange,
  task,
  contact,
  dealId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Existing task to edit; omit to create. */
  task?: TaskRow | null;
  /** Pin the task to this contact (hides the picker). */
  contact?: ContactHit | null;
  dealId?: string | null;
  onSaved?: (t: TaskRow) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { accountId, user } = useAuth();
  const { crmBrands, crmBrandId } = useBrand();
  const [members, setMembers] = useState<AccountMember[]>([]);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<TaskKind>('call');
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [due, setDue] = useState('');
  const [assignee, setAssignee] = useState('');
  const [brandId, setBrandId] = useState('');
  const [notes, setNotes] = useState('');
  const [picked, setPicked] = useState<ContactHit | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ContactHit[]>([]);

  useEffect(() => {
    if (!open) return;
    fetchAccountMembers().then(setMembers);
    setTitle(task?.title ?? '');
    setKind(task?.kind ?? 'call');
    setPriority(task?.priority ?? 'normal');
    setDue(task ? toLocalInput(task.due_at) : toLocalInput(presetDue('tomorrow').toISOString()));
    setAssignee(task?.assigned_to ?? user?.id ?? '');
    setBrandId(task?.brand_id ?? (crmBrandId !== ALL_BRANDS ? crmBrandId : ''));
    setNotes(task?.notes ?? '');
    setPicked(contact ?? task?.contact ?? null);
    setQuery('');
    setHits([]);
  }, [open, task, contact, user?.id, crmBrandId]);

  useEffect(() => {
    const q = query.trim();
    if (!open || contact || q.length < 2) {
      setHits([]);
      return;
    }
    const safe = q.replace(/[%,()]/g, ' ');
    const h = setTimeout(async () => {
      const { data } = await supabase
        .from('contacts')
        .select('id, name, phone, email')
        .or(`name.ilike.%${safe}%,phone.ilike.%${safe}%,email.ilike.%${safe}%`)
        .limit(6);
      setHits((data as ContactHit[]) ?? []);
    }, 250);
    return () => clearTimeout(h);
  }, [query, open, contact, supabase]);

  async function save() {
    if (!accountId) return;
    if (!title.trim()) {
      toast.error('Write what needs doing');
      return;
    }
    setSaving(true);
    const row = {
      title: title.trim().slice(0, 300),
      kind,
      priority,
      due_at: fromLocalInput(due),
      assigned_to: assignee || null,
      brand_id: brandId || null,
      notes: notes.trim() || null,
      contact_id: picked?.id ?? null,
      deal_id: task?.deal_id ?? dealId ?? null,
    };
    const res = task
      ? await supabase.from('tasks').update(row).eq('id', task.id).select(TASK_COLUMNS).single()
      : await supabase.from('tasks').insert({ ...row, account_id: accountId }).select(TASK_COLUMNS).single();
    setSaving(false);
    if (res.error) {
      toast.error(res.error.message);
      return;
    }
    toast.success(task ? 'Task updated' : 'Follow-up added');
    onSaved?.(res.data as unknown as TaskRow);
    onOpenChange(false);
  }

  const setPreset = (p: 'today' | 'tomorrow' | 'in3' | 'nextweek') => setDue(toLocalInput(presetDue(p).toISOString()));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{task ? 'Edit task' : 'New follow-up'}</DialogTitle>
          <DialogDescription>A reminder for you or a teammate, linked to a customer if you like.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="task-title">What needs doing</Label>
            <Input
              id="task-title"
              value={title}
              autoFocus
              maxLength={300}
              placeholder="e.g. Call back about the 8x10 custom rug quote"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="task-kind">Type</Label>
              <select id="task-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as TaskKind)}>
                {TASK_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-priority">Priority</Label>
              <select
                id="task-priority"
                className={selectClass}
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="task-due">Due</Label>
            <Input id="task-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['today', 'Later today'],
                  ['tomorrow', 'Tomorrow'],
                  ['in3', 'In 3 days'],
                  ['nextweek', 'Next week'],
                ] as const
              ).map(([p, label]) => (
                <Button key={p} type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setPreset(p)}>
                  {label}
                </Button>
              ))}
              <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setDue('')}>
                No date
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="task-owner">Who</Label>
              <select id="task-owner" className={selectClass} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">Anyone</option>
                {user && !members.some((m) => m.user_id === user.id) && <option value={user.id}>Me</option>}
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.user_id === user?.id ? `Me (${memberLabel(m)})` : memberLabel(m)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-brand">Brand</Label>
              <select id="task-brand" className={selectClass} value={brandId} onChange={(e) => setBrandId(e.target.value)}>
                <option value="">Any brand</option>
                {crmBrands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!contact && (
            <div className="space-y-1.5">
              <Label htmlFor="task-contact">Customer (optional)</Label>
              {picked ? (
                <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                  <span className="truncate">
                    {picked.name || picked.phone || picked.email}
                    <span className="ml-2 text-xs text-muted-foreground">{picked.phone || picked.email}</span>
                  </span>
                  <button type="button" aria-label="Remove customer" onClick={() => setPicked(null)}>
                    <X className="h-4 w-4 text-muted-foreground" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Input
                    id="task-contact"
                    value={query}
                    placeholder="Search name, phone or email"
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {hits.length > 0 && (
                    <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-border bg-popover shadow-md">
                      {hits.map((h) => (
                        <li key={h.id}>
                          <button
                            type="button"
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted"
                            onClick={() => setPicked(h)}
                          >
                            <span className="truncate">{h.name || h.phone || h.email}</span>
                            <span className="ml-2 text-xs text-muted-foreground">{h.phone || h.email}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="task-notes">Notes</Label>
            <Textarea id="task-notes" rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {task ? 'Save' : 'Add follow-up'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
