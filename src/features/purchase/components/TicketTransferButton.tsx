"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { EditorialModal } from "@/components/EditorialModal";
import { transferTicketAction } from "../transfer-actions";

export interface TicketTransferButtonProps {
  ticketId: string;
  ticketCode: string;
  eventTitle: string;
}

export function TicketTransferButton({
  ticketId,
  ticketCode,
  eventTitle,
}: TicketTransferButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    startTransition(async () => {
      const res = await transferTicketAction({
        ticketId,
        recipientEmail,
        note,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      setOpen(false);
      router.push("/me/tickets");
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-tc-dark px-4 d-inline-flex align-items-center justify-content-center gap-2"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        <i className="fa-solid fa-right-left" aria-hidden="true" />
        <span>Chuyển nhượng vé</span>
      </button>

      <EditorialModal
        open={open}
        title="Chuyển nhượng vé an toàn"
        variant="danger"
        busy={isPending}
        onClose={() => {
          if (!isPending) setOpen(false);
        }}
      >
        <form onSubmit={handleSubmit}>
          <div className="px-4 py-3 d-flex flex-column gap-3">
            <div className="tc-callout small mb-0">
              <strong>Lưu ý bảo mật:</strong> Sau khi chuyển vé <span className="tc-mono">{ticketCode}</span>{" "}
              ({eventTitle}), <strong>mã QR và mã vé cũ sẽ lập tức bị vô hiệu hóa</strong> và hệ
              thống sẽ phát hành mã QR mới cho tài khoản người nhận.
            </div>

            {error ? (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                {error}
              </div>
            ) : null}

            <div>
              <label htmlFor="transfer-recipient-email" className="form-label small fw-semibold">
                Email tài khoản TicketsCenter người nhận *
              </label>
              <input
                id="transfer-recipient-email"
                type="email"
                className="form-control"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="banbe@example.com"
                disabled={isPending}
                required
              />
            </div>

            <div>
              <label htmlFor="transfer-note" className="form-label small fw-semibold">
                Lời nhắn <span className="text-secondary fw-normal">(tùy chọn)</span>
              </label>
              <input
                id="transfer-note"
                type="text"
                className="form-control"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Tặng bạn vé đi xem chung nhé!"
                maxLength={240}
                disabled={isPending}
              />
            </div>
          </div>

          <div className="d-flex justify-content-end gap-2 px-4 py-3 border-top bg-light">
            <button
              type="button"
              className="btn btn-tc-outline px-4"
              disabled={isPending}
              onClick={() => setOpen(false)}
            >
              Hủy
            </button>
            <button type="submit" className="btn btn-tc-primary px-4" disabled={isPending}>
              {isPending ? "Đang chuyển..." : "Xác nhận chuyển vé"}
            </button>
          </div>
        </form>
      </EditorialModal>
    </>
  );
}
