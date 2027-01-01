export function parsePositiveMoney(raw: string): number | null {
  const n = Number(String(raw).replace(/,/g, '').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export function parseCurrentAge(raw: string): number | null {
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n < 18 || n > 90) return null;
  return Math.round(n);
}

export function parseRetirementAge(raw: string, currentAge: number): number | null {
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n <= currentAge || n > 100) return null;
  return Math.round(n);
}
