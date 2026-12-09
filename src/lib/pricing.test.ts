import { describe, expect, it } from 'vitest';
import { itemAmounts, summarize, type BoqItemInput } from './pricing';
import { D, marginPct, markupPct, priceFromMargin, priceFromMarkup, round2 } from './money';

const item = (o: Partial<BoqItemInput>): BoqItemInput => ({
  total_hours: 0, developers: 1, hourly_rate: 0, overhead_pct: 0, contingency_pct: 0, tax_rate_pct: 0, ...o,
});

const item1 = item({ total_hours: '80', developers: '2', hourly_rate: '1500', overhead_pct: '5', contingency_pct: '2', tax_rate_pct: '18' });
const item2 = item({ total_hours: '60', developers: '1', hourly_rate: '1200', overhead_pct: '5', contingency_pct: '0', tax_rate_pct: '18' });

describe('item amounts', () => {
  it('prices total hours × rate, applies overhead/contingency, and splits duration across developers', () => {
    const a = itemAmounts(item1);
    expect(a.effortHours.toFixed(2)).toBe('80.00');
    expect(a.direct.toFixed(2)).toBe('120000.00');
    expect(a.overhead.toFixed(2)).toBe('6000.00');
    expect(a.contingency.toFixed(2)).toBe('2400.00');
    expect(a.cost.toFixed(2)).toBe('128400.00');
    expect(a.durationDays.toFixed(1)).toBe('5.0');
  });

  it('handles an item without contingency', () => {
    const a = itemAmounts(item2);
    expect(a.effortHours.toFixed(2)).toBe('60.00');
    expect(a.direct.toFixed(2)).toBe('72000.00');
    expect(a.overhead.toFixed(2)).toBe('3600.00');
    expect(a.contingency.toFixed(2)).toBe('0.00');
    expect(a.cost.toFixed(2)).toBe('75600.00');
    expect(a.durationDays.toFixed(1)).toBe('7.5');
  });

  it('avoids floating point drift', () => {
    const a = itemAmounts(item({ total_hours: '0.3', developers: '3', hourly_rate: '0.2' }));
    expect(a.direct.toFixed(2)).toBe('0.06');
  });

  it('rounds total hours × rate half-up to 2 dp', () => {
    expect(itemAmounts(item({ total_hours: '1.01', developers: '1', hourly_rate: '0.5' })).direct.toFixed(2)).toBe('0.51');
  });

  it('adds a fixed amount to hours × rate before overhead (Other lines)', () => {
    const a = itemAmounts(item({ total_hours: '10', hourly_rate: '1000', fixed_amount: '60000', overhead_pct: '5', tax_rate_pct: '18' }));
    expect(a.direct.toFixed(2)).toBe('70000.00');
    expect(a.overhead.toFixed(2)).toBe('3500.00');
    expect(a.cost.toFixed(2)).toBe('73500.00');
    expect(a.tax.toFixed(2)).toBe('13230.00');
    expect(a.total.toFixed(2)).toBe('86730.00');
  });

  it('AMC: total rate = yearly rate × contract years, then overhead and tax', () => {
    const a = itemAmounts(item({ yearly_rate: '200000', contract_years: 3, overhead_pct: '10', tax_rate_pct: '18' }));
    expect(a.direct.toFixed(2)).toBe('600000.00');
    expect(a.overhead.toFixed(2)).toBe('60000.00');
    expect(a.cost.toFixed(2)).toBe('660000.00');
    expect(a.tax.toFixed(2)).toBe('118800.00');
    expect(a.total.toFixed(2)).toBe('778800.00');
  });

  it('AMC: blank contract years count as 1', () => {
    expect(itemAmounts(item({ yearly_rate: '200000', contract_years: null })).direct.toFixed(2)).toBe('200000.00');
  });

  it('prices a fixed amount with no hours', () => {
    const a = itemAmounts(item({ fixed_amount: '60000', tax_rate_pct: '18' }));
    expect(a.direct.toFixed(2)).toBe('60000.00');
    expect(a.total.toFixed(2)).toBe('70800.00');
  });

  it('line tax matches the version tax when no markup is applied', () => {
    const lines = [item1, item2];
    const s = summarize(lines, [], 'MARKUP_ON_COST', '0');
    const lineTax = lines.map(itemAmounts).reduce((t, a) => t.plus(a.tax), D(0));
    expect(lineTax.toFixed(2)).toBe(s.tax.toFixed(2));
  });

  it('shows duration in days at 8 hours a day, 1 dp', () => {
    expect(itemAmounts(item({ total_hours: '13' })).durationDays.toFixed(1)).toBe('1.6');
  });
});

describe('summary', () => {
  const items = [item1, item2];
  const heads = ['10000', '5000'];

  it('markup on cost', () => {
    const s = summarize(items, heads, 'MARKUP_ON_COST', '10');
    expect(s.direct.toFixed(2)).toBe('192000.00');
    expect(s.overheads.toFixed(2)).toBe('9600.00');
    expect(s.contingency.toFixed(2)).toBe('2400.00');
    expect(s.indirect.toFixed(2)).toBe('15000.00');
    expect(s.totalCost.toFixed(2)).toBe('219000.00');
    expect(s.quotedPrice.toFixed(2)).toBe('240900.00');
    expect(s.profit.toFixed(2)).toBe('21900.00');
    expect(s.markupPct.toFixed(2)).toBe('10.00');

    // Tax: quoted price allocated to each item by its share of item cost, then the item's rate, rounded per item.
    const itemsCost = D('128400').plus('75600');
    const taxFor = (cost: string, rate: string) => round2(D('240900').times(cost).div(itemsCost).times(rate).div(100));
    const expectedTax = taxFor('128400', '18').plus(taxFor('75600', '18'));
    expect(s.tax.toFixed(2)).toBe(expectedTax.toFixed(2));
    expect(s.quotedInclTax.toFixed(2)).toBe(D('240900').plus(expectedTax).toFixed(2));
  });

  it('margin on price', () => {
    const s = summarize(items, heads, 'MARGIN_ON_PRICE', '20');
    expect(s.quotedPrice.toFixed(2)).toBe('273750.00'); // 219000 ÷ 0.8
    expect(s.marginPct.toFixed(2)).toBe('20.00');
    expect(s.markupPct.toFixed(2)).toBe('25.00');
  });

  it('allocates tax across items by cost share', () => {
    const s = summarize(
      [item({ total_hours: '1', hourly_rate: '300', tax_rate_pct: '18' }), item({ total_hours: '1', hourly_rate: '100', tax_rate_pct: '5' })],
      [], 'MARKUP_ON_COST', '0',
    );
    expect(s.tax.toFixed(2)).toBe('59.00'); // 300×18% + 100×5%
  });

  it('rejects 100% margin', () => {
    expect(() => summarize(items, [], 'MARGIN_ON_PRICE', '100')).toThrow();
  });

  it('handles empty estimate', () => {
    const s = summarize([], [], 'MARKUP_ON_COST', '10');
    expect(s.quotedPrice.toFixed(2)).toBe('0.00');
    expect(s.tax.toFixed(2)).toBe('0.00');
  });
});

describe('money helpers', () => {
  it('markup and margin conversions', () => {
    expect(priceFromMarkup('100', '25').toFixed(2)).toBe('125.00');
    expect(priceFromMargin('100', '20').toFixed(2)).toBe('125.00');
    expect(marginPct('125', '100').toFixed(2)).toBe('20.00');
    expect(markupPct('125', '100').toFixed(2)).toBe('25.00');
  });
});
