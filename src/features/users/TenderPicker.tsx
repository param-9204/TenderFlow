import * as React from 'react';
import { cn } from '@/lib/utils';
import { Checkbox, Input } from '@/components/ui/form-controls';
import { StatusBadge } from '@/components/StatusBadge';
import { useTenderPicks } from './api';

/** Filterable checklist of open tenders, used to choose what a member can see. */
export function TenderPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const tenders = useTenderPicks();
  const [q, setQ] = React.useState('');
  const rows = (tenders.data ?? []).filter((t) => `${t.internal_number} ${t.title}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="rounded-md border border-border-strong">
      <div className="border-b border-border p-2">
        <Input className="h-8 text-[13px]" placeholder="Filter tenders" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter tenders" />
      </div>
      <div className="max-h-60 overflow-y-auto p-1">
        {tenders.isLoading && <p className="p-2 text-[13px] text-muted">Loading…</p>}
        {tenders.error != null && <p role="alert" className="p-2 text-[13px] text-danger-ink">Could not load tenders.</p>}
        {rows.length === 0 && !tenders.isLoading && !tenders.error && <p className="p-2 text-[13px] text-muted">No tenders</p>}
        {rows.map((t) => (
          <label key={t.id} className={cn('flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 hover:bg-sunken', value.includes(t.id) && 'bg-accent-soft')}>
            <Checkbox checked={value.includes(t.id)} onCheckedChange={(c) => onChange(c === true ? [...value, t.id] : value.filter((x) => x !== t.id))} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px]">{t.title}</span>
              <span className="font-mono text-[11px] text-muted">{t.internal_number}</span>
            </span>
            <StatusBadge status={t.overall_status} />
          </label>
        ))}
      </div>
      <p className="border-t border-border px-3 py-1.5 text-xs text-muted">{value.length} selected</p>
    </div>
  );
}
