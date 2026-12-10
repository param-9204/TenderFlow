import * as React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Briefcase, History, KeyRound, LayoutGrid, LogOut, Menu, Settings, Users, X } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { effectiveUserRole, type ModuleKey } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { LoadingState } from '@/components/common';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { GlobalSearch } from '@/features/tenders/GlobalSearch';

const NAV: { to: string; label: string; icon: React.ElementType; module: ModuleKey; action?: 'update' }[] = [
  { to: '/', label: 'Dashboard', icon: LayoutGrid, module: 'dashboard' },
  { to: '/tenders', label: 'Tenders', icon: Briefcase, module: 'tenders' },
  { to: '/users', label: 'Team', icon: Users, module: 'users' },
  { to: '/settings', label: 'Settings', icon: Settings, module: 'settings' },
  { to: '/audit', label: 'Audit log', icon: History, module: 'audit_logs' },
];

function initials(name: string) {
  return name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
}

export function AppLayout() {
  const { can, profile, organization, isAdmin, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const name = profile?.full_name || profile?.email || '';

  return (
    <div className="flex h-full overflow-hidden">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 flex w-60 shrink-0 flex-col bg-ink text-white transition-transform lg:static lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between px-5 pt-5 pb-6">
          <div className="flex items-center gap-2.5">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-accent text-sm font-bold text-ink" aria-hidden>T</span>
            <div className="leading-tight">
              <p className="text-[15px] font-semibold tracking-tight">TenderFlow</p>
              <p className="max-w-36 truncate text-[11px] text-white/55">{organization?.name}</p>
            </div>
          </div>
          <button className="rounded p-1 text-white/70 hover:text-white lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex flex-col gap-0.5 px-3" aria-label="Main">
          {NAV.filter((n) => can(n.module, 'read')).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                  isActive ? 'bg-white/10 font-medium text-white' : 'text-white/65 hover:bg-white/5 hover:text-white',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" aria-hidden />}
                  <n.icon className="h-4 w-4" />
                  {n.label}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto border-t border-white/10 p-3">
          <div className="flex items-center gap-3 rounded-md px-2 py-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold" aria-hidden>{initials(name)}</span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm">{name}</p>
              <p className="text-[11px] text-white/55">
                {isAdmin ? 'Admin' : effectiveUserRole(profile) === 'EDITOR' ? 'Editor · selected bids' : 'Member · view only'}
              </p>
            </div>
          </div>
          <div className="mt-1 flex gap-1">
            <button
              className="flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs text-white/65 hover:bg-white/5 hover:text-white"
              onClick={() => navigate('/change-password')}
            >
              <KeyRound className="h-3.5 w-3.5" /> Password
            </button>
            <button
              className="flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs text-white/65 hover:bg-white/5 hover:text-white"
              onClick={() => signOut().then(() => navigate('/login'))}
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-ink/40 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-4 lg:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          {can('tenders', 'read') && <GlobalSearch />}
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell />
          </div>
        </header>
        {/* relative: contains absolutely positioned children (e.g. Radix's hidden checkbox input) so they can't stretch the window */}
        <main className="relative min-w-0 flex-1 overflow-y-auto px-4 py-6 lg:px-8">
          <div className="mx-auto">
            <React.Suspense fallback={<LoadingState />}>
              <Outlet />
            </React.Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
