import React, { useEffect, useState } from 'react';
import { Clock, MessageSquareReply, X } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { formatDateShort } from '../../utils/format';
import { Button, Card, EmptyState, ErrorState, Field, LoadingSkeleton, Select, Textarea } from '../ui';

interface TicketReplyItem {
  id: string;
  sender_role: string;
  sender_email?: string;
  body: string;
  email_enqueued: boolean;
  created_at?: string | null;
}

interface TicketRow {
  id: string;
  user_name: string;
  user_email: string;
  category: string;
  ticket_type: string;
  priority: string;
  status: string;
  subject: string;
  message: string;
  sla_due_at?: string | null;
  created_at?: string | null;
  replies: TicketReplyItem[];
}

function slaText(iso?: string | null): { text: string; urgent: boolean } {
  if (!iso) return { text: 'No SLA', urgent: false };
  const diffMs = new Date(iso).getTime() - Date.now();
  const days = Math.ceil(diffMs / 86400000);
  if (days < 0) return { text: `Overdue ${Math.abs(days)}d`, urgent: true };
  if (days <= 1) return { text: `Due in ${days}d`, urgent: true };
  return { text: `${days}d left`, urgent: false };
}

export function SupportInboxTab({
  refreshKey,
  pushToast,
}: {
  refreshKey: number;
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [active, setActive] = useState<TicketRow | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [sending, setSending] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (typeFilter !== 'all') qs.set('ticket_type', typeFilter);
      const res = await apiRequest<{ tickets: TicketRow[] }>(`/admin/support?${qs.toString()}`);
      setTickets(res.tickets || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load support inbox.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey, statusFilter, typeFilter]);

  const updateField = async (ticketId: string, patch: { status?: string; priority?: string }) => {
    try {
      await apiRequest(`/admin/support/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        body: patch,
      });
      pushToast('Ticket updated', 'Saved & audit logged.', 'success');
      await load();
      if (active?.id === ticketId) {
        setActive({ ...active, ...patch });
      }
    } catch (err) {
      pushToast('Update failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !replyBody.trim()) return;
    setSending(true);
    try {
      const res = await apiRequest<{ reply: TicketReplyItem }>(`/admin/support/${encodeURIComponent(active.id)}/reply`, {
        method: 'POST',
        body: { body: replyBody.trim(), status: 'waiting' },
      });
      pushToast(
        'Reply sent',
        res.reply.email_enqueued ? `Enqueued email to ${active.user_email}.` : 'Saved in thread (SMTP not configured).',
        'success'
      );
      setReplyBody('');
      setActive({ ...active, status: 'waiting', replies: [...active.replies, res.reply] });
      await load();
    } catch (err) {
      pushToast('Reply failed', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSending(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (error) return <ErrorState title="Support inbox unavailable" description={error} onRetry={load} />;

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <div className="flex flex-wrap gap-2">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-40">
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="waiting">Waiting</option>
              <option value="resolved">Resolved</option>
            </Select>
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="w-44">
              <option value="all">All Types</option>
              <option value="support">Support</option>
              <option value="feedback">Feedback</option>
              <option value="dpdp_grievance">DPDP Grievance (7d)</option>
            </Select>
          </div>
          <div className="text-xs text-zinc-500 tabular-nums">{tickets.length} ticket(s)</div>
        </div>

        {tickets.length === 0 ? (
          <EmptyState title="Inbox zero!" description="No support tickets, feedback, or DPDP grievances match your filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs text-zinc-500">
                  <th className="py-2 pr-3">Ticket</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Priority</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">SLA</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {tickets.map((t) => {
                  const sla = slaText(t.sla_due_at);
                  return (
                    <tr key={t.id}>
                      <td className="py-3 pr-3">
                        <div className="font-medium">{t.subject}</div>
                        <div className="text-xs text-zinc-500">
                          {t.user_name} · {t.user_email} · {t.created_at ? formatDateShort(t.created_at) : ''}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-xs capitalize">
                        {t.ticket_type === 'dpdp_grievance' ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 font-medium">
                            DPDP
                          </span>
                        ) : (
                          t.ticket_type
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <Select
                          value={t.priority}
                          onChange={(e) => updateField(t.id, { priority: e.target.value })}
                          className="w-20 text-xs"
                        >
                          <option value="P0">P0</option>
                          <option value="P1">P1</option>
                          <option value="P2">P2</option>
                          <option value="P3">P3</option>
                        </Select>
                      </td>
                      <td className="py-3 pr-3">
                        <Select
                          value={t.status}
                          onChange={(e) => updateField(t.id, { status: e.target.value })}
                          className="w-32 text-xs"
                        >
                          <option value="open">Open</option>
                          <option value="in_progress">In Progress</option>
                          <option value="waiting">Waiting</option>
                          <option value="replied">Replied</option>
                          <option value="resolved">Resolved</option>
                        </Select>
                      </td>
                      <td className="py-3 pr-3 text-xs tabular-nums">
                        <span className={`inline-flex items-center gap-1 ${sla.urgent ? 'text-rose-600 font-semibold' : 'text-zinc-500'}`}>
                          <Clock className="h-3 w-3" />
                          {sla.text}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <Button size="sm" variant="secondary" onClick={() => setActive(t)}>
                          <MessageSquareReply className="h-3.5 w-3.5" />
                          Reply
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {active && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
          <div className="w-full max-w-lg bg-white dark:bg-zinc-900 h-full shadow-2xl border-l border-zinc-200 dark:border-zinc-800 flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold">{active.subject}</h3>
                <p className="text-xs text-zinc-500">{active.user_name} ({active.user_email})</p>
              </div>
              <button
                type="button"
                aria-label="Close reply drawer"
                onClick={() => setActive(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/60 p-3.5 border border-zinc-200 dark:border-zinc-700/60">
                <div className="text-[11px] font-medium text-zinc-500 mb-1">Original Message</div>
                <p className="whitespace-pre-wrap">{active.message}</p>
              </div>
              {active.replies.map((r) => (
                <div key={r.id} className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 border border-emerald-200/70 dark:border-emerald-800/40">
                  <div className="flex justify-between text-[11px] text-emerald-700 dark:text-emerald-300 mb-1">
                    <span>{r.sender_role === 'admin' ? `Admin (${r.sender_email || 'support'})` : 'User'}</span>
                    <span>{r.email_enqueued ? 'Email enqueued' : 'Logged'}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{r.body}</p>
                </div>
              ))}
            </div>
            <form onSubmit={sendReply} className="p-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
              <Field label="Reply to User">
                <Textarea rows={3} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Type your response (enqueued via email_outbox)..." />
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setActive(null)}>
                  Close
                </Button>
                <Button type="submit" disabled={sending || !replyBody.trim()}>
                  {sending ? 'Sending...' : 'Send Reply'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
