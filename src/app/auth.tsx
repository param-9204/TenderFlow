import * as React from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase, rpc, unwrap } from '@/lib/supabase';
import { can, type Action, type ModuleKey, type PermissionMap } from '@/lib/permissions';
import type { Organization, Profile } from '@/types/core';
import { Forbidden, LoadingState } from '@/components/common';

export const DEACTIVATED_ACCOUNT_MESSAGE = 'Your account has been deactivated by admin.';

interface AuthState {
  session: Session | null;
  loading: boolean;
  profile: Profile | undefined;
  organization: Organization | undefined;
  permissions: PermissionMap | undefined;
  /** Admins manage everything; editors edit selected bids without removing; members read selected bids. */
  isAdmin: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
  can: (module: ModuleKey, action?: Action) => boolean;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<Session | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);
  const [realtimeUserId, setRealtimeUserId] = React.useState<string | null>(null);
  const signingOutRef = React.useRef(false);
  const qc = useQueryClient();

  React.useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) {
        setRealtimeUserId(null);
        qc.clear();
      }
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);

  const userId = session?.user.id;
  const realtimeConnected = !!userId && realtimeUserId === userId;

  const profileQ = useQuery({
    queryKey: ['me', 'profile', userId],
    enabled: !!userId,
    staleTime: 5 * 60_000,
    // Rely on Supabase Realtime push when connected; fall back to light polling if Realtime drops.
    refetchInterval: realtimeConnected ? false : 30_000,
    refetchOnWindowFocus: !realtimeConnected,
    queryFn: () => unwrap(supabase.from('profiles').select('*').eq('id', userId!).single()) as Promise<Profile>,
  });

  // Listen for real-time profile updates (e.g. admin deactivating or changing role) so active sessions react immediately.
  React.useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`profile-status:${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        (payload) => {
          const next = payload.new as Partial<Profile> | undefined;
          if (next && next.is_active === false) {
            qc.setQueryData<Profile | undefined>(['me', 'profile', userId], (old) =>
              old ? { ...old, ...next, is_active: false } : (next as Profile),
            );
          } else {
            qc.invalidateQueries({ queryKey: ['me', 'profile', userId] });
            qc.invalidateQueries({ queryKey: ['me', 'permissions', userId] });
          }
        },
      )
      .subscribe((status) => {
        setRealtimeUserId(status === 'SUBSCRIBED' ? userId : null);
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, qc]);

  // Automatically log out any ongoing session whose profile was deactivated by an admin.
  React.useEffect(() => {
    if (!session || !profileQ.data || profileQ.data.is_active || signingOutRef.current) return;
    signingOutRef.current = true;
    setAuthNotice(DEACTIVATED_ACCOUNT_MESSAGE);
    if (window.location.pathname !== '/login') {
      toast.error(DEACTIVATED_ACCOUNT_MESSAGE);
    }
    supabase.auth.signOut().finally(() => {
      setSession(null);
      qc.clear();
      signingOutRef.current = false;
    });
  }, [session, profileQ.data, qc]);

  const orgQ = useQuery({
    queryKey: ['me', 'org', profileQ.data?.organization_id],
    enabled: !!profileQ.data?.is_active,
    staleTime: 10 * 60_000,
    queryFn: () => unwrap(supabase.from('organizations').select('*').single()) as Promise<Organization>,
  });

  // Fetched on login and refreshed when Realtime signals a profile change (or after 5 minutes).
  // It only hides UI; the database enforces access regardless.
  const permsQ = useQuery({
    queryKey: ['me', 'permissions', userId],
    enabled: !!userId && !!profileQ.data?.is_active,
    staleTime: 5 * 60_000,
    queryFn: () => rpc<PermissionMap>('get_my_permissions'),
  });

  const clearAuthNotice = React.useCallback(() => setAuthNotice(null), []);

  const value = React.useMemo<AuthState>(
    () => ({
      session,
      loading: loading || (!!userId && (profileQ.isLoading || (!!profileQ.data?.is_active && permsQ.isLoading))),
      profile: profileQ.data,
      organization: orgQ.data,
      permissions: permsQ.data,
      isAdmin: !!profileQ.data?.is_admin && !!profileQ.data?.is_active,
      authNotice,
      clearAuthNotice,
      can: (m, a = 'read') => can(permsQ.data, m, a),
      signOut: async () => {
        setAuthNotice(null);
        await supabase.auth.signOut();
        setSession(null);
        qc.clear();
      },
    }),
    [session, loading, userId, profileQ.isLoading, profileQ.data, orgQ.data, permsQ.isLoading, permsQ.data, authNotice, clearAuthNotice, qc],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

export function RequireAuth() {
  const { session, loading, profile } = useAuth();
  const location = useLocation();
  if (loading) return <div className="p-8"><LoadingState /></div>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile) return <div className="p-8"><Forbidden message="Your account has no active profile. Contact an administrator." /></div>;
  if (!profile.is_active) return <div className="p-8"><LoadingState /></div>;
  if (profile.must_change_password && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <Outlet />;
}

export function RequirePermission({ module, action = 'read', children }: { module: ModuleKey; action?: Action; children: React.ReactNode }) {
  const auth = useAuth();
  if (!auth.can(module, action)) return <Forbidden />;
  return <>{children}</>;
}
