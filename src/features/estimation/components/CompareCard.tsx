import type Decimal from 'decimal.js';
import { fmtMoney, D } from '@/lib/money';
import { humanize } from '@/lib/status';
import { Card, CardHeader, Table, Td, Th } from '@/components/ui/layout';
import type { EstimateVersion } from '../api';

const ROWS: [string, keyof EstimateVersion][] = [
  ['Direct cost', 'direct_cost'], ['Indirect', 'indirect_cost'], ['Total cost', 'total_cost'], ['Quoted price', 'quoted_price'],
  ['Profit', 'profit'], ['Tax', 'tax_total'], ['Incl. tax', 'quoted_price_incl_tax'],
];

/** Side-by-side totals of two versions. */
export function CompareCard({ a, b, aEffort, bEffort, currency }: {
  a: EstimateVersion;
  b: EstimateVersion;
  /** Total person-hours per version; undefined while loading. */
  aEffort: Decimal | undefined;
  bEffort: Decimal | undefined;
  currency: string;
}) {
  const effortDiff = aEffort && bEffort ? aEffort.minus(bEffort) : undefined;
  return (
    <Card>
      <CardHeader title={`Compare v${a.version_no} with v${b.version_no}`} />
      <Table>
        <thead><tr><Th>Figure</Th><Th>v{a.version_no}</Th><Th>v{b.version_no}</Th><Th>Difference</Th></tr></thead>
        <tbody>
          <tr>
            <Td>Total effort (person-hours)</Td>
            <Td>{aEffort?.toString() ?? '…'}</Td>
            <Td>{bEffort?.toString() ?? '…'}</Td>
            <Td className={!effortDiff || effortDiff.isZero() ? '' : effortDiff.gt(0) ? 'text-warning' : 'text-info'}>{effortDiff?.toString() ?? '—'}</Td>
          </tr>
          {ROWS.map(([label, k]) => {
            const d = D(a[k] as string).minus(D(b[k] as string));
            return (
              <tr key={k}>
                <Td>{label}</Td>
                <Td>{fmtMoney(a[k] as string, currency)}</Td>
                <Td>{fmtMoney(b[k] as string, currency)}</Td>
                <Td className={d.isZero() ? '' : d.gt(0) ? 'text-warning' : 'text-info'}>{fmtMoney(d.toString(), currency)}</Td>
              </tr>
            );
          })}
          <tr><Td>Method</Td><Td>{humanize(a.pricing_method)} {a.pricing_pct}%</Td><Td>{humanize(b.pricing_method)} {b.pricing_pct}%</Td><Td /></tr>
        </tbody>
      </Table>
    </Card>
  );
}
