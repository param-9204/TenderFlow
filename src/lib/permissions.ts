import type { Profile, UserRole } from '@/types/core';

export type Action = 'read' | 'create' | 'update' | 'delete';

/**
 * Modules the database checks:
 * - Admins hold every action across all tenders.
 * - Editors hold every tender-level action on tenders they are added to, except deleting/archiving the tender
 *   (tenders:delete) and creating tenders. No users, settings or org-wide audit log.
 * - Members hold read on tenders, checklist, documents and dashboard for the tenders they are added to.
 */
export type ModuleKey =
  | 'dashboard'
  | 'tenders'
  | 'feasibility'
  | 'estimation'
  | 'checklist'
  | 'documents'
  | 'document_reviews'
  | 'users'
  | 'settings'
  | 'audit_logs';

/** { module: [actions] }, same shape as get_my_permissions(). */
export type PermissionMap = Partial<Record<string, Action[]>>;

export function can(perms: PermissionMap | undefined, module: ModuleKey, action: Action = 'read'): boolean {
  return !!perms?.[module]?.includes(action);
}

export function effectiveUserRole(p: Pick<Profile, 'role' | 'is_admin'> | null | undefined): UserRole {
  if (!p) return 'MEMBER';
  if (p.role === 'ADMIN' || p.is_admin) return 'ADMIN';
  if (p.role === 'EDITOR') return 'EDITOR';
  return 'MEMBER';
}

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Admin',
  EDITOR: 'Editor',
  MEMBER: 'Member',
};
