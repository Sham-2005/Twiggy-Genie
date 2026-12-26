import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, Clock, MapPin, Navigation, Store, Truck } from 'lucide-react';
import type { SimulatedDeliveryDto } from '@twiggy/shared';
import { Badge } from '../ui/primitives';

const MOVEMENT_LABELS: Record<SimulatedDeliveryDto['movementState'], string> = {
  AT_RESTAURANT: 'At restaurant',
  IN_TRANSIT: 'Simulated transit in progress',
  DELIVERED: 'Delivered (simulation complete)',
  CANCELLED: 'Cancelled — tracking stopped',
};

function makeMarkerIcon(label: string, bg: string, fg: string): L.DivIcon {
  return L.divIcon({
    className: 'tgx-map-marker',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:${bg};color:${fg};border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.25);font-size:11px;font-weight:700;">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

export function DeliveryMap({
  simulation,
  restaurantName,
  destinationCity,
}: {
  simulation: SimulatedDeliveryDto;
  restaurantName: string;
  destinationCity?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const riderMarkerRef = useRef<L.Marker | null>(null);
  const [mapError, setMapError] = useState(false);

  const hasCoords =
    simulation.hasCoordinates &&
    simulation.restaurantLocation !== null &&
    simulation.destinationLocation !== null;

  useEffect(() => {
    if (!hasCoords || !containerRef.current || mapRef.current) return;
    try {
      const origin = simulation.restaurantLocation;
      const dest = simulation.destinationLocation;
      if (!origin || !dest) return;

      const map = L.map(containerRef.current, {
        scrollWheelZoom: false,
        attributionControl: true,
      });

      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18,
      }).addTo(map);

      const routePoints: L.LatLngExpression[] =
        simulation.routeWaypoints.length > 0
          ? simulation.routeWaypoints.map((p) => [p.lat, p.lng])
          : [
              [origin.lat, origin.lng],
              [dest.lat, dest.lng],
            ];

      L.polyline(routePoints, {
        color: '#143d2b',
        weight: 4,
        dashArray: '8 6',
        opacity: 0.85,
      }).addTo(map);

      L.marker([origin.lat, origin.lng], {
        icon: makeMarkerIcon('R', '#143d2b', '#84cc16'),
      })
        .addTo(map)
        .bindPopup(`Restaurant: ${restaurantName}`);

      L.marker([dest.lat, dest.lng], {
        icon: makeMarkerIcon('D', '#ea580c', '#ffffff'),
      })
        .addTo(map)
        .bindPopup(
          destinationCity
            ? `Approximate delivery area (${destinationCity})`
            : 'Approximate delivery area',
        );

      if (simulation.riderLocation) {
        riderMarkerRef.current = L.marker(
          [simulation.riderLocation.lat, simulation.riderLocation.lng],
          {
            icon: makeMarkerIcon('S', '#84cc16', '#143d2b'),
          },
        )
          .addTo(map)
          .bindPopup('Simulated rider position (not live GPS)');
      }

      map.fitBounds(L.latLngBounds(routePoints), { padding: [36, 36], maxZoom: 15 });
      mapRef.current = map;
    } catch {
      setMapError(true);
    }

    return () => {
      riderMarkerRef.current = null;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // Initialize map once per order coordinate availability; rider position updates below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCoords]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!simulation.riderLocation) {
      if (riderMarkerRef.current) {
        riderMarkerRef.current.remove();
        riderMarkerRef.current = null;
      }
      return;
    }

    if (riderMarkerRef.current) {
      riderMarkerRef.current.setLatLng([
        simulation.riderLocation.lat,
        simulation.riderLocation.lng,
      ]);
    } else {
      riderMarkerRef.current = L.marker(
        [simulation.riderLocation.lat, simulation.riderLocation.lng],
        {
          icon: makeMarkerIcon('S', '#84cc16', '#143d2b'),
        },
      )
        .addTo(map)
        .bindPopup('Simulated rider position (not live GPS)');
    }
  }, [simulation.riderLocation]);

  return (
    <section
      aria-label="Simulated delivery map"
      className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Navigation className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-ink">Delivery route</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="warning">Simulated · Not live GPS</Badge>
          <Badge
            variant={
              simulation.movementState === 'DELIVERED'
                ? 'success'
                : simulation.movementState === 'CANCELLED'
                  ? 'danger'
                  : simulation.movementState === 'IN_TRANSIT'
                    ? 'lime'
                    : 'neutral'
            }
          >
            {MOVEMENT_LABELS[simulation.movementState]}
          </Badge>
        </div>
      </div>

      {/* Deterministic route progress bar */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Truck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Simulated progress: {simulation.progressPercent}%
          </span>
          {simulation.remainingMinutes !== null ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              {simulation.remainingMinutes === 0
                ? 'Arrived'
                : `~${simulation.remainingMinutes} min remaining (est.)`}
            </span>
          ) : null}
        </div>
        <div
          role="progressbar"
          aria-label="Simulated delivery progress"
          aria-valuenow={simulation.progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${simulation.progressPercent}%` }}
          />
        </div>
      </div>

      {hasCoords && !mapError ? (
        <div className="relative overflow-hidden rounded-2xl border border-border">
          <div
            ref={containerRef}
            data-testid="osm-delivery-map"
            className="h-64 w-full bg-bg sm:h-72"
          />
        </div>
      ) : (
        <div
          data-testid="delivery-route-fallback"
          className="rounded-2xl border border-dashed border-border-strong bg-bg p-5 text-xs text-ink-muted"
        >
          <p className="font-medium text-ink">
            {hasCoords
              ? 'Interactive OpenStreetMap view is unavailable in this environment. Showing route summary below.'
              : 'Delivery coordinates were not saved with this address. Showing deterministic status progress only.'}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
        <div className="flex items-start gap-2 rounded-xl border border-border bg-bg p-3">
          <Store className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Restaurant</p>
            <p className="text-ink-muted">{restaurantName}</p>
          </div>
        </div>
        <div className="flex items-start gap-2 rounded-xl border border-border bg-bg p-3">
          <Truck className="mt-0.5 h-4 w-4 shrink-0 text-secondary-hover" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Simulated rider</p>
            <p className="text-ink-muted">{MOVEMENT_LABELS[simulation.movementState]}</p>
          </div>
        </div>
        <div className="flex items-start gap-2 rounded-xl border border-border bg-bg p-3">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Destination area</p>
            <p className="text-ink-muted">
              {destinationCity ?? 'Customer delivery area'}
              {simulation.destinationApproximated ? ' (approx. neighborhood)' : ''}
            </p>
          </div>
        </div>
      </div>

      <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-[11px] text-warning">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{simulation.disclaimer}</span>
      </p>
    </section>
  );
}
