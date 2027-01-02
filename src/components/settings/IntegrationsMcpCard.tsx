import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink } from 'lucide-react';
import { Button, Card } from '../ui';

const MCP_ENDPOINT = 'https://www.pocketfi.in/api/mcp';

export function IntegrationsMcpCard({
  pushToast,
}: {
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [copied, setCopied] = useState(false);
  const [guideOpen, setGuideOpen] = useState(true);
  const [clientTab, setClientTab] = useState<'claude' | 'chatgpt' | 'cursor'>('claude');

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(MCP_ENDPOINT);
      setCopied(true);
      pushToast('Copied MCP URL', MCP_ENDPOINT, 'success');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('Copy failed', 'Please copy the URL manually.', 'error');
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Remote MCP Server (Read-Only)</h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Connect AI assistants securely to your read-only financial summary using a revocable <code className="font-mono">pf_...</code> key.
          </p>
        </div>
        <a
          href="https://claude.ai/settings/integrations"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-medium whitespace-nowrap"
        >
          Connect to Claude
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3 py-2">
        <code className="flex-1 text-xs font-mono text-zinc-800 dark:text-zinc-200 truncate">{MCP_ENDPOINT}</code>
        <Button size="sm" variant="secondary" onClick={copyUrl}>
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>

      <div className="border-t border-zinc-100 dark:border-zinc-800 pt-3">
        <button
          type="button"
          onClick={() => setGuideOpen((o) => !o)}
          className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
        >
          {guideOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          3-Step Setup Guide
        </button>

        {guideOpen && (
          <div className="mt-3 space-y-3">
            <div className="flex gap-1.5 flex-wrap">
              {(
                [
                  ['claude', 'Claude'],
                  ['chatgpt', 'ChatGPT'],
                  ['cursor', 'Cursor / Custom'],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  size="sm"
                  variant={clientTab === id ? 'primary' : 'secondary'}
                  onClick={() => setClientTab(id)}
                >
                  {label}
                </Button>
              ))}
            </div>

            <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-600 dark:text-zinc-300">
              {clientTab === 'claude' && (
                <>
                  <li>Generate a read-only <code className="font-mono">pf_...</code> key below and copy it.</li>
                  <li>Open <strong>Claude → Settings → Integrations → Add custom connector</strong>.</li>
                  <li>Paste <code className="font-mono">{MCP_ENDPOINT}</code> with Bearer auth using your <code className="font-mono">pf_...</code> key.</li>
                </>
              )}
              {clientTab === 'chatgpt' && (
                <>
                  <li>Generate a read-only <code className="font-mono">pf_...</code> key below and copy it.</li>
                  <li>Open <strong>ChatGPT → Settings → Connectors → Custom MCP</strong>.</li>
                  <li>Paste <code className="font-mono">{MCP_ENDPOINT}</code> and add your key under Authorization Bearer token.</li>
                </>
              )}
              {clientTab === 'cursor' && (
                <>
                  <li>Generate a read-only <code className="font-mono">pf_...</code> key below.</li>
                  <li>Add a new remote HTTP MCP entry in <code className="font-mono">~/.cursor/mcp.json</code> pointing to <code className="font-mono">{MCP_ENDPOINT}</code>.</li>
                  <li>Set header <code className="font-mono">Authorization: Bearer pf_...</code> and restart your client.</li>
                </>
              )}
            </ol>
          </div>
        )}
      </div>
    </Card>
  );
}
