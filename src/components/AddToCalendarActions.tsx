"use client";

import { buildEventIcsContent, buildGoogleCalendarUrl } from "@/lib/calendar";

export interface AddToCalendarActionsProps {
  uid: string;
  title: string;
  location: string;
  description?: string;
  startTimeIso: string;
  endTimeIso: string;
  filename?: string;
  compact?: boolean;
}

export function AddToCalendarActions({
  uid,
  title,
  location,
  description,
  startTimeIso,
  endTimeIso,
  filename = "ticketscenter-event.ics",
  compact = false,
}: AddToCalendarActionsProps) {
  const eventInput = {
    uid,
    title,
    location,
    description,
    startTime: startTimeIso,
    endTime: endTimeIso,
  };

  function handleDownloadIcs() {
    const ics = buildEventIcsContent(eventInput);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const googleUrl = buildGoogleCalendarUrl(eventInput);
  const sizeClass = compact ? "btn-sm px-3" : "px-4";

  return (
    <>
      <button
        type="button"
        className={`btn btn-tc-outline ${sizeClass} d-inline-flex align-items-center justify-content-center gap-2`}
        onClick={handleDownloadIcs}
      >
        <i className="fa-regular fa-calendar-plus" aria-hidden="true" />
        <span>Lưu lịch (.ics)</span>
      </button>
      <a
        href={googleUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`btn btn-tc-outline ${sizeClass} d-inline-flex align-items-center justify-content-center gap-2`}
      >
        <i className="fa-brands fa-google" aria-hidden="true" />
        <span>Google Calendar</span>
      </a>
    </>
  );
}
