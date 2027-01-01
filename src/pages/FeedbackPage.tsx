import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { usePocketFi } from '../store/PocketFiContext';
import { FeedbackEntry } from '../types';
import { formatDateShort } from '../utils/format';
import { Button, Card, Field, Input, Select, Textarea, ViewStateGate } from '../components/ui';

export function FeedbackPage() {
  const { state, dataViewMode, setDataViewMode, submitFeedback } = usePocketFi();
  const [category, setCategory] = useState<FeedbackEntry['category']>('feature');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    submitFeedback({ category, subject: subject.trim(), message: message.trim() });
    setSubject('');
    setMessage('');
    setSubmitted(true);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <Card className="p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Share Feedback</h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Report bugs, request calculators, or suggest workflow improvements.
          </p>
        </div>

        {submitted && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Feedback logged successfully. Thank you for writing in.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Category">
              <Select value={category} onChange={(e) => setCategory(e.target.value as FeedbackEntry['category'])}>
                <option value="feature">Feature Request</option>
                <option value="bug">Bug Report</option>
                <option value="ux">Design & Usability</option>
                <option value="data">Import / Parsing</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Subject">
              <Input
                id="feedback-subject"
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setSubmitted(false);
                }}
                placeholder="Brief summary"
                required
              />
            </Field>
          </div>
          <Field label="Message">
            <Textarea
              rows={4}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setSubmitted(false);
              }}
              placeholder="Describe what happened or what would make PocketFi more useful..."
              required
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit">Submit Feedback</Button>
          </div>
        </form>
      </Card>

      <ViewStateGate
        mode={dataViewMode}
        isEmpty={state.feedback.length === 0}
        emptyTitle="No feedback submitted yet"
        emptyDescription="Send a bug report, feature request, or suggestion using the form above."
        emptyActionLabel="Write Feedback"
        onEmptyAction={() => document.getElementById('feedback-subject')?.focus()}
        onRetry={() => setDataViewMode('ready')}
      >
        <Card className="overflow-hidden">
          <div className="px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 text-xs font-semibold">
            Submission History ({state.feedback.length})
          </div>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {state.feedback.map((f) => (
              <div key={f.id} className="px-5 py-3.5 space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate min-w-0">{f.subject}</span>
                  <span className="text-zinc-500 capitalize shrink-0">{f.status}</span>
                </div>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 break-words">{f.message}</p>
                <div className="text-[11px] font-mono text-zinc-400 capitalize truncate">
                  {f.category} · {formatDateShort(f.createdAt)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </ViewStateGate>
    </div>
  );
}
