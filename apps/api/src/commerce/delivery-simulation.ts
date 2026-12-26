/**
 * Deterministic, server-controlled delivery simulation.
 * - Progresses ONLY when order status is OUT_FOR_DELIVERY.
 * - Anchored to the server OUT_FOR_DELIVERY OrderStatusHistory timestamp so page refreshes never reset progress.
 * - Rounds destination coordinates (~550 m grid) so exact user home pins are never exposed.
 * - Clearly labeled as simulated — never claims live GPS tracking.
 */

import crypto from 'node:crypto';
import type {
  GeoPointDto,
  OrderLifecycleStatus,
  OrderStatusHistoryDto,
  SimulatedDeliveryDto,
} from '@twiggy/shared';

export const SIMULATION_DISCLAIMER =
  'Simulated delivery route and rider movement computed from order status timestamps and approximate area coordinates. No live GPS tracking or real rider telemetry is used.' as const;

function roundApproxCoord(value: number): number {
  // 0.005° ≈ 550 m neighborhood precision — protects exact home pin coordinates.
  return Math.round(value * 200) / 200;
}

function deterministicCurveSign(orderId: string): number {
  const hash = crypto.createHash('sha256').update(orderId).digest();
  return (hash[0] ?? 0) % 2 === 0 ? 1 : -1;
}

function buildRouteWaypoints(
  orderId: string,
  origin: GeoPointDto,
  destination: GeoPointDto,
): GeoPointDto[] {
  const dLat = destination.lat - origin.lat;
  const dLng = destination.lng - origin.lng;
  const length = Math.hypot(dLat, dLng);
  // Subtle deterministic perpendicular offset so route reads like a city corridor rather than a flat pin-line.
  const sign = deterministicCurveSign(orderId);
  const offsetScale = length > 0.0005 ? Math.min(0.003, length * 0.14) * sign : 0;
  const perpLat = length > 0 ? (-dLng / length) * offsetScale : 0;
  const perpLng = length > 0 ? (dLat / length) * offsetScale : 0;

  const fractions = [0, 0.25, 0.5, 0.75, 1];
  return fractions.map((t) => {
    const bulge = Math.sin(Math.PI * t);
    return {
      lat: Math.round((origin.lat + dLat * t + perpLat * bulge) * 100_000) / 100_000,
      lng: Math.round((origin.lng + dLng * t + perpLng * bulge) * 100_000) / 100_000,
    };
  });
}

function interpolateAlongPath(waypoints: GeoPointDto[], progress01: number): GeoPointDto | null {
  if (waypoints.length === 0) return null;
  if (waypoints.length === 1 || progress01 <= 0) return waypoints[0] ?? null;
  if (progress01 >= 1) return waypoints[waypoints.length - 1] ?? null;

  const segments = waypoints.length - 1;
  const scaled = progress01 * segments;
  const idx = Math.min(segments - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const p0 = waypoints[idx];
  const p1 = waypoints[idx + 1];
  if (!p0 || !p1) return waypoints[0] ?? null;

  return {
    lat: Math.round((p0.lat + (p1.lat - p0.lat) * localT) * 100_000) / 100_000,
    lng: Math.round((p0.lng + (p1.lng - p0.lng) * localT) * 100_000) / 100_000,
  };
}

function extractApproxCoords(snapshot: unknown): GeoPointDto | null {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  const rec = snapshot as Record<string, unknown>;
  if (
    typeof rec.lat === 'number' &&
    Number.isFinite(rec.lat) &&
    typeof rec.lng === 'number' &&
    Number.isFinite(rec.lng)
  ) {
    return {
      lat: roundApproxCoord(rec.lat),
      lng: roundApproxCoord(rec.lng),
    };
  }
  return null;
}

export function computeSimulatedDelivery(input: {
  orderId: string;
  status: OrderLifecycleStatus;
  restaurantLat: number | null;
  restaurantLng: number | null;
  deliveryAddressSnapshot: unknown;
  estimatedPrepMinutes: number | null;
  estimatedDeliveryMinutes: number | null;
  statusHistory: OrderStatusHistoryDto[];
  now?: Date;
}): SimulatedDeliveryDto {
  const now = input.now ?? new Date();
  const checkedAt = now.toISOString();

  const restaurantLocation: GeoPointDto | null =
    input.restaurantLat !== null &&
    Number.isFinite(input.restaurantLat) &&
    input.restaurantLng !== null &&
    Number.isFinite(input.restaurantLng)
      ? {
          lat: Math.round(input.restaurantLat * 100_000) / 100_000,
          lng: Math.round(input.restaurantLng * 100_000) / 100_000,
        }
      : null;

  const destinationLocation = extractApproxCoords(input.deliveryAddressSnapshot);
  const hasCoordinates = restaurantLocation !== null && destinationLocation !== null;
  const routeWaypoints =
    restaurantLocation !== null && destinationLocation !== null
      ? buildRouteWaypoints(input.orderId, restaurantLocation, destinationLocation)
      : [];

  const outForDeliveryEntry = input.statusHistory.find((h) => h.toStatus === 'OUT_FOR_DELIVERY');
  const startedAt = outForDeliveryEntry?.createdAt ?? null;

  if (input.status === 'CANCELLED') {
    return {
      isSimulated: true,
      movementState: 'CANCELLED',
      progressPercent: 0,
      remainingMinutes: null,
      hasCoordinates,
      destinationApproximated: destinationLocation !== null,
      restaurantLocation,
      destinationLocation,
      riderLocation: null,
      routeWaypoints,
      startedAt,
      checkedAt,
      disclaimer: SIMULATION_DISCLAIMER,
    };
  }

  if (input.status === 'DELIVERED') {
    return {
      isSimulated: true,
      movementState: 'DELIVERED',
      progressPercent: 100,
      remainingMinutes: 0,
      hasCoordinates,
      destinationApproximated: destinationLocation !== null,
      restaurantLocation,
      destinationLocation,
      riderLocation: destinationLocation ?? restaurantLocation,
      routeWaypoints,
      startedAt,
      checkedAt,
      disclaimer: SIMULATION_DISCLAIMER,
    };
  }

  if (input.status === 'OUT_FOR_DELIVERY') {
    const baseDelivery = input.estimatedDeliveryMinutes ?? 25;
    const basePrep = input.estimatedPrepMinutes ?? 12;
    const transitMinutes = Math.max(8, Math.min(45, baseDelivery - basePrep));
    const startedMs = startedAt ? new Date(startedAt).getTime() : now.getTime();
    const elapsedMs = Math.max(
      0,
      now.getTime() - (Number.isNaN(startedMs) ? now.getTime() : startedMs),
    );
    const rawProgress = elapsedMs / (transitMinutes * 60_000);
    // Clamped to [0.05, 0.96] while IN_TRANSIT so rider always shows visible start & waits until actual DELIVERED state.
    const progress01 = Math.max(0.05, Math.min(0.96, rawProgress));
    const remainingMinutes = Math.max(1, Math.ceil(transitMinutes * (1 - progress01)));

    return {
      isSimulated: true,
      movementState: 'IN_TRANSIT',
      progressPercent: Math.round(progress01 * 100),
      remainingMinutes,
      hasCoordinates,
      destinationApproximated: destinationLocation !== null,
      restaurantLocation,
      destinationLocation,
      riderLocation: interpolateAlongPath(routeWaypoints, progress01),
      routeWaypoints,
      startedAt,
      checkedAt,
      disclaimer: SIMULATION_DISCLAIMER,
    };
  }

  return {
    isSimulated: true,
    movementState: 'AT_RESTAURANT',
    progressPercent: 0,
    remainingMinutes: input.estimatedDeliveryMinutes,
    hasCoordinates,
    destinationApproximated: destinationLocation !== null,
    restaurantLocation,
    destinationLocation,
    riderLocation: restaurantLocation,
    routeWaypoints,
    startedAt: null,
    checkedAt,
    disclaimer: SIMULATION_DISCLAIMER,
  };
}
