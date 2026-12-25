import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, FoodCategoryDto, UserProfileDto } from '@twiggy/shared';
import { LoginPage, RegisterPage } from '../pages/AuthPages';
import { OnboardingPage } from '../pages/OnboardingPage';
import { ProfilePage } from '../pages/ProfilePage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-100',
    email: 'ananya@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-25T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-mem-100',
    refreshToken: 'refresh-cookie-only',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

const vegOption = {
  id: 'd-veg',
  code: 'veg',
  label: 'Vegetarian',
  description: 'Plant-based and dairy.',
};

const mockOptions = {
  dietaryPreferences: [
    vegOption,
    { id: 'd-jain', code: 'jain', label: 'Jain', description: 'No root vegetables.' },
  ],
  allergies: [
    { id: 'a-peanut', code: 'peanut', label: 'Peanut', description: 'Peanuts and derivatives.' },
    { id: 'a-dairy', code: 'dairy', label: 'Dairy', description: 'Milk products.' },
  ],
};

const mockCategories: FoodCategoryDto[] = [
  {
    id: 'c-1',
    slug: 'south-indian',
    name: 'South Indian',
    description: null,
    restaurantCount: 15,
    dishCount: 375,
  },
  {
    id: 'c-2',
    slug: 'north-indian',
    name: 'North Indian',
    description: null,
    restaurantCount: 15,
    dishCount: 375,
  },
];

const mockProfile: UserProfileDto = {
  id: 'p-100',
  userId: 'u-100',
  fullName: 'Ananya Rao',
  phone: '+919876543210',
  preferredCity: 'Bengaluru',
  cuisinePreferences: ['South Indian'],
  spicePreference: 3,
  budgetMin: 100,
  budgetMax: 450,
  defaultAddressId: 'addr-1',
  dietaryPreferences: [vegOption],
  allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
  addresses: [
    {
      id: 'addr-1',
      label: 'Home',
      line1: '12 MG Road',
      line2: 'Apt 4B',
      landmark: null,
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      country: 'IN',
      lat: 12.9716,
      lng: 77.5946,
      isDefault: true,
      createdAt: '2026-12-25T00:00:00Z',
      updatedAt: '2026-12-25T00:00:00Z',
    },
  ],
  updatedAt: '2026-12-25T00:00:00Z',
};

function renderWithClient(ui: ReactNode, initialEntry = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: new Date().toISOString() }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function errorResponse(code: string, message: string, status = 400) {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      timestamp: new Date().toISOString(),
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('Phase 8.2 Login & Registration pages', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().clearSession();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('validates login form, toggles password visibility, surfaces API errors, and redirects safely', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        errorResponse('INVALID_CREDENTIALS', 'Invalid email or password.', 401),
      )
      .mockResolvedValueOnce(jsonResponse(mockAuth));

    renderWithClient(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div>Home Destination</div>} />
      </Routes>,
      '/login',
    );

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Password is required.')).toBeInTheDocument();

    const passwordInput = screen.getByLabelText('Password');
    expect(passwordInput).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(passwordInput).toHaveAttribute('type', 'text');

    await user.type(screen.getByLabelText('Email address'), 'ananya@twiggy.local');
    await user.type(passwordInput, 'WrongPass123!');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Invalid email or password.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Home Destination')).toBeInTheDocument();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().needsOnboarding).toBe(false);
    expect(window.localStorage.length).toBe(0);
  });

  it('validates registration password match, strength, terms, and redirects to /onboarding', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(mockAuth, 201));
    globalThis.fetch = fetchSpy;

    renderWithClient(
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/onboarding" element={<div>Onboarding Route</div>} />
      </Routes>,
      '/register',
    );

    await user.type(screen.getByLabelText('Full name'), 'Ananya Rao');
    await user.type(screen.getByLabelText('Email address'), 'ananya@twiggy.local');
    await user.type(screen.getByLabelText('Password'), 'StrongPass!99');
    expect(screen.getByText('Strong')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Confirm password'), 'Mismatch!99');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument();
    expect(
      screen.getByText('Please acknowledge the terms and allergen disclaimer to continue.'),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Confirm password'));
    await user.type(screen.getByLabelText('Confirm password'), 'StrongPass!99');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Onboarding Route')).toBeInTheDocument();
    expect(useAuthStore.getState().needsOnboarding).toBe(true);

    // Ensure strict backend payload omits confirmPassword and termsAccepted
    const rawBody = fetchSpy.mock.calls[0]?.[1]?.body;
    const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as Record<
      string,
      unknown
    >;
    expect(Object.keys(body).sort()).toEqual(['email', 'fullName', 'password']);
  });
});

describe('Phase 8.2 Onboarding & Profile flows', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth, { needsOnboarding: true });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('walks through all 6 onboarding steps and submits dietary, allergy, taste, and address updates', async () => {
    const user = userEvent.setup();
    let currentProfile: UserProfileDto = {
      ...mockProfile,
      dietaryPreferences: [],
      allergies: [],
      addresses: [],
    };

    const fetchSpy = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';

      if (url.endsWith('/preferences/options')) return Promise.resolve(jsonResponse(mockOptions));
      if (url.endsWith('/categories')) return Promise.resolve(jsonResponse(mockCategories));
      if (url.endsWith('/users/me/profile') && method === 'GET') {
        return Promise.resolve(jsonResponse(currentProfile));
      }
      if (url.endsWith('/users/me/dietary-preferences') && method === 'PUT') {
        currentProfile = {
          ...currentProfile,
          dietaryPreferences: [vegOption],
        };
        return Promise.resolve(jsonResponse(currentProfile));
      }
      if (url.endsWith('/users/me/allergies') && method === 'PUT') {
        currentProfile = {
          ...currentProfile,
          allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
        };
        return Promise.resolve(jsonResponse(currentProfile));
      }
      if (url.endsWith('/users/me/profile') && method === 'PATCH') {
        return Promise.resolve(jsonResponse(currentProfile));
      }
      if (url.endsWith('/users/me/addresses') && method === 'POST') {
        return Promise.resolve(jsonResponse(mockProfile.addresses[0], 201));
      }
      return Promise.resolve(errorResponse('NOT_FOUND', `Unhandled ${method} ${url}`, 404));
    });
    globalThis.fetch = fetchSpy;

    renderWithClient(
      <Routes>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="/" element={<div>Dashboard Home</div>} />
      </Routes>,
      '/onboarding',
    );

    // Step 1: Welcome
    expect(await screen.findByText('Welcome, Ananya!')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Get started' }));

    // Step 2: Dietary
    await user.click(await screen.findByRole('button', { name: /Vegetarian/i }));
    await user.click(screen.getByRole('button', { name: 'Save & continue' }));

    // Step 3: Allergies (warning + severity)
    expect(await screen.findByText(/not medical guarantees/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Peanut/i }));
    await user.click(screen.getByRole('button', { name: 'Severe' }));
    await user.click(screen.getByRole('button', { name: 'Save & continue' }));

    // Step 4: Food preferences
    await user.click(await screen.findByRole('button', { name: 'South Indian' }));
    await user.click(screen.getByRole('button', { name: 'Save & continue' }));

    // Step 5: Delivery address
    await user.type(await screen.findByLabelText('Street address'), '12 MG Road');
    await user.click(screen.getByRole('button', { name: 'Save address & continue' }));

    // Step 6: Completion
    expect(await screen.findByText('You’re all set, Ananya!')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Go to Twiggy Genie X' }));
    expect(await screen.findByText('Dashboard Home')).toBeInTheDocument();
    expect(useAuthStore.getState().needsOnboarding).toBe(false);
  });

  it('loads ProfilePage, updates profile details, dietary, allergies, and deletes an address', async () => {
    const user = userEvent.setup();
    let profileState = { ...mockProfile };

    const fetchSpy = vi.fn<typeof fetch>((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';

      if (url.endsWith('/preferences/options')) return Promise.resolve(jsonResponse(mockOptions));
      if (url.endsWith('/categories')) return Promise.resolve(jsonResponse(mockCategories));
      if (url.endsWith('/users/me/profile') && method === 'GET') {
        return Promise.resolve(jsonResponse(profileState));
      }
      if (url.endsWith('/users/me/profile') && method === 'PATCH') {
        const rawBody = init?.body;
        const patch = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as {
          fullName?: string;
        };
        profileState = { ...profileState, fullName: patch.fullName ?? profileState.fullName };
        return Promise.resolve(jsonResponse(profileState));
      }
      if (url.endsWith('/users/me/dietary-preferences') && method === 'PUT') {
        return Promise.resolve(jsonResponse(profileState));
      }
      if (url.endsWith('/users/me/allergies') && method === 'PUT') {
        return Promise.resolve(jsonResponse(profileState));
      }
      if (url.endsWith('/users/me/addresses/addr-1') && method === 'DELETE') {
        profileState = { ...profileState, addresses: [] };
        return Promise.resolve(jsonResponse({ deleted: true }));
      }
      return Promise.resolve(errorResponse('NOT_FOUND', `Unhandled ${method} ${url}`, 404));
    });
    globalThis.fetch = fetchSpy;

    renderWithClient(
      <Routes>
        <Route path="/profile" element={<ProfilePage />} />
      </Routes>,
      '/profile',
    );

    expect(await screen.findByRole('heading', { name: 'Ananya Rao' })).toBeInTheDocument();
    expect(screen.getByText('12 MG Road, Apt 4B')).toBeInTheDocument();

    const nameInput = screen.getByLabelText('Full name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Ananya R.');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Ananya R.' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Save dietary preferences' }));
    await user.click(screen.getByRole('button', { name: 'Save allergies' }));

    await user.click(screen.getByRole('button', { name: 'Remove Home address' }));
    expect(await screen.findByText('No saved addresses yet')).toBeInTheDocument();
  });
});
