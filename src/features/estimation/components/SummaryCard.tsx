import { fmtMoney, D } from '@/lib/money';
import { METHOD_FORMULA, summarize } from '@/lib/pricing';
import { cn } from '@/lib/utils';
import { Card, CardBody, CardHeader } from '@/components/ui/layout';
import { StatusBadge } from '@/components/StatusBadge';
import { totalEffortHours, type CostHead, type EstimateItem, type EstimateVersion } from '../api';

/** Stored totals for the version, with a live recalculation to flag drift. */
export function SummaryCard({ version: v, items, heads, currency, estimatedValue }: {
  version: EstimateVersion;
  items: EstimateItem[];
  heads: CostHead[];
  currency: string;
  estimatedValue: string | null;
}) {
  const live = summarize(items, heads.map((h) => h.amount), v.pricing_method, v.pricing_pct);
  const m = (x: string | ReturnType<typeof D>) => fmtMoney(String(x), currency);
  const diff = estimatedValue ? D(v.quoted_price).minus(D(estimatedValue)) : null;
  const mismatch = !live.quotedPrice.eq(D(v.quoted_price));
  // Markup is no longer edited in the app; older versions that carry one still show it.
  const hasMarkup = !D(v.pricing_pct).isZero();
  const rows: [string, string][] = [
    ['Total effort (person-hours)', totalEffortHours(items).toString()],
    ['Direct cost', m(v.direct_cost)],
    ['Overheads', m(v.overhead_total)],
    ...(D(v.contingency_total).isZero() ? [] : [['Contingency', m(v.contingency_total)] as [string, string]]),
    // Cost heads were removed; older final versions that carry them still show the amount.
    ...(D(v.indirect_cost).isZero() ? [] : [['Indirect (cost heads)', m(v.indirect_cost)] as [string, string]]),
    ['Total cost', m(v.total_cost)],
    ...(hasMarkup ? [
      [`${v.pricing_method === 'MARKUP_ON_COST' ? 'Markup' : 'Margin'} applied`, `${D(v.pricing_pct).toFixed(2)}%`],
      ['Proposed profit', m(v.profit)],
      ['Margin on price', `${live.marginPct.toFixed(2)}%`],
    ] as [string, string][] : []),
    ['Quotation (excl. tax)', m(v.quoted_price)],
    ['Tax', m(v.tax_total)],
    ['Tender estimated value', estimatedValue ? m(estimatedValue) : 'Not specified'],
    ['Quotation incl. tax', m(v.quoted_price_incl_tax)],
    ['Quote vs tender value', diff ? `${m(diff)} (${D(estimatedValue).isZero() ? '—' : diff.div(D(estimatedValue)).times(100).toFixed(2) + '%'})` : '—'],
  ];
  return (
    <Card>
      <CardHeader
        title={`Pricing summary — v${v.version_no}`}
        description={hasMarkup ? METHOD_FORMULA[v.pricing_method] : 'Quotation = total cost (effort and overheads), plus tax.'}
        actions={<StatusBadge status={v.status} />}
      />
      <CardBody>
        <dl className="grid items-center gap-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
          {rows.map(([k, val]) => {
            const highlighted = k === 'Quotation incl. tax';
            return (
              <div
                key={k}
                className={cn(
                  highlighted
                    ? 'rounded-lg border border-accent bg-accent-soft px-3 py-2'
                    : 'py-1',
                )}
              >
                <dt
                  className={cn('text-xs', highlighted ? 'font-medium text-ink' : 'text-muted')}
                  title={k === 'Tax' ? 'Applied to the quoted price, allocated across items by cost share' : undefined}
                >
                  {k}
                </dt>
                <dd className={cn('tabular', highlighted ? 'mt-0.5 text-base font-semibold text-ink' : 'font-medium')}>
                  {val}
                </dd>
              </div>
            );
          })}
        </dl>
        {mismatch && <p className="mt-2 text-xs text-warning">Totals are recalculating; refresh if this persists.</p>}
      </CardBody>
    </Card>
  );
}
