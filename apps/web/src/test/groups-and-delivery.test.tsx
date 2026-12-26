import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, GroupOrderDetailDto, SimulatedDeliveryDto } from '@twiggy/shared';
import { DeliveryMap } from '../components/domain/DeliveryMap';
import { GroupDetailPage } from '../pages/GroupDetailPage';
import { GroupsPage } from '../pages/GroupsPage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-host-93',
    email: 'host@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-host-93',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

function getUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function jsonRes(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: '2026-12-26T10:00:00.000Z' }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

const sampleGroup: GroupOrderDetailDto = {
  id: 'grp-1',
  code: 'AB3K9P2Q',
  invitePath: '/groups?join=AB3K9P2Q',
  title: 'Team Lunch',
  status: 'OPEN',
  hostUserId: 'u-host-93',
  isHost: true,
  maxParticipants: 6,
  memberCount: 2,
  itemCount: 2,
  combinedSubtotalPaise: 42000,
  expiresAt: '2026-12-26T14:00:00.000Z',
  isExpired: false,
  orderId: null,
  restaurant: {
    id: 'R001',
    name: 'Spice Route Kitchen',
    city: 'Bengaluru',
    cuisine: 'South Indian',
    isCurrentlyOpen: true,
  },
  createdAt: '2026-12-26T10:00:00.000Z',
  updatedAt: '2026-12-26T10:00:00.000Z',
  members: [
    {
      id: 'm1',
      userId: 'u-host-93',
      role: 'HOST',
      displayName: 'Asha',
      joinedAt: '2026-12-26T10:00:00.000Z',
      itemCount: 1,
      subtotalPaise: 21000,
      dietaryCodes: ['veg'],
      allergyCodes: [],
    },
    {
      id: 'm2',
      userId: 'u-guest-93',
      role: 'MEMBER',
      displayName: 'Vikram',
      joinedAt: '2026-12-26T10:05:00.000Z',
      itemCount: 1,
      subtotalPaise: 21000,
      dietaryCodes: ['veg'],
      allergyCodes: ['peanut'],
    },
  ],
  items: [
    {
      id: 'gi-1',
      groupOrderId: 'grp-1',
      userId: 'u-host-93',
      memberDisplayName: 'Asha',
      dishId: 'D0001',
      dishName: 'Masala Dosa',
      quantity: 1,
      unitPricePaise: 21000,
      lineTotalPaise: 21000,
      vegType: 'VEG',
      jainFriendly: true,
      allergens: [],
      isAvailable: true,
      isOrderable: true,
      notes: 'Less oil',
      createdAt: '2026-12-26T10:02:00.000Z',
      updatedAt: '2026-12-26T10:02:00.000Z',
    },
  ],
  safetyWarnings: [],
  checkoutPreview: null,
};

describe('Phase 9.3 — Group Ordering & Delivery Visualization UI', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
  });

  it('renders GroupsPage with prefilled invite code and lists user groups', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getUrl(input);
        if (url.includes('/groups')) {
          return Promise.resolve(jsonRes([sampleGroup]));
        }
        if (url.includes('/restaurants')) {
          return Promise.resolve(
            jsonRes({
              items: [sampleGroup.restaurant],
              pagination: {
                page: 1,
                limit: 50,
                total: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        return Promise.resolve(jsonRes({}));
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/groups?join=AB3K9P2Q']}>
          <Routes>
            <Route path="/groups" element={<GroupsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Team Lunch')).toBeInTheDocument();
    expect(screen.getByLabelText('Invitation code')).toHaveValue('AB3K9P2Q');
  });

  it('blocks organizer checkout when a participant allergy conflict exists', async () => {
    const conflictGroup: GroupOrderDetailDto = {
      ...sampleGroup,
      safetyWarnings: [
        {
          dishId: 'D0009',
          dishName: 'Peanut Chutney Bowl',
          severity: 'ALLERGEN_CONFLICT',
          code: 'ALLERGEN_PEANUT',
          reason: 'Contains catalog allergen "peanut".',
          affectedUserId: 'u-guest-93',
          affectedUserName: 'Vikram',
        },
      ],
    };

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getUrl(input);
        if (url.includes('/users/me/profile')) {
          return Promise.resolve(
            jsonRes({
              id: 'p1',
              userId: 'u-host-93',
              email: 'host@twiggy.local',
              role: 'CUSTOMER',
              fullName: 'Asha',
              phone: null,
              preferredCity: 'Bengaluru',
              cuisinePreferences: [],
              spicePreference: 2,
              budgetMin: null,
              budgetMax: null,
              defaultAddressId: 'addr-1',
              dietaryPreferences: [],
              allergies: [],
              addresses: [
                {
                  id: 'addr-1',
                  label: 'Office',
                  line1: '100 MG Road',
                  line2: null,
                  landmark: null,
                  city: 'Bengaluru',
                  state: 'KA',
                  postalCode: '560001',
                  country: 'India',
                  lat: 12.97,
                  lng: 77.59,
                  isDefault: true,
                },
              ],
              createdAt: '2026-12-26T00:00:00Z',
              updatedAt: '2026-12-26T00:00:00Z',
            }),
          );
        }
        if (url.includes('/menu')) {
          return Promise.resolve(
            jsonRes({
              items: [],
              pagination: {
                page: 1,
                limit: 30,
                total: 0,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            }),
          );
        }
        if (url.includes('/groups/grp-1')) {
          return Promise.resolve(jsonRes(conflictGroup));
        }
        return Promise.resolve(jsonRes({}));
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/groups/grp-1']}>
          <Routes>
            <Route path="/groups/:groupId" element={<GroupDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('AB3K9P2Q')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/Vikram/i);
    expect(screen.getByRole('button', { name: 'Review group order' })).toBeDisabled();
  });

  it('renders simulated delivery progress, disclaimer, and handles missing coordinates cleanly', async () => {
    const user = userEvent.setup();
    const sim: SimulatedDeliveryDto = {
      isSimulated: true,
      movementState: 'IN_TRANSIT',
      progressPercent: 60,
      remainingMinutes: 8,
      hasCoordinates: false,
      destinationApproximated: false,
      restaurantLocation: null,
      destinationLocation: null,
      riderLocation: null,
      routeWaypoints: [],
      startedAt: '2026-12-26T10:00:00.000Z',
      checkedAt: '2026-12-26T10:12:00.000Z',
      disclaimer:
        'Simulated delivery route and rider movement computed from order status timestamps. No live GPS tracking is used.',
    };

    render(
      <DeliveryMap
        simulation={sim}
        restaurantName="Spice Route Kitchen"
        destinationCity="Bengaluru"
      />,
    );
    expect(screen.getByText('Simulated · Not live GPS')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Simulated delivery progress' }),
    ).toHaveAttribute('aria-valuenow', '60');
    expect(screen.getByText(/8 min remaining/i)).toBeInTheDocument();
    expect(screen.getByTestId('delivery-route-fallback')).toBeInTheDocument();
    expect(screen.getByText(/No live GPS tracking/i)).toBeInTheDocument();
    await user.click(screen.getByText('Simulated rider'));
  });
});
