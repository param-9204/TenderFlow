export type Action = 'read' | 'create' | 'update' | 'delete';

/**
 * Modules the database checks. There are no roles: admins hold every action,
 * members hold read on tenders, checklist, documents and dashboard for the tenders they are added to.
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
