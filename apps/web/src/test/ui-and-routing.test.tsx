import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import { FoodCard, RestaurantCard } from '../components/domain/cards';
import {
  AllergenWarning,
  DietaryBadge,
  PriceDisplay,
  RatingDisplay,
} from '../components/domain/food-display';
import { ErrorBoundary } from '../components/layout/ErrorBoundary';
import { Button, Input, SafeImage } from '../components/ui/primitives';
import { SearchBar } from '../components/ui/search-bar';
import { NotFoundPage, PlaceholderPage } from '../pages/PlaceholderPage';
import { ProtectedRoute } from '../router/guards';
import { useAuthStore } from '../stores/auth-store';

function BrokenChild(): ReactNode {
  throw new Error('Boom render failure');
}

const sampleDish: DishDto = {
  id: 'D0001',
  restaurantId: 'R001',
  restaurantName: 'Chaat Hub 1',
  restaurantCity: 'Bengaluru',
  restaurantCuisine: 'South Indian',
  categoryId: null,
  name: 'Mysore Masala Dosa',
  description: null,
  imageUrl: null,
  price: 343,
  currency: 'INR',
  vegType: 'VEG',
  jainFriendly: false,
  spiceLevel: 4,
  prepMinutes: 10,
  rating: 4.1,
  isAvailable: true,
  isOrderable: true,
  ingredients: [],
  allergens: [{ code: 'peanut', label: 'Peanut' }],
  allergenDataSource: 'catalog-record',
  allergenDisclaimer: 'Catalog data only.',
};

const sampleRestaurant: RestaurantSummaryDto = {
  id: 'R001',
  name: 'Chaat Hub 1',
  city: 'Bengaluru',
  cuisine: 'South Indian',
  description: 'South Indian favourites in Bengaluru, cooked fresh.',
  lat: 13.04,
  lng: 77.61,
  rating: 4.7,
  openHoursRaw: '10:00-23:00',
  isOpen: true,
  isCurrentlyOpen: true,
  priceBand: 2,
  categoryId: null,
  avgPrepMinutes: 18,
  deliveryEstimate: null,
};

describe('Protected routing & error boundary', () => {
  it('redirects unauthenticated users to /login and allows authenticated users through', () => {
    useAuthStore.setState({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isInitialized: true,
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/discover']}>
        <Routes>
          <Route path="/login" element={<div>Login View</div>} />
          <Route element={<ProtectedRoute />}>
            <Route
              path="/discover"
              element={
                <PlaceholderPage
                  title="Discover"
                  description="Foundation view"
                  routePath="/discover"
                />
              }
            />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Login View')).toBeInTheDocument();
    unmount();

    useAuthStore.setState({
      user: {
        id: 'u-1',
        email: 'user@twiggy.local',
        role: 'CUSTOMER',
        isActive: true,
        createdAt: '2026-12-25T00:00:00Z',
        lastLoginAt: null,
      },
      accessToken: 'tok',
      isAuthenticated: true,
      isInitialized: true,
    });

    render(
      <MemoryRouter initialEntries={['/discover']}>
        <Routes>
          <Route path="/login" element={<div>Login View</div>} />
          <Route element={<ProtectedRoute />}>
            <Route
              path="/discover"
              element={
                <PlaceholderPage
                  title="Discover"
                  description="Foundation view"
                  routePath="/discover"
                />
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Discover' })).toBeInTheDocument();
  });

  it('catches rendering exceptions in ErrorBoundary and renders accessible fallback', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <BrokenChild />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Unable to display this view')).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe('Reusable UI & domain components', () => {
  it('renders accessible Button, Input, SearchBar, badges, and SafeImage fallback', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onChange = vi.fn();

    render(
      <div>
        <Button>Save preferences</Button>
        <Input label="City" name="city" error="City is required" />
        <SearchBar value="Dosa" onChange={onChange} onSubmit={onSubmit} />
        <PriceDisplay rupees={343} />
        <RatingDisplay rating={4.7} />
        <DietaryBadge vegType="VEG" jainFriendly />
        <AllergenWarning allergens={[{ code: 'peanut', label: 'Peanut' }]} />
        <SafeImage src={null} alt="Missing dish photo" />
      </div>,
    );

    expect(screen.getByRole('button', { name: 'Save preferences' })).toBeInTheDocument();
    expect(screen.getByLabelText('City')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('₹343')).toBeInTheDocument();
    expect(screen.getByText('4.7')).toBeInTheDocument();
    expect(screen.getByText('Veg')).toBeInTheDocument();
    expect(screen.getByText('Jain')).toBeInTheDocument();
    expect(screen.getByText('Contains: Peanut')).toBeInTheDocument();
    expect(screen.getByText('No catalog image')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('renders FoodCard and RestaurantCard with callbacks', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const onOpenRest = vi.fn();

    render(
      <div>
        <FoodCard dish={sampleDish} onAdd={onAdd} />
        <RestaurantCard restaurant={sampleRestaurant} onOpen={onOpenRest} />
      </div>,
    );

    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledWith('D0001');

    await user.click(screen.getByRole('heading', { name: 'Chaat Hub 1' }));
    expect(onOpenRest).toHaveBeenCalledWith('R001');
  });
});
