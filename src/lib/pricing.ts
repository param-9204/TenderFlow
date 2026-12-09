import Decimal from 'decimal.js';
import { D, round2, sum, type Num } from './money';

export type PricingMethod = 'MARKUP_ON_COST' | 'MARGIN_ON_PRICE';

export interface BoqItemInput {
  /** Total effort for the line in person-hours. */
  total_hours: Num;
  /** Splits the hours for the duration only. Older lines; no longer edited. */
  developers?: Num;
  hourly_rate: Num;
  overhead_pct: Num;
  contingency_pct: Num;
  tax_rate_pct: Num;
  /** Other lines: the direct amount. 0 elsewhere. */
  fixed_amount?: Num;
  /** AMC lines: rate per year, times contract years. 0 elsewhere. */
  yearly_rate?: Num;
  /** AMC lines: contract length; blank counts as 1. */
  contract_years?: Num;
}

export interface ItemAmounts {
  effortHours: Decimal;
  direct: Decimal;
  overhead: Decimal;
  contingency: Decimal;
  cost: Decimal;
  /** Tax on the line cost at its tax rate. Equals the version's allocated tax when no markup is applied. */
  tax: Decimal;
  /** Cost plus tax. */
  total: Decimal;
  /** Calendar estimate at 8 hours a day, 1 dp. Display only. */
  durationDays: Decimal;
}

/** Hours in one working day, used only for the displayed duration. */
export const HOURS_PER_DAY = 8;

/**
 * Mirrors the generated columns on estimate_items (each step rounded to 2 dp). Direct = total hours × rate (Development)
 * + fixed amount (Other) + yearly rate × contract years (AMC); a category's other fields are 0. Developers
 * split the work, so they change the duration (total ÷ developers ÷ 8 h), not the cost.
 */
export function itemAmounts(i: BoqItemInput): ItemAmounts {
  const effortHours = round2(D(i.total_hours));
  const years = i.contract_years === null || i.contract_years === undefined || i.contract_years === '' ? D(1) : D(i.contract_years);
  const direct = round2(
    D(i.total_hours).times(D(i.hourly_rate)).plus(D(i.fixed_amount ?? 0)).plus(D(i.yearly_rate ?? 0).times(years)),
  );
  const overhead = round2(direct.times(D(i.overhead_pct)).div(100));
  const contingency = round2(direct.times(D(i.contingency_pct)).div(100));
  const devs = D(i.developers ?? 1).gt(0) ? D(i.developers ?? 1) : D(1);
  const durationDays = D(i.total_hours).div(devs).div(HOURS_PER_DAY).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  const cost = direct.plus(overhead).plus(contingency);
  const tax = round2(cost.times(D(i.tax_rate_pct)).div(100));
  return { effortHours, direct, overhead, contingency, cost, tax, total: cost.plus(tax), durationDays };
}

export interface EstimateSummary {
  direct: Decimal;
  overheads: Decimal;
  contingency: Decimal;
  indirect: Decimal;
  totalCost: Decimal;
  quotedPrice: Decimal;
  profit: Decimal;
  marginPct: Decimal;
  markupPct: Decimal;
  tax: Decimal;
  quotedInclTax: Decimal;
}

/** Mirrors recalculate_estimate_version() in the database. */
export function summarize(items: BoqItemInput[], costHeads: Num[], method: PricingMethod, pct: Num): EstimateSummary {
  const amounts = items.map(itemAmounts);
  const direct = sum(amounts.map((a) => a.direct));
  const overheads = sum(amounts.map((a) => a.overhead));
  const contingency = sum(amounts.map((a) => a.contingency));
  const indirect = sum(costHeads);
  const totalCost = direct.plus(overheads).plus(contingency).plus(indirect);
  const p = D(pct);
  if (method === 'MARGIN_ON_PRICE' && p.gte(100)) throw new Error('Margin must be below 100%');
  const quotedPrice =
    method === 'MARKUP_ON_COST'
      ? round2(totalCost.times(D(1).plus(p.div(100))))
      : round2(totalCost.div(D(1).minus(p.div(100))));
  const itemsCost = direct.plus(overheads).plus(contingency);
  const tax = itemsCost.isZero()
    ? new Decimal(0)
    : sum(items.map((it, idx) => round2(quotedPrice.times(amounts[idx].cost).div(itemsCost).times(D(it.tax_rate_pct)).div(100))));
  const profit = quotedPrice.minus(totalCost);
  return {
    direct, overheads, contingency, indirect, totalCost, quotedPrice, profit,
    marginPct: quotedPrice.isZero() ? new Decimal(0) : round2(profit.div(quotedPrice).times(100)),
    markupPct: totalCost.isZero() ? new Decimal(0) : round2(profit.div(totalCost).times(100)),
    tax,
    quotedInclTax: quotedPrice.plus(tax),
  };
}

export const METHOD_FORMULA: Record<PricingMethod, string> = {
  MARKUP_ON_COST: 'Price = Cost × (1 + Markup% ÷ 100). Markup is profit as a % of cost.',
  MARGIN_ON_PRICE: 'Price = Cost ÷ (1 − Margin% ÷ 100). Margin is profit as a % of price.',
};
