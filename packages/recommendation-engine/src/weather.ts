/**
 * Optional weather provider abstraction with coordinate rounding, TTL caching,
 * in-flight request deduplication, timeout protection, and graceful fallback.
 * Never requires a paid API key and never exposes exact user coordinates.
 */

import type { WeatherCondition } from './interfaces.js';

export type WeatherSource = 'open_meteo' | 'explicit' | 'none';

export interface WeatherCoordinates {
  readonly lat: number;
  readonly lng: number;
}

export interface WeatherSnapshot {
  readonly condition: WeatherCondition;
  readonly temperatureC: number | null;
  readonly source: WeatherSource;
  readonly fetchedAt: string;
  readonly summary: string;
}

export interface WeatherProvider {
  getCurrentWeather(coords: WeatherCoordinates): Promise<WeatherSnapshot | null>;
}

/**
 * Fallback provider returning null (used when weather lookup is disabled or in unit tests).
 */
export class NullWeatherProvider implements WeatherProvider {
  getCurrentWeather(): Promise<WeatherSnapshot | null> {
    return Promise.resolve(null);
  }
}

/**
 * Maps Open-Meteo WMO weather codes and Celsius temperature into coarse food-context conditions.
 */
export function mapOpenMeteoCodeToCondition(
  weatherCode: number,
  temperatureC: number | null,
): WeatherCondition {
  // Drizzle, rain, freezing rain, showers, or thunderstorm WMO codes
  if (
    (weatherCode >= 51 && weatherCode <= 67) ||
    (weatherCode >= 80 && weatherCode <= 82) ||
    (weatherCode >= 95 && weatherCode <= 99)
  ) {
    return 'rainy';
  }
  if (temperatureC !== null && temperatureC >= 31) {
    return 'hot';
  }
  if (temperatureC !== null && temperatureC <= 18) {
    return 'cold';
  }
  return 'clear';
}

export function describeWeatherCondition(
  condition: WeatherCondition,
  temperatureC: number | null,
): string {
  const tempSuffix = temperatureC !== null ? ` (${Math.round(temperatureC)}°C)` : '';
  switch (condition) {
    case 'rainy':
      return `Rainy weather${tempSuffix}`;
    case 'hot':
      return `Warm / hot weather${tempSuffix}`;
    case 'cold':
      return `Cool weather${tempSuffix}`;
    case 'clear':
      return `Clear weather${tempSuffix}`;
  }
}

interface CacheEntry {
  readonly snapshot: WeatherSnapshot | null;
  readonly expiresAt: number;
}

export interface OpenMeteoWeatherProviderOptions {
  readonly ttlSeconds?: number;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly baseUrl?: string;
}

/**
 * Free, key-less Open-Meteo weather provider.
 * Coordinates are rounded to 0.1° (~11 km) before BOTH caching and outbound requests,
 * so exact user coordinates are neither transmitted nor leaked in responses.
 */
export class OpenMeteoWeatherProvider implements WeatherProvider {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<WeatherSnapshot | null>>();
  private readonly ttlMs: number;
  private readonly negativeTtlMs: number;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;

  constructor(options: OpenMeteoWeatherProviderOptions = {}) {
    this.ttlMs = Math.max(60, options.ttlSeconds ?? 1800) * 1000;
    this.negativeTtlMs = 5 * 60 * 1000; // 5m backoff on failures to avoid hammering
    this.timeoutMs = Math.max(500, options.timeoutMs ?? 3000);
    this.fetchFn = options.fetchFn ?? fetch;
    this.baseUrl = options.baseUrl ?? 'https://api.open-meteo.com/v1/forecast';
  }

  private toGridKey(coords: WeatherCoordinates): { key: string; lat: number; lng: number } | null {
    if (!Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return null;
    if (coords.lat < -90 || coords.lat > 90 || coords.lng < -180 || coords.lng > 180) return null;
    const lat = Math.round(coords.lat * 10) / 10;
    const lng = Math.round(coords.lng * 10) / 10;
    return { key: `${lat.toFixed(1)},${lng.toFixed(1)}`, lat, lng };
  }

  async getCurrentWeather(coords: WeatherCoordinates): Promise<WeatherSnapshot | null> {
    const grid = this.toGridKey(coords);
    if (!grid) return null;

    const now = Date.now();
    const cached = this.cache.get(grid.key);
    if (cached && cached.expiresAt > now) {
      return cached.snapshot;
    }

    const existingPromise = this.inFlight.get(grid.key);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = this.fetchSnapshot(grid.lat, grid.lng)
      .then((snapshot) => {
        this.cache.set(grid.key, {
          snapshot,
          expiresAt: Date.now() + (snapshot ? this.ttlMs : this.negativeTtlMs),
        });
        return snapshot;
      })
      .finally(() => {
        this.inFlight.delete(grid.key);
      });

    this.inFlight.set(grid.key, promise);
    return promise;
  }

  private async fetchSnapshot(lat: number, lng: number): Promise<WeatherSnapshot | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    try {
      const url = `${this.baseUrl}?latitude=${lat.toFixed(1)}&longitude=${lng.toFixed(1)}&current=temperature_2m,weather_code`;
      const res = await this.fetchFn(url, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;

      const body = (await res.json()) as {
        current?: { temperature_2m?: unknown; weather_code?: unknown };
      };
      const rawTemp = body.current?.temperature_2m;
      const rawCode = body.current?.weather_code;
      if (typeof rawCode !== 'number' || !Number.isFinite(rawCode)) return null;

      const tempC = typeof rawTemp === 'number' && Number.isFinite(rawTemp) ? rawTemp : null;
      const condition = mapOpenMeteoCodeToCondition(rawCode, tempC);

      return {
        condition,
        temperatureC: tempC,
        source: 'open_meteo',
        fetchedAt: new Date().toISOString(),
        summary: describeWeatherCondition(condition, tempC),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  clearCache(): void {
    this.cache.clear();
  }
}
