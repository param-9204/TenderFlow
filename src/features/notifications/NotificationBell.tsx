import { Bell } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, rpc, unwrap } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import type { Notification } from '@/types/core';
import { Button } from '@/components/ui/button';
import { Popover, PopoverItem } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useAction } from '@/lib/useAction';

export function NotificationBell() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['notifications'],
    refetchInterval: 60_000,
    queryFn: async () =>
      (await unwrap(supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(30))) as Notification[],
  });
  const unread = (q.data ?? []).filter((n) => !n.read_at).length;

  const markRead = useAction((ids: string[] | null) => rpc('mark_notifications_read', { p_ids: ids }), {
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  return (
    <Popover
      trigger={
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications (${unread} unread)`}>
          <Bell className="h-4 w-4" />
          {unread > 0 && <span className="absolute top-1 right-1 rounded-full bg-danger px-1 text-[10px] leading-4 text-white">{unread}</span>}
        </Button>
      }
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-sm font-semibold">Notifications</span>
        {unread > 0 && <Button variant="link" size="inline" className="text-xs" onClick={() => markRead.mutate(null)}>Mark all read</Button>}
      </div>
      <div className="max-h-96 overflow-y-auto">
        {(q.data ?? []).length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">No notifications</p>}
        {(q.data ?? []).map((n) => (
          <PopoverItem
            key={n.id}
            className={cn(!n.read_at && 'bg-primary/5')}
            onSelect={() => {
              if (!n.read_at) markRead.mutate([n.id]);
              if (n.link) navigate(n.link);
            }}
          >
            <p className="text-sm font-medium">{n.title}</p>
            {n.message && <p className="text-xs text-muted">{n.message}</p>}
            <p className="text-[11px] text-muted">{fmtDateTime(n.created_at)}</p>
          </PopoverItem>
        ))}
      </div>
    </Popover>
  );
}
