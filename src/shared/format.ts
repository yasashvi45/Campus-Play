import type { CurrencyCode, DisplayUnit } from './types.ts';

export const CURRENCY_META: Record<CurrencyCode, { symbol: string; label: string; defaultUnit: DisplayUnit }> = {
  INR: { symbol: '₹', label: 'INR (₹)', defaultUnit: 'crores' },
  USD: { symbol: '$', label: 'USD ($)', defaultUnit: 'millions' },
  EUR: { symbol: '€', label: 'EUR (€)', defaultUnit: 'millions' },
  GBP: { symbol: '£', label: 'GBP (£)', defaultUnit: 'millions' },
  AED: { symbol: 'AED ', label: 'AED', defaultUnit: 'millions' },
  CUSTOM: { symbol: '¤', label: 'Custom', defaultUnit: 'regular' },
};

const UNIT_SUFFIX: Record<DisplayUnit, string> = {
  regular: '',
  thousands: ' K',
  lakhs: ' L',
  crores: ' Cr',
  millions: ' M',
};

export function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function formatAmount(
  amount: number,
  currencySymbol: string,
  displayUnit: DisplayUnit,
  compact = false,
): string {
  const safe = Number.isFinite(amount) ? roundMoney(amount) : 0;
  const formattedNumber = Number.isInteger(safe)
    ? safe.toLocaleString('en-IN')
    : safe.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const suffix = compact && displayUnit === 'regular' ? '' : UNIT_SUFFIX[displayUnit] ?? '';
  return `${currencySymbol}${formattedNumber}${suffix}`;
}

export function formatTimeRemaining(ms: number): string {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  return String(clamped).padStart(2, '0');
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export const AVATAR_PALETTE = [
  '#9B6DFF',
  '#32D5F5',
  '#E6B95F',
  '#36D399',
  '#FF7C5C',
  '#6E8BFF',
  '#F472B6',
  '#38BDF8',
  '#FBBF24',
  '#A78BFA',
];

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
