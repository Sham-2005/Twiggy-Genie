import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, Store, UserPlus, Users } from 'lucide-react';
import { ApiClientError, commerceApi, groupsApi } from '../lib/api-client';
import { formatPaise } from '../lib/use-cart';
import { useUiStore } from '../stores/ui-store';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSpinner,
} from '../components/ui/primitives';

export function GroupsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const pushToast = useUiStore((s) => s.pushToast);

  const [joinCode, setJoinCode] = useState(searchParams.get('join') ?? '');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [restaurantId, setRestaurantId] = useState('');
  const [groupTitle, setGroupTitle] = useState('');
  const [maxParticipants, setMaxParticipants] = useState('6');
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    const prefill = searchParams.get('join');
    if (prefill) setJoinCode(prefill.toUpperCase());
  }, [searchParams]);

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: ({ signal }) => groupsApi.list(signal),
    staleTime: 15_000,
  });

  const restaurantsQuery = useQuery({
    queryKey: ['restaurants', 'open-for-groups'],
    queryFn: ({ signal }) =>
      commerceApi.listRestaurants({ availableOnly: true, limit: 50, page: 1 }, signal),
    staleTime: 60_000,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      groupsApi.create({
        restaurantId,
        ...(groupTitle.trim() ? { title: groupTitle.trim() } : {}),
        maxParticipants: Math.max(2, Math.min(25, Number(maxParticipants) || 6)),
        expiresInMinutes: 120,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      pushToast({
        title: 'Group order created',
        description: `Invite code: ${created.code}`,
        variant: 'success',
      });
      void navigate(`/groups/${encodeURIComponent(created.id)}`);
    },
    onError: (err) => {
      setCreateError(err instanceof ApiClientError ? err.message : 'Unable to create group order.');
    },
  });

  const joinMutation = useMutation({
    mutationFn: (code: string) => groupsApi.join(code),
    onSuccess: (joined) => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      pushToast({
        title: 'Joined group order',
        description: `Welcome to ${joined.title ?? joined.restaurant.name}.`,
        variant: 'success',
      });
      void navigate(`/groups/${encodeURIComponent(joined.id)}`);
    },
    onError: (err) => {
      setJoinError(err instanceof ApiClientError ? err.message : 'Unable to join group order.');
    },
  });

  const handleCreate = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!restaurantId) {
      setCreateError('Please select an open restaurant first.');
      return;
    }
    setCreateError(null);
    createMutation.mutate();
  };

  const handleJoin = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setJoinError('Enter a valid invitation code.');
      return;
    }
    setJoinError(null);
    joinMutation.mutate(cleaned);
  };

  return (
    <div className="space-y-8">
      <section className="rounded-3xl bg-primary px-6 py-8 text-white shadow-[var(--shadow-card)] sm:px-8">
        <Badge variant="lime">Group ordering</Badge>
        <h1 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          Order together, check out safely.
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-white/80">
          Invite friends with a unique code to build a shared single-restaurant cart. Dietary and
          allergy checks run for every participant, and only the organizer can place the final
          order.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Create group */}
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Start a group order</h2>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="group-restaurant" className="text-xs font-semibold text-ink">
              Open restaurant
            </label>
            <select
              id="group-restaurant"
              aria-label="Select restaurant for group order"
              value={restaurantId}
              onChange={(e) => {
                setRestaurantId(e.target.value);
              }}
              className="h-11 w-full rounded-xl border border-border-strong bg-bg px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="">Choose an open restaurant…</option>
              {(restaurantsQuery.data?.items ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.city} ({r.cuisine})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                id="group-name"
                label="Group name (optional)"
                placeholder="e.g. Friday Team Lunch"
                value={groupTitle}
                onChange={(e) => {
                  setGroupTitle(e.target.value);
                }}
              />
            </div>
            <Input
              id="group-max-participants"
              label="Max people"
              type="number"
              min={2}
              max={25}
              value={maxParticipants}
              onChange={(e) => {
                setMaxParticipants(e.target.value);
              }}
            />
          </div>

          {createError ? (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
              {createError}
            </p>
          ) : null}

          <Button
            type="submit"
            loading={createMutation.isPending}
            leftIcon={<Users className="h-4 w-4" aria-hidden="true" />}
          >
            Create group order
          </Button>
        </form>

        {/* Join group */}
        <form
          onSubmit={handleJoin}
          className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Join with invite code</h2>
          </div>
          <p className="text-xs text-ink-muted">
            Paste the invitation code shared by the group organizer. Sign-in is required for every
            participant.
          </p>
          <Input
            id="group-invite-code"
            label="Invitation code"
            placeholder="e.g. AB3K9P2Q"
            value={joinCode}
            onChange={(e) => {
              setJoinCode(e.target.value.toUpperCase());
            }}
          />
          {joinError ? (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
              {joinError}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="secondary"
            loading={joinMutation.isPending}
            leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
          >
            Join group
          </Button>
        </form>
      </div>

      {/* My Groups */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-xl font-bold text-ink">Your group orders</h2>
        </div>

        {groupsQuery.isLoading ? (
          <div className="flex justify-center py-8">
            <LoadingSpinner label="Loading group orders…" />
          </div>
        ) : groupsQuery.isError ? (
          <ErrorState
            title="Unable to load group orders"
            message={
              groupsQuery.error instanceof ApiClientError
                ? groupsQuery.error.message
                : 'Please try again.'
            }
            onRetry={() => {
              void groupsQuery.refetch();
            }}
          />
        ) : (groupsQuery.data?.length ?? 0) === 0 ? (
          <EmptyState
            title="No group orders yet"
            description="Create a group above or enter an invitation code to join one."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {groupsQuery.data?.map((group) => (
              <Link
                key={group.id}
                to={`/groups/${encodeURIComponent(group.id)}`}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] transition-colors hover:border-primary"
              >
                <div className="space-y-2">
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
                    {group.isHost ? <Badge variant="neutral">Organizer</Badge> : null}
                    {group.isExpired && group.status === 'OPEN' ? (
                      <Badge variant="danger">Expired</Badge>
                    ) : null}
                  </div>
                  <h3 className="font-display text-lg font-bold text-ink">
                    {group.title ?? group.restaurant.name}
                  </h3>
                  <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                    <Store className="h-3.5 w-3.5" aria-hidden="true" />
                    {group.restaurant.name} · {group.restaurant.city}
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                  <span className="text-ink-muted">
                    {group.memberCount}/{group.maxParticipants} people · {group.itemCount} items
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-primary">
                    {formatPaise(group.combinedSubtotalPaise)}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
