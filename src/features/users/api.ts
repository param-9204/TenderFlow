import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import type { Profile, Team } from '@/types/core';
import type { OverallStatus } from '@/types/tender';

export const userKeys = {
  allProfiles: ['profiles'] as const,
  teams: ['teams'] as const,
  userAssignments: ['assignments', 'users'] as const,
  tenderPicks: ['tenders', 'picks'] as const,
};

const selectActiveProfiles = (rows: Profile[]) => rows.filter((p) => p.is_active);
const selectAllProfiles = (rows: Profile[]) => rows;

/**
 * Fetches all organization profiles under one shared cache entry and optionally filters active-only client-side.
 * This avoids duplicate network calls when a page uses useProfiles() and a child dialog uses activeOnly.
 */
export function useProfiles(opts: { activeOnly?: boolean; enabled?: boolean } = {}) {
  const select = React.useMemo(
    () => (opts.activeOnly ? selectActiveProfiles : selectAllProfiles),
    [opts.activeOnly],
  );
  return useQuery({
    queryKey: userKeys.allProfiles,
    enabled: opts.enabled ?? true,
    staleTime: 5 * 60_000,
    select,
    queryFn: async () => (await unwrap(supabase.from('profiles').select('*').order('full_name'))) as Profile[],
  });
}

export type TeamWithMembers = Team & { team_members: { user_id: string }[] };

export function useTeams() {
  return useQuery({
    queryKey: userKeys.teams,
    staleTime: 2 * 60_000,
    queryFn: async () => (await unwrap(supabase.from('teams').select('*, team_members(user_id)').order('name'))) as TeamWithMembers[],
  });
}

export interface TenderPick { id: string; internal_number: string; title: string; overall_status: OverallStatus }

/** Open tenders to choose from when granting a member access. */
export function useTenderPicks() {
  return useQuery({
    queryKey: userKeys.tenderPicks,
    staleTime: 2 * 60_000,
    queryFn: async () =>
      (await unwrap(
        supabase.from('tenders').select('id, internal_number, title, overall_status').is('archived_at', null).order('created_at', { ascending: false }).limit(500),
      )) as TenderPick[],
  });
}

/** Direct user-to-tender assignments across all tenders. */
export function useUserAssignments() {
  return useQuery({
    queryKey: userKeys.userAssignments,
    queryFn: async () =>
      (await unwrap(supabase.from('tender_assignments').select('user_id, tender_id').is('removed_at', null).not('user_id', 'is', null))) as {
        user_id: string;
        tender_id: string;
      }[],
  });
}

/**
 * Refresh everything that depends on who can see which tender: the Team pages and every tender's
 * "People with access" list. Call after any change to users, teams or assignments, from either side.
 */
export function useInvalidateAccess() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: userKeys.allProfiles }),
      qc.invalidateQueries({ queryKey: userKeys.teams }),
      qc.invalidateQueries({ queryKey: ['assignments'] }),
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'tender' && q.queryKey[2] === 'assignments' }),
    ]);
}

export function profileName(profiles: Profile[] | undefined, id: string | null | undefined): string {
  if (!id) return 'Unassigned';
  const p = profiles?.find((x) => x.id === id);
  return p ? p.full_name || p.email : 'Unknown user';
}
