import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, MapPin, Navigation, RotateCcw } from 'lucide-react';
import { RestaurantCard } from '../components/domain/cards';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
} from '../components/ui/primitives';
import { SearchBar } from '../components/ui/search-bar';
import { commerceApi } from '../lib/api-client';
import { useDebouncedValue } from '../lib/use-debounce';
import { useFavoriteIdsQuery, useFavoriteMutations } from '../lib/use-favorites';
import { useUserProfileSummary } from '../lib/use-profile';
import { useUiStore } from '../stores/ui-store';

type SortOption = 'rating_desc' | 'rating_asc' | 'name_asc' | 'priceBand_asc' | 'distance_asc';

export function RestaurantsPage() {
  const navigate = useNavigate();
  const pushToast = useUiStore((s) => s.pushToast);
  const { defaultCoords, defaultAddress } = useUserProfileSummary();
  const favoritesQuery = useFavoriteIdsQuery();
  const { toggleRestaurant, isRestaurantBusy } = useFavoriteMutations();

  const [queryInput, setQueryInput] = useState('');
  const [city, setCity] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [minRating, setMinRating] = useState('');
  const [priceBand, setPriceBand] = useState('');
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [nearbyMode, setNearbyMode] = useState(false);
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [sortOption, setSortOption] = useState<SortOption>('rating_desc');
  const [page, setPage] = useState(1);

  const debouncedQuery = useDebouncedValue(queryInput.trim(), 300);
  const activeCoords = geoCoords ?? defaultCoords;

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: ({ signal }) => commerceApi.listCategories(signal),
    staleTime: 10 * 60_000,
  });

  const [sortBy, sortOrder] = sortOption.split('_') as [
    'rating' | 'name' | 'priceBand' | 'distance',
    'asc' | 'desc',
  ];

  const commonParams = {
    q: debouncedQuery || undefined,
    city: city.trim() || undefined,
    cuisine: cuisine || undefined,
    minRating:
      minRating.trim() && Number.isFinite(Number(minRating)) ? Number(minRating) : undefined,
    priceBand: priceBand ? Number(priceBand) : undefined,
    availableOnly: openNowOnly ? true : undefined,
    page,
    limit: 12,
    sortBy: sortBy === 'distance' && !activeCoords ? 'rating' : sortBy,
    sortOrder: sortBy === 'distance' && !activeCoords ? 'desc' : sortOrder,
  };

  const restaurantsQuery = useQuery({
    queryKey: ['restaurants', 'directory', nearbyMode, activeCoords, commonParams],
    queryFn: ({ signal }) =>
      nearbyMode && activeCoords
        ? commerceApi.listNearbyRestaurants(
            { ...commonParams, lat: activeCoords.lat, lng: activeCoords.lng },
            signal,
          )
        : commerceApi.listRestaurants(
            activeCoords
              ? { ...commonParams, lat: activeCoords.lat, lng: activeCoords.lng }
              : commonParams,
            signal,
          ),
    staleTime: 30_000,
  });

  const handleEnableNearby = () => {
    if (nearbyMode) {
      setNearbyMode(false);
      setSortOption('rating_desc');
      setPage(1);
      return;
    }

    if (activeCoords) {
      setNearbyMode(true);
      setSortOption('distance_asc');
      setPage(1);
      return;
    }

    if (!('geolocation' in navigator)) {
      pushToast({
        title: 'Location unavailable',
        description: 'Add coordinates to an address in your profile to rank nearby kitchens.',
        variant: 'info',
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setNearbyMode(true);
        setSortOption('distance_asc');
        setPage(1);
      },
      () => {
        pushToast({
          title: 'Location permission declined',
          description: 'Add address coordinates in Profile to view nearby restaurants.',
          variant: 'error',
        });
      },
    );
  };

  const resetFilters = () => {
    setQueryInput('');
    setCity('');
    setCuisine('');
    setMinRating('');
    setPriceBand('');
    setOpenNowOnly(false);
    setNearbyMode(false);
    setSortOption('rating_desc');
    setPage(1);
  };

  const items = restaurantsQuery.data?.items ?? [];
  const pagination = restaurantsQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Restaurants</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {pagination
              ? `Showing ${items.length} of ${pagination.total} restaurants across India.`
              : 'Browse verified restaurants, live hours, ratings, and delivery estimates.'}
          </p>
        </div>

        <Button
          variant={nearbyMode ? 'primary' : 'outline'}
          size="sm"
          leftIcon={<Navigation className="h-4 w-4" aria-hidden="true" />}
          onClick={handleEnableNearby}
        >
          {nearbyMode ? 'Showing nearby' : 'Nearby restaurants'}
        </Button>
      </div>

      {nearbyMode && defaultAddress && !geoCoords ? (
        <div className="flex items-center gap-2 text-xs text-primary">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            Ranking by distance from your saved <strong>{defaultAddress.label}</strong> address.
          </span>
          <Badge variant="lime">Approximate ETA</Badge>
        </div>
      ) : null}

      <section className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <SearchBar
              value={queryInput}
              onChange={(val) => {
                setQueryInput(val);
                setPage(1);
              }}
              placeholder="Search restaurants by name or description…"
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={resetFilters}
          >
            Reset
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
          <Input
            label="City"
            placeholder="All cities"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setPage(1);
            }}
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="rest-cuisine" className="text-sm font-medium text-ink">
              Cuisine
            </label>
            <select
              id="rest-cuisine"
              value={cuisine}
              onChange={(e) => {
                setCuisine(e.target.value);
                setPage(1);
              }}
              className="h-11 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="">All cuisines</option>
              {(categoriesQuery.data ?? []).map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <Input
            label="Min rating"
            inputMode="decimal"
            placeholder="4.0"
            value={minRating}
            onChange={(e) => {
              setMinRating(e.target.value);
              setPage(1);
            }}
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="rest-price-band" className="text-sm font-medium text-ink">
              Price band
            </label>
            <select
              id="rest-price-band"
              value={priceBand}
              onChange={(e) => {
                setPriceBand(e.target.value);
                setPage(1);
              }}
              className="h-11 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="">Any budget</option>
              <option value="1">₹ (Budget)</option>
              <option value="2">₹₹ (Moderate)</option>
              <option value="3">₹₹₹ (Premium)</option>
              <option value="4">₹₹₹₹ (Fine dining)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="rest-sort" className="text-sm font-medium text-ink">
              Sort by
            </label>
            <select
              id="rest-sort"
              value={sortOption}
              onChange={(e) => {
                setSortOption(e.target.value as SortOption);
                setPage(1);
              }}
              className="h-11 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="rating_desc">Highest rated</option>
              <option value="rating_asc">Lowest rated</option>
              <option value="name_asc">Name (A–Z)</option>
              <option value="priceBand_asc">Price band: low to high</option>
              {activeCoords ? <option value="distance_asc">Nearest first</option> : null}
            </select>
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
          <input
            type="checkbox"
            checked={openNowOnly}
            onChange={(e) => {
              setOpenNowOnly(e.target.checked);
              setPage(1);
            }}
            className="h-4 w-4 rounded border-border-strong accent-primary"
          />
          Show open restaurants only
        </label>
      </section>

      {restaurantsQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-border bg-surface">
              <Skeleton className="h-24 w-full rounded-none" />
              <div className="space-y-2 p-4">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : restaurantsQuery.isError ? (
        <ErrorState
          title="Unable to load restaurants"
          message={
            restaurantsQuery.error instanceof Error
              ? restaurantsQuery.error.message
              : 'Please try again.'
          }
          onRetry={() => {
            void restaurantsQuery.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No restaurants match these filters"
          description="Clear a filter or disable Open Now to see more options."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((restaurant) => (
              <RestaurantCard
                key={restaurant.id}
                restaurant={restaurant}
                isFavorite={favoritesQuery.restaurantIdSet.has(restaurant.id)}
                favoriteBusy={isRestaurantBusy(restaurant.id)}
                onToggleFavorite={toggleRestaurant}
                onOpen={(id) => {
                  void navigate(`/restaurants/${encodeURIComponent(id)}`);
                }}
              />
            ))}
          </div>

          {pagination && pagination.totalPages > 1 ? (
            <nav
              aria-label="Pagination"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3"
            >
              <p className="text-xs text-ink-muted">
                Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong>{' '}
                ({pagination.total} total)
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!pagination.hasPrevPage}
                  leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                  }}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!pagination.hasNextPage}
                  rightIcon={<ChevronRight className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setPage((p) => p + 1);
                  }}
                >
                  Next
                </Button>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
