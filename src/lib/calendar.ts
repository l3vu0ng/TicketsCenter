export interface CalendarEventInput {
  uid: string;
  title: string;
  description?: string;
  location: string;
  startTime: Date | string;
  endTime: Date | string;
}

function toUtcCompactStamp(input: Date | string): string {
  const d = new Date(input);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Generates an RFC 5545 compliant .ics calendar file string for an event ticket.
 */
export function buildEventIcsContent(input: CalendarEventInput, now: Date = new Date()): string {
  const dtStamp = toUtcCompactStamp(now);
  const dtStart = toUtcCompactStamp(input.startTime);
  const dtEnd = toUtcCompactStamp(input.endTime);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TicketsCenter//Event Ticket//VI",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}@ticketscenter.app`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(input.title)}`,
    `LOCATION:${escapeIcsText(input.location)}`,
  ];

  if (input.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(input.description)}`);
  }

  lines.push("END:VEVENT", "END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Builds a Google Calendar "Add Event" deep link.
 */
export function buildGoogleCalendarUrl(input: CalendarEventInput): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: input.title,
    dates: `${toUtcCompactStamp(input.startTime)}/${toUtcCompactStamp(input.endTime)}`,
    location: input.location,
  });

  if (input.description) {
    params.set("details", input.description);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
