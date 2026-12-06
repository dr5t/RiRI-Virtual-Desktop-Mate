export const IST_TIMEZONE = 'Asia/Kolkata';

export function getISTParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);

  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return {
    year: Number.parseInt(map.year, 10),
    month: Number.parseInt(map.month, 10),
    day: Number.parseInt(map.day, 10),
    hour: Number.parseInt(map.hour, 10) % 24,
    minute: Number.parseInt(map.minute, 10),
    second: Number.parseInt(map.second, 10)
  };
}

export function buildISTDate({ year, month, day, hour, minute }) {
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - 330 * 60000;
  return new Date(utcMs);
}

export function formatTimeIST(input) {
  if (!input) return 'Anytime today';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return 'Anytime today';
  return date.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

export function formatClockIST(input = new Date()) {
  const date = input instanceof Date ? input : new Date(input);
  return {
    time: date.toLocaleTimeString('en-IN', {
      timeZone: IST_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }),
    date: date.toLocaleDateString('en-IN', {
      timeZone: IST_TIMEZONE,
      weekday: 'short',
      month: 'short',
      day: '2-digit'
    })
  };
}

export function formatDateLongIST(input = new Date()) {
  const date = input instanceof Date ? input : new Date(input);
  return date.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
}

export function parseDueTimeIST(rawTime, now = new Date()) {
  const input = String(rawTime || '').trim();
  if (!input) return null;

  const relMatch =
    input.match(/^in\s+(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs)$/i) ||
    input.match(/^(\d+)\s*(minute|minutes|min|mins|ghante|ghanta|hour|hours|hr|hrs)\s*(?:baad|mein)$/i);
  if (relMatch) {
    const amount = Number.parseInt(relMatch[1], 10);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1440) return null;
    const unit = relMatch[2].toLowerCase();
    const multiplier = unit.startsWith('h') || unit.startsWith('g') ? 3600000 : 60000;
    return new Date(now.getTime() + amount * multiplier).toISOString();
  }

  const hinClock = input.match(
    /^(?:(subah|savere|dopahar|shaam|sham|raat)\s+)?(?:at\s+|by\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?:\s*(?:baje|bje))?(?:\s+(?:today|aaj|ko))?$/i
  );
  if (!hinClock) return null;

  const period = hinClock[1] ? hinClock[1].toLowerCase() : '';
  let hours = Number.parseInt(hinClock[2], 10);
  const minutes = hinClock[3] ? Number.parseInt(hinClock[3], 10) : 0;
  const meridiem = hinClock[4] ? hinClock[4].replace(/\./g, '').toLowerCase() : '';

  if (minutes < 0 || minutes > 59) return null;

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'pm' && hours !== 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
  } else if (period) {
    if (hours < 1 || hours > 12) return null;
    if (period === 'shaam' || period === 'sham' || period === 'raat') {
      if (hours !== 12) hours += 12;
    } else if (period === 'dopahar') {
      if (hours >= 1 && hours <= 5) hours += 12;
    } else if (period === 'subah' || period === 'savere') {
      if (hours === 12) hours = 0;
    }
  } else {
    if (hours < 0 || hours > 23) return null;
    if (hours >= 1 && hours <= 11) {
      const istNow = getISTParts(now);
      const candidate = buildISTDate({ year: istNow.year, month: istNow.month, day: istNow.day, hour: hours, minute: minutes });
      if (candidate.getTime() <= now.getTime()) hours += 12;
    }
  }

  const istNow = getISTParts(now);
  return buildISTDate({
    year: istNow.year,
    month: istNow.month,
    day: istNow.day,
    hour: hours,
    minute: minutes
  }).toISOString();
}
