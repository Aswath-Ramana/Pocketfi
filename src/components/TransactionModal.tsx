import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MessageSquareText } from 'lucide-react';
import { Transaction, TransactionType } from '../types';
import { SAMPLE_SMS } from '../mocks/seedData';
import { usePocketFi } from '../store/PocketFiContext';
import { todayISO } from '../utils/format';
import { parseIndianBankSms } from '../utils/finance';
import { formatINR } from '../utils/format';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

const EXPR_OPERATOR_RE = /[+\-*/%()]/;

/**
 * Safe recursive-descent math evaluator for inline amount expressions.
 * Supports +, -, *, /, parentheses, unary +/-, decimals, and % suffixes
 * (e.g. `1200+18%` -> `1416`, `1200-10%` -> `1080`, `500*3` -> `1500`).
 * Never uses eval() or Function().
 */
function evaluateAmountExpression(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, '');
  if (!cleaned) return null;
  if (!/^[0-9+\-*/().%]+$/.test(cleaned)) return null;

  let pos = 0;

  function peek(): string {
    return cleaned[pos] ?? '';
  }

  function parseNumber(): number | null {
    const start = pos;
    let hasDot = false;
    while (pos < cleaned.length) {
      const ch = cleaned[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (pos === start) return null;
    const num = Number(cleaned.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  }

  function parsePrimary(): number | null {
    const ch = peek();
    if (ch === '+') {
      pos++;
      return parsePrimary();
    }
    if (ch === '-') {
      pos++;
      const v = parsePrimary();
      return v === null ? null : -v;
    }
    if (ch === '(') {
      pos++;
      const v = parseExpression();
      if (v === null || peek() !== ')') return null;
      pos++;
      return v;
    }
    return parseNumber();
  }

  function parseTerm(): number | null {
    let left = parsePrimary();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = cleaned[pos++];
      let right = parsePrimary();
      if (right === null) return null;
      if (peek() === '%') {
        pos++;
        right = right / 100;
      }
      if (op === '*') left = left * right;
      else {
        if (right === 0) return null;
        left = left / right;
      }
    }
    return left;
  }

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    if (peek() === '%') {
      pos++;
      left = left / 100;
    }
    while (peek() === '+' || peek() === '-') {
      const op = cleaned[pos++];
      let right = parseTerm();
      if (right === null) return null;
      if (peek() === '%') {
        pos++;
        right = (left * right) / 100;
      }
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  const result = parseExpression();
  if (result === null || pos !== cleaned.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

export function TransactionModal({
  open,
  onClose,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  initial?: Partial<Transaction> | null;
}) {
  const { state, upsertTransaction, pushToast } = usePocketFi();
  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => todayISO());
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState('Food');
  const [subCategory, setSubCategory] = useState('Groceries');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [exempt, setExempt] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [error, setError] = useState('');
  const amountInputRef = useRef<HTMLInputElement>(null);

  const isAmountExpression = useMemo(() => EXPR_OPERATOR_RE.test(amount), [amount]);
  const evaluatedAmount = useMemo(() => evaluateAmountExpression(amount), [amount]);

  const categoryOptions = useMemo(
    () =>
      state.categories.filter((c) => {
        if (type === 'income') return c.kind === 'income';
        if (type === 'transfer') return c.kind === 'investment';
        return c.kind === 'expense';
      }),
    [state.categories, type]
  );

  const subCategoryOptions = useMemo(() => {
    const parent = state.categories.find((c) => c.name === category);
    return parent?.subCategories ?? [];
  }, [state.categories, category]);

  useEffect(() => {
    if (!open) return;
    setError('');
    const nextType = initial?.type ?? 'expense';
    setType(nextType);
    setAmount(initial?.amount ? String(initial.amount) : '');
    setDate(initial?.date ?? todayISO());
    setMerchant(initial?.merchant ?? '');

    const matchingCats = state.categories.filter((c) =>
      nextType === 'income' ? c.kind === 'income' : nextType === 'transfer' ? c.kind === 'investment' : c.kind === 'expense'
    );
    const defaultCat = initial?.category ?? matchingCats[0]?.name ?? 'Food';
    setCategory(defaultCat);

    const parentDef = state.categories.find((c) => c.name === defaultCat);
    setSubCategory(initial?.subCategory ?? parentDef?.subCategories[0] ?? '');

    setAccountId(initial?.accountId ?? state.accounts[0]?.id ?? '');
    setToAccountId(initial?.toAccountId ?? state.accounts[1]?.id ?? '');
    setNotes(initial?.notes ?? '');
    setExempt(Boolean(initial?.exempt));
  }, [open, initial, state.accounts, state.categories]);

  const handleCategoryChange = (nextCat: string) => {
    setCategory(nextCat);
    const parentDef = state.categories.find((c) => c.name === nextCat);
    setSubCategory(parentDef?.subCategories[0] ?? '');
  };

  const saveTransaction = (keepOpen: boolean) => {
    setError('');
    const num = evaluateAmountExpression(amount);
    if (!merchant.trim()) {
      setError('Enter a merchant or description.');
      return;
    }
    if (num === null || !Number.isFinite(num) || num <= 0) {
      setError('Enter a valid amount or math expression greater than ₹0.');
      return;
    }
    if (!accountId) {
      setError('Select an account.');
      return;
    }
    const tx: Transaction = {
      id: initial?.id ?? `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date,
      merchant: merchant.trim(),
      category: category || (categoryOptions[0]?.name ?? 'Other'),
      subCategory: subCategory || undefined,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId || undefined : undefined,
      type,
      amount: Math.round(num * 100) / 100,
      notes: notes.trim() || undefined,
      exempt,
    };
    upsertTransaction(tx);
    pushToast(initial?.id ? 'Transaction updated' : 'Transaction added', `${tx.merchant} · ${formatINR(tx.amount)}`, 'success');
    if (keepOpen) {
      // Preserve date, account, toAccount, type, category, subCategory for fast batch logging
      setAmount('');
      setMerchant('');
      setNotes('');
      setExempt(false);
      setError('');
      requestAnimationFrame(() => amountInputRef.current?.focus());
    } else {
      onClose();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveTransaction(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial?.id ? 'Edit Transaction' : 'Add Transaction'}
      description="Record an income, expense, or account transfer in INR."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
          {(['expense', 'income', 'transfer'] as TransactionType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setType(t);
                const next = state.categories.find((c) =>
                  t === 'income' ? c.kind === 'income' : t === 'transfer' ? c.kind === 'investment' : c.kind === 'expense'
                );
                if (next) {
                  setCategory(next.name);
                  setSubCategory(next.subCategories[0] ?? '');
                }
              }}
              className={`py-2 text-xs font-medium rounded-md capitalize cursor-pointer transition-colors ${
                type === t
                  ? 'bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field
            label="Amount (₹)"
            hint={
              isAmountExpression && evaluatedAmount !== null && evaluatedAmount > 0
                ? `= ${formatINR(Math.round(evaluatedAmount * 100) / 100, { showDecimals: evaluatedAmount % 1 !== 0 })}`
                : isAmountExpression && amount.trim().length > 0 && evaluatedAmount === null
                  ? 'Incomplete expression — try e.g. 1200+18% or 500*3'
                  : 'Supports math like 1200+18%, 500*3, 2000-150'
            }
          >
            <input
              ref={amountInputRef}
              type="text"
              inputMode="decimal"
              placeholder="e.g. 2450 or 1200+18%"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onBlur={() => {
                if (isAmountExpression && evaluatedAmount !== null && evaluatedAmount > 0) {
                  setAmount(String(Math.round(evaluatedAmount * 100) / 100));
                }
              }}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:border-emerald-600 dark:focus:border-emerald-500 focus:outline-none font-mono tabular-nums"
              required
            />
          </Field>
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>

        <Field label="Merchant / Description">
          <Input
            placeholder="e.g. BigBasket, Salary Credit, HDFC SIP"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            required
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={type === 'transfer' ? 'From Account' : 'Account'}>
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.maskedNumber?.trim() ? `${a.name} (${a.maskedNumber.trim()})` : a.name}
                </option>
              ))}
            </Select>
          </Field>
          {type === 'transfer' && (
            <Field label="To Account">
              <Select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.maskedNumber?.trim() ? `${a.name} (${a.maskedNumber.trim()})` : a.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>

        <Field label="Category">
          <Select value={category} onChange={(e) => handleCategoryChange(e.target.value)}>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>

        {/* Progressive disclosure for secondary fields */}
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
        >
          {showMore ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {showMore ? 'Hide extra details' : 'More details (sub-category, notes, exempt)'}
        </button>

        {showMore && (
          <div className="space-y-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50/50 dark:bg-[#090d12]/50 p-3">
            <Field label="Sub-Category">
              <Select
                value={subCategory}
                onChange={(e) => setSubCategory(e.target.value)}
                disabled={subCategoryOptions.length === 0}
              >
                {subCategoryOptions.length === 0 ? (
                  <option value="">No sub-categories</option>
                ) : (
                  subCategoryOptions.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc}
                    </option>
                  ))
                )}
              </Select>
            </Field>

            <Field label="Notes (optional)">
              <Textarea rows={2} placeholder="Add context or reimbursement tag..." value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>

            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
              <input
                type="checkbox"
                checked={exempt}
                onChange={(e) => setExempt(e.target.checked)}
                className="rounded border-zinc-300 dark:border-zinc-700 accent-emerald-600"
              />
              Exclude from budgets and spending reports
            </label>
          </div>
        )}

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {!initial?.id && (
            <Button variant="secondary" type="button" onClick={() => saveTransaction(true)}>
              Save & Add Another
            </Button>
          )}
          <Button type="submit">{initial?.id ? 'Save Changes' : 'Save Transaction'}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function SmsParserModal({
  open,
  onClose,
  onUseDraft,
}: {
  open: boolean;
  onClose: () => void;
  onUseDraft: (draft: Partial<Transaction>) => void;
}) {
  const { state } = usePocketFi();
  const [rawSms, setRawSms] = useState('');
  const [parsed, setParsed] = useState<ReturnType<typeof parseIndianBankSms>>(null);

  const handleParse = () => {
    setParsed(parseIndianBankSms(rawSms));
  };

  const draftSubOptions = useMemo(() => {
    if (!parsed) return [];
    const parent = state.categories.find((c) => c.name === parsed.category);
    return parent?.subCategories ?? [];
  }, [parsed, state.categories]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Parse Bank / UPI SMS"
      description="Paste an Indian bank or card alert to extract a draft transaction locally. Nothing leaves your browser."
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Alert message text</span>
          <button
            type="button"
            onClick={() => {
              setRawSms(SAMPLE_SMS);
              setParsed(parseIndianBankSms(SAMPLE_SMS));
            }}
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            Load sample SMS
          </button>
        </div>

        <Textarea
          rows={4}
          placeholder="Paste bank debit, credit, or UPI alert text here..."
          value={rawSms}
          onChange={(e) => setRawSms(e.target.value)}
          className="font-mono text-xs"
        />

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={handleParse} disabled={!rawSms.trim()}>
            <MessageSquareText className="h-4 w-4" />
            Extract Draft
          </Button>
          {rawSms && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRawSms('');
                setParsed(null);
              }}
            >
              Clear
            </Button>
          )}
        </div>

        {parsed && (
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-4 space-y-3 text-sm">
            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Extracted Draft Preview</div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Type</span>
                <div className="font-medium capitalize text-zinc-900 dark:text-zinc-100">{parsed.type}</div>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Amount</span>
                <div className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  ₹{parsed.amount.toLocaleString('en-IN')}
                </div>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Merchant</span>
                <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">{parsed.merchant}</div>
              </div>
              <div>
                <span className="text-zinc-500 dark:text-zinc-400">Date</span>
                <div className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">{parsed.date}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Field label="Category">
                <Select
                  value={parsed.category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    const parentDef = state.categories.find((c) => c.name === nextCat);
                    setParsed({
                      ...parsed,
                      category: nextCat,
                      subCategory: parentDef?.subCategories[0] ?? '',
                    });
                  }}
                >
                  {state.categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Sub-Category">
                <Select
                  value={parsed.subCategory}
                  onChange={(e) => setParsed({ ...parsed, subCategory: e.target.value })}
                  disabled={draftSubOptions.length === 0}
                >
                  {draftSubOptions.length === 0 ? (
                    <option value="">None</option>
                  ) : (
                    draftSubOptions.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))
                  )}
                </Select>
              </Field>
            </div>

            <div className="pt-2 flex justify-end">
              <Button
                size="sm"
                onClick={() => {
                  const matchedAcct = parsed.accountHint
                    ? state.accounts.find((a) => a.maskedNumber.includes(parsed.accountHint))
                    : state.accounts[0];
                  onUseDraft({
                    type: parsed.type,
                    amount: parsed.amount || undefined,
                    merchant: parsed.merchant,
                    date: parsed.date,
                    accountId: matchedAcct?.id ?? state.accounts[0]?.id,
                    notes: parsed.notes,
                    category: parsed.category,
                    subCategory: parsed.subCategory || undefined,
                  });
                  onClose();
                }}
              >
                Open in Transaction Form
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
