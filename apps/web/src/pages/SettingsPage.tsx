import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Flame,
  Leaf,
  Lock,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  Shield,
  ShieldAlert,
  Star,
  Trash2,
  User,
} from 'lucide-react';
import type { AddressDto, AllergySeverity } from '@twiggy/shared';
import { AddressForm } from '../components/domain/AddressForm';
import { Modal } from '../components/ui/overlays';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSpinner,
} from '../components/ui/primitives';
import {
  ApiClientError,
  authApi,
  commerceApi,
  usersApi,
  type CreateAddressPayload,
} from '../lib/api-client';
import {
  changePasswordSchema,
  deleteAccountSchema,
  evaluatePasswordStrength,
  profileDetailsSchema,
  type ChangePasswordFormValues,
  type DeleteAccountFormValues,
  type ProfileDetailsFormValues,
} from '../lib/auth-validation';
import { cn } from '../lib/cn';
import { useAuthStore } from '../stores/auth-store';
import { useProfileStore } from '../stores/profile-store';
import { useUiStore } from '../stores/ui-store';

type SettingsSection = 'personal' | 'dietary' | 'addresses' | 'security' | 'privacy';

const NAV_SECTIONS: { id: SettingsSection; label: string; icon: typeof User }[] = [
  { id: 'personal', label: 'Personal info', icon: User },
  { id: 'dietary', label: 'Dietary & taste', icon: Leaf },
  { id: 'addresses', label: 'Addresses', icon: MapPin },
  { id: 'security', label: 'Security', icon: Lock },
  { id: 'privacy', label: 'Privacy & data', icon: Shield },
];

const SPICE_LABELS = ['No spice', 'Mild', 'Gentle', 'Medium', 'Hot', 'Fiery'] as const;
const SEVERITY_OPTIONS: AllergySeverity[] = ['MILD', 'MODERATE', 'SEVERE'];

export function SettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);
  const logout = useAuthStore((s) => s.logout);
  const syncProfileSummary = useProfileStore((s) => s.syncProfileSummary);
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeSection, setActiveSection] = useState<SettingsSection>('personal');
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [pendingSection, setPendingSection] = useState<SettingsSection | null>(null);

  // Dietary & taste state
  const [selectedDiets, setSelectedDiets] = useState<string[]>([]);
  const [selectedAllergies, setSelectedAllergies] = useState<Map<string, AllergySeverity>>(
    () => new Map(),
  );
  const [selectedCuisines, setSelectedCuisines] = useState<string[]>([]);
  const [spicePreference, setSpicePreference] = useState<number>(2);
  const [dietaryDirty, setDietaryDirty] = useState(false);
  const [savingDiets, setSavingDiets] = useState(false);
  const [savingAllergies, setSavingAllergies] = useState(false);
  const [savingTaste, setSavingTaste] = useState(false);

  // Address modals
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<AddressDto | null>(null);
  const [confirmDeleteAddress, setConfirmDeleteAddress] = useState<AddressDto | null>(null);
  const [busyAddressId, setBusyAddressId] = useState<string | null>(null);

  // Security / Privacy modals
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  const profileQuery = useQuery({
    queryKey: ['profile'],
    queryFn: ({ signal }) => usersApi.getProfile(signal),
  });

  const optionsQuery = useQuery({
    queryKey: ['preferences-options'],
    queryFn: ({ signal }) => usersApi.getPreferenceOptions(signal),
    staleTime: 10 * 60_000,
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: ({ signal }) => commerceApi.listCategories(signal),
    staleTime: 10 * 60_000,
  });

  const profileForm = useForm<ProfileDetailsFormValues>({
    resolver: zodResolver(profileDetailsSchema),
    defaultValues: {
      fullName: '',
      phone: '',
      preferredCity: '',
      budgetMin: '',
      budgetMax: '',
    },
  });

  const passwordForm = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  const deleteForm = useForm<DeleteAccountFormValues>({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: {
      currentPassword: '',
      confirmation: '',
    },
  });

  const newPasswordValue = passwordForm.watch('newPassword');
  const strength = evaluatePasswordStrength(newPasswordValue);

  useEffect(() => {
    const profile = profileQuery.data;
    if (!profile) return;
    profileForm.reset({
      fullName: profile.fullName,
      phone: profile.phone ?? '',
      preferredCity: profile.preferredCity ?? '',
      budgetMin: profile.budgetMin !== null ? String(profile.budgetMin) : '',
      budgetMax: profile.budgetMax !== null ? String(profile.budgetMax) : '',
    });
    setSelectedDiets(profile.dietaryPreferences.map((d) => d.code));
    setSelectedAllergies(new Map(profile.allergies.map((a) => [a.code, a.severity])));
    setSelectedCuisines(profile.cuisinePreferences);
    setSpicePreference(profile.spicePreference ?? 2);
    setDietaryDirty(false);
    syncProfileSummary(profile);
  }, [profileQuery.data, profileForm, syncProfileSummary]);

  const hasUnsavedChanges =
    profileForm.formState.isDirty || dietaryDirty || passwordForm.formState.isDirty;

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [hasUnsavedChanges]);

  const requestSectionChange = (next: SettingsSection) => {
    if (next === activeSection) return;
    if (
      (activeSection === 'personal' && profileForm.formState.isDirty) ||
      (activeSection === 'dietary' && dietaryDirty)
    ) {
      setPendingSection(next);
      return;
    }
    setSectionError(null);
    setActiveSection(next);
  };

  const discardAndSwitch = () => {
    const profile = profileQuery.data;
    if (profile) {
      profileForm.reset({
        fullName: profile.fullName,
        phone: profile.phone ?? '',
        preferredCity: profile.preferredCity ?? '',
        budgetMin: profile.budgetMin !== null ? String(profile.budgetMin) : '',
        budgetMax: profile.budgetMax !== null ? String(profile.budgetMax) : '',
      });
      setSelectedDiets(profile.dietaryPreferences.map((d) => d.code));
      setSelectedAllergies(new Map(profile.allergies.map((a) => [a.code, a.severity])));
      setSelectedCuisines(profile.cuisinePreferences);
      setSpicePreference(profile.spicePreference ?? 2);
      setDietaryDirty(false);
    }
    if (pendingSection) {
      setActiveSection(pendingSection);
      setPendingSection(null);
    }
    setSectionError(null);
  };

  const onSavePersonal = async (values: ProfileDetailsFormValues) => {
    setSectionError(null);
    const toNullable = (val: string | undefined): string | null =>
      val && val.length > 0 ? val : null;
    try {
      const updated = await usersApi.updateProfile({
        fullName: values.fullName,
        phone: toNullable(values.phone),
        preferredCity: toNullable(values.preferredCity),
        budgetMin: values.budgetMin ? Number(values.budgetMin) : null,
        budgetMax: values.budgetMax ? Number(values.budgetMax) : null,
      });
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      profileForm.reset(values);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      pushToast({ title: 'Personal information updated', variant: 'success' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to save personal details.',
      );
    }
  };

  const handleSaveDiets = async () => {
    setSectionError(null);
    setSavingDiets(true);
    try {
      const updated = await usersApi.replaceDietaryPreferences(selectedDiets);
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      setDietaryDirty(false);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      pushToast({ title: 'Dietary preferences saved', variant: 'success' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to update dietary preferences.',
      );
    } finally {
      setSavingDiets(false);
    }
  };

  const handleSaveAllergies = async () => {
    setSectionError(null);
    setSavingAllergies(true);
    try {
      const items = Array.from(selectedAllergies.entries()).map(([code, severity]) => ({
        code,
        severity,
      }));
      const updated = await usersApi.replaceAllergies(items);
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      setDietaryDirty(false);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      pushToast({ title: 'Allergies saved', variant: 'success' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to update allergies.',
      );
    } finally {
      setSavingAllergies(false);
    }
  };

  const handleSaveTaste = async () => {
    setSectionError(null);
    setSavingTaste(true);
    try {
      const updated = await usersApi.updateProfile({
        cuisinePreferences: selectedCuisines,
        spicePreference,
      });
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      setDietaryDirty(false);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      pushToast({ title: 'Taste preferences saved', variant: 'success' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to update taste preferences.',
      );
    } finally {
      setSavingTaste(false);
    }
  };

  const handleAddAddress = async (payload: CreateAddressPayload) => {
    setSectionError(null);
    try {
      await usersApi.createAddress(payload);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      setAddressModalOpen(false);
      pushToast({ title: 'Address added', variant: 'success' });
    } catch (error) {
      setSectionError(error instanceof ApiClientError ? error.message : 'Unable to save address.');
    }
  };

  const handleUpdateAddress = async (payload: CreateAddressPayload) => {
    if (!editingAddress) return;
    setSectionError(null);
    try {
      await usersApi.updateAddress(editingAddress.id, payload);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      setEditingAddress(null);
      pushToast({ title: 'Address updated', variant: 'success' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to update address.',
      );
    }
  };

  const handleSetDefaultAddress = async (addressId: string) => {
    setSectionError(null);
    setBusyAddressId(addressId);
    try {
      await usersApi.updateAddress(addressId, { isDefault: true });
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      pushToast({ title: 'Default address updated', variant: 'success' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to set default address.',
      );
    } finally {
      setBusyAddressId(null);
    }
  };

  const handleConfirmDeleteAddress = async () => {
    if (!confirmDeleteAddress) return;
    setSectionError(null);
    setBusyAddressId(confirmDeleteAddress.id);
    try {
      await usersApi.deleteAddress(confirmDeleteAddress.id);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      setConfirmDeleteAddress(null);
      pushToast({ title: 'Address deleted', variant: 'info' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to delete address.',
      );
    } finally {
      setBusyAddressId(null);
    }
  };

  const onChangePassword = async (values: ChangePasswordFormValues) => {
    setSectionError(null);
    try {
      await authApi.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      passwordForm.reset();
      pushToast({
        title: 'Password changed',
        description: 'All active sessions were revoked. Please sign in again.',
        variant: 'success',
      });
      clearSession();
      void navigate('/login', { replace: true });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to change password.',
      );
    }
  };

  const handleLogoutAll = async () => {
    setSectionError(null);
    setLoggingOutAll(true);
    try {
      await authApi.logoutAll();
      pushToast({
        title: 'Signed out of all devices',
        variant: 'info',
      });
      clearSession();
      void navigate('/login', { replace: true });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to sign out all devices.',
      );
    } finally {
      setLoggingOutAll(false);
    }
  };

  const onDeleteAccount = async (values: DeleteAccountFormValues) => {
    setSectionError(null);
    try {
      await authApi.deleteAccount({
        currentPassword: values.currentPassword,
        confirmation: 'DELETE',
      });
      deleteForm.reset();
      setDeleteModalOpen(false);
      pushToast({
        title: 'Account deleted',
        description: 'Your personal profile has been anonymized and all sessions were revoked.',
        variant: 'info',
      });
      clearSession();
      void navigate('/login', { replace: true });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to delete account.',
      );
    }
  };

  if (profileQuery.isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <LoadingSpinner label="Loading settings…" />
      </div>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <ErrorState
        title="Unable to load settings"
        message={
          profileQuery.error instanceof Error
            ? profileQuery.error.message
            : 'Please try again shortly.'
        }
        onRetry={() => {
          void profileQuery.refetch();
        }}
      />
    );
  }

  const profile = profileQuery.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Manage your account details, dietary safety profile, delivery addresses, security, and
          privacy controls.
        </p>
      </div>

      {sectionError ? <ErrorState title="Action failed" message={sectionError} /> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        {/* Section navigation */}
        <nav
          aria-label="Settings sections"
          className="flex gap-1.5 overflow-x-auto rounded-2xl border border-border bg-surface p-2 shadow-[var(--shadow-card)] lg:flex-col lg:self-start"
        >
          {NAV_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  requestSectionChange(sec.id);
                }}
                className={cn(
                  'inline-flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors',
                  active
                    ? 'bg-primary text-white'
                    : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {sec.label}
              </button>
            );
          })}
        </nav>

        {/* Active section content */}
        <div className="space-y-6 lg:col-span-3">
          {activeSection === 'personal' ? (
            <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
              <h2 className="font-display text-xl font-bold text-ink">Personal information</h2>
              <p className="mt-1 text-xs text-ink-muted">
                Keep your contact and budget details up to date for discovery and checkout.
              </p>

              <form
                noValidate
                onSubmit={(e) => {
                  void profileForm.handleSubmit(onSavePersonal)(e);
                }}
                className="mt-5 space-y-4"
              >
                <div className="rounded-2xl border border-border bg-bg px-4 py-3">
                  <p className="text-xs font-medium text-ink-subtle">Account email</p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{user?.email ?? '—'}</span>
                    <Badge variant="neutral">Read-only</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-subtle">
                    Email changes require email verification, which is not yet supported by the
                    backend.
                  </p>
                </div>

                <Input
                  label="Full name"
                  error={profileForm.formState.errors.fullName?.message}
                  {...profileForm.register('fullName')}
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Phone number (optional)"
                    placeholder="+91 9876543210"
                    error={profileForm.formState.errors.phone?.message}
                    {...profileForm.register('phone')}
                  />
                  <Input
                    label="Preferred city (optional)"
                    placeholder="Bengaluru"
                    error={profileForm.formState.errors.preferredCity?.message}
                    {...profileForm.register('preferredCity')}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Min budget ₹ (optional)"
                    inputMode="numeric"
                    error={profileForm.formState.errors.budgetMin?.message}
                    {...profileForm.register('budgetMin')}
                  />
                  <Input
                    label="Max budget ₹ (optional)"
                    inputMode="numeric"
                    error={profileForm.formState.errors.budgetMax?.message}
                    {...profileForm.register('budgetMax')}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button
                    type="submit"
                    loading={profileForm.formState.isSubmitting}
                    disabled={profileForm.formState.isSubmitting || !profileForm.formState.isDirty}
                  >
                    Save changes
                  </Button>
                  {profileForm.formState.isDirty ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        profileForm.reset({
                          fullName: profile.fullName,
                          phone: profile.phone ?? '',
                          preferredCity: profile.preferredCity ?? '',
                          budgetMin: profile.budgetMin !== null ? String(profile.budgetMin) : '',
                          budgetMax: profile.budgetMax !== null ? String(profile.budgetMax) : '',
                        });
                      }}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </div>
              </form>
            </section>
          ) : null}

          {activeSection === 'dietary' ? (
            <div className="space-y-6">
              <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
                <div className="flex items-center gap-2">
                  <Leaf className="h-5 w-5 text-primary" aria-hidden="true" />
                  <h2 className="font-display text-xl font-bold text-ink">Dietary preferences</h2>
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Enforced by recommendation and discovery filters across the platform.
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  {(optionsQuery.data?.dietaryPreferences ?? []).map((opt) => {
                    const active = selectedDiets.includes(opt.code);
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setDietaryDirty(true);
                          setSelectedDiets((prev) =>
                            prev.includes(opt.code)
                              ? prev.filter((item) => item !== opt.code)
                              : [...prev, opt.code],
                          );
                        }}
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary-light text-primary'
                            : 'border-border-strong bg-surface text-ink-muted hover:bg-surface-muted',
                        )}
                      >
                        {active ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4">
                  <Button
                    size="sm"
                    loading={savingDiets}
                    onClick={() => {
                      void handleSaveDiets();
                    }}
                  >
                    Save dietary preferences
                  </Button>
                </div>
              </section>

              <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-warning" aria-hidden="true" />
                  <h2 className="font-display text-xl font-bold text-ink">Allergies</h2>
                </div>
                <div className="mt-3 flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Saved allergies are enforced by catalog search and recommendation exclusions.
                    Catalog records may be incomplete and are not a medical guarantee.
                  </span>
                </div>

                <div className="mt-4 space-y-2.5">
                  {(optionsQuery.data?.allergies ?? []).map((opt) => {
                    const severity = selectedAllergies.get(opt.code);
                    const active = severity !== undefined;
                    return (
                      <div
                        key={opt.code}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2.5"
                      >
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setDietaryDirty(true);
                            setSelectedAllergies((prev) => {
                              const next = new Map(prev);
                              if (next.has(opt.code)) next.delete(opt.code);
                              else next.set(opt.code, 'MODERATE');
                              return next;
                            });
                          }}
                          className="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink"
                        >
                          <span
                            className={cn(
                              'flex h-4 w-4 items-center justify-center rounded border',
                              active
                                ? 'border-warning bg-warning text-white'
                                : 'border-border-strong bg-surface',
                            )}
                          >
                            {active ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                          </span>
                          {opt.label}
                        </button>
                        {active ? (
                          <div className="flex gap-1">
                            {SEVERITY_OPTIONS.map((sev) => (
                              <button
                                key={sev}
                                type="button"
                                aria-pressed={severity === sev}
                                onClick={() => {
                                  setDietaryDirty(true);
                                  setSelectedAllergies((prev) => {
                                    const next = new Map(prev);
                                    next.set(opt.code, sev);
                                    return next;
                                  });
                                }}
                                className={cn(
                                  'cursor-pointer rounded-md px-2 py-0.5 text-[10px] font-semibold',
                                  severity === sev
                                    ? 'bg-warning text-white'
                                    : 'bg-surface-muted text-ink-muted',
                                )}
                              >
                                {sev}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={savingAllergies}
                    onClick={() => {
                      void handleSaveAllergies();
                    }}
                  >
                    Save allergies
                  </Button>
                </div>
              </section>

              <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
                <h2 className="font-display text-xl font-bold text-ink">Cuisines & spice level</h2>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="settings-spice"
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-ink"
                    >
                      <Flame className="h-4 w-4 text-accent" aria-hidden="true" />
                      Spice preference
                    </label>
                    <Badge variant="accent">
                      {SPICE_LABELS[spicePreference] ?? 'Medium'} ({spicePreference}/5)
                    </Badge>
                  </div>
                  <input
                    id="settings-spice"
                    type="range"
                    min={0}
                    max={5}
                    step={1}
                    value={spicePreference}
                    onChange={(e) => {
                      setDietaryDirty(true);
                      setSpicePreference(Number(e.target.value));
                    }}
                    className="w-full accent-accent"
                  />
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium text-ink">Preferred cuisines</p>
                  <div className="flex flex-wrap gap-2">
                    {(categoriesQuery.data ?? []).map((cat) => {
                      const active = selectedCuisines.includes(cat.name);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setDietaryDirty(true);
                            setSelectedCuisines((prev) =>
                              prev.includes(cat.name)
                                ? prev.filter((item) => item !== cat.name)
                                : [...prev, cat.name],
                            );
                          }}
                          className={cn(
                            'cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                            active
                              ? 'border-primary bg-primary text-white'
                              : 'border-border-strong bg-surface text-ink-muted hover:bg-surface-muted',
                          )}
                        >
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <Button
                    size="sm"
                    loading={savingTaste}
                    onClick={() => {
                      void handleSaveTaste();
                    }}
                  >
                    Save taste preferences
                  </Button>
                </div>
              </section>
            </div>
          ) : null}

          {activeSection === 'addresses' ? (
            <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-ink">Saved addresses</h2>
                  <p className="mt-1 text-xs text-ink-muted">
                    Add, edit, delete, or choose your default delivery address.
                  </p>
                </div>
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setAddressModalOpen(true);
                  }}
                >
                  Add address
                </Button>
              </div>

              {profile.addresses.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="No saved addresses yet"
                    description="Add a delivery address for proximity-ranked restaurants and checkout."
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {profile.addresses.map((addr) => (
                    <div
                      key={addr.id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-bg p-4 sm:flex-row sm:items-start"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-ink">{addr.label}</p>
                          {addr.isDefault ? <Badge variant="lime">Default</Badge> : null}
                        </div>
                        <p className="text-xs text-ink-muted">
                          {addr.line1}
                          {addr.line2 ? `, ${addr.line2}` : ''}
                          {addr.landmark ? ` (${addr.landmark})` : ''}
                        </p>
                        <p className="text-xs text-ink-subtle">
                          {[addr.city, addr.state, addr.postalCode, addr.country]
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!addr.isDefault ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyAddressId === addr.id}
                            leftIcon={<Star className="h-3.5 w-3.5" aria-hidden="true" />}
                            onClick={() => {
                              void handleSetDefaultAddress(addr.id);
                            }}
                          >
                            Set default
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Edit ${addr.label} address`}
                          leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                          onClick={() => {
                            setEditingAddress(addr);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${addr.label} address`}
                          onClick={() => {
                            setConfirmDeleteAddress(addr);
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-danger" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {activeSection === 'security' ? (
            <div className="space-y-6">
              <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
                <h2 className="font-display text-xl font-bold text-ink">Change password</h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Changing your password revokes all active sessions and requires signing in again.
                </p>

                <form
                  noValidate
                  onSubmit={(e) => {
                    void passwordForm.handleSubmit(onChangePassword)(e);
                  }}
                  className="mt-5 max-w-md space-y-4"
                >
                  <Input
                    type="password"
                    label="Current password"
                    autoComplete="current-password"
                    error={passwordForm.formState.errors.currentPassword?.message}
                    {...passwordForm.register('currentPassword')}
                  />
                  <div className="space-y-1.5">
                    <Input
                      type="password"
                      label="New password"
                      autoComplete="new-password"
                      error={passwordForm.formState.errors.newPassword?.message}
                      {...passwordForm.register('newPassword')}
                    />
                    {newPasswordValue.length > 0 ? (
                      <div className="space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                          <div
                            className={cn('h-full transition-all', strength.barClass)}
                            style={{ width: `${(strength.score / 4) * 100}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-ink-subtle">Strength: {strength.label}</p>
                      </div>
                    ) : null}
                  </div>
                  <Input
                    type="password"
                    label="Confirm new password"
                    autoComplete="new-password"
                    error={passwordForm.formState.errors.confirmNewPassword?.message}
                    {...passwordForm.register('confirmNewPassword')}
                  />
                  <Button
                    type="submit"
                    loading={passwordForm.formState.isSubmitting}
                    disabled={passwordForm.formState.isSubmitting}
                  >
                    Update password
                  </Button>
                </form>
              </section>

              <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
                <h2 className="font-display text-xl font-bold text-ink">Sessions</h2>
                <p className="text-xs text-ink-muted">
                  Access tokens stay strictly in memory and refresh tokens are stored in HttpOnly
                  cookies. A per-device session list is not currently supported by the backend.
                  Signing out of all devices or changing your password immediately revokes all
                  refresh tokens; for still-active accounts, an already-issued access token remains
                  valid until its short expiry window (up to 15 minutes). Deleted accounts are
                  blocked immediately.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="outline"
                    leftIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => {
                      void logout().then(() => navigate('/login'));
                    }}
                  >
                    Sign out this device
                  </Button>
                  <Button
                    variant="danger"
                    loading={loggingOutAll}
                    onClick={() => {
                      void handleLogoutAll();
                    }}
                  >
                    Sign out all devices
                  </Button>
                </div>
              </section>
            </div>
          ) : null}

          {activeSection === 'privacy' ? (
            <div className="space-y-6">
              <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
                <h2 className="font-display text-xl font-bold text-ink">How your data is stored</h2>
                <ul className="list-inside list-disc space-y-2 text-sm text-ink-muted">
                  <li>
                    <strong>Account & profile:</strong> Email, hashed password (never plaintext),
                    full name, optional phone, preferred city, budget, and spice preferences.
                  </li>
                  <li>
                    <strong>Dietary & allergies:</strong> User-selected dietary preference codes and
                    allergy codes with severity.{' '}
                    <strong>No medical reports or lab documents are collected or stored.</strong>
                  </li>
                  <li>
                    <strong>Addresses, favorites & notifications:</strong> Scoped strictly to your
                    user ID and enforced via JWT authentication.
                  </li>
                  <li>
                    <strong>Orders & audit logs:</strong> Historical order records (including
                    delivery address snapshots, optional order/item notes, cancellation reasons,
                    coupon redemptions, and stub payment metadata with no card/CVV/UPI credentials)
                    and security audit logs (including request IP address and user agent) are
                    retained for transactional and audit integrity even after account deletion.
                  </li>
                </ul>
              </section>

              <section className="space-y-3 rounded-3xl border border-danger/30 bg-danger-soft/40 p-6">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-danger" aria-hidden="true" />
                  <h2 className="font-display text-xl font-bold text-ink">Delete account</h2>
                </div>
                <p className="text-sm text-ink-muted">
                  Because completed orders enforce referential integrity, deleting your account
                  performs <strong>anonymized deactivation</strong>: your email is replaced with an
                  anonymized placeholder, your password hash is scrambled, profile PII (name, phone,
                  city, preferences, budget) is cleared, and saved addresses, dietary preferences,
                  allergies, favorites, carts, notifications, conversations, and checkout
                  confirmations are deleted. All refresh tokens are revoked and unexpired access
                  tokens are blocked immediately. Historical orders (including address snapshots,
                  optional free-text notes, and cancellation reasons), payment stubs, coupon
                  redemptions, and audit logs (including IP address and user agent) remain attached
                  only to the anonymized account ID for transactional and audit integrity.
                </p>
                <Button
                  variant="danger"
                  onClick={() => {
                    setSectionError(null);
                    deleteForm.reset();
                    setDeleteModalOpen(true);
                  }}
                >
                  Delete my account
                </Button>
              </section>
            </div>
          ) : null}
        </div>
      </div>

      {/* Unsaved changes confirmation */}
      <Modal
        open={pendingSection !== null}
        onClose={() => {
          setPendingSection(null);
        }}
        title="Unsaved changes"
      >
        <p className="text-sm text-ink-muted">
          You have unsaved changes in this section. Discard them and switch sections?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setPendingSection(null);
            }}
          >
            Stay here
          </Button>
          <Button variant="danger" onClick={discardAndSwitch}>
            Discard changes
          </Button>
        </div>
      </Modal>

      {/* Add address modal */}
      <Modal
        open={addressModalOpen}
        onClose={() => {
          setAddressModalOpen(false);
        }}
        title="Add delivery address"
      >
        <AddressForm
          defaultIsDefault={profile.addresses.length === 0}
          defaultCity={profile.preferredCity ?? undefined}
          onSubmit={handleAddAddress}
          secondaryAction={
            <Button
              variant="ghost"
              onClick={() => {
                setAddressModalOpen(false);
              }}
            >
              Cancel
            </Button>
          }
        />
      </Modal>

      {/* Edit address modal */}
      <Modal
        open={editingAddress !== null}
        onClose={() => {
          setEditingAddress(null);
        }}
        title="Edit delivery address"
      >
        {editingAddress ? (
          <AddressForm
            key={editingAddress.id}
            submitLabel="Update address"
            initialValues={{
              label: editingAddress.label,
              line1: editingAddress.line1,
              line2: editingAddress.line2 ?? '',
              landmark: editingAddress.landmark ?? '',
              city: editingAddress.city,
              state: editingAddress.state ?? '',
              postalCode: editingAddress.postalCode ?? '',
              country: editingAddress.country,
              lat: editingAddress.lat !== null ? String(editingAddress.lat) : '',
              lng: editingAddress.lng !== null ? String(editingAddress.lng) : '',
              isDefault: editingAddress.isDefault,
            }}
            onSubmit={handleUpdateAddress}
            secondaryAction={
              <Button
                variant="ghost"
                onClick={() => {
                  setEditingAddress(null);
                }}
              >
                Cancel
              </Button>
            }
          />
        ) : null}
      </Modal>

      {/* Confirm delete address modal */}
      <Modal
        open={confirmDeleteAddress !== null}
        onClose={() => {
          setConfirmDeleteAddress(null);
        }}
        title="Delete address?"
      >
        <p className="text-sm text-ink-muted">
          Remove <strong>{confirmDeleteAddress?.label}</strong> from your saved delivery addresses?
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setConfirmDeleteAddress(null);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busyAddressId === confirmDeleteAddress?.id}
            onClick={() => {
              void handleConfirmDeleteAddress();
            }}
          >
            Delete address
          </Button>
        </div>
      </Modal>

      {/* Delete account modal */}
      <Modal
        open={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
        }}
        title="Confirm account deletion"
      >
        <p className="text-xs leading-relaxed text-ink-muted">
          This permanently deactivates and anonymizes your account, removes saved personal data, and
          revokes all active sessions. Enter your current password and type <strong>DELETE</strong>{' '}
          to confirm.
        </p>

        <form
          noValidate
          onSubmit={(e) => {
            void deleteForm.handleSubmit(onDeleteAccount)(e);
          }}
          className="mt-4 space-y-4"
        >
          <Input
            type="password"
            label="Current password"
            autoComplete="current-password"
            error={deleteForm.formState.errors.currentPassword?.message}
            {...deleteForm.register('currentPassword')}
          />
          <Input
            label="Type DELETE to confirm"
            placeholder="DELETE"
            error={deleteForm.formState.errors.confirmation?.message}
            {...deleteForm.register('confirmation')}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDeleteModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={deleteForm.formState.isSubmitting}
              disabled={deleteForm.formState.isSubmitting}
            >
              Confirm delete account
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
