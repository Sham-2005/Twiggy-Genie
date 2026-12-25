import { describe, expect, it } from 'vitest';
import { API_BASE_PATH, APP_NAME, err, ok } from '@twiggy/shared';

describe('@twiggy/shared foundation', () => {
  it('exports application constants', () => {
    expect(APP_NAME).toBe('Twiggy Genie X');
    expect(API_BASE_PATH).toBe('/api/v1');
  });

  it('constructs ok and err Result objects', () => {
    expect(ok(42)).toEqual({ ok: true, value: 42 });
    expect(err('boom')).toEqual({ ok: false, error: 'boom' });
  });
});
