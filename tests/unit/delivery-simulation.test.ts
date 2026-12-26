import { describe, expect, it } from 'vitest';
import { computeSimulatedDelivery } from '../../apps/api/src/commerce/delivery-simulation.js';

describe('Phase 9.3 — Deterministic Delivery Simulation', () => {
  const baseInput = {
    orderId: 'order-sim-93-test-1',
    restaurantLat: 12.9716,
    restaurantLng: 77.5946,
    deliveryAddressSnapshot: { lat: 12.93524, lng: 77.62451 },
    estimatedPrepMinutes: 15,
    estimatedDeliveryMinutes: 35,
  };

  it('keeps rider at restaurant before OUT_FOR_DELIVERY and rounds destination coordinates', () => {
    const sim = computeSimulatedDelivery({
      ...baseInput,
      status: 'PREPARING',
      statusHistory: [
        {
          fromStatus: null,
          toStatus: 'PLACED',
          reason: null,
          createdAt: '2026-12-26T10:00:00.000Z',
        },
      ],
      now: new Date('2026-12-26T10:05:00.000Z'),
    });

    expect(sim.isSimulated).toBe(true);
    expect(sim.movementState).toBe('AT_RESTAURANT');
    expect(sim.progressPercent).toBe(0);
    expect(sim.riderLocation).toEqual(sim.restaurantLocation);
    expect(sim.destinationApproximated).toBe(true);
    // Exact pin 12.93524 / 77.62451 is rounded to 0.005° neighborhood grid (12.935 / 77.625)
    expect(sim.destinationLocation).toEqual({ lat: 12.935, lng: 77.625 });
    expect(sim.disclaimer).toMatch(/no live gps/i);
  });

  it('advances deterministically during OUT_FOR_DELIVERY and stays identical on refresh', () => {
    const history = [
      {
        fromStatus: 'PREPARING' as const,
        toStatus: 'OUT_FOR_DELIVERY' as const,
        reason: null,
        createdAt: '2026-12-26T10:00:00.000Z',
      },
    ];

    const t10a = computeSimulatedDelivery({
      ...baseInput,
      status: 'OUT_FOR_DELIVERY',
      statusHistory: history,
      now: new Date('2026-12-26T10:10:00.000Z'),
    });
    const t10b = computeSimulatedDelivery({
      ...baseInput,
      status: 'OUT_FOR_DELIVERY',
      statusHistory: history,
      now: new Date('2026-12-26T10:10:00.000Z'),
    });
    const t15 = computeSimulatedDelivery({
      ...baseInput,
      status: 'OUT_FOR_DELIVERY',
      statusHistory: history,
      now: new Date('2026-12-26T10:15:00.000Z'),
    });

    // Exact same position on refresh
    expect(t10a.progressPercent).toBe(t10b.progressPercent);
    expect(t10a.riderLocation).toEqual(t10b.riderLocation);
    // Strictly advances monotonically over time (transitMinutes = 35 - 15 = 20m -> 50% at 10m, 75% at 15m)
    expect(t10a.movementState).toBe('IN_TRANSIT');
    expect(t10a.progressPercent).toBe(50);
    expect(t15.progressPercent).toBe(75);
    expect(t15.remainingMinutes).toBeLessThan(t10a.remainingMinutes ?? 99);
    expect(t10a.routeWaypoints.length).toBeGreaterThanOrEqual(3);
  });

  it('stops movement cleanly on DELIVERED and CANCELLED and handles missing coordinates', () => {
    const delivered = computeSimulatedDelivery({
      ...baseInput,
      status: 'DELIVERED',
      statusHistory: [],
      now: new Date('2026-12-26T11:00:00.000Z'),
    });
    expect(delivered.movementState).toBe('DELIVERED');
    expect(delivered.progressPercent).toBe(100);
    expect(delivered.remainingMinutes).toBe(0);
    expect(delivered.riderLocation).toEqual(delivered.destinationLocation);

    const cancelled = computeSimulatedDelivery({
      ...baseInput,
      status: 'CANCELLED',
      statusHistory: [],
      now: new Date('2026-12-26T11:00:00.000Z'),
    });
    expect(cancelled.movementState).toBe('CANCELLED');
    expect(cancelled.progressPercent).toBe(0);
    expect(cancelled.riderLocation).toBeNull();
    expect(cancelled.remainingMinutes).toBeNull();

    const noCoords = computeSimulatedDelivery({
      ...baseInput,
      deliveryAddressSnapshot: { city: 'Bengaluru' },
      status: 'OUT_FOR_DELIVERY',
      statusHistory: [
        {
          fromStatus: 'PREPARING',
          toStatus: 'OUT_FOR_DELIVERY',
          reason: null,
          createdAt: '2026-12-26T10:00:00.000Z',
        },
      ],
      now: new Date('2026-12-26T10:05:00.000Z'),
    });
    expect(noCoords.hasCoordinates).toBe(false);
    expect(noCoords.riderLocation).toBeNull();
    expect(noCoords.routeWaypoints).toEqual([]);
  });
});
