import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { StatusBadge } from '@/components/StatusBadge';
import { ListButton } from '@/components/ui/popover';
import { useTenderSearch } from './api';

export function GlobalSearch() {
  const navigate = useNavigate();
  const [term, setTerm] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);

  const q = useTenderSearch(debounced);

  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-muted" />
      <input
        role="combobox"
        aria-expanded={open}
        aria-label="Search tenders by ID, title, buyer or reference"
        placeholder="Search tenders…"
        className="h-9 w-full rounded-md border border-border bg-bg pr-3 pl-8 text-sm"
        value={term}
        onChange={(e) => { setTerm(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && debounced.length >= 2 && (
        <ul role="listbox" className="absolute z-40 mt-1 w-full rounded-md border border-border bg-surface shadow-lg">
          {(q.data ?? []).length === 0 && <li className="px-3 py-2 text-sm text-muted">{q.isLoading ? 'Searching…' : 'No matches'}</li>}
          {(q.data ?? []).map((r) => (
            <li key={r.id} role="option" aria-selected={false}>
              <ListButton
                className="rounded-none"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setOpen(false); setTerm(''); navigate(`/tenders/${r.id}`); }}
              >
                <span>
                  <span className="font-mono text-xs text-muted">{r.internal_number}</span>
                  <span className="block text-sm">{r.title}</span>
                  <span className="block text-xs text-muted">{r.buyer_name}{r.buyer_reference ? ` · ${r.buyer_reference}` : ''}</span>
                </span>
                <StatusBadge status={r.overall_status} />
              </ListButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
