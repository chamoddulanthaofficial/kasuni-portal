export function validateSchedule(value) {
  if (!value || !Number.isInteger(value.weekday) || value.weekday < 0 || value.weekday > 6 ||
      typeof value.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time) ||
      typeof value.timezone !== 'string' || value.timezone.length > 100) throw new Error('Choose a valid day, time and timezone.');
  try { new Intl.DateTimeFormat('en', { timeZone: value.timezone }).format(); }
  catch { throw new Error('Choose a valid timezone, such as America/Toronto.'); }
  return { weekday: value.weekday, time: value.time, timezone: value.timezone };
}

// Check the preceding 15 real minutes. This handles midnight and repeated DST hours.
// A local calendar date is the occurrence ID, so the repeated hour fires only once.
// Nonexistent spring-forward local times are skipped; choose a daytime reminder.
export function dueOccurrence(schedule, now) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: schedule.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short'
  });
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (let minute = 0; minute < 15; minute++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(now - minute * 60000)).map(p => [p.type, p.value]));
    if (weekdays.indexOf(parts.weekday) === schedule.weekday && `${parts.hour}:${parts.minute}` === schedule.time) {
      return `${parts.year}-${parts.month}-${parts.day}`;
    }
  }
  return null;
}
