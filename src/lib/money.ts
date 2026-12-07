import Decimal from 'decimal.js';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type Num = Decimal.Value | null | undefined;

export const D = (v: Num) => new Decimal(v === null || v === undefined || v === '' ? 0 : v);

export function sum(values: Num[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(D(v)), new Decimal(0));
}

export const round2 = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Selling price from cost with markup % on cost: price = cost × (1 + m/100). */
export function priceFromMarkup(cost: Num, markupPct: Num): Decimal {
  return round2(D(cost).times(D(1).plus(D(markupPct).div(100))));
}

/** Selling price from cost with margin % on price: price = cost ÷ (1 − m/100). */
export function priceFromMargin(cost: Num, marginPct: Num): Decimal {
  const m = D(marginPct);
  if (m.gte(100)) throw new Error('Margin must be below 100%');
  return round2(D(cost).div(D(1).minus(m.div(100))));
}

export function marginPct(price: Num, cost: Num): Decimal {
  const p = D(price);
  if (p.isZero()) return new Decimal(0);
  return round2(p.minus(D(cost)).div(p).times(100));
}

export function markupPct(price: Num, cost: Num): Decimal {
  const c = D(cost);
  if (c.isZero()) return new Decimal(0);
  return round2(D(price).minus(c).div(c).times(100));
}

export function fmtMoney(v: Num, currency = 'INR'): string {
  if (v === null || v === undefined || v === '') return 'Not specified';
  let fixed: string;
  try {
    fixed = D(v).toFixed(2);
  } catch {
    return 'Invalid amount';
  }
  // A decimal string keeps full precision (Intl.NumberFormat v3); never round-trip money through a float.
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(fixed as unknown as number);
}
