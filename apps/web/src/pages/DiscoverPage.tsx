import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Lock, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { FoodCard, RestaurantCard } from '../components/domain/cards';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSpinner,
} from '../components/ui/primitives';
import { SearchBar } from '../components/ui/search-bar';
import { commerceApi, usersApi } from '../lib/api-client';
import { useDebouncedValue } from '../lib/use-debounce';
import { useFavoriteIdsQuery, useFavoriteMutations } from '../lib/use-favorites';
import { useUserProfileSummary } from '../lib/use-profile';
import { cn } from '../lib/cn';

type DishSortOption = 'rating_desc' | 'price_asc' | 'price_desc' | 'prepMinutes_asc';

export function DiscoverPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { savedAllergyCodes, defaultCoords } = useUserProfileSummary();
  const favoritesQuery = useFavoriteIdsQuery();
  const { toggleDish, toggleRestaurant, isDishBusy, isRestaurantBusy } = useFavoriteMutations();

  const [queryInput, setQueryInput] = useState(searchParams.get('q') ?? '');
  const [city, setCity] = useState(searchParams.get('city') ?? '');
  const [cuisine, setCuisine] = useState(searchParams.get('cuisine') ?? '');
  const [vegType, setVegType] = useState(searchParams.get('vegType') ?? '');
  const [jainOnly, setJainOnly] = useState(searchParams.get('jain') === 'true');
  const [maxPrice, setMaxPrice] = useState(searchParams.get('maxPrice') ?? '');
  const [minRating, setMinRating] = useState(searchParams.get('minRating') ?? '');
  const [maxSpice, setMaxSpice] = useState(searchParams.get('maxSpice') ?? '');
  const [maxDelivery, setMaxDelivery] = useState(searchParams.get('maxDelivery') ?? '');
  const [availableOnly, setAvailableOnly] = useState(searchParams.get('availableOnly') === 'true');
  const [extraAllergens, setExtraAllergens] = useState<string[]>([]);
  const [sortOption, setSortOption] = useState<DishSortOption>('rating_desc');
  const [showFilters, setShowFilters] = useState(false);

  const debouncedQuery = useDebouncedValue(queryInput.trim(), 300);

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: ({ signal }) => commerceApi.listCategories(signal),
    staleTime: 10 * 60_000,
  });

  const optionsQuery = useQuery({
    queryKey: ['preferences-options'],
    queryFn: ({ signal }) => usersApi.getPreferenceOptions(signal),
    staleTime: 10 * 60_000,
  });

  // Saved allergy exclusions are always enforced and cannot be removed by user filters.
  const effectiveExcludedAllergens = useMemo(
    () => Array.from(new Set([...savedAllergyCodes, ...extraAllergens])).sort(),
    [savedAllergyCodes, extraAllergens],
  );

  const syncUrlParams = (nextQ: string, nextCuisine: string) => {
    const next = new URLSearchParams();
    if (nextQ) next.set('q', nextQ);
    if (nextCuisine) next.set('cuisine', nextCuisine);
    if (city) next.set('city', city);
    if (availableOnly) next.set('availableOnly', 'true');
    setSearchParams(next, { replace: true });
  };

  const parsedMaxPrice =
    maxPrice.trim() && Number.isInteger(Number(maxPrice)) ? Number(maxPrice) : undefined;
  const parsedMinRating =
    minRating.trim() && Number.isFinite(Number(minRating)) ? Number(minRating) : undefined;
  const parsedMaxSpice =
    maxSpice.trim() && Number.isInteger(Number(maxSpice)) ? Number(maxSpice) : undefined;
  const parsedMaxDelivery =
    maxDelivery.trim() && Number.isInteger(Number(maxDelivery)) ? Number(maxDelivery) : undefined;

  const baseSearchParams = {
    q: debouncedQuery || undefined,
    city: city.trim() || undefined,
    cuisine: cuisine || undefined,
    vegType: vegType || undefined,
    jainFriendly: jainOnly ? true : undefined,
    minRating: parsedMinRating,
    maxPrice: parsedMaxPrice,
    excludeAllergens:
      effectiveExcludedAllergens.length > 0 ? effectiveExcludedAllergens.join(',') : undefined,
    availableOnly: availableOnly ? true : undefined,
    lat: defaultCoords?.lat,
    lng: defaultCoords?.lng,
    limit: 20,
  };

  const searchQuery = useQuery({
    queryKey: ['search', baseSearchParams],
    queryFn: ({ signal }) => commerceApi.search(baseSearchParams, signal),
    staleTime: 30_000,
  });

  // Backend /search does not accept spiceLevel or sortBy directly; use /dishes when either is customized.
  const useDishSortOverride = parsedMaxSpice !== undefined || sortOption !== 'rating_desc';
  const [dishSortBy, dishSortOrder] = sortOption.split('_') as [
    'rating' | 'price' | 'prepMinutes',
    'asc' | 'desc',
  ];

  const dishesOverrideQuery = useQuery({
    queryKey: [
      'dishes',
      'discover-override',
      baseSearchParams,
      parsedMaxSpice,
      dishSortBy,
      dishSortOrder,
    ],
    enabled: useDishSortOverride,
    queryFn: ({ signal }) =>
      commerceApi.listDishes(
        {
          q: debouncedQuery || undefined,
          city: city.trim() || undefined,
          cuisine: cuisine || undefined,
          vegType: vegType || undefined,
          jainFriendly: jainOnly ? true : undefined,
          minRating: parsedMinRating,
          maxPrice: parsedMaxPrice,
          maxSpiceLevel: parsedMaxSpice,
          excludeAllergens:
            effectiveExcludedAllergens.length > 0
              ? effectiveExcludedAllergens.join(',')
              : undefined,
          availableOnly: availableOnly ? true : undefined,
          sortBy: dishSortBy,
          sortOrder: dishSortOrder,
          limit: 24,
        },
        signal,
      ),
    staleTime: 30_000,
  });

  const restaurantsOverrideQuery = useQuery({
    queryKey: ['restaurants', 'discover-eta', baseSearchParams, parsedMaxDelivery],
    enabled: parsedMaxDelivery !== undefined,
    queryFn: ({ signal }) =>
      commerceApi.listRestaurants(
        {
          q: debouncedQuery || undefined,
          city: city.trim() || undefined,
          cuisine: cuisine || undefined,
          minRating: parsedMinRating,
          availableOnly: availableOnly ? true : undefined,
          maxDeliveryMinutes: parsedMaxDelivery,
          vegOnly: vegType === 'VEG' ? true : undefined,
          jainOnly: jainOnly ? true : undefined,
          lat: defaultCoords?.lat,
          lng: defaultCoords?.lng,
          limit: 12,
        },
        signal,
      ),
    staleTime: 30_000,
  });

  const dishes = useDishSortOverride
    ? (dishesOverrideQuery.data?.items ?? [])
    : (searchQuery.data?.dishes.items ?? []);
  const restaurants =
    parsedMaxDelivery !== undefined
      ? (restaurantsOverrideQuery.data?.items ?? [])
      : (searchQuery.data?.restaurants.items ?? []);

  const isLoading =
    searchQuery.isLoading ||
    (useDishSortOverride && dishesOverrideQuery.isLoading) ||
    (parsedMaxDelivery !== undefined && restaurantsOverrideQuery.isLoading);
  const isError =
    searchQuery.isError ||
    (useDishSortOverride && dishesOverrideQuery.isError) ||
    (parsedMaxDelivery !== undefined && restaurantsOverrideQuery.isError);

  const resetFilters = () => {
    setQueryInput('');
    setCity('');
    setCuisine('');
    setVegType('');
    setJainOnly(false);
    setMaxPrice('');
    setMinRating('');
    setMaxSpice('');
    setMaxDelivery('');
    setAvailableOnly(false);
    setExtraAllergens([]);
    setSortOption('rating_desc');
    setSearchParams({}, { replace: true });
  };

  const toggleExtraAllergen = (code: string) => {
    if (savedAllergyCodes.includes(code)) return;
    setExtraAllergens((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  };

  const applied = searchQuery.data?.appliedFilters;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Discover</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Natural-language and structured search across restaurants and 3,000 dishes.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<SlidersHorizontal className="h-4 w-4" aria-hidden="true" />}
          onClick={() => {
            setShowFilters((prev) => !prev);
          }}
        >
          {showFilters ? 'Hide filters' : 'Filters'}
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1">
          <SearchBar
            value={queryInput}
            onChange={(val) => {
              setQueryInput(val);
            }}
            onSubmit={(val) => {
              syncUrlParams(val.trim(), cuisine);
            }}
            placeholder='Try "Find vegetarian restaurants in Chennai" or "paneer under ₹250"'
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={resetFilters}
        >
          Reset all
        </Button>
      </div>

      {savedAllergyCodes.length > 0 ? (
        <div
          role="note"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-2.5 text-xs text-warning"
        >
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="font-semibold">Saved allergy exclusions enforced:</span>
          {savedAllergyCodes.map((code) => (
            <Badge key={code} variant="warning">
              No {code.replace('_', ' ')}
            </Badge>
          ))}
        </div>
      ) : null}

      <section
        aria-label="Search filters"
        className={cn(
          'space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]',
          showFilters ? 'block' : 'hidden lg:block',
        )}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="City"
            placeholder="e.g. Bengaluru, Chennai"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
            }}
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-cuisine" className="text-sm font-medium text-ink">
              Cuisine
            </label>
            <select
              id="discover-cuisine"
              value={cuisine}
              onChange={(e) => {
                setCuisine(e.target.value);
                syncUrlParams(queryInput.trim(), e.target.value);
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

          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-diet" className="text-sm font-medium text-ink">
              Dietary type
            </label>
            <select
              id="discover-diet"
              value={vegType}
              onChange={(e) => {
                setVegType(e.target.value);
              }}
              className="h-11 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="">All</option>
              <option value="VEG">Vegetarian</option>
              <option value="EGG">Eggetarian</option>
              <option value="NONVEG">Non-Vegetarian</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-sort" className="text-sm font-medium text-ink">
              Sort dishes
            </label>
            <select
              id="discover-sort"
              value={sortOption}
              onChange={(e) => {
                setSortOption(e.target.value as DishSortOption);
              }}
              className="h-11 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <option value="rating_desc">Highest rated</option>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
              <option value="prepMinutes_asc">Fastest prep</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="Max price (₹)"
            inputMode="numeric"
            placeholder="250"
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value);
            }}
          />
          <Input
            label="Min rating"
            inputMode="decimal"
            placeholder="4.0"
            value={minRating}
            onChange={(e) => {
              setMinRating(e.target.value);
            }}
          />
          <Input
            label="Max spice (0–5)"
            inputMode="numeric"
            placeholder="3"
            value={maxSpice}
            onChange={(e) => {
              setMaxSpice(e.target.value);
            }}
          />
          <Input
            label="Max delivery (min)"
            inputMode="numeric"
            placeholder="40"
            value={maxDelivery}
            onChange={(e) => {
              setMaxDelivery(e.target.value);
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
            <input
              type="checkbox"
              checked={jainOnly}
              onChange={(e) => {
                setJainOnly(e.target.checked);
              }}
              className="h-4 w-4 rounded border-border-strong accent-primary"
            />
            Jain-friendly only
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
            <input
              type="checkbox"
              checked={availableOnly}
              onChange={(e) => {
                setAvailableOnly(e.target.checked);
              }}
              className="h-4 w-4 rounded border-border-strong accent-primary"
            />
            Open & available only
          </label>
        </div>

        {(optionsQuery.data?.allergies.length ?? 0) > 0 ? (
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-xs font-medium text-ink-muted">Exclude allergens</p>
            <div className="flex flex-wrap gap-2">
              {optionsQuery.data?.allergies.map((opt) => {
                const locked = savedAllergyCodes.includes(opt.code.toLowerCase());
                const active = locked || extraAllergens.includes(opt.code.toLowerCase());
                return (
                  <button
                    key={opt.code}
                    type="button"
                    disabled={locked}
                    aria-pressed={active}
                    onClick={() => {
                      toggleExtraAllergen(opt.code.toLowerCase());
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      locked
                        ? 'cursor-not-allowed border-warning bg-warning-soft text-warning'
                        : active
                          ? 'cursor-pointer border-warning bg-warning text-white'
                          : 'cursor-pointer border-border-strong bg-surface text-ink-muted hover:bg-surface-muted',
                    )}
                  >
                    {locked ? <Lock className="h-3 w-3" aria-hidden="true" /> : null}
                    No {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>

      {applied &&
      (applied.city ||
        applied.cuisine ||
        applied.vegType ||
        applied.jainFriendly ||
        applied.maxPrice !== null) ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          <span className="font-medium">Parsed filters:</span>
          {applied.city ? <Badge variant="primary">City: {applied.city}</Badge> : null}
          {applied.cuisine ? <Badge variant="primary">Cuisine: {applied.cuisine}</Badge> : null}
          {applied.vegType ? <Badge variant="success">{applied.vegType}</Badge> : null}
          {applied.jainFriendly ? <Badge variant="lime">Jain</Badge> : null}
          {applied.maxPrice !== null ? (
            <Badge variant="accent">Under ₹{applied.maxPrice}</Badge>
          ) : null}
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex min-h-[260px] items-center justify-center">
          <LoadingSpinner label="Searching restaurants & dishes…" />
        </div>
      ) : isError ? (
        <ErrorState
          title="Search failed"
          message="Unable to fetch results right now. Please retry."
          onRetry={() => {
            void searchQuery.refetch();
            if (useDishSortOverride) void dishesOverrideQuery.refetch();
            if (parsedMaxDelivery !== undefined) void restaurantsOverrideQuery.refetch();
          }}
        />
      ) : restaurants.length === 0 && dishes.length === 0 ? (
        <EmptyState
          title="No matches found"
          description="Try broadening your search terms or clearing a filter."
        />
      ) : (
        <div className="space-y-8">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-ink">
                Restaurants ({restaurants.length})
              </h2>
            </div>
            {restaurants.length === 0 ? (
              <p className="text-sm text-ink-muted">No restaurants matched your current filters.</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {restaurants.map((r) => (
                  <RestaurantCard
                    key={r.id}
                    restaurant={r}
                    isFavorite={favoritesQuery.restaurantIdSet.has(r.id)}
                    favoriteBusy={isRestaurantBusy(r.id)}
                    onToggleFavorite={toggleRestaurant}
                    onOpen={(id) => {
                      void navigate(`/restaurants/${encodeURIComponent(id)}`);
                    }}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-ink">Dishes ({dishes.length})</h2>
            </div>
            {dishes.length === 0 ? (
              <p className="text-sm text-ink-muted">No dishes matched your current filters.</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {dishes.map((dish) => (
                  <FoodCard
                    key={dish.id}
                    dish={dish}
                    isFavorite={favoritesQuery.dishIdSet.has(dish.id)}
                    favoriteBusy={isDishBusy(dish.id)}
                    onToggleFavorite={toggleDish}
                    onOpen={(dishId) => {
                      void navigate(`/dishes/${encodeURIComponent(dishId)}`);
                    }}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <div
        role="note"
        className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-xs text-warning"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Allergen exclusions filter based on catalog records only and do not guarantee medical
          safety or allergen-free preparation.
        </p>
      </div>
    </div>
  );
}
