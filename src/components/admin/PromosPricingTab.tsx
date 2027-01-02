import React, { useEffect, useState } from 'react';
import { Pause, Play, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../../services/api/client';
import { formatDateShort, formatINR } from '../../utils/format';
import { Button, Card, EmptyState, Field, Input, Modal, Select } from '../ui';
import { AdminPricingConfig, AdminPricingOverride } from './types';

interface PromoRow {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
  max_redemptions: number | null;
  redeemed_count: number;
  expires_at?: string | null;
  applicable_plans: string[];
  creator_tag?: string | null;
  is_active: boolean;
}

interface AffiliateRow {
  creator_tag: string;
  redemptions: number;
  total_discount_inr: number;
}

export function PromosPricingTab({
  pricingConfig,
  overrides,
  refreshKey,
  onSaveGlobalPricing,
  pushToast,
}: {
  pricingConfig: AdminPricingConfig;
  overrides: AdminPricingOverride[];
  refreshKey: number;
  onSaveGlobalPricing: (payload: {
    pro_monthly_inr: number;
    pro_annual_inr: number;
    pro_lifetime_inr: number;
    founder_seat_cap: number;
    trial_days: number;
    note?: string;
  }) => Promise<void>;
  pushToast: (title: string, detail?: string, tone?: 'success' | 'error' | 'neutral') => void;
}) {
  const [promos, setPromos] = useState<PromoRow[]>([]);
  const [affiliates, setAffiliates] = useState<AffiliateRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'flat' | 'trial_days'>('percent');
  const [discountValue, setDiscountValue] = useState('20');
  const [maxRedemptions, setMaxRedemptions] = useState('');
  const [creatorTag, setCreatorTag] = useState('');
  const [creating, setCreating] = useState(false);

  const [cfgMonthly, setCfgMonthly] = useState(String(pricingConfig.pro_monthly_inr ?? 49));
  const [cfgAnnual, setCfgAnnual] = useState(String(pricingConfig.pro_annual_inr ?? 499));
  const [cfgLifetime, setCfgLifetime] = useState(String(pricingConfig.pro_lifetime_inr ?? 999));
  const [cfgSeatCap, setCfgSeatCap] = useState(String(pricingConfig.founder_seat_cap ?? 200));
  const [cfgTrialDays, setCfgTrialDays] = useState(String(pricingConfig.trial_days ?? 7));
  const [cfgNote, setCfgNote] = useState('');
  const [savingPricing, setSavingPricing] = useState(false);

  const loadPromos = async () => {
    try {
      const res = await apiRequest<{ promos: PromoRow[]; affiliates: AffiliateRow[] }>('/admin/promos');
      setPromos(res.promos || []);
      setAffiliates(res.affiliates || []);
    } catch (err) {
      pushToast('Failed to load promos', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  useEffect(() => {
    loadPromos();
  }, [refreshKey]);

  useEffect(() => {
    setCfgMonthly(String(pricingConfig.pro_monthly_inr ?? 49));
    setCfgAnnual(String(pricingConfig.pro_annual_inr ?? 499));
    setCfgLifetime(String(pricingConfig.pro_lifetime_inr ?? 999));
    setCfgSeatCap(String(pricingConfig.founder_seat_cap ?? 200));
    setCfgTrialDays(String(pricingConfig.trial_days ?? 7));
  }, [pricingConfig]);

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest('/admin/promos', {
        method: 'POST',
        body: {
          code: code.trim().toUpperCase(),
          discount_type: discountType,
          discount_value: Number(discountValue),
          max_redemptions: maxRedemptions ? Number(maxRedemptions) : null,
          creator_tag: creatorTag.trim() || null,
        },
      });
      setModalOpen(false);
      setCode('');
      setCreatorTag('');
      setMaxRedemptions('');
      pushToast('Promo code created', `${code.trim().toUpperCase()} is now live.`, 'success');
      await loadPromos();
    } catch (err) {
      pushToast('Promo creation failed', err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setCreating(false);
    }
  };

  const togglePromo = async (p: PromoRow) => {
    try {
      await apiRequest(`/admin/promos/${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        body: { is_active: !p.is_active },
      });
      pushToast('Promo updated', `${p.code} is now ${!p.is_active ? 'active' : 'paused'}.`, 'success');
      await loadPromos();
    } catch (err) {
      pushToast('Update failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const deletePromo = async (p: PromoRow) => {
    try {
      await apiRequest(`/admin/promos/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
      pushToast('Promo deleted', `${p.code} removed.`, 'success');
      await loadPromos();
    } catch (err) {
      pushToast('Delete failed', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const submitPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPricing(true);
    try {
      await onSaveGlobalPricing({
        pro_monthly_inr: Number(cfgMonthly),
        pro_annual_inr: Number(cfgAnnual),
        pro_lifetime_inr: Number(cfgLifetime),
        founder_seat_cap: Number(cfgSeatCap),
        trial_days: Number(cfgTrialDays),
        note: cfgNote.trim() || undefined,
      });
      setCfgNote('');
    } finally {
      setSavingPricing(false);
    }
  };

  const claimed = Number(pricingConfig.founder_seats_claimed ?? 0);
  const cap = Math.max(1, Number(pricingConfig.founder_seat_cap ?? 200));
  const seatPct = Math.min(100, Math.round((claimed / cap) * 100));

  return (
    <div className="space-y-6">
      {/* Founder Seat Cap Gauge */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h2 className="text-sm font-semibold">Founder Seat Cap Gauge</h2>
            <p className="text-xs text-zinc-500">Pro Lifetime founder seats claimed across PocketFi.</p>
          </div>
          <div className="text-sm font-semibold tabular-nums">
            {claimed} / {cap} ({seatPct}%)
          </div>
        </div>
        <div className="h-3 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
          <div className="h-full bg-amber-500 rounded-full transition-all" style={{ width: `${seatPct}%` }} />
        </div>
      </Card>

      {/* Promos Table + Affiliates */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="p-5 lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Promo Codes</h2>
            <Button size="sm" onClick={() => setModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Create Promo
            </Button>
          </div>
          {promos.length === 0 ? (
            <EmptyState title="No promo codes yet" description="Create % off, flat ₹ off, or trial-day promo codes." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-xs text-zinc-500">
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Discount</th>
                    <th className="py-2 pr-3">Usage</th>
                    <th className="py-2 pr-3">Creator</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {promos.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-xs">{p.code}</td>
                      <td className="py-2.5 pr-3 text-xs">
                        {p.discount_type === 'percent'
                          ? `${p.discount_value}% off`
                          : p.discount_type === 'flat'
                            ? `₹${p.discount_value} off`
                            : `${p.discount_value}d trial`}
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {p.redeemed_count} / {p.max_redemptions ?? '∞'}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-zinc-500">{p.creator_tag || '—'}</td>
                      <td className="py-2.5 pr-3 text-xs">
                        <span className={p.is_active ? 'text-emerald-600 font-medium' : 'text-zinc-500'}>
                          {p.is_active ? 'Active' : 'Paused'}
                        </span>
                        {p.expires_at && <div className="text-[10px] text-zinc-400">exp {formatDateShort(p.expires_at)}</div>}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex gap-1">
                          <Button size="sm" variant="secondary" onClick={() => togglePromo(p)}>
                            {p.is_active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            {p.is_active ? 'Pause' : 'Resume'}
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => deletePromo(p)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold">Creator Affiliate Redemptions</h2>
          {affiliates.length === 0 ? (
            <EmptyState title="No redemptions yet" description="Affiliate attribution appears once promo codes are redeemed." />
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-sm tabular-nums">
              {affiliates.map((a) => (
                <div key={a.creator_tag} className="py-2.5 flex justify-between">
                  <div>
                    <div className="font-medium">{a.creator_tag}</div>
                    <div className="text-xs text-zinc-500">{a.redemptions} redemptions</div>
                  </div>
                  <div className="font-mono text-xs">{formatINR(a.total_discount_inr)}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Global Pro Pricing & Overrides */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <h2 className="text-sm font-semibold mb-1">Global Pro Pricing</h2>
          <p className="text-xs text-zinc-500 mb-4">
            Controls live prices served by <code className="font-mono">/api/v1/billing/plans</code>.
          </p>
          <form onSubmit={submitPricing} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Pro Monthly (₹)">
                <Input type="number" min={1} value={cfgMonthly} onChange={(e) => setCfgMonthly(e.target.value)} />
              </Field>
              <Field label="Pro Annual (₹)">
                <Input type="number" min={1} value={cfgAnnual} onChange={(e) => setCfgAnnual(e.target.value)} />
              </Field>
              <Field label="Pro Lifetime (₹)">
                <Input type="number" min={1} value={cfgLifetime} onChange={(e) => setCfgLifetime(e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Founder Seat Cap">
                <Input type="number" min={1} value={cfgSeatCap} onChange={(e) => setCfgSeatCap(e.target.value)} />
              </Field>
              <Field label="Trial Days">
                <Input type="number" min={0} max={90} value={cfgTrialDays} onChange={(e) => setCfgTrialDays(e.target.value)} />
              </Field>
            </div>
            <Field label="Audit Note">
              <Input value={cfgNote} onChange={(e) => setCfgNote(e.target.value)} placeholder="Reason for pricing change" />
            </Field>
            <Button type="submit" disabled={savingPricing}>
              {savingPricing ? 'Saving...' : 'Save Global Pricing'}
            </Button>
          </form>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold">Per-User Pricing Overrides</h2>
          {overrides.length === 0 ? (
            <EmptyState title="No custom overrides" description="Use the Price button in Users & Activity to add overrides." />
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-sm tabular-nums">
              {overrides.map((ov) => (
                <div key={ov.user_id} className="py-2.5 flex justify-between gap-3">
                  <div>
                    <div className="font-medium">{ov.email || ov.user_id}</div>
                    {ov.note && <div className="text-xs text-zinc-500">{ov.note}</div>}
                  </div>
                  <div className="text-right font-mono text-xs text-zinc-600 dark:text-zinc-300">
                    {ov.pro_monthly_inr != null ? `₹${ov.pro_monthly_inr}/mo · ` : ''}
                    {ov.pro_annual_inr != null ? `₹${ov.pro_annual_inr}/yr · ` : ''}
                    {ov.pro_lifetime_inr != null ? `₹${ov.pro_lifetime_inr} life` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Modal open={modalOpen} title="Create Promo Code" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreatePromo} className="space-y-4">
          <Field label="Promo Code">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="LAUNCH25" required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Discount Type">
              <Select value={discountType} onChange={(e) => setDiscountType(e.target.value as typeof discountType)}>
                <option value="percent">% Off</option>
                <option value="flat">Flat ₹ Off</option>
                <option value="trial_days">Free Trial Days</option>
              </Select>
            </Field>
            <Field label="Value">
              <Input type="number" min={1} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} required />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Max Redemptions (optional)">
              <Input type="number" min={1} value={maxRedemptions} onChange={(e) => setMaxRedemptions(e.target.value)} placeholder="Unlimited" />
            </Field>
            <Field label="Creator Tag (optional)">
              <Input value={creatorTag} onChange={(e) => setCreatorTag(e.target.value)} placeholder="yt_creator" />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? 'Creating...' : 'Create Promo'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
