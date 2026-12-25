import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Flame,
  Leaf,
  MapPin,
  ShieldAlert,
  Sparkles,
  Utensils,
} from 'lucide-react';
import type { AllergySeverity } from '@twiggy/shared';
import { AddressForm } from '../components/domain/AddressForm';
import { BrandLogo } from '../components/layout/navigation';
import { Badge, Button, ErrorState, Input, LoadingSpinner } from '../components/ui/primitives';
import {
  ApiClientError,
  commerceApi,
  usersApi,
  type CreateAddressPayload,
} from '../lib/api-client';
import { cn } from '../lib/cn';
import { useAuthStore } from '../stores/auth-store';
import { useProfileStore } from '../stores/profile-store';
import { useUiStore } from '../stores/ui-store';

const STEPS = [
  { id: 1, title: 'Welcome', icon: Sparkles },
  { id: 2, title: 'Dietary', icon: Leaf },
  { id: 3, title: 'Allergies', icon: ShieldAlert },
  { id: 4, title: 'Taste', icon: Utensils },
  { id: 5, title: 'Address', icon: MapPin },
  { id: 6, title: 'All set', icon: CheckCircle2 },
] as const;

const SPICE_LABELS = ['No spice', 'Mild', 'Gentle', 'Medium', 'Hot', 'Fiery'] as const;
const SEVERITY_OPTIONS: AllergySeverity[] = ['MILD', 'MODERATE', 'SEVERE'];

export function OnboardingPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const completeOnboarding = useAuthStore((s) => s.completeOnboarding);
  const syncProfileSummary = useProfileStore((s) => s.syncProfileSummary);
  const pushToast = useUiStore((s) => s.pushToast);

  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [selectedDiets, setSelectedDiets] = useState<string[]>([]);
  const [selectedAllergies, setSelectedAllergies] = useState<Map<string, AllergySeverity>>(
    () => new Map(),
  );
  const [selectedCuisines, setSelectedCuisines] = useState<string[]>([]);
  const [preferredCity, setPreferredCity] = useState('');
  const [spicePreference, setSpicePreference] = useState<number>(2);
  const [budgetMax, setBudgetMax] = useState('');
  const [savedAddressCount, setSavedAddressCount] = useState(0);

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

  useEffect(() => {
    const profile = profileQuery.data;
    if (!profile || hydrated) return;
    setSelectedDiets(profile.dietaryPreferences.map((d) => d.code));
    setSelectedAllergies(new Map(profile.allergies.map((a) => [a.code, a.severity])));
    setSelectedCuisines(profile.cuisinePreferences);
    setPreferredCity(profile.preferredCity ?? '');
    setSpicePreference(profile.spicePreference ?? 2);
    setBudgetMax(profile.budgetMax !== null ? String(profile.budgetMax) : '');
    setSavedAddressCount(profile.addresses.length);
    syncProfileSummary(profile);
    setHydrated(true);
  }, [profileQuery.data, hydrated, syncProfileSummary]);

  const progressPercent = Math.round(((step + 1) / STEPS.length) * 100);
  const firstName =
    profileQuery.data?.fullName.split(' ')[0] ?? user?.email.split('@')[0] ?? 'there';

  const toggleDiet = (code: string) => {
    setSelectedDiets((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  };

  const toggleAllergy = (code: string) => {
    setSelectedAllergies((prev) => {
      const next = new Map(prev);
      if (next.has(code)) {
        next.delete(code);
      } else {
        next.set(code, 'MODERATE');
      }
      return next;
    });
  };

  const setAllergySeverity = (code: string, severity: AllergySeverity) => {
    setSelectedAllergies((prev) => {
      const next = new Map(prev);
      next.set(code, severity);
      return next;
    });
  };

  const toggleCuisine = (name: string) => {
    setSelectedCuisines((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    );
  };

  const handleSaveDietary = async () => {
    setStepError(null);
    setSaving(true);
    try {
      const updated = await usersApi.replaceDietaryPreferences(selectedDiets);
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      setStep(2);
    } catch (error) {
      setStepError(
        error instanceof ApiClientError ? error.message : 'Unable to save dietary preferences.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAllergies = async () => {
    setStepError(null);
    setSaving(true);
    try {
      const items = Array.from(selectedAllergies.entries()).map(([code, severity]) => ({
        code,
        severity,
      }));
      const updated = await usersApi.replaceAllergies(items);
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      setStep(3);
    } catch (error) {
      setStepError(error instanceof ApiClientError ? error.message : 'Unable to save allergies.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveFoodPrefs = async () => {
    setStepError(null);
    const trimmedBudget = budgetMax.trim();
    let parsedBudgetMax: number | null = null;
    if (trimmedBudget) {
      const n = Number(trimmedBudget);
      if (!Number.isInteger(n) || n < 0 || n > 100_000) {
        setStepError('Budget must be a whole number between 0 and 100,000.');
        return;
      }
      parsedBudgetMax = n;
    }

    setSaving(true);
    try {
      const updated = await usersApi.updateProfile({
        preferredCity: preferredCity.trim() ? preferredCity.trim() : null,
        cuisinePreferences: selectedCuisines,
        spicePreference,
        budgetMax: parsedBudgetMax,
      });
      queryClient.setQueryData(['profile'], updated);
      syncProfileSummary(updated);
      setStep(4);
    } catch (error) {
      setStepError(
        error instanceof ApiClientError ? error.message : 'Unable to save food preferences.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAddress = async (payload: CreateAddressPayload) => {
    setStepError(null);
    try {
      await usersApi.createAddress(payload);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      setSavedAddressCount((c) => c + 1);
      pushToast({ title: 'Delivery address saved', variant: 'success' });
      setStep(5);
    } catch (error) {
      setStepError(
        error instanceof ApiClientError ? error.message : 'Unable to save delivery address.',
      );
    }
  };

  const handleFinish = () => {
    completeOnboarding();
    void queryClient.invalidateQueries({ queryKey: ['profile'] });
    pushToast({ title: 'Preferences ready', variant: 'success' });
    void navigate('/', { replace: true });
  };

  const isLoading = optionsQuery.isLoading || profileQuery.isLoading;

  return (
    <div className="min-h-screen bg-bg text-ink">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <BrandLogo />
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-ink-muted">
              Step {step + 1} of {STEPS.length}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                completeOnboarding();
                void navigate('/', { replace: true });
              }}
            >
              Skip setup
            </Button>
          </div>
        </div>
        <div
          className="h-1 w-full bg-surface-muted"
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Onboarding progress"
        >
          <div
            className="h-full bg-primary transition-[width] duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <ol className="mb-8 hidden grid-cols-6 gap-2 sm:grid" aria-label="Onboarding steps">
          {STEPS.map((item, idx) => {
            const Icon = item.icon;
            const done = idx < step;
            const active = idx === step;
            return (
              <li
                key={item.id}
                className={cn(
                  'flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center text-xs font-medium transition-colors',
                  active
                    ? 'border-primary bg-primary-light text-primary'
                    : done
                      ? 'border-border bg-surface text-success'
                      : 'border-border/70 bg-surface/60 text-ink-subtle',
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.title}</span>
              </li>
            );
          })}
        </ol>

        {stepError ? (
          <div className="mb-6">
            <ErrorState title="Could not save step" message={stepError} />
          </div>
        ) : null}

        {isLoading ? (
          <div className="flex min-h-[320px] items-center justify-center rounded-3xl border border-border bg-surface">
            <LoadingSpinner label="Loading your preferences…" />
          </div>
        ) : (
          <div className="overflow-hidden rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={step}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.2 }}
              >
                {step === 0 ? (
                  <div className="space-y-6 text-center sm:py-4">
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-secondary-soft text-primary">
                      <Sparkles className="h-8 w-8" aria-hidden="true" />
                    </div>
                    <div className="space-y-2">
                      <Badge variant="lime">Personalization setup</Badge>
                      <h1 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                        Welcome, {firstName}!
                      </h1>
                      <p className="mx-auto max-w-lg text-sm leading-relaxed text-ink-muted sm:text-base">
                        Let’s tailor Twiggy Genie X to your diet, allergies, favourite cuisines,
                        spice tolerance, and delivery address so every recommendation and AI Genie
                        suggestion respects your preferences.
                      </p>
                    </div>
                    <div className="mx-auto grid max-w-xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
                      <div className="rounded-2xl border border-border bg-bg p-4">
                        <Leaf className="mb-2 h-5 w-5 text-primary" aria-hidden="true" />
                        <p className="text-sm font-semibold text-ink">Diet-aware</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Backend-enforced filtering across 3,000 dishes.
                        </p>
                      </div>
                      <div className="rounded-2xl border border-border bg-bg p-4">
                        <ShieldAlert className="mb-2 h-5 w-5 text-warning" aria-hidden="true" />
                        <p className="text-sm font-semibold text-ink">Allergy alerts</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Hard exclusions for known catalog allergen records.
                        </p>
                      </div>
                      <div className="rounded-2xl border border-border bg-bg p-4">
                        <Utensils className="mb-2 h-5 w-5 text-accent" aria-hidden="true" />
                        <p className="text-sm font-semibold text-ink">Smart taste</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          Rankings tuned to your cuisines, spice, and budget.
                        </p>
                      </div>
                    </div>
                    <div className="flex justify-center pt-2">
                      <Button
                        size="lg"
                        rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          setStep(1);
                        }}
                      >
                        Get started
                      </Button>
                    </div>
                  </div>
                ) : null}

                {step === 1 ? (
                  <div className="space-y-6">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-ink">
                        Dietary preferences
                      </h2>
                      <p className="mt-1 text-sm text-ink-muted">
                        Choose one or more dietary styles. You can update these anytime in your
                        profile.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {(optionsQuery.data?.dietaryPreferences ?? []).map((opt) => {
                        const active = selectedDiets.includes(opt.code);
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              toggleDiet(opt.code);
                            }}
                            className={cn(
                              'flex cursor-pointer items-start justify-between gap-3 rounded-2xl border p-4 text-left transition-colors',
                              active
                                ? 'border-primary bg-primary-light'
                                : 'border-border bg-surface hover:bg-surface-muted',
                            )}
                          >
                            <div>
                              <p className="text-sm font-semibold text-ink">{opt.label}</p>
                              {opt.description ? (
                                <p className="mt-1 text-xs text-ink-muted">{opt.description}</p>
                              ) : null}
                            </div>
                            <span
                              className={cn(
                                'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
                                active
                                  ? 'border-primary bg-primary text-white'
                                  : 'border-border-strong bg-surface',
                              )}
                            >
                              {active ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <Button
                        variant="ghost"
                        leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          setStep(0);
                        }}
                      >
                        Back
                      </Button>
                      <Button
                        loading={saving}
                        rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          void handleSaveDietary();
                        }}
                      >
                        Save & continue
                      </Button>
                    </div>
                  </div>
                ) : null}

                {step === 2 ? (
                  <div className="space-y-6">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-ink">Allergies</h2>
                      <p className="mt-1 text-sm text-ink-muted">
                        Select any ingredients you need to avoid and indicate severity.
                      </p>
                    </div>

                    <div
                      role="note"
                      className="flex items-start gap-3 rounded-2xl border border-warning/30 bg-warning-soft p-4 text-xs leading-relaxed text-warning"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <p>
                        <strong>Important safety notice:</strong> Catalog allergen information may
                        be incomplete or out of date. Recommendations and filters are not medical
                        guarantees — always verify directly with the restaurant before consuming if
                        you have a severe allergy.
                      </p>
                    </div>

                    <div className="space-y-3">
                      {(optionsQuery.data?.allergies ?? []).map((opt) => {
                        const severity = selectedAllergies.get(opt.code);
                        const active = severity !== undefined;
                        return (
                          <div
                            key={opt.code}
                            className={cn(
                              'rounded-2xl border p-4 transition-colors',
                              active ? 'border-warning/60 bg-warning-soft/40' : 'border-border',
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <button
                                type="button"
                                aria-pressed={active}
                                onClick={() => {
                                  toggleAllergy(opt.code);
                                }}
                                className="flex cursor-pointer items-center gap-3 text-left"
                              >
                                <span
                                  className={cn(
                                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                                    active
                                      ? 'border-warning bg-warning text-white'
                                      : 'border-border-strong bg-surface',
                                  )}
                                >
                                  {active ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                                </span>
                                <div>
                                  <p className="text-sm font-semibold text-ink">{opt.label}</p>
                                  {opt.description ? (
                                    <p className="text-xs text-ink-muted">{opt.description}</p>
                                  ) : null}
                                </div>
                              </button>

                              {active ? (
                                <div
                                  className="flex items-center gap-1"
                                  role="group"
                                  aria-label={`${opt.label} severity`}
                                >
                                  {SEVERITY_OPTIONS.map((sev) => (
                                    <button
                                      key={sev}
                                      type="button"
                                      onClick={() => {
                                        setAllergySeverity(opt.code, sev);
                                      }}
                                      aria-pressed={severity === sev}
                                      className={cn(
                                        'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors',
                                        severity === sev
                                          ? 'bg-warning text-white'
                                          : 'bg-surface text-ink-muted hover:bg-surface-muted',
                                      )}
                                    >
                                      {sev.charAt(0) + sev.slice(1).toLowerCase()}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <Button
                        variant="ghost"
                        leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          setStep(1);
                        }}
                      >
                        Back
                      </Button>
                      <Button
                        loading={saving}
                        rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          void handleSaveAllergies();
                        }}
                      >
                        Save & continue
                      </Button>
                    </div>
                  </div>
                ) : null}

                {step === 3 ? (
                  <div className="space-y-6">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-ink">Food preferences</h2>
                      <p className="mt-1 text-sm text-ink-muted">
                        Tell us your favourite cuisines, city, spice tolerance, and typical budget.
                      </p>
                    </div>

                    <div className="space-y-2.5">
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
                                toggleCuisine(cat.name);
                              }}
                              className={cn(
                                'cursor-pointer rounded-full border px-3.5 py-2 text-xs font-medium transition-colors',
                                active
                                  ? 'border-primary bg-primary text-white'
                                  : 'border-border-strong bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink',
                              )}
                            >
                              {cat.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="onboarding-spice"
                          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink"
                        >
                          <Flame className="h-4 w-4 text-accent" aria-hidden="true" />
                          Spice tolerance
                        </label>
                        <Badge variant="accent">
                          {SPICE_LABELS[spicePreference] ?? 'Medium'} ({spicePreference}/5)
                        </Badge>
                      </div>
                      <input
                        id="onboarding-spice"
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
                      <div className="flex justify-between text-[11px] text-ink-subtle">
                        <span>No spice (0)</span>
                        <span>Fiery (5)</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Input
                        label="Preferred city (optional)"
                        placeholder="Bengaluru"
                        value={preferredCity}
                        onChange={(e) => {
                          setPreferredCity(e.target.value);
                        }}
                      />
                      <Input
                        label="Typical max dish budget in ₹ (optional)"
                        inputMode="numeric"
                        placeholder="350"
                        value={budgetMax}
                        onChange={(e) => {
                          setBudgetMax(e.target.value);
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <Button
                        variant="ghost"
                        leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          setStep(2);
                        }}
                      >
                        Back
                      </Button>
                      <Button
                        loading={saving}
                        rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => {
                          void handleSaveFoodPrefs();
                        }}
                      >
                        Save & continue
                      </Button>
                    </div>
                  </div>
                ) : null}

                {step === 4 ? (
                  <div className="space-y-6">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-ink">Delivery address</h2>
                      <p className="mt-1 text-sm text-ink-muted">
                        Add a delivery address for proximity sorting and checkout previews, or skip
                        for now.
                      </p>
                    </div>

                    <AddressForm
                      defaultCity={preferredCity.trim() || undefined}
                      submitLabel="Save address & continue"
                      onSubmit={handleSaveAddress}
                      secondaryAction={
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                            onClick={() => {
                              setStep(3);
                            }}
                          >
                            Back
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => {
                              setStep(5);
                            }}
                          >
                            Skip for now
                          </Button>
                        </div>
                      }
                    />
                  </div>
                ) : null}

                {step === 5 ? (
                  <div className="space-y-6 text-center sm:py-4">
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-success-soft text-success">
                      <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="font-display text-3xl font-bold text-ink">
                        You’re all set, {firstName}!
                      </h2>
                      <p className="mx-auto max-w-md text-sm text-ink-muted">
                        Your Twiggy Genie X profile is ready. Here’s a quick summary of what we
                        saved:
                      </p>
                    </div>

                    <div className="mx-auto grid max-w-lg grid-cols-1 gap-3 text-left sm:grid-cols-2">
                      <div className="rounded-2xl border border-border bg-bg p-4">
                        <p className="text-xs font-medium text-ink-subtle">Dietary preferences</p>
                        <p className="mt-1 text-sm font-semibold text-ink">
                          {selectedDiets.length > 0 ? selectedDiets.join(', ') : 'None selected'}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-border bg-bg p-4">
                        <p className="text-xs font-medium text-ink-subtle">Allergies excluded</p>
                        <p className="mt-1 text-sm font-semibold text-ink">
                          {selectedAllergies.size > 0
                            ? `${selectedAllergies.size} selected`
                            : 'None selected'}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-border bg-bg p-4">
                        <p className="text-xs font-medium text-ink-subtle">Cuisines & spice</p>
                        <p className="mt-1 text-sm font-semibold text-ink">
                          {selectedCuisines.length > 0
                            ? `${selectedCuisines.slice(0, 3).join(', ')}${selectedCuisines.length > 3 ? ` +${selectedCuisines.length - 3}` : ''}`
                            : 'Any cuisine'}{' '}
                          · {SPICE_LABELS[spicePreference] ?? 'Medium'}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-border bg-bg p-4">
                        <p className="text-xs font-medium text-ink-subtle">Saved addresses</p>
                        <p className="mt-1 text-sm font-semibold text-ink">
                          {savedAddressCount > 0
                            ? `${savedAddressCount} saved`
                            : 'Can be added in Profile'}
                        </p>
                      </div>
                    </div>

                    <div className="flex justify-center pt-2">
                      <Button
                        size="lg"
                        rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                        onClick={handleFinish}
                      >
                        Go to Twiggy Genie X
                      </Button>
                    </div>
                  </div>
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </main>
    </div>
  );
}
