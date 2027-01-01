import React, { useEffect, useMemo, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { Transaction, TransactionType } from '../types';
import { SAMPLE_SMS } from '../mocks/seedData';
import { usePocketFi } from '../store/PocketFiContext';
import { parseIndianBankSms } from '../utils/finance';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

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
  const [date, setDate] = useState('2026-12-27');
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState('Food');
  const [subCategory, setSubCategory] = useState('Groceries');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [exempt, setExempt] = useState(false);
  const [error, setError] = useState('');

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
    setDate(initial?.date ?? '2026-12-27');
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!merchant.trim()) {
      setError('Enter a merchant or description.');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid amount greater than ₹0.');
      return;
    }
    if (!accountId) {
      setError('Select an account.');
      return;
    }
    const tx: Transaction = {
      id: initial?.id ?? `tx_${Date.now()}`,
      date,
      merchant: merchant.trim(),
      category: category || (categoryOptions[0]?.name ?? 'Other'),
      subCategory: subCategory || undefined,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId || undefined : undefined,
      type,
      amount: Math.round(num),
      notes: notes.trim() || undefined,
      exempt,
    };
    upsertTransaction(tx);
    pushToast(initial?.id ? 'Transaction updated' : 'Transaction added', tx.merchant, 'success');
    onClose();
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
          <Field label="Amount (₹)">
            <Input
              type="number"
              min="1"
              step="1"
              placeholder="e.g. 2450"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-mono tabular-nums"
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
                  {a.name} ({a.maskedNumber})
                </option>
              ))}
            </Select>
          </Field>
          {type === 'transfer' && (
            <Field label="To Account">
              <Select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.maskedNumber})
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={category} onChange={(e) => handleCategoryChange(e.target.value)}>
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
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
        </div>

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

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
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
