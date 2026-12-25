import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { Button, ErrorState, Input } from '../components/ui/primitives';
import { ApiClientError, authApi } from '../lib/api-client';
import {
  evaluatePasswordStrength,
  loginSchema,
  registerSchema,
  sanitizeRedirectPath,
  type LoginFormValues,
  type RegisterFormValues,
} from '../lib/auth-validation';
import { cn } from '../lib/cn';
import { useAuthStore } from '../stores/auth-store';
import { useUiStore } from '../stores/ui-store';

function PasswordToggleButton({
  visible,
  onToggle,
  label,
}: {
  visible: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={visible ? `Hide ${label}` : `Show ${label}`}
      aria-pressed={visible}
      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-primary"
    >
      {visible ? (
        <EyeOff className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Eye className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((s) => s.setSession);
  const pushToast = useUiStore((s) => s.pushToast);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const redirectTo = sanitizeRedirectPath((location.state as { from?: unknown } | null)?.from);

  const onSubmit = async (values: LoginFormValues) => {
    setFormError(null);
    try {
      const auth = await authApi.login(values);
      setSession(auth, { needsOnboarding: false });
      pushToast({ title: 'Welcome back', variant: 'success' });
      void navigate(redirectTo, { replace: true });
    } catch (error) {
      setFormError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to sign in right now. Please try again.',
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-3xl font-bold tracking-tight text-ink">Sign in</h2>
        <p className="mt-1.5 text-sm text-ink-muted">
          Access your personalized food discovery and AI Genie workspace.
        </p>
      </div>

      {formError ? <ErrorState title="Sign in failed" message={formError} /> : null}

      <form
        noValidate
        onSubmit={(e) => {
          void handleSubmit(onSubmit)(e);
        }}
        className="space-y-4 rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]"
      >
        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register('email')}
        />

        <div className="relative">
          <Input
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Enter your password"
            className="pr-11"
            error={errors.password?.message}
            {...register('password')}
          />
          <div className="absolute top-[2.15rem] right-1.5">
            <PasswordToggleButton
              visible={showPassword}
              onToggle={() => {
                setShowPassword((prev) => !prev);
              }}
              label="password"
            />
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl bg-surface-muted px-3 py-2.5 text-xs text-ink-muted">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <p>
            Your session is kept active automatically using a secure HttpOnly refresh cookie. No
            tokens are stored in browser local storage.
          </p>
        </div>

        <Button
          type="submit"
          size="lg"
          loading={isSubmitting}
          disabled={isSubmitting}
          className="w-full"
        >
          Sign in
        </Button>
      </form>

      <p className="text-center text-sm text-ink-muted">
        New to Twiggy Genie X?{' '}
        <Link to="/register" className="font-semibold text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const pushToast = useUiStore((s) => s.pushToast);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
      termsAccepted: false,
    },
  });

  const watchedPassword = watch('password');
  const strength = evaluatePasswordStrength(watchedPassword);

  const onSubmit = async (values: RegisterFormValues) => {
    setFormError(null);
    try {
      const auth = await authApi.register({
        fullName: values.fullName,
        email: values.email,
        password: values.password,
      });
      setSession(auth, { needsOnboarding: true });
      pushToast({ title: 'Account created', variant: 'success' });
      void navigate('/onboarding', { replace: true });
    } catch (error) {
      setFormError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to create your account right now. Please try again.',
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-3xl font-bold tracking-tight text-ink">Create account</h2>
        <p className="mt-1.5 text-sm text-ink-muted">
          Set up your profile for dietary-safe discovery and smart ordering.
        </p>
      </div>

      {formError ? <ErrorState title="Registration failed" message={formError} /> : null}

      <form
        noValidate
        onSubmit={(e) => {
          void handleSubmit(onSubmit)(e);
        }}
        className="space-y-4 rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]"
      >
        <Input
          label="Full name"
          autoComplete="name"
          placeholder="Aarav Sharma"
          error={errors.fullName?.message}
          {...register('fullName')}
        />

        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register('email')}
        />

        <div className="space-y-2">
          <div className="relative">
            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Create a strong password"
              className="pr-11"
              error={errors.password?.message}
              {...register('password')}
            />
            <div className="absolute top-[2.15rem] right-1.5">
              <PasswordToggleButton
                visible={showPassword}
                onToggle={() => {
                  setShowPassword((prev) => !prev);
                }}
                label="password"
              />
            </div>
          </div>

          <div className="space-y-1.5" aria-live="polite">
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-muted">Password strength</span>
              <span className="font-medium text-ink">{strength.label}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
              {[1, 2, 3, 4].map((segment) => (
                <div
                  key={segment}
                  className={cn(
                    'h-1.5 rounded-full transition-colors',
                    strength.score >= segment ? strength.barClass : 'bg-border',
                  )}
                />
              ))}
            </div>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1 pt-0.5 text-[11px] text-ink-muted">
              <li
                className={cn(
                  'flex items-center gap-1',
                  strength.checks.length ? 'text-success' : '',
                )}
              >
                <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                8+ characters
              </li>
              <li
                className={cn(
                  'flex items-center gap-1',
                  strength.checks.uppercase ? 'text-success' : '',
                )}
              >
                <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                Uppercase letter
              </li>
              <li
                className={cn(
                  'flex items-center gap-1',
                  strength.checks.lowercase ? 'text-success' : '',
                )}
              >
                <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                Lowercase letter
              </li>
              <li
                className={cn(
                  'flex items-center gap-1',
                  strength.checks.numberOrSymbol ? 'text-success' : '',
                )}
              >
                <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                Number or symbol
              </li>
            </ul>
          </div>
        </div>

        <div className="relative">
          <Input
            label="Confirm password"
            type={showConfirmPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            className="pr-11"
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />
          <div className="absolute top-[2.15rem] right-1.5">
            <PasswordToggleButton
              visible={showConfirmPassword}
              onToggle={() => {
                setShowConfirmPassword((prev) => !prev);
              }}
              label="confirm password"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-ink-muted">
            <input
              type="checkbox"
              aria-invalid={Boolean(errors.termsAccepted)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-border-strong accent-primary"
              {...register('termsAccepted')}
            />
            <span>
              I agree to the terms of use and understand that catalog allergen information may be
              incomplete and is not a medical guarantee.
            </span>
          </label>
          {errors.termsAccepted?.message ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {errors.termsAccepted.message}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          size="lg"
          loading={isSubmitting}
          disabled={isSubmitting}
          className="w-full"
        >
          Create account
        </Button>
      </form>

      <p className="text-center text-sm text-ink-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
