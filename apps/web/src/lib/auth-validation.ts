import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(254),
  password: z.string().min(1, 'Password is required.').max(128),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Enter your full name.')
      .max(120, 'Name must not exceed 120 characters.'),
    email: z.string().trim().email('Enter a valid email address.').max(254),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .max(128, 'Password must not exceed 128 characters.'),
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
    termsAccepted: z.boolean().refine((val) => val, {
      message: 'Please acknowledge the terms and allergen disclaimer to continue.',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

export type RegisterFormValues = z.infer<typeof registerSchema>;

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too weak' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  barClass: string;
  checks: {
    length: boolean;
    uppercase: boolean;
    lowercase: boolean;
    numberOrSymbol: boolean;
  };
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  const checks = {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    numberOrSymbol: /[\d\W_]/.test(password),
  };

  if (password.length === 0) {
    return { score: 0, label: 'Too weak', barClass: 'bg-border-strong', checks };
  }

  let points = 0;
  if (checks.length) points += 1;
  if (password.length >= 12) points += 1;
  if (checks.uppercase && checks.lowercase) points += 1;
  if (checks.numberOrSymbol) points += 1;

  if (points <= 1) {
    return { score: 1, label: 'Weak', barClass: 'bg-danger', checks };
  }
  if (points === 2) {
    return { score: 2, label: 'Fair', barClass: 'bg-warning', checks };
  }
  if (points === 3) {
    return { score: 3, label: 'Good', barClass: 'bg-secondary', checks };
  }
  return { score: 4, label: 'Strong', barClass: 'bg-success', checks };
}

export const addressFormSchema = z.object({
  label: z.string().trim().min(1, 'Label is required (e.g. Home, Work).').max(50),
  line1: z.string().trim().min(1, 'Street address is required.').max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1, 'City is required.').max(80),
  state: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(20).optional(),
  country: z.string().trim().length(2, 'Use a 2-letter country code (e.g. IN).'),
  lat: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => {
        if (!val) return true;
        const n = Number(val);
        return Number.isFinite(n) && n >= -90 && n <= 90;
      },
      { message: 'Latitude must be between -90 and 90.' },
    ),
  lng: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => {
        if (!val) return true;
        const n = Number(val);
        return Number.isFinite(n) && n >= -180 && n <= 180;
      },
      { message: 'Longitude must be between -180 and 180.' },
    ),
  isDefault: z.boolean(),
});

export type AddressFormValues = z.infer<typeof addressFormSchema>;

export const profileDetailsSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Full name is required.').max(120),
    phone: z
      .string()
      .trim()
      .optional()
      .refine((val) => !val || (val.length >= 6 && val.length <= 20), {
        message: 'Phone must be between 6 and 20 characters.',
      }),
    preferredCity: z.string().trim().max(80).optional(),
    budgetMin: z
      .string()
      .trim()
      .optional()
      .refine(
        (val) => {
          if (!val) return true;
          const n = Number(val);
          return Number.isInteger(n) && n >= 0 && n <= 100_000;
        },
        { message: 'Enter a whole number between 0 and 100,000.' },
      ),
    budgetMax: z
      .string()
      .trim()
      .optional()
      .refine(
        (val) => {
          if (!val) return true;
          const n = Number(val);
          return Number.isInteger(n) && n >= 0 && n <= 100_000;
        },
        { message: 'Enter a whole number between 0 and 100,000.' },
      ),
  })
  .refine(
    (data) => {
      if (!data.budgetMin || !data.budgetMax) return true;
      return Number(data.budgetMax) >= Number(data.budgetMin);
    },
    {
      path: ['budgetMax'],
      message: 'Maximum budget must be at least the minimum budget.',
    },
  );

export type ProfileDetailsFormValues = z.infer<typeof profileDetailsSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters long.')
      .max(128, 'New password must not exceed 128 characters.'),
    confirmNewPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    path: ['confirmNewPassword'],
    message: 'Passwords do not match.',
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ['newPassword'],
    message: 'New password must be different from your current password.',
  });

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;

export const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your password to confirm deletion.').max(128),
  confirmation: z
    .string()
    .trim()
    .refine((val): boolean => val === 'DELETE', { message: 'Type DELETE exactly to confirm.' }),
});

export type DeleteAccountFormValues = z.infer<typeof deleteAccountSchema>;

export function sanitizeRedirectPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  if (raw === '/login' || raw === '/register') return '/';
  return raw;
}
