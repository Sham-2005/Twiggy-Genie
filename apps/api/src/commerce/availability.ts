import type { RestaurantAvailabilityDto, RestaurantHourDto } from '@twiggy/shared';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata' as const;

const DAY_INDEX_BY_SHORT = new Map<string, number>([
  ['Sun', 0],
  ['Mon', 1],
  ['Tue', 2],
  ['Wed', 3],
  ['Thu', 4],
  ['Fri', 5],
  ['Sat', 6],
]);

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * Resolves the local day-of-week (0=Sun..6=Sat) and minutes since midnight
 * in the specified IANA timezone (defaults to Asia/Kolkata).
 */
export function getLocalDayAndMinutes(
  now: Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE,
): { dayOfWeek: number; minutesOfDay: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

  return {
    dayOfWeek: DAY_INDEX_BY_SHORT.get(weekday) ?? 0,
    minutesOfDay: hour * 60 + minute,
  };
}

/**
 * Evaluates whether a restaurant is currently open and orderable based on:
 * 1. Temporary/master closure flag (`isOpen`)
 * 2. Operating hours for today (including overnight windows like 18:00-02:00)
 * 3. Carry-over overnight hours from the previous day (e.g. 00:00-02:00)
 */
export function evaluateRestaurantAvailability(
  restaurantId: string,
  restaurantIsOpenFlag: boolean,
  hours: RestaurantHourDto[],
  now: Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE,
): RestaurantAvailabilityDto {
  const checkedAt = now.toISOString();

  if (!restaurantIsOpenFlag) {
    return {
      restaurantId,
      isOpen: false,
      isOrderable: false,
      isTemporarilyClosed: true,
      reason: 'TEMPORARILY_CLOSED',
      timezone,
      checkedAt,
      activeSchedule: null,
    };
  }

  if (hours.length === 0) {
    return {
      restaurantId,
      isOpen: false,
      isOrderable: false,
      isTemporarilyClosed: false,
      reason: 'NO_HOURS_CONFIGURED',
      timezone,
      checkedAt,
      activeSchedule: null,
    };
  }

  const { dayOfWeek, minutesOfDay } = getLocalDayAndMinutes(now, timezone);
  const previousDay = (dayOfWeek + 6) % 7;

  // Check overnight carry-over from yesterday first (e.g. 18:00 yesterday -> 02:00 today).
  const prevSchedule = hours.find((h) => h.dayOfWeek === previousDay);
  if (prevSchedule && !prevSchedule.isClosed && prevSchedule.closesNextDay) {
    const closeMins = toMinutes(prevSchedule.closeTime);
    if (minutesOfDay < closeMins) {
      return {
        restaurantId,
        isOpen: true,
        isOrderable: true,
        isTemporarilyClosed: false,
        reason: 'OPEN',
        timezone,
        checkedAt,
        activeSchedule: prevSchedule,
      };
    }
  }

  const todaySchedule = hours.find((h) => h.dayOfWeek === dayOfWeek);
  if (!todaySchedule || todaySchedule.isClosed) {
    return {
      restaurantId,
      isOpen: false,
      isOrderable: false,
      isTemporarilyClosed: false,
      reason: 'CLOSED_TODAY',
      timezone,
      checkedAt,
      activeSchedule: todaySchedule ?? null,
    };
  }

  const openMins = toMinutes(todaySchedule.openTime);
  const closeMins = toMinutes(todaySchedule.closeTime);
  const isWithinTodayWindow = todaySchedule.closesNextDay
    ? minutesOfDay >= openMins
    : minutesOfDay >= openMins && minutesOfDay < closeMins;

  return {
    restaurantId,
    isOpen: isWithinTodayWindow,
    isOrderable: isWithinTodayWindow,
    isTemporarilyClosed: false,
    reason: isWithinTodayWindow ? 'OPEN' : 'OUTSIDE_OPERATING_HOURS',
    timezone,
    checkedAt,
    activeSchedule: todaySchedule,
  };
}
