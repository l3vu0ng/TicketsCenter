import { describe, expect, it } from "vitest";
import { buildEventIcsContent, buildGoogleCalendarUrl } from "../calendar";

describe("calendar helpers", () => {
  it("builds valid RFC 5545 ICS content with escaped punctuation", () => {
    const ics = buildEventIcsContent(
      {
        uid: "ticket-123",
        title: "Concert: Đêm Nhạc, Mùa Xuân; 2027",
        location: "Nhà Hát Lớn, Hà Nội",
        description: "Mã vé: TC-001\nGhế A1",
        startTime: "2027-01-15T12:00:00.000Z",
        endTime: "2027-01-15T15:00:00.000Z",
      },
      new Date("2026-12-29T10:00:00.000Z"),
    );

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("UID:ticket-123@ticketscenter.app\r\n");
    expect(ics).toContain("DTSTART:20270115T120000Z\r\n");
    expect(ics).toContain("DTEND:20270115T150000Z\r\n");
    expect(ics).toContain("SUMMARY:Concert: Đêm Nhạc\\, Mùa Xuân\\; 2027\r\n");
    expect(ics).toContain("DESCRIPTION:Mã vé: TC-001\\nGhế A1\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
  });

  it("builds a Google Calendar template URL", () => {
    const url = buildGoogleCalendarUrl({
      uid: "t1",
      title: "Loạn Triều",
      location: "Sân Khấu Xóm Kịch",
      startTime: "2027-01-08T12:00:00.000Z",
      endTime: "2027-01-08T14:30:00.000Z",
    });

    expect(url).toContain("https://calendar.google.com/calendar/render?");
    expect(url).toContain("action=TEMPLATE");
    expect(url).toContain("dates=20270108T120000Z%2F20270108T143000Z");
  });
});
