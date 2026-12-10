import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Profile } from '@/types/core';

const mocks = vi.hoisted(() => {
  let profileRow: Profile | null = null;
  let authListener: ((event: string, session: unknown) => void) | null = null;
  let realtimeHandler: ((payload: { new: Partial<Profile> }) => void) | null = null;
  let currentSession: { user: { id: string } } | null = null;

  const signInWithPassword = vi.fn(async () => {
    currentSession = { user: { id: profileRow?.id ?? 'user-1' } };
    authListener?.('SIGNED_IN', currentSession);
    return { data: { user: currentSession.user, session: currentSession }, error: null };
  });

  const signOut = vi.fn(async () => {
    currentSession = null;
    authListener?.('SIGNED_OUT', null);
    return { error: null };
  });

  const getSession = vi.fn(async () => ({ data: { session: currentSession } }));

  const channelObj = {
    on: vi.fn((_type: string, _filter: unknown, cb: (payload: { new: Partial<Profile> }) => void) => {
      realtimeHandler = cb;
      return channelObj;
    }),
    subscribe: vi.fn((cb?: (status: string) => void) => {
      cb?.('SUBSCRIBED');
      return channelObj;
    }),
  };

  const from = vi.fn((table: string) => {
    if (table === 'profiles') {
      return {
        select: () => ({
          eq: () => ({
            single: async () => ({ data: profileRow, error: profileRow ? null : new Error('missing') }),
            maybeSingle: async () => ({ data: profileRow, error: null }),
          }),
        }),
      };
    }
    return {
      select: () => ({
        single: async () => ({ data: { id: 'org-1', name: 'Org', timezone: 'UTC', default_currency: 'INR', tender_number_prefix: 'TF' }, error: null }),
      }),
    };
  });

  const rpc = vi.fn(async (_fn: string) => ({ data: { tenders: ['read'] }, error: null }));

  return {
    setProfile: (p: Profile | null) => { profileRow = p; },
    setSession: (s: { user: { id: string } } | null) => { currentSession = s; },
    triggerRealtimeDeactivate: () => {
      if (profileRow) profileRow = { ...profileRow, is_active: false };
      realtimeHandler?.({ new: { is_active: false } });
    },
    reset: () => {
      profileRow = null;
      currentSession = null;
      authListener = null;
      realtimeHandler = null;
      vi.clearAllMocks();
    },
    supabase: {
      auth: {
        getSession,
        onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
          authListener = cb;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        },
        signInWithPassword,
        signOut,
      },
      from,
      rpc,
      channel: vi.fn(() => channelObj),
      removeChannel: vi.fn(async () => 'ok'),
    },
  };
});

vi.mock('@/lib/supabase', () => ({
  supabase: mocks.supabase,
  unwrap: async <T,>(p: PromiseLike<{ data: T; error: unknown }>) => {
    const { data, error } = await p;
    if (error) throw error;
    return data;
  },
  rpc: async (fn: string) => {
    const { data, error } = await mocks.supabase.rpc(fn);
    if (error) throw error;
    return data;
  },
}));

import { AuthProvider, DEACTIVATED_ACCOUNT_MESSAGE, RequireAuth } from './auth';
import { LoginPage } from '@/features/auth/AuthPages';

function renderApp(initialPath = '/login') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/" element={<div>Dashboard Home</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const baseProfile: Profile = {
  id: 'user-1',
  organization_id: 'org-1',
  email: 'user@example.com',
  full_name: 'Test User',
  phone: null,
  is_active: true,
  role: 'EDITOR',
  is_admin: false,
  must_change_password: false,
  created_at: '2026-12-10T00:00:00Z',
};

describe('Active / deactivated account handling', () => {
  beforeEach(() => {
    mocks.reset();
  });

  it('blocks login with a clear message when account is deactivated', async () => {
    mocks.setProfile({ ...baseProfile, is_active: false });
    renderApp('/login');

    fireEvent.input(await screen.findByLabelText('Email'), { target: { value: 'user@example.com' } });
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(DEACTIVATED_ACCOUNT_MESSAGE);
    expect(mocks.supabase.auth.signOut).toHaveBeenCalled();
    expect(screen.queryByText('Dashboard Home')).not.toBeInTheDocument();
  });

  it('automatically logs out an ongoing user when deactivated by admin', async () => {
    mocks.setProfile({ ...baseProfile, is_active: true });
    mocks.setSession({ user: { id: 'user-1' } });
    renderApp('/');

    expect(await screen.findByText('Dashboard Home')).toBeInTheDocument();

    mocks.triggerRealtimeDeactivate();

    await waitFor(() => {
      expect(mocks.supabase.auth.signOut).toHaveBeenCalled();
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(DEACTIVATED_ACCOUNT_MESSAGE);
    expect(screen.queryByText('Dashboard Home')).not.toBeInTheDocument();
  });
});
