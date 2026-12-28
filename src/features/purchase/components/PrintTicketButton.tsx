"use client";

export function PrintTicketButton() {
  return (
    <button
      type="button"
      className="btn btn-tc-dark px-4 d-inline-flex align-items-center justify-content-center gap-2"
      onClick={() => window.print()}
    >
      <i className="fa-solid fa-print" aria-hidden="true" />
      <span>In vé điện tử</span>
    </button>
  );
}
