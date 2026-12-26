import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Flame,
  Leaf,
  MapPin,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AllergySeverity } from '@twiggy/shared';
import { AddressForm } from '../components/domain/AddressForm';
import { Modal } from '../components/ui/overlays';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSpinner,
} from '../components/ui/primitives';
import {
  ApiClientError,
  commerceApi,
  usersApi,
  type CreateAddressPayload,
} from '../lib/api-client';
import { profileDetailsSchema, type ProfileDetailsFormValues } from '../lib/auth-validation';
import { cn } from '../lib/cn';
import { useAuthStore } from '../stores/auth-store';
import { useProfileStore } from '../stores/profile-store';
import { useUiStore } from '../stores/ui-store';

const SPICE_LABELS = ['No spice', 'Mild', 'Gentle', 'Medium', 'Hot', 'Fiery'] as const;
const SEVERITY_OPTIONS: AllergySeverity[] = ['MILD', 'MODERATE', 'SEVERE'];

export function ProfilePage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const syncProfileSummary = useProfileStore((s) => s.syncProfileSummary);
  const pushToast = useUiStore((s) => s.pushToast);

  const [selectedDiets, setSelectedDiets] = useState<string[]>([]);
  const [selectedAllergies, setSelectedAllergies] = useState<Map<string, AllergySeverity>>(
    () => new Map(),
  );
  const [selectedCuisines, setSelectedCuisines] = useState<string[]>([]);
  const [spicePreference, setSpicePreference] = useState<number>(2);
  const [savingDiets, setSavingDiets] = useState(false);
  const [savingAllergies, setSavingAllergies] = useState(false);
  const [deletingAddressId, setDeletingAddressId] = useState<string | null>(null);
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [sectionError, setSectionError] = useState<string | null>(null);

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

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProfileDetailsFormValues>({
    resolver: zodResolver(profileDetailsSchema),
    defaultValues: {
      fullName: '',
      phone: '',
      preferredCity: '',
      budgetMin: '',
      budgetMax: '',
    },
  });

  useEffect(() => {
    const profile = profileQuery.data;
    if (!profile) return;
    reset({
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
    syncProfileSummary(profile);
  }, [profileQuery.data, reset, syncProfileSummary]);

  const onSaveProfile = async (values: ProfileDetailsFormValues) => {
    setSectionError(null);
    const toNullable = (val: string | undefined): string | null =>
      val && val.length > 0 ? val : null;
    try {
      const updated = await usersApi.updateProfile({
        fullName: values.fullName,
        phone: toNullable(values.phone),
        preferredCity: toNullable(values.preferredCity),
        cuisinePreferences: selectedCuisines,
        spicePreference,
        budgetMin: values.budgetMin ? Number(values.budgetMin) : null,
        budgetMax: values.budgetMax ? Number(values.budgetMax) : null,
      });
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      pushToast({ title: 'Profile updated', variant: 'success' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to update profile.',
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

  const handleDeleteAddress = async (addressId: string) => {
    setSectionError(null);
    setDeletingAddressId(addressId);
    try {
      await usersApi.deleteAddress(addressId);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      pushToast({ title: 'Address removed', variant: 'info' });
    } catch (error) {
      setSectionError(
        error instanceof ApiClientError ? error.message : 'Unable to remove address.',
      );
    } finally {
      setDeletingAddressId(null);
    }
  };

  if (profileQuery.isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <LoadingSpinner label="Loading your profile…" />
      </div>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <ErrorState
        title="Unable to load profile"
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
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-4">
          <Avatar
            name={profile.fullName.length > 0 ? profile.fullName : (user?.email ?? 'User')}
            size="lg"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-ink">{profile.fullName}</h1>
              {user?.role ? <Badge variant="primary">{user.role}</Badge> : null}
            </div>
            <p className="text-sm text-ink-muted">{user?.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/settings"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-muted"
          >
            Security & privacy
          </Link>
          <Link
            to="/onboarding"
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-muted"
          >
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            Run guided setup
          </Link>
        </div>
      </section>

      {sectionError ? <ErrorState title="Update failed" message={sectionError} /> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
          <h2 className="font-display text-lg font-bold text-ink">Personal details & taste</h2>
          <p className="mt-1 text-xs text-ink-muted">
            Used to personalize discovery, delivery ETA estimates, and AI Genie suggestions.
          </p>

          <form
            noValidate
            onSubmit={(e) => {
              void handleSubmit(onSaveProfile)(e);
            }}
            className="mt-5 space-y-4"
          >
            <Input label="Full name" error={errors.fullName?.message} {...register('fullName')} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Phone (optional)"
                placeholder="+91 9876543210"
                error={errors.phone?.message}
                {...register('phone')}
              />
              <Input
                label="Preferred city (optional)"
                placeholder="Bengaluru"
                error={errors.preferredCity?.message}
                {...register('preferredCity')}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Min budget ₹ (optional)"
                inputMode="numeric"
                placeholder="100"
                error={errors.budgetMin?.message}
                {...register('budgetMin')}
              />
              <Input
                label="Max budget ₹ (optional)"
                inputMode="numeric"
                placeholder="400"
                error={errors.budgetMax?.message}
                {...register('budgetMax')}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="profile-spice"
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
                id="profile-spice"
                type="range"
                min={0}
                max={5}
                step={1}
                value={spicePreference}
                onChange={(e) => {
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

            <div className="pt-2">
              <Button type="submit" loading={isSubmitting} disabled={isSubmitting}>
                Save profile
              </Button>
            </div>
          </form>
        </section>

        <div className="space-y-6">
          <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2">
              <Leaf className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-ink">Dietary preferences</h2>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {(optionsQuery.data?.dietaryPreferences ?? []).map((opt) => {
                const active = selectedDiets.includes(opt.code);
                return (
                  <button
                    key={opt.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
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
                variant="secondary"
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
              <h2 className="font-display text-lg font-bold text-ink">Allergies</h2>
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[11px] leading-relaxed text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Catalog allergen information may be incomplete and is not a medical guarantee.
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
                        setSelectedAllergies((prev) => {
                          const next = new Map(prev);
                          if (next.has(opt.code)) {
                            next.delete(opt.code);
                          } else {
                            next.set(opt.code, 'MODERATE');
                          }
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
                variant="secondary"
                size="sm"
                loading={savingAllergies}
                onClick={() => {
                  void handleSaveAllergies();
                }}
              >
                Save allergies
              </Button>
            </div>
          </section>
        </div>
      </div>

      <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Saved addresses</h2>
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
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {profile.addresses.map((addr) => (
              <div
                key={addr.id}
                className="flex items-start justify-between gap-3 rounded-2xl border border-border bg-bg p-4"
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
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${addr.label} address`}
                  loading={deletingAddressId === addr.id}
                  onClick={() => {
                    void handleDeleteAddress(addr.id);
                  }}
                >
                  <Trash2 className="h-4 w-4 text-danger" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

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
    </div>
  );
}
