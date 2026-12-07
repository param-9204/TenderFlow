import * as React from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { supabase, rpc, unwrap } from '@/lib/supabase';
import { can, type Action, type ModuleKey, type PermissionMap } from '@/lib/permissions';
import type { Organization, Profile } from '@/types/core';
import { Forbidden, LoadingState } from '@/components/common';

interface AuthState {
  session: Session | null;
  loading: boolean;
  profile: Profile | undefined;
  organization: Organization | undefined;
  permissions: PermissionMap | undefined;
  /** Admins manage everything; members only read the tenders they are added to. */
  isAdmin: boolean;
  can: (module: ModuleKey, action?: Action) => boolean;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<Session | null>(null);
  const [loading, setLoading] = React.useState(true);
  const qc = useQueryClient();

  React.useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) qc.clear();
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);

  const userId = session?.user.id;

  const profileQ = useQuery({
    queryKey: ['me', 'profile', userId],
    enabled: !!userId,
    queryFn: () => unwrap(supabase.from('profiles').select('*').eq('id', userId!).single()) as Promise<Profile>,
  });

  const orgQ = useQuery({
    queryKey: ['me', 'org', profileQ.data?.organization_id],
    enabled: !!profileQ.data,
    queryFn: () => unwrap(supabase.from('organizations').select('*').single()) as Promise<Organization>,
  });

  // Fetched on login and refreshed when the window regains focus (at most every 5 minutes).
  // It only hides UI; the database enforces access regardless.
  const permsQ = useQuery({
    queryKey: ['me', 'permissions', userId],
    enabled: !!userId,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
    queryFn: () => rpc<PermissionMap>('get_my_permissions'),
  });

  const value = React.useMemo<AuthState>(
    () => ({
      session,
      loading: loading || (!!userId && (profileQ.isLoading || permsQ.isLoading)),
      profile: profileQ.data,
      organization: orgQ.data,
      permissions: permsQ.data,
      isAdmin: !!profileQ.data?.is_admin && !!profileQ.data?.is_active,
      can: (m, a = 'read') => can(permsQ.data, m, a),
      signOut: async () => {
        await supabase.auth.signOut();
        qc.clear();
      },
    }),
    [session, loading, userId, profileQ.isLoading, profileQ.data, orgQ.data, permsQ.isLoading, permsQ.data, qc],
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
  if (!profile.is_active) return <div className="p-8"><Forbidden message="Your account is deactivated." /></div>;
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
