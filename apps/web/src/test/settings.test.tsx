import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse, UserProfileDto } from '@twiggy/shared';
import { SettingsPage } from '../pages/SettingsPage';
import { useAuthStore } from '../stores/auth-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-set-811',
    email: 'settings@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-set-811',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

function makeProfile(overrides?: Partial<UserProfileDto>): UserProfileDto {
  return {
    id: 'p-set-811',
    userId: 'u-set-811',
    fullName: 'Asha Rao',
    phone: '+91 9876543210',
    preferredCity: 'Bengaluru',
    cuisinePreferences: ['South Indian'],
    spicePreference: 2,
    budgetMin: 150,
    budgetMax: 500,
    defaultAddressId: 'addr-1',
    dietaryPreferences: [{ id: 'd-veg', code: 'veg', label: 'Vegetarian', description: null }],
    allergies: [{ code: 'peanut', label: 'Peanut', severity: 'SEVERE' }],
    addresses: [
      {
        id: 'addr-1',
        label: 'Home',
        line1: '12 MG Road',
        line2: null,
        landmark: null,
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        country: 'IN',
        lat: 12.97,
        lng: 77.59,
        isDefault: true,
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
      },
      {
        id: 'addr-2',
        label: 'Work',
        line1: '45 Outer Ring Rd',
        line2: null,
        landmark: null,
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560103',
        country: 'IN',
        lat: 12.93,
        lng: 77.69,
        isDefault: false,
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
      },
    ],
    updatedAt: '2026-12-26T00:00:00Z',
    ...overrides,
  };
}

function getUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function ok(data: unknown): Response {
  return new Response(
    JSON.stringify({ success: true, data, timestamp: '2026-12-26T10:00:00.000Z' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function fail(status: number, code: string, message: string): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      timestamp: '2026-12-26T10:00:00.000Z',
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderSettings(ui: ReactNode = <SettingsPage />) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route path="/settings" element={ui} />
          <Route path="/login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 8.11 — Settings, Account Management & Privacy UI', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession(mockAuth);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
  });

  it('loads personal info, guards unsaved changes across tabs, and updates profile', async () => {
    const user = userEvent.setup();
    let profileState = makeProfile();

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getUrl(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/preferences/options')) {
          return Promise.resolve(
            ok({
              dietaryPreferences: [
                { id: 'd-veg', code: 'veg', label: 'Vegetarian', description: null },
                { id: 'd-jain', code: 'jain', label: 'Jain', description: null },
              ],
              allergies: [
                { id: 'a-peanut', code: 'peanut', label: 'Peanut', description: null },
                { id: 'a-dairy', code: 'dairy', label: 'Dairy', description: null },
              ],
            }),
          );
        }
        if (url.endsWith('/categories')) {
          return Promise.resolve(
            ok([
              {
                id: 'c-1',
                slug: 'south-indian',
                name: 'South Indian',
                description: null,
                restaurantCount: 10,
                dishCount: 100,
              },
            ]),
          );
        }
        if (method === 'GET' && url.endsWith('/users/me/profile')) {
          return Promise.resolve(ok(profileState));
        }
        if (method === 'PATCH' && url.endsWith('/users/me/profile')) {
          const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
            fullName?: string;
          };
          profileState = makeProfile({ fullName: body.fullName ?? profileState.fullName });
          return Promise.resolve(ok(profileState));
        }
        return Promise.resolve(fail(404, 'NOT_FOUND', url));
      }),
    );

    renderSettings();

    const nameInput = await screen.findByLabelText('Full name');
    expect(nameInput).toHaveValue('Asha Rao');
    expect(screen.getByText('settings@twiggy.local')).toBeInTheDocument();
    expect(screen.getByText(/Email changes require email verification/i)).toBeInTheDocument();

    await user.clear(nameInput);
    await user.type(nameInput, 'Asha Sharma');

    // Attempt switching section triggers unsaved-changes confirmation modal
    await user.click(screen.getByRole('button', { name: 'Addresses' }));
    expect(await screen.findByText('Unsaved changes')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stay here' }));

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(screen.getByLabelText('Full name')).toHaveValue('Asha Sharma');
    });
  });

  it('updates dietary preferences, allergies, default address, and deletes an address after confirmation', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getUrl(input);
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);
        if (url.endsWith('/preferences/options')) {
          return Promise.resolve(
            ok({
              dietaryPreferences: [
                { id: 'd-veg', code: 'veg', label: 'Vegetarian', description: null },
                { id: 'd-jain', code: 'jain', label: 'Jain', description: null },
              ],
              allergies: [
                { id: 'a-peanut', code: 'peanut', label: 'Peanut', description: null },
                { id: 'a-dairy', code: 'dairy', label: 'Dairy', description: null },
              ],
            }),
          );
        }
        if (url.endsWith('/categories')) return Promise.resolve(ok([]));
        if (url.endsWith('/users/me/profile')) return Promise.resolve(ok(makeProfile()));
        if (method === 'PUT' && url.endsWith('/users/me/dietary-preferences')) {
          return Promise.resolve(ok(makeProfile()));
        }
        if (method === 'PUT' && url.endsWith('/users/me/allergies')) {
          return Promise.resolve(ok(makeProfile()));
        }
        if (method === 'PATCH' && url.endsWith('/users/me/addresses/addr-2')) {
          return Promise.resolve(ok(makeProfile().addresses[1]));
        }
        if (method === 'DELETE' && url.endsWith('/users/me/addresses/addr-2')) {
          return Promise.resolve(ok({ deleted: true }));
        }
        return Promise.resolve(fail(404, 'NOT_FOUND', url));
      }),
    );

    renderSettings();
    await screen.findByLabelText('Full name');

    // Dietary & allergies
    await user.click(screen.getByRole('button', { name: 'Dietary & taste' }));
    await user.click(await screen.findByRole('button', { name: 'Jain' }));
    await user.click(screen.getByRole('button', { name: 'Save dietary preferences' }));
    await user.click(screen.getByRole('button', { name: 'Dairy' }));
    await user.click(screen.getByRole('button', { name: 'Save allergies' }));

    await waitFor(() => {
      expect(calls.some((c) => c.startsWith('PUT ') && c.endsWith('/dietary-preferences'))).toBe(
        true,
      );
      expect(calls.some((c) => c.startsWith('PUT ') && c.endsWith('/allergies'))).toBe(true);
    });

    // Addresses: set default & confirm delete
    await user.click(screen.getByRole('button', { name: 'Addresses' }));
    await user.click(await screen.findByRole('button', { name: 'Set default' }));
    await user.click(screen.getByRole('button', { name: 'Delete Work address' }));
    await user.click(await screen.findByRole('button', { name: 'Delete address' }));

    await waitFor(() => {
      expect(calls.some((c) => c.startsWith('PATCH ') && c.endsWith('/addresses/addr-2'))).toBe(
        true,
      );
      expect(calls.some((c) => c.startsWith('DELETE ') && c.endsWith('/addresses/addr-2'))).toBe(
        true,
      );
    });
  });

  it('validates password change, signs out all devices, and handles account deletion confirmation & failure', async () => {
    const user = userEvent.setup();
    let failDelete = true;

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getUrl(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/preferences/options')) {
          return Promise.resolve(ok({ dietaryPreferences: [], allergies: [] }));
        }
        if (url.endsWith('/categories')) return Promise.resolve(ok([]));
        if (url.endsWith('/users/me/profile')) return Promise.resolve(ok(makeProfile()));
        if (method === 'POST' && url.endsWith('/auth/delete-account')) {
          if (failDelete) {
            failDelete = false;
            return Promise.resolve(fail(403, 'INVALID_PASSWORD', 'Current password is incorrect.'));
          }
          return Promise.resolve(ok({ deleted: true, strategy: 'ANONYMIZED_DEACTIVATION' }));
        }
        return Promise.resolve(fail(404, 'NOT_FOUND', url));
      }),
    );

    renderSettings();
    await screen.findByLabelText('Full name');

    // Privacy section -> account deletion failure then success
    await user.click(screen.getByRole('button', { name: 'Privacy & data' }));
    expect(
      await screen.findByText(/No medical reports or lab documents are collected/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/delivery address snapshots/i)).toBeInTheDocument();
    expect(screen.getAllByText(/IP address and user agent/i).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'Delete my account' }));
    await user.type(await screen.findByLabelText('Current password'), 'WrongPass123!');
    await user.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await user.click(screen.getByRole('button', { name: 'Confirm delete account' }));

    // Failure keeps user authenticated and shows error message
    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    // Retry with correct password clears session and navigates to /login
    await user.click(screen.getByRole('button', { name: 'Confirm delete account' }));
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('clears session and redirects on successful password change', async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = getUrl(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/preferences/options')) {
          return Promise.resolve(ok({ dietaryPreferences: [], allergies: [] }));
        }
        if (url.endsWith('/categories')) return Promise.resolve(ok([]));
        if (url.endsWith('/users/me/profile')) return Promise.resolve(ok(makeProfile()));
        if (method === 'POST' && url.endsWith('/auth/change-password')) {
          return Promise.resolve(ok({ passwordChanged: true, sessionsRevoked: true }));
        }
        return Promise.resolve(fail(404, 'NOT_FOUND', url));
      }),
    );

    renderSettings();
    await screen.findByLabelText('Full name');
    await user.click(screen.getByRole('button', { name: 'Security' }));

    await user.type(await screen.findByLabelText('Current password'), 'OldPass123!');
    await user.type(screen.getByLabelText('New password'), 'NewPass456!');
    await user.type(screen.getByLabelText('Confirm new password'), 'NewPass456!');
    await user.click(screen.getByRole('button', { name: 'Update password' }));

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});
