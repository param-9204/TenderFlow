import { handle, json, HttpError, dbError, internalError, readJson, appOrigins, UUID_RE } from '../_shared/http.ts';
import { adminClient, requireUser } from '../_shared/supabase.ts';

type InviteRole = 'ADMIN' | 'EDITOR' | 'MEMBER';

interface Invite {
  email: string;
  full_name: string;
  /** Admins do everything. Editors write on tender_ids (no remove). Members read tender_ids. */
  role: InviteRole;
  is_admin: boolean;
  tender_ids: string[];
  redirect_to: string;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_TENDERS = 200;
const INVITE_ROLES = new Set<InviteRole>(['ADMIN', 'EDITOR', 'MEMBER']);

/** Only an origin listed in APP_ORIGINS is honoured; the path is always /change-password. */
function redirectTo(requested: unknown): string {
  let origin = appOrigins[0];
  if (typeof requested === 'string') {
    try {
      const o = new URL(requested).origin;
      if (appOrigins.includes(o)) origin = o;
    } catch {
      // Not a URL: fall back to the first configured origin.
    }
  }
  return `${origin}/change-password`;
}

function parse(raw: unknown): Invite {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'Invalid request body');
  const b = raw as Record<string, unknown>;

  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !EMAIL.test(email)) throw new HttpError(400, 'Valid email required');

  const fullName = typeof b.full_name === 'string' ? b.full_name.trim() : '';
  if (fullName.length < 1 || fullName.length > 120) throw new HttpError(400, 'Full name must be 1–120 characters');

  if (b.is_admin !== undefined && typeof b.is_admin !== 'boolean') throw new HttpError(400, 'is_admin must be a boolean');
  if (b.role !== undefined && (typeof b.role !== 'string' || !INVITE_ROLES.has(b.role as InviteRole))) {
    throw new HttpError(400, 'role must be ADMIN, EDITOR, or MEMBER');
  }
  const role: InviteRole = b.role ? (b.role as InviteRole) : (b.is_admin === true ? 'ADMIN' : 'MEMBER');
  const isAdmin = role === 'ADMIN';

  if (b.tender_ids !== undefined && !Array.isArray(b.tender_ids)) throw new HttpError(400, 'tender_ids must be an array');
  const tenderIds = (b.tender_ids ?? []) as unknown[];
  if (tenderIds.length > MAX_TENDERS) throw new HttpError(400, `At most ${MAX_TENDERS} tenders per invite`);
  if (!tenderIds.every((id): id is string => typeof id === 'string' && UUID_RE.test(id))) throw new HttpError(400, 'Invalid tender id');
  if (!isAdmin && tenderIds.length === 0) throw new HttpError(400, 'Choose at least one tender, or invite as admin');

  return { email, full_name: fullName, role, is_admin: isAdmin, tender_ids: [...new Set(tenderIds)], redirect_to: redirectTo(b.redirect_to) };
}

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    const { userId } = await requireUser(req);
    const body = parse(await readJson<unknown>(req));

    const admin = adminClient();

    // Check before sending the email, so a refused invite never reaches the inbox.
    const { data: inviterIsAdmin, error: checkError } = await admin.rpc('is_admin', { p_user: userId });
    if (checkError) throw dbError('is_admin', checkError);
    if (!inviterIsAdmin) throw new HttpError(403, 'Only an admin can invite users');

    const { data: existing, error: existingError } = await admin.from('profiles').select('id').eq('email', body.email).maybeSingle();
    if (existingError) throw dbError('profiles lookup', existingError);
    if (existing) throw new HttpError(409, 'A user with this email already exists');

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(body.email, {
      data: { full_name: body.full_name },
      redirectTo: body.redirect_to,
    });
    if (inviteError || !invited.user) throw internalError('inviteUserByEmail', inviteError, 'Could not send the invite', 400);

    const { error } = await admin.rpc('create_invited_profile', {
      p_inviter: userId,
      p_user_id: invited.user.id,
      p_email: body.email,
      p_full_name: body.full_name,
      p_is_admin: body.is_admin,
      p_tender_ids: body.tender_ids,
      p_role: body.role,
    });
    if (error) throw dbError('create_invited_profile', error);

    return json(req, { user_id: invited.user.id });
  }),
);
