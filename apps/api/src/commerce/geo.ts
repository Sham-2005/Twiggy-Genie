import type { DeliveryEstimateDto } from '@twiggy/shared';

const EARTH_RADIUS_KM = 6371;
// Clearly documented distance-based urban delivery approximation (no live traffic/GPS).
const AVERAGE_SPEED_KMH = 22;
const HANDOFF_BUFFER_MINUTES = 5;
const MIN_TRAVEL_MINUTES = 5;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in kilometers between two WGS84 coordinates using Haversine.
 */
export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

/**
 * Estimates delivery ETA as: prepMinutes + max(5, ceil((distanceKm / 22 km/h) * 60) + 5 min handoff).
 */
export function estimateDelivery(prepMinutes: number, distanceKm: number): DeliveryEstimateDto {
  const safePrep = Math.max(0, Math.round(prepMinutes));
  const rawTravel = Math.ceil((distanceKm / AVERAGE_SPEED_KMH) * 60) + HANDOFF_BUFFER_MINUTES;
  const travelMinutes = Math.max(MIN_TRAVEL_MINUTES, rawTravel);

  return {
    distanceKm,
    travelMinutes,
    prepMinutes: safePrep,
    estimatedDeliveryMinutes: safePrep + travelMinutes,
    method: 'haversine-approximation',
    disclaimer:
      'Distance-based approximation (22 km/h avg urban speed + 5 min handoff); does not reflect live traffic or GPS tracking.',
  };
}
