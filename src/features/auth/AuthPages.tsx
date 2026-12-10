import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { zEmail } from '@/lib/validation';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase, rpc } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Field, Input, PasswordInput } from '@/components/ui/form-controls';
import { Card } from '@/components/ui/layout';
import { DEACTIVATED_ACCOUNT_MESSAGE, useAuth } from '@/app/auth';
import { errorMessage, PASSWORD_MIN_LENGTH } from '@/lib/utils';

function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-full lg:grid-cols-[1fr_1.1fr]">
      <section className="hidden flex-col justify-between bg-ink p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-accent font-bold text-ink" aria-hidden>T</span>
          <span className="text-lg font-semibold">TenderFlow</span>
        </div>
        <div className="max-w-md">
          <p className="text-3xl leading-tight font-semibold">From tender notice to submitted bid, in six clear steps.</p>
          <ol className="mt-8 grid grid-cols-3 gap-x-4 gap-y-3 text-[13px] text-white/70">
            {['Intake', 'Feasibility', 'Estimation', 'Documents', 'Final review', 'Submitted'].map((s, i) => (
              <li key={s} className="border-t border-white/15 pt-2"><span className="block text-[11px] text-accent">0{i + 1}</span>{s}</li>
            ))}
          </ol>
        </div>
        <p className="text-xs text-white/40">Private workspace. Access is by invitation.</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <Card className="w-full max-w-sm border-0 bg-transparent p-0 lg:max-w-sm">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-accent text-sm font-bold text-ink" aria-hidden>T</span>
            <span className="font-semibold">TenderFlow</span>
          </div>
          <h1 className="mb-6 text-2xl font-semibold tracking-tight">{title}</h1>
          {children}
        </Card>
      </section>
    </main>
  );
}

// 72 is the bcrypt input limit used by Supabase Auth.
const passwordRule = z.string().min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`).max(72, 'Up to 72 characters');

const loginSchema = z.object({ email: zEmail(), password: z.string().min(1, 'Required') });

export function LoginPage() {
  const { session, profile, authNotice, clearAuthNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const form = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });

  if (session && profile?.is_active) return <Navigate to={from} replace />;

  const onSubmit = form.handleSubmit(async (v) => {
    clearAuthNotice();
    const { data, error } = await supabase.auth.signInWithPassword(v);
    if (error) {
      form.setError('root', { message: error.message });
      return;
    }
    const { data: prof, error: profErr } = await supabase
      .from('profiles')
      .select('is_active')
      .eq('id', data.user.id)
      .maybeSingle();
    if (profErr || !prof) {
      await supabase.auth.signOut();
      form.setError('root', { message: 'Your account has no active profile. Contact an administrator.' });
      return;
    }
    if (!prof.is_active) {
      await supabase.auth.signOut();
      form.setError('root', { message: DEACTIVATED_ACCOUNT_MESSAGE });
      return;
    }
    navigate(from, { replace: true });
  });

  const alertMessage = form.formState.errors.root?.message ?? authNotice;

  return (
    <AuthShell title="Sign in">
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
        <Field label="Email" htmlFor="email" error={form.formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" {...form.register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={form.formState.errors.password?.message}>
          <PasswordInput id="password" autoComplete="current-password" {...form.register('password')} />
        </Field>
        {alertMessage && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-ink">
            {alertMessage}
          </p>
        )}
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          Sign in
        </Button>
        <Link to="/forgot-password" className="block text-center text-sm text-primary">
          Forgot password?
        </Link>
      </form>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = React.useState(false);
  const form = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: zEmail() })) });
  const onSubmit = form.handleSubmit(async ({ email }) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) form.setError('root', { message: error.message });
    else setSent(true);
  });
  return (
    <AuthShell title="Reset password">
      {sent ? (
        <p className="text-sm">If an account exists for that email, a reset link has been sent.</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3" noValidate>
          <Field label="Email" htmlFor="email" error={form.formState.errors.email?.message}>
            <Input id="email" type="email" {...form.register('email')} />
          </Field>
          {form.formState.errors.root && <p className="text-sm text-danger">{form.formState.errors.root.message}</p>}
          <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
            Send reset link
          </Button>
        </form>
      )}
      <Link to="/login" className="mt-3 block text-center text-sm text-primary">
        Back to sign in
      </Link>
    </AuthShell>
  );
}

const newPasswordSchema = z
  .object({ password: passwordRule, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: 'Passwords do not match', path: ['confirm'] });

function NewPasswordForm({ onDone }: { onDone: () => void }) {
  const form = useForm<z.infer<typeof newPasswordSchema>>({ resolver: zodResolver(newPasswordSchema) });
  const onSubmit = form.handleSubmit(async ({ password }) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      form.setError('root', { message: error.message });
      return;
    }
    try {
      await rpc('complete_password_change');
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    toast.success('Password updated');
    onDone();
  });
  return (
    <form onSubmit={onSubmit} className="space-y-3" noValidate>
      <Field label="New password" htmlFor="password" error={form.formState.errors.password?.message} hint={`At least ${PASSWORD_MIN_LENGTH} characters`}>
        <PasswordInput id="password" autoComplete="new-password" {...form.register('password')} />
      </Field>
      <Field label="Confirm password" htmlFor="confirm" error={form.formState.errors.confirm?.message}>
        <PasswordInput id="confirm" autoComplete="new-password" {...form.register('confirm')} />
      </Field>
      {form.formState.errors.root && <p className="text-sm text-danger">{form.formState.errors.root.message}</p>}
      <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
        Save password
      </Button>
    </form>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) {
    return (
      <AuthShell title="Reset password">
        <p className="text-sm">This reset link is invalid or has expired.</p>
        <Link to="/forgot-password" className="mt-3 block text-sm text-primary">Request a new link</Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password">
      <NewPasswordForm onDone={() => navigate('/', { replace: true })} />
    </AuthShell>
  );
}

export function ChangePasswordPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { profile } = useAuth();
  return (
    <AuthShell title={profile?.must_change_password ? 'Set your password' : 'Change password'}>
      {profile?.must_change_password && (
        <p className="mb-3 text-sm text-muted">You must change your password before continuing.</p>
      )}
      <NewPasswordForm
        onDone={async () => {
          await qc.invalidateQueries({ queryKey: ['me', 'profile'] });
          navigate('/', { replace: true });
        }}
      />
    </AuthShell>
  );
}
