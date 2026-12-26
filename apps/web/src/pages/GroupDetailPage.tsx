import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  ShieldAlert,
  Store,
  Trash2,
  Unlock,
  UserMinus,
  Users,
  XCircle,
} from 'lucide-react';
import type { GroupCheckoutPreviewDto } from '@twiggy/shared';
import { ApiClientError, commerceApi, groupsApi } from '../lib/api-client';
import { formatPaise } from '../lib/use-cart';
import { useUserProfileSummary } from '../lib/use-profile';
import { useAuthStore } from '../stores/auth-store';
import { useUiStore } from '../stores/ui-store';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSpinner,
} from '../components/ui/primitives';

export function GroupDetailPage() {
  const { groupId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const pushToast = useUiStore((s) => s.pushToast);
  const profileSummary = useUserProfileSummary();

  const [copied, setCopied] = useState(false);
  const [dishNotes, setDishNotes] = useState('');
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'ONLINE_PLACEHOLDER'>('COD');
  const [preview, setPreview] = useState<GroupCheckoutPreviewDto | null>(null);
  const [highValueAcknowledged, setHighValueAcknowledged] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const idempotencyRef = useRef<string | null>(null);

  const groupQuery = useQuery({
    queryKey: ['group', groupId],
    enabled: Boolean(groupId),
    queryFn: ({ signal }) => groupsApi.get(groupId, signal),
    refetchInterval: (q) => {
      const st = q.state.data?.status;
      if (st === 'ORDERED' || st === 'CANCELLED') return false;
      return 15_000;
    },
  });

  const group = groupQuery.data;
  const activePreview = preview ?? group?.checkoutPreview ?? null;
  const menuQuery = useQuery({
    queryKey: ['group-menu', group?.restaurant.id],
    enabled: Boolean(group?.restaurant.id) && group?.status === 'OPEN',
    queryFn: ({ signal }) =>
      commerceApi.getRestaurantMenu(
        group?.restaurant.id ?? '',
        { availableOnly: true, limit: 30, page: 1 },
        signal,
      ),
    staleTime: 60_000,
  });

  const syncGroup = (next: typeof group) => {
    if (!next) return;
    queryClient.setQueryData(['group', groupId], next);
    void queryClient.invalidateQueries({ queryKey: ['groups'] });
    if (!next.checkoutPreview) {
      setPreview(null);
      setHighValueAcknowledged(false);
      idempotencyRef.current = null;
    }
  };

  const addItemMutation = useMutation({
    mutationFn: (vars: { dishId: string; quantity: number; notes?: string }) =>
      groupsApi.addItem(groupId, vars),
    onSuccess: (next) => {
      syncGroup(next);
      setDishNotes('');
      pushToast({ title: 'Added to group cart', variant: 'success' });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not add item',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: (vars: { itemId: string; quantity: number }) =>
      groupsApi.updateItem(groupId, vars.itemId, { quantity: vars.quantity }),
    onSuccess: syncGroup,
    onError: (err) => {
      pushToast({
        title: 'Could not update item',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (status: 'OPEN' | 'LOCKED' | 'CANCELLED') =>
      groupsApi.updateStatus(groupId, status),
    onSuccess: (next) => {
      syncGroup(next);
      pushToast({ title: `Group is now ${next.status}`, variant: 'info' });
    },
    onError: (err) => {
      pushToast({
        title: 'Status update failed',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const leaveMutation = useMutation({
    mutationFn: () => groupsApi.leave(groupId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      pushToast({ title: 'Left group order', variant: 'info' });
      void navigate('/groups');
    },
    onError: (err) => {
      pushToast({
        title: 'Could not leave group',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (memberUserId: string) => groupsApi.removeMember(groupId, memberUserId),
    onSuccess: (next) => {
      syncGroup(next);
      pushToast({ title: 'Participant removed', variant: 'info' });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not remove participant',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const previewMutation = useMutation({
    mutationFn: (addressId: string) =>
      groupsApi.previewCheckout(groupId, {
        addressId,
        paymentMethod,
        ...(couponCode.trim() ? { couponCode: couponCode.trim() } : {}),
      }),
    onSuccess: (res) => {
      setPreview(res);
      setHighValueAcknowledged(false);
      setCheckoutError(null);
      idempotencyRef.current = `grp_${groupId}_${crypto.randomUUID().slice(0, 12)}`;
      void queryClient.invalidateQueries({ queryKey: ['group', groupId] });
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : 'Unable to generate group checkout preview.',
      );
    },
  });

  const confirmHighValueMutation = useMutation({
    mutationFn: (confirmationId: string) => groupsApi.confirmHighValue(groupId, confirmationId),
    onSuccess: () => {
      setHighValueAcknowledged(true);
      setPreview((prev) => (prev ? { ...prev, highValueConfirmed: true } : prev));
      setCheckoutError(null);
      pushToast({ title: 'High-value confirmation recorded', variant: 'success' });
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : 'High-value confirmation failed.',
      );
    },
  });

  const placeMutation = useMutation({
    mutationFn: (vars: { confirmationId: string; highValueConfirmed?: boolean }) => {
      idempotencyRef.current ??= `grp_${groupId}_${crypto.randomUUID().slice(0, 12)}`;
      return groupsApi.placeOrder(groupId, {
        confirmationId: vars.confirmationId,
        explicitConfirm: true,
        ...(vars.highValueConfirmed ? { highValueConfirmed: true } : {}),
        idempotencyKey: idempotencyRef.current,
      });
    },
    onSuccess: (res) => {
      syncGroup(res.groupOrder);
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      pushToast({
        title: 'Group order placed',
        description: `Order ${res.order.orderNumber} created.`,
        variant: 'success',
      });
      void navigate(`/orders/${encodeURIComponent(res.order.id)}`);
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof ApiClientError ? err.message : 'Unable to place group order.',
      );
    },
  });

  const handleCopyInvite = async () => {
    if (!group) return;
    const fullUrl = `${window.location.origin}${group.invitePath}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      pushToast({ title: 'Invite link copied', variant: 'success' });
      window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      pushToast({ title: `Invite code: ${group.code}`, variant: 'info' });
    }
  };

  if (groupQuery.isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <LoadingSpinner label="Loading group order…" />
      </div>
    );
  }

  if (groupQuery.isError || !group) {
    return (
      <div className="space-y-6">
        <Link
          to="/groups"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to groups
        </Link>
        <ErrorState
          title="Group order unavailable"
          message={
            groupQuery.error instanceof ApiClientError
              ? groupQuery.error.message
              : 'You may not have permission to view this group order.'
          }
          onRetry={() => {
            void groupQuery.refetch();
          }}
        />
      </div>
    );
  }

  const addresses = profileSummary.profile?.addresses ?? [];
  const effectiveAddressId =
    selectedAddressId || (profileSummary.profile?.defaultAddressId ?? addresses[0]?.id ?? '');
  const isEditable = group.status === 'OPEN' && !group.isExpired;
  const allergenConflicts = group.safetyWarnings.filter((w) => w.severity === 'ALLERGEN_CONFLICT');
  const needsHighValue = Boolean(activePreview?.requiresHighValueConfirmation);
  const highValueReady =
    !needsHighValue || (activePreview?.highValueConfirmed ?? false) || highValueAcknowledged;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/groups"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to groups
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={groupQuery.isFetching}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              void groupQuery.refetch();
            }}
          >
            Refresh cart
          </Button>
          {!group.isHost && group.status !== 'ORDERED' ? (
            <Button
              variant="outline"
              size="sm"
              loading={leaveMutation.isPending}
              leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => {
                leaveMutation.mutate();
              }}
            >
              Leave group
            </Button>
          ) : null}
        </div>
      </div>

      {/* Group Header + Invite Code */}
      <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  group.status === 'ORDERED'
                    ? 'success'
                    : group.status === 'CANCELLED'
                      ? 'danger'
                      : group.status === 'LOCKED'
                        ? 'warning'
                        : 'lime'
                }
              >
                {group.status}
              </Badge>
              <Badge variant="neutral">
                {group.isHost ? 'You are the organizer' : 'Participant'}
              </Badge>
              {!group.restaurant.isCurrentlyOpen ? (
                <Badge variant="danger">Restaurant closed</Badge>
              ) : null}
            </div>
            <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">
              {group.title ?? group.restaurant.name}
            </h1>
            <p className="inline-flex items-center gap-1.5 text-sm text-ink-muted">
              <Store className="h-4 w-4 text-primary" aria-hidden="true" />
              {group.restaurant.name} · {group.restaurant.cuisine} · {group.restaurant.city}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border-strong bg-bg px-4 py-3">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wide text-ink-subtle">
                Invite code
              </p>
              <code className="font-mono text-lg font-bold tracking-widest text-primary">
                {group.code}
              </code>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void handleCopyInvite();
              }}
              leftIcon={
                copied ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )
              }
            >
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          </div>
        </div>

        {group.orderId ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/30 bg-success-soft px-4 py-3 text-sm text-success">
            <span>This group order has been placed.</span>
            <Link
              to={`/orders/${encodeURIComponent(group.orderId)}`}
              className="font-semibold underline"
            >
              Track placed order
            </Link>
          </div>
        ) : null}

        {group.isHost && group.status !== 'ORDERED' && group.status !== 'CANCELLED' ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            {group.status === 'OPEN' ? (
              <Button
                variant="outline"
                size="sm"
                loading={statusMutation.isPending}
                leftIcon={<Lock className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  statusMutation.mutate('LOCKED');
                }}
              >
                Lock group
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                loading={statusMutation.isPending}
                leftIcon={<Unlock className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  statusMutation.mutate('OPEN');
                }}
              >
                Reopen group
              </Button>
            )}
            <Button
              variant="danger"
              size="sm"
              loading={statusMutation.isPending}
              leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => {
                statusMutation.mutate('CANCELLED');
              }}
            >
              Close group
            </Button>
          </div>
        ) : null}
      </section>

      {/* Participant Safety Conflicts */}
      {group.safetyWarnings.length > 0 ? (
        <div
          role="alert"
          className="space-y-2 rounded-2xl border border-danger/35 bg-danger-soft p-4 text-xs text-danger"
        >
          <p className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            Dietary / allergy notices across participants
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {group.safetyWarnings.map((w, idx) => (
              <li key={`${w.affectedUserId}-${w.dishId}-${idx}`}>
                <strong>{w.affectedUserName}</strong> · {w.dishName}: {w.reason}
              </li>
            ))}
          </ul>
          {allergenConflicts.length > 0 ? (
            <p className="font-medium">
              Remove conflicting items before the organizer can proceed to checkout.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Shared Cart & Menu Picker */}
        <div className="space-y-6 lg:col-span-2">
          <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-ink">
                Shared cart ({group.itemCount} items)
              </h2>
              <span className="font-display text-xl font-bold text-primary tabular-nums">
                {formatPaise(group.combinedSubtotalPaise)}
              </span>
            </div>

            {group.items.length === 0 ? (
              <EmptyState
                title="Shared cart is empty"
                description="Add dishes from the restaurant menu below to start building this group order."
              />
            ) : (
              <ul className="divide-y divide-border">
                {group.items.map((item) => {
                  const isMine = item.userId === user?.id;
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">
                          {item.dishName}{' '}
                          <span className="text-xs font-normal text-ink-muted">
                            ({item.memberDisplayName}
                            {isMine ? ' · You' : ''})
                          </span>
                        </p>
                        <p className="text-xs text-ink-muted tabular-nums">
                          {formatPaise(item.unitPricePaise)} each · Line total:{' '}
                          {formatPaise(item.lineTotalPaise)}
                        </p>
                        {item.notes ? (
                          <p className="text-xs text-ink-subtle italic">Note: {item.notes}</p>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2">
                        {isMine && isEditable ? (
                          <>
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${item.dishName}`}
                              onClick={() => {
                                updateItemMutation.mutate({
                                  itemId: item.id,
                                  quantity: Math.max(0, item.quantity - 1),
                                });
                              }}
                              className="h-8 w-8 cursor-pointer rounded-lg border border-border-strong bg-bg text-sm font-bold text-ink hover:bg-surface-muted"
                            >
                              -
                            </button>
                            <span className="w-6 text-center text-sm font-semibold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${item.dishName}`}
                              onClick={() => {
                                updateItemMutation.mutate({
                                  itemId: item.id,
                                  quantity: item.quantity + 1,
                                });
                              }}
                              className="h-8 w-8 cursor-pointer rounded-lg border border-border-strong bg-bg text-sm font-bold text-ink hover:bg-surface-muted"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${item.dishName}`}
                              onClick={() => {
                                updateItemMutation.mutate({ itemId: item.id, quantity: 0 });
                              }}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-danger hover:bg-danger-soft"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </>
                        ) : (
                          <Badge variant="neutral">Qty {item.quantity}</Badge>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {isEditable ? (
            <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-ink">Add dishes from menu</h2>
                  <p className="text-xs text-ink-muted">
                    Single-restaurant constraint: items come from {group.restaurant.name}.
                  </p>
                </div>
                <div className="w-full sm:w-64">
                  <Input
                    id="group-dish-notes"
                    label="Special instructions (optional)"
                    placeholder="e.g. Less spicy"
                    value={dishNotes}
                    onChange={(e) => {
                      setDishNotes(e.target.value);
                    }}
                  />
                </div>
              </div>

              {menuQuery.isLoading ? (
                <LoadingSpinner label="Loading menu…" />
              ) : (menuQuery.data?.items.length ?? 0) === 0 ? (
                <p className="text-xs text-ink-muted">No available dishes found right now.</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {menuQuery.data?.items.map((dish) => (
                    <div
                      key={dish.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-bg p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{dish.name}</p>
                        <p className="text-xs text-ink-muted">
                          ₹{dish.price} · {dish.vegType}
                          {dish.jainFriendly ? ' · Jain' : ''}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        disabled={addItemMutation.isPending || !dish.isOrderable}
                        leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => {
                          addItemMutation.mutate({
                            dishId: dish.id,
                            quantity: 1,
                            ...(dishNotes.trim() ? { notes: dishNotes.trim() } : {}),
                          });
                        }}
                      >
                        Add
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </div>

        {/* Participants & Organizer Checkout */}
        <div className="space-y-6">
          <section className="space-y-3 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-ink">
                Participants ({group.memberCount}/{group.maxParticipants})
              </h2>
            </div>

            <ul className="space-y-2.5">
              {group.members.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-bg px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      {m.displayName} {m.role === 'HOST' ? '· Organizer' : ''}
                    </p>
                    <p className="text-ink-muted tabular-nums">
                      {m.itemCount} items · {formatPaise(m.subtotalPaise)}
                    </p>
                  </div>
                  {group.isHost && m.role === 'MEMBER' && group.status !== 'ORDERED' ? (
                    <button
                      type="button"
                      aria-label={`Remove participant ${m.displayName}`}
                      onClick={() => {
                        removeMemberMutation.mutate(m.userId);
                      }}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-danger hover:bg-danger-soft"
                    >
                      <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <h2 className="font-display text-lg font-bold text-ink">Group checkout</h2>
            {!group.isHost ? (
              <p className="text-xs text-ink-muted">
                Only the group organizer can preview pricing and place the final group order.
              </p>
            ) : group.status === 'ORDERED' || group.status === 'CANCELLED' ? (
              <p className="text-xs text-ink-muted">This group order is closed.</p>
            ) : (
              <>
                <div className="space-y-3">
                  <div>
                    <label htmlFor="group-address" className="text-xs font-semibold text-ink">
                      Delivery address
                    </label>
                    <select
                      id="group-address"
                      aria-label="Delivery address"
                      value={effectiveAddressId}
                      onChange={(e) => {
                        setSelectedAddressId(e.target.value);
                        setPreview(null);
                      }}
                      className="mt-1 h-10 w-full rounded-xl border border-border-strong bg-bg px-3 text-xs text-ink"
                    >
                      <option value="">Select saved address…</option>
                      {addresses.map((addr) => (
                        <option key={addr.id} value={addr.id}>
                          {addr.label} — {addr.line1}, {addr.city}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('COD');
                        setPreview(null);
                      }}
                      className={`h-9 cursor-pointer rounded-xl border text-xs font-semibold ${
                        paymentMethod === 'COD'
                          ? 'border-primary bg-primary-light text-primary'
                          : 'border-border bg-bg text-ink-muted'
                      }`}
                    >
                      Cash on delivery
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('ONLINE_PLACEHOLDER');
                        setPreview(null);
                      }}
                      className={`h-9 cursor-pointer rounded-xl border text-xs font-semibold ${
                        paymentMethod === 'ONLINE_PLACEHOLDER'
                          ? 'border-primary bg-primary-light text-primary'
                          : 'border-border bg-bg text-ink-muted'
                      }`}
                    >
                      Online (placeholder)
                    </button>
                  </div>

                  <Input
                    id="group-coupon-code"
                    label="Coupon code (optional)"
                    placeholder="e.g. WELCOME50"
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      setPreview(null);
                    }}
                  />

                  <Button
                    className="w-full"
                    disabled={
                      !effectiveAddressId ||
                      group.items.length === 0 ||
                      allergenConflicts.length > 0
                    }
                    loading={previewMutation.isPending}
                    onClick={() => {
                      previewMutation.mutate(effectiveAddressId);
                    }}
                  >
                    Review group order
                  </Button>
                </div>

                {checkoutError ? (
                  <p
                    role="alert"
                    className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger"
                  >
                    {checkoutError}
                  </p>
                ) : null}

                {activePreview ? (
                  <div className="space-y-3 rounded-2xl border border-primary/25 bg-bg p-4 text-xs">
                    <div className="space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-ink-muted">Subtotal</span>
                        <span className="font-medium tabular-nums">
                          {formatPaise(activePreview.pricing.subtotalPaise)}
                        </span>
                      </div>
                      {activePreview.pricing.discountPaise > 0 ? (
                        <div className="flex justify-between text-success">
                          <span>Discount</span>
                          <span className="tabular-nums">
                            -{formatPaise(activePreview.pricing.discountPaise)}
                          </span>
                        </div>
                      ) : null}
                      <div className="flex justify-between">
                        <span className="text-ink-muted">Tax</span>
                        <span className="tabular-nums">
                          {formatPaise(activePreview.pricing.taxPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-ink-muted">Delivery</span>
                        <span className="tabular-nums">
                          {formatPaise(activePreview.pricing.deliveryFeePaise)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-border pt-2 text-sm font-bold text-ink">
                        <span>Total</span>
                        <span className="tabular-nums">
                          {formatPaise(activePreview.pricing.totalPaise)}
                        </span>
                      </div>
                    </div>

                    {needsHighValue && !highValueReady ? (
                      <div className="space-y-2 rounded-xl border border-warning/35 bg-warning-soft p-3 text-warning">
                        <p className="flex items-start gap-1.5 font-semibold">
                          <AlertTriangle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          Order exceeds ₹2,000. Explicit high-value confirmation is required.
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          loading={confirmHighValueMutation.isPending}
                          onClick={() => {
                            confirmHighValueMutation.mutate(activePreview.confirmationId);
                          }}
                        >
                          I confirm this high-value order
                        </Button>
                      </div>
                    ) : null}

                    <Button
                      className="w-full"
                      disabled={!highValueReady || placeMutation.isPending}
                      loading={placeMutation.isPending}
                      onClick={() => {
                        placeMutation.mutate({
                          confirmationId: activePreview.confirmationId,
                          highValueConfirmed: highValueReady && needsHighValue,
                        });
                      }}
                    >
                      Confirm & place group order
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
