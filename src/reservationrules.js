function toUtcDay(dateString) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);

  if (!match) {
    throw new RangeError(`Invalid date: ${dateString}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);

  // Reject impossible dates, such as February 30.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid date: ${dateString}`);
  }

  return timestamp;
}

/**
 * Returns true if a shift is at least four calendar days away.
 *
 * Both arguments must be date strings in YYYY-MM-DD format.
 */
export function isAtLeastNDaysAway(shiftDate, todayDate, N = 4) {
  const shift = toUtcDay(shiftDate);
  const today = toUtcDay(todayDate);

  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const daysUntilShift = (shift - today) / millisecondsPerDay;

  return daysUntilShift >= N;
}

/**
 * Returns the Monday and Sunday of the week containing dateString.
 * Dates use YYYY-MM-DD format and Finnish calendar-date semantics.
 */
export function getWeekRange(dateString) {
  const timestamp = toUtcDay(dateString);
  const date = new Date(timestamp);

  // Sunday = 0, Monday = 1, ..., Saturday = 6.
  const day = date.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;

  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const monday = timestamp - daysSinceMonday * millisecondsPerDay;
  const sunday = monday + 6 * millisecondsPerDay;

  return {
    monday: new Date(monday).toISOString().slice(0, 10),
    sunday: new Date(sunday).toISOString().slice(0, 10),
  };
}

/**
 * Counts a person's shifts during the Monday-Sunday week
 * containing referenceDate.
 *
 * currentReservations must contain the latest reservation
 * status for each date, not the complete historical event log.
 *
 * Expected row format:
 * { reservation_date: "2026-12-09", person_id: "some-uuid" }
 */
export function countWeeklyShifts(
  currentReservations,
  personId,
  referenceDate
) {
  const { monday, sunday } = getWeekRange(referenceDate);

  const reservedDates = new Set();

  for (const reservation of currentReservations) {
    if (
      reservation.person_id === personId &&
      reservation.reservation_date >= monday &&
      reservation.reservation_date <= sunday
    ) {
      reservedDates.add(reservation.reservation_date);
    }
  }

  return reservedDates.size;
}

/**
 * Determines whether a user may replace another person's reservation.
 *
 * currentReservations must contain only the latest reservation
 * status for each date.
 */
export function canReplaceReservation({
  shiftDate,
  todayDate,
  currentOwnerId,
  requesterId,
  currentReservations,
}) {
  // Cannot replace your own reservation.
  if (!currentOwnerId || !requesterId ||
      currentOwnerId === requesterId) {
    return false;
  }

  // At least four calendar days' notice.
  if (!isAtLeastNDaysAway(shiftDate, todayDate, 4)) {
    return false;
  }

  const ownerShifts = countWeeklyShifts(
    currentReservations,
    currentOwnerId,
    shiftDate
  );

  const requesterShifts = countWeeklyShifts(
    currentReservations,
    requesterId,
    shiftDate
  );

  return ownerShifts >= 3 && ownerShifts > requesterShifts+1;
}

/**
 * Extracts the latest reservation status for each date.
 *
 * Events must be ordered newest first (id descending).
 * Cancelled dates are excluded.
 */
export function getCurrentReservations(events) {
  const latestByDate = new Map();

  for (const event of events) {
    if (!latestByDate.has(event.reservation_date)) {
      latestByDate.set(event.reservation_date, event);
    }
  }

  return Array.from(latestByDate.values())
    .filter(event => event.person_id !== null)
    .map(event => ({
      reservation_date: event.reservation_date,
      person_id: event.person_id,
    }));
}
