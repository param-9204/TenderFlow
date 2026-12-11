import { describe, expect, it } from 'vitest';
import { can, effectiveUserRole, type PermissionMap } from './permissions';

describe('effectiveUserRole', () => {
  it('resolves ADMIN when role is ADMIN or is_admin is true', () => {
    expect(effectiveUserRole({ role: 'ADMIN', is_admin: true })).toBe('ADMIN');
    expect(effectiveUserRole({ role: 'MEMBER', is_admin: true })).toBe('ADMIN');
  });

  it('resolves EDITOR when role is EDITOR and is_admin is false', () => {
    expect(effectiveUserRole({ role: 'EDITOR', is_admin: false })).toBe('EDITOR');
  });

  it('defaults to MEMBER for MEMBER or missing profile', () => {
    expect(effectiveUserRole({ role: 'MEMBER', is_admin: false })).toBe('MEMBER');
    expect(effectiveUserRole(null)).toBe('MEMBER');
    expect(effectiveUserRole(undefined)).toBe('MEMBER');
  });
});

describe('can', () => {
  const editorPerms: PermissionMap = {
    dashboard: ['read'],
    tenders: ['read', 'update'],
    feasibility: ['read', 'create', 'update', 'delete'],
    estimation: ['read', 'create', 'update', 'delete'],
    checklist: ['read', 'create', 'update', 'delete'],
    documents: ['read', 'create', 'update', 'delete'],
    document_reviews: ['read', 'update'],
  };

  it('allows every tender action for editor except deleting the tender or admin modules', () => {
    expect(can(editorPerms, 'tenders', 'read')).toBe(true);
    expect(can(editorPerms, 'tenders', 'update')).toBe(true);
    expect(can(editorPerms, 'tenders', 'create')).toBe(false);
    expect(can(editorPerms, 'tenders', 'delete')).toBe(false);

    expect(can(editorPerms, 'feasibility', 'create')).toBe(true);
    expect(can(editorPerms, 'feasibility', 'delete')).toBe(true);

    expect(can(editorPerms, 'estimation', 'update')).toBe(true);
    expect(can(editorPerms, 'estimation', 'delete')).toBe(true);

    expect(can(editorPerms, 'checklist', 'create')).toBe(true);
    expect(can(editorPerms, 'checklist', 'delete')).toBe(true);

    expect(can(editorPerms, 'documents', 'create')).toBe(true);
    expect(can(editorPerms, 'documents', 'delete')).toBe(true);

    expect(can(editorPerms, 'users', 'read')).toBe(false);
    expect(can(editorPerms, 'settings', 'read')).toBe(false);
    expect(can(editorPerms, 'audit_logs', 'read')).toBe(false);
  });
});
