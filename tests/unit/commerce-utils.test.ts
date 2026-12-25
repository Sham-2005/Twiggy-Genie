import { describe, expect, it } from 'vitest';
import type { RestaurantHourDto } from '@twiggy/shared';
import { evaluateRestaurantAvailability } from '../../apps/api/src/commerce/availability.js';
import { calculateDistanceKm, estimateDelivery } from '../../apps/api/src/commerce/geo.js';
import { parseSearchQuery } from '../../apps/api/src/commerce/search-parser.js';

function makeWeekSchedule(
  openTime: string,
  closeTime: string,
  closesNextDay: boolean,
): RestaurantHourDto[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    openTime,
    closeTime,
    closesNextDay,
    isClosed: false,
  }));
}

describe('Restaurant availability evaluation', () => {
  it('handles standard daytime hours in Asia/Kolkata', () => {
    const hours = makeWeekSchedule('10:00', '23:00', false);

    // 14:30 IST = 09:00 UTC
    const openRes = evaluateRestaurantAvailability(
      'R001',
      true,
      hours,
      new Date('2026-12-25T09:00:00Z'),
    );
    expect(openRes.isOpen).toBe(true);
    expect(openRes.isOrderable).toBe(true);
    expect(openRes.reason).toBe('OPEN');

    // 07:30 IST = 02:00 UTC
    const closedRes = evaluateRestaurantAvailability(
      'R001',
      true,
      hours,
      new Date('2026-12-25T02:00:00Z'),
    );
    expect(closedRes.isOpen).toBe(false);
    expect(closedRes.isOrderable).toBe(false);
    expect(closedRes.reason).toBe('OUTSIDE_OPERATING_HOURS');
  });

  it('handles overnight schedules (18:00-02:00) including after-midnight carry-over', () => {
    const hours = makeWeekSchedule('18:00', '02:00', true);

    // 22:30 IST = 17:00 UTC
    expect(
      evaluateRestaurantAvailability('R010', true, hours, new Date('2026-12-25T17:00:00Z')).isOpen,
    ).toBe(true);

    // 01:15 IST = 19:45 UTC previous day (carry-over from previous day's overnight shift)
    expect(
      evaluateRestaurantAvailability('R010', true, hours, new Date('2026-12-24T19:45:00Z')).isOpen,
    ).toBe(true);

    // 03:00 IST = 21:30 UTC previous day (closed after 02:00)
    expect(
      evaluateRestaurantAvailability('R010', true, hours, new Date('2026-12-24T21:30:00Z')).isOpen,
    ).toBe(false);

    // 12:00 IST = 06:30 UTC (closed before 18:00)
    expect(
      evaluateRestaurantAvailability('R010', true, hours, new Date('2026-12-25T06:30:00Z')).isOpen,
    ).toBe(false);
  });

  it('treats temporarily closed restaurants as non-orderable even inside open hours', () => {
    const hours = makeWeekSchedule('10:00', '23:00', false);
    const res = evaluateRestaurantAvailability(
      'R001',
      false,
      hours,
      new Date('2026-12-25T09:00:00Z'),
    );
    expect(res.isOpen).toBe(false);
    expect(res.isOrderable).toBe(false);
    expect(res.isTemporarilyClosed).toBe(true);
    expect(res.reason).toBe('TEMPORARILY_CLOSED');
  });

  it('handles restaurants with no configured hours safely', () => {
    const res = evaluateRestaurantAvailability('R999', true, [], new Date('2026-12-25T09:00:00Z'));
    expect(res.isOpen).toBe(false);
    expect(res.isOrderable).toBe(false);
    expect(res.reason).toBe('NO_HOURS_CONFIGURED');
  });
});

describe('Geo distance and delivery ETA approximation', () => {
  it('computes reasonable Haversine distances and sums prep + travel time', () => {
    const samePoint = calculateDistanceKm(12.9716, 77.5946, 12.9716, 77.5946);
    expect(samePoint).toBe(0);

    // Bengaluru MG Road -> Indiranagar (~4.5–5.5 km)
    const dist = calculateDistanceKm(12.9756, 77.6066, 12.9719, 77.6412);
    expect(dist).toBeGreaterThan(3);
    expect(dist).toBeLessThan(6);

    const eta = estimateDelivery(20, dist);
    expect(eta.prepMinutes).toBe(20);
    expect(eta.travelMinutes).toBeGreaterThanOrEqual(5);
    expect(eta.estimatedDeliveryMinutes).toBe(eta.prepMinutes + eta.travelMinutes);
    expect(eta.method).toBe('haversine-approximation');
    expect(eta.disclaimer.toLowerCase()).toContain('does not reflect live traffic');
  });
});

describe('Unified search natural-language parser', () => {
  it('extracts structured filters from realistic user prompts', () => {
    const q1 = parseSearchQuery('Find vegetarian restaurants in Chennai.');
    expect(q1.city).toBe('Chennai');
    expect(q1.vegType).toBe('VEG');

    const q2 = parseSearchQuery('Show South Indian food under ₹250.');
    expect(q2.cuisine).toBe('South Indian');
    expect(q2.maxPrice).toBe(250);

    const q3 = parseSearchQuery('Find paneer dishes without nuts.');
    expect(q3.excludeAllergens).toEqual(['peanut', 'tree_nut']);
    expect(q3.keywords).toContain('paneer');

    const q4 = parseSearchQuery('Find restaurants with ratings above 4.');
    expect(q4.minRating).toBe(4);

    const q5 = parseSearchQuery('Show available Jain food.');
    expect(q5.jainFriendly).toBe(true);
    expect(q5.availableOnly).toBe(true);
  });

  it('handles empty queries safely', () => {
    const empty = parseSearchQuery('   ');
    expect(empty.query).toBeNull();
    expect(empty.keywords).toEqual([]);
    expect(empty.excludeAllergens).toEqual([]);
  });
});
