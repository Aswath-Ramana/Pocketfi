import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  // Matches **bold**, `code`, *italic*, or _italic_
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-zinc-900 dark:text-zinc-50">
          {raw.slice(2, -2)}
        </strong>
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-white/[0.08] font-mono text-[12px] text-emerald-700 dark:text-emerald-300"
        >
          {raw.slice(1, -1)}
        </code>
      );
    } else if (
      (raw.startsWith('*') && raw.endsWith('*')) ||
      (raw.startsWith('_') && raw.endsWith('_'))
    ) {
      tokens.push(
        <em key={key++} className="italic text-zinc-600 dark:text-zinc-300">
          {raw.slice(1, -1)}
        </em>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

function isTableRow(line: string): boolean {
  const t = line.trim();
  return t.startsWith('|') && t.endsWith('|') && t.length > 2;
}

function isTableDivider(line: string): boolean {
  const t = line.trim();
  return /^\|[\s:|-]+\|$/.test(t) && t.includes('-');
}

function parseCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

/**
 * Pure React, XSS-safe Markdown renderer (zero dangerouslySetInnerHTML).
 * Supports headings, bold/italic/code, lists, GFM tables, blockquotes, hr, and fenced code blocks.
 */
export function MarkdownRenderer({
  content,
  className = '',
}: {
  content: string;
  className?: string;
}) {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let k = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      const codeBody = codeLines.join('\n').trim();
      const isProposalsJson = lang === 'json' && codeBody.includes('"proposals"');

      if (isProposalsJson) {
        blocks.push(
          <details
            key={k++}
            className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#090d12]/70 px-3 py-2 text-xs"
          >
            <summary className="cursor-pointer font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200">
              View structured proposal payload (JSON)
            </summary>
            <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-zinc-700 dark:text-zinc-300">
              {codeBody}
            </pre>
          </details>
        );
      } else {
        blocks.push(
          <pre
            key={k++}
            className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#090d12]/80 p-3 font-mono text-[12px] leading-relaxed text-zinc-800 dark:text-zinc-200"
          >
            <code>{codeBody}</code>
          </pre>
        );
      }
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={k++} className="border-zinc-200 dark:border-white/[0.08] my-2" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'text-base font-bold text-zinc-900 dark:text-zinc-50 pt-1'
          : level === 2
            ? 'text-[15px] font-semibold text-zinc-900 dark:text-zinc-50 pt-1'
            : 'text-sm font-semibold text-zinc-900 dark:text-zinc-100 pt-0.5';
      blocks.push(
        <div key={k++} className={cls}>
          {renderInline(text)}
        </div>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={k++}
          className="border-l-2 border-emerald-500/70 pl-3 py-0.5 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed bg-emerald-50/40 dark:bg-emerald-500/[0.05] rounded-r-md"
        >
          {renderInline(quoteLines.join(' '))}
        </blockquote>
      );
      continue;
    }

    // GFM Table
    if (isTableRow(trimmed) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const headers = parseCells(trimmed);
      i += 2; // skip header & divider
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(parseCells(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={k++}
          className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-white/[0.08]"
        >
          <table className="w-full text-xs">
            <thead className="bg-zinc-50 dark:bg-white/[0.04] border-b border-zinc-200 dark:border-white/[0.08]">
              <tr>
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    className="text-left font-semibold text-zinc-700 dark:text-zinc-200 px-3 py-2 whitespace-nowrap"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-2 text-zinc-700 dark:text-zinc-300 pf-num"
                    >
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={k++} className="list-disc pl-5 space-y-1 text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={k++} className="list-decimal pl-5 space-y-1 text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph (group contiguous plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !(isTableRow(lines[i].trim()) && i + 1 < lines.length && isTableDivider(lines[i + 1])) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length === 0) {
      // Guarantee forward progress on any unmatched line syntax
      paraLines.push(trimmed);
      i += 1;
    }
    blocks.push(
      <p key={k++} className="text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed">
        {renderInline(paraLines.join(' '))}
      </p>
    );
  }

  return <div className={`space-y-3 ${className}`}>{blocks}</div>;
}
