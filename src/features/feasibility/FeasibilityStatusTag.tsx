import { cn } from '@/lib/utils';

/** Feasible = green, maybe = yellow, not feasible = red. Text stays ink so it reads on every colour. */
const STYLE: Record<string, { label: string; box: string; mark: string }> = {
  FEASIBLE: { label: 'Feasible', box: 'border-go/40 bg-go-soft', mark: 'bg-go' },
  MAYBE: { label: 'Maybe', box: 'border-warning/50 bg-warning-soft', mark: 'bg-warning' },
  NOT_FEASIBLE: { label: 'Not feasible', box: 'border-danger/40 bg-danger-soft', mark: 'bg-danger' },
};

/** Square, fixed-width tag so a column of answers lines up. */
export function FeasibilityStatusTag({ status, className }: { status: string | null | undefined; className?: string }) {
  const s = status ? STYLE[status] : undefined;
  if (!s) return <span className="text-muted">—</span>;
  return (
    <span className={cn('inline-flex w-28 items-center gap-2 rounded-sm border px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink', s.box, className)}>
      <span className={cn('h-2 w-2 shrink-0 rounded-[2px]', s.mark)} aria-hidden />
      {s.label}
    </span>
  );
}
