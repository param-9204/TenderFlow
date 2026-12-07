import { Badge } from '@/components/ui/layout';
import { statusLabel, statusTone, STATUS_HELP } from '@/lib/status';

export function StatusBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  return (
    <Badge tone={statusTone(status)} title={status ? STATUS_HELP[status] : undefined} className={className}>
      {statusLabel(status)}
    </Badge>
  );
}
