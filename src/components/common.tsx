import * as React from 'react';
import { AlertTriangle, Inbox, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, Skeleton } from '@/components/ui/layout';
import { Field, Textarea } from '@/components/ui/form-controls';
import { errorMessage, isPermissionError } from '@/lib/utils';
import { MAX_LEN } from '@/lib/validation';

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <div className="mt-1 text-sm text-muted">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function LoadingState({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-sunken"><Inbox className="h-5 w-5 text-muted" /></span>
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action}
    </div>
  );
}

export function Forbidden({ message = 'You do not have permission to view this.' }: { message?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center">
      <Lock className="h-8 w-8 text-muted" />
      <p className="font-medium">Access denied</p>
      <p className="text-sm text-muted">{message}</p>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (isPermissionError(error)) return <Forbidden />;
  return (
    <div role="alert" className="flex flex-col items-center gap-2 py-10 text-center">
      <AlertTriangle className="h-8 w-8 text-danger-ink" />
      <p className="font-medium">Something went wrong</p>
      <p className="max-w-md text-sm text-muted">{errorMessage(error)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  isLoading: boolean;
  error: unknown;
  refetch: () => unknown;
}

/** Renders loading/error/empty states for a query, then children with data. */
export function QueryView<T>({
  query,
  empty,
  isEmpty,
  children,
}: {
  query: QueryLike<T>;
  empty?: React.ReactNode;
  isEmpty?: (d: T) => boolean;
  children: (data: T) => React.ReactNode;
}) {
  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (query.data === undefined) return null;
  const emptyCheck = isEmpty ?? ((d: T) => Array.isArray(d) && d.length === 0);
  if (empty && emptyCheck(query.data)) return <>{empty}</>;
  return <>{children(query.data)}</>;
}

interface ReasonDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  tone?: 'default' | 'danger';
  required?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
  children?: React.ReactNode;
}

/** Confirmation dialog that collects a reason before a consequential action. */
export function ReasonDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirm', tone = 'default', required = true, onConfirm, children }: ReasonDialogProps) {
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string>();

  async function submit() {
    if (required && !reason.trim()) {
      setError('Reason is required');
      return;
    }
    setBusy(true);
    try {
      await onConfirm(reason.trim());
      setReason('');
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'default'} loading={busy} onClick={submit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        <Field label="Reason" required={required} error={error} htmlFor="reason">
          <Textarea id="reason" maxLength={MAX_LEN.text} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!error} />
        </Field>
      </div>
    </Dialog>
  );
}

export function KeyValue({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="text-sm">{v ?? 'Not specified'}</dd>
        </div>
      ))}
    </dl>
  );
}
