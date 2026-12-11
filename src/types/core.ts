
export interface Organization {
  id: string;
  name: string;
  timezone: string;
  default_currency: string;
  tender_number_prefix: string;
  /** Standard hourly rate per estimate role, as decimal strings in default_currency, e.g. { BACKEND: '1500.00' }. */
}

export type UserRole = 'ADMIN' | 'EDITOR' | 'MEMBER';

export interface Profile {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  phone: string | null;
  is_active: boolean;
  /** Role determines access: ADMIN (all bids), EDITOR (everything on selected bids except deleting the tender), MEMBER (read-only on selected bids). */
  role: UserRole;
  /** Admins do everything. Kept in sync with role === 'ADMIN'. */
  is_admin: boolean;
  must_change_password: boolean;
  created_at: string;
}

export interface Team {
  id: string;
  name: string;
  description: string;
  is_active: boolean;
}

export interface AuditLog {
  id: number;
  tender_id: string | null;
  entity_type: string;
  entity_id: string | null;
  action: string;
  old_data: unknown;
  new_data: unknown;
  actor_id: string | null;
  actor_label: string | null;
  reason: string | null;
  related_version: string | null;
  created_at: string;
}

export interface Notification {
  id: string;
  tender_id: string | null;
  event_type: string;
  title: string;
  message: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
}
