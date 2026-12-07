import { handle, json, HttpError, dbError, internalError, safeEqual } from '../_shared/http.ts';
import { adminClient } from '../_shared/supabase.ts';

Deno.serve(
  handle(async (req) => {
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');

    const secret = Deno.env.get('BOOTSTRAP_SECRET') ?? '';
    const provided = req.headers.get('x-bootstrap-secret') ?? '';
    // Hash-then-compare: constant time and length-independent.
    const ok = await safeEqual(secret, provided);
    if (!secret || !provided || !ok) throw new HttpError(401, 'Unauthorized');

    const email = Deno.env.get('SUPER_ADMIN_EMAIL')?.trim().toLowerCase();
    const password = Deno.env.get('SUPER_ADMIN_PASSWORD') ?? '';
    const fullName = Deno.env.get('SUPER_ADMIN_FULL_NAME') ?? 'System Administrator';
    const orgName = Deno.env.get('ORGANIZATION_NAME') ?? 'Organization';
    const timezone = Deno.env.get('ORGANIZATION_TIMEZONE') ?? 'Asia/Kolkata';

    if (!email) throw new HttpError(400, 'SUPER_ADMIN_EMAIL is required');

    const admin = adminClient();

    // One-shot: once the organization the RPC targets (oldest) has an active admin, refuse.
    // Stops this endpoint from re-promoting or reactivating an account later.
    const { data: org, error: orgError } = await admin
      .from('organizations').select('id').order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (orgError) throw dbError('organizations lookup', orgError);
    if (org) {
      const { count, error: adminError } = await admin
        .from('profiles').select('id', { count: 'exact', head: true })
        .eq('organization_id', org.id).eq('is_admin', true).eq('is_active', true);
      if (adminError) throw dbError('admin lookup', adminError);
      if ((count ?? 0) > 0) throw new HttpError(409, 'An active admin already exists; bootstrap is disabled');
    }

    const { data: profile, error: profileError } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (profileError) throw dbError('profile lookup', profileError);
    let userId = profile?.id as string | undefined;
    let isNew = false;

    if (!userId) {
      if (password.length < 8) throw new HttpError(400, 'SUPER_ADMIN_PASSWORD must be at least 8 characters');
      const created = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (created.data.user) {
        userId = created.data.user.id;
        isNew = true;
      } else {
        // Auth user exists without a profile: find it, never reset its password.
        for (let page = 1; !userId && page <= 50; page++) {
          const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
          if (error) throw internalError('listUsers', error);
          userId = data.users.find((u) => u.email?.toLowerCase() === email)?.id;
          if (data.users.length < 200) break;
        }
        if (!userId) throw internalError('createUser', created.error, 'Could not create or find the admin user');
      }
    }

    const { data: result, error } = await admin.rpc('bootstrap_super_admin', {
      p_user_id: userId,
      p_email: email,
      p_full_name: fullName,
      p_org_name: orgName,
      p_timezone: timezone,
      p_is_new_user: isNew,
    });
    if (error) throw dbError('bootstrap_super_admin', error);

    console.log(`bootstrap-super-admin: ${result}`);
    return json(req, { result });
  }),
);
