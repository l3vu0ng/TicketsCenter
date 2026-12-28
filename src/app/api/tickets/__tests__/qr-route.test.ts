import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifyTicketQr } from "@/lib/qr";
import type { SessionUser } from "@/lib/session";

const TEST_SECRET = "unit-test-ticket-qr-secret-key-at-least-32-bytes!";
const TICKET_ID = "11111111-2222-3333-4444-555555555555";
const OWNER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const { getCurrentUserMock, getTicketForQrEndpointMock, toBufferMock } = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn<() => Promise<SessionUser | null>>(),
  getTicketForQrEndpointMock: vi.fn(),
  toBufferMock: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  getCurrentUser: () => getCurrentUserMock(),
}));

vi.mock("@/features/purchase/buyer-queries", () => ({
  getTicketForQrEndpoint: (id: string) => getTicketForQrEndpointMock(id),
}));

vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    TICKET_QR_SECRET: TEST_SECRET,
  }),
}));

vi.mock("qrcode", async (importOriginal) => {
  const actual = await importOriginal<typeof import("qrcode")>();
  const actualWithDefault = actual as typeof import("qrcode") & {
    default?: typeof import("qrcode");
  };
  const realToBuffer = actual.toBuffer ?? actualWithDefault.default?.toBuffer;
  if (!realToBuffer) {
    throw new Error("qrcode.toBuffer not available");
  }
  toBufferMock.mockImplementation((text: string, options?: unknown) =>
    (realToBuffer as (t: string, opts?: unknown) => Promise<Buffer>)(text, options),
  );
  return {
    ...actual,
    toBuffer: toBufferMock,
    default: {
      ...(actualWithDefault.default ?? actual),
      toBuffer: toBufferMock,
    },
  };
});

import { GET } from "../[id]/qr/route";

function makeUser(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: OWNER_ID,
    email: "buyer@example.com",
    emailVerified: true,
    name: "Nguyen Van A",
    username: "nguyenvana",
    phone: null,
    platformRole: "CUSTOMER",
    status: "ACTIVE",
    memberships: [],
    ...overrides,
  };
}

function makeRequest(id: string, query = ""): Request {
  const suffix = query ? `?${query}` : "";
  return new Request(`http://localhost:3000/api/tickets/${id}/qr${suffix}`);
}

describe("GET /api/tickets/[id]/qr", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUserMock.mockResolvedValue(makeUser());
    getTicketForQrEndpointMock.mockResolvedValue({
      ticketId: TICKET_ID,
      ownerUserId: OWNER_ID,
      eventTitle: "Indie Night Saigon",
      zoneName: "VIP",
      seatLabel: "A1",
      status: "ACTIVE",
    });
  });

  it("returns 400 for invalid UUID", async () => {
    const res = await GET(makeRequest("not-a-uuid"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });
    expect(res.status).toBe(400);
    expect(getCurrentUserMock).not.toHaveBeenCalled();
    expect(getTicketForQrEndpointMock).not.toHaveBeenCalled();
  });

  it.each(["99", "1001", "abc", "300.5", "-100", "300px", ""])(
    "returns 400 for invalid size=%j",
    async (size) => {
      const res = await GET(makeRequest(TICKET_ID, `size=${encodeURIComponent(size)}`), {
        params: Promise.resolve({ id: TICKET_ID }),
      });
      expect(res.status).toBe(400);
      expect(getCurrentUserMock).not.toHaveBeenCalled();
    },
  );

  it("returns 401 when unauthenticated", async () => {
    getCurrentUserMock.mockResolvedValue(null);
    const res = await GET(makeRequest(TICKET_ID), {
      params: Promise.resolve({ id: TICKET_ID }),
    });
    expect(res.status).toBe(401);
    expect(getTicketForQrEndpointMock).not.toHaveBeenCalled();
  });

  it("returns 404 when ticket does not exist", async () => {
    getTicketForQrEndpointMock.mockResolvedValue(null);
    const res = await GET(makeRequest(TICKET_ID), {
      params: Promise.resolve({ id: TICKET_ID }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 when authenticated customer does not own the ticket", async () => {
    getCurrentUserMock.mockResolvedValue(makeUser({ id: OTHER_USER_ID, platformRole: "CUSTOMER" }));
    const res = await GET(makeRequest(TICKET_ID), {
      params: Promise.resolve({ id: TICKET_ID }),
    });
    expect(res.status).toBe(403);
    expect(toBufferMock).not.toHaveBeenCalled();
  });

  it("returns 200 PNG with exact headers and signed HMAC QR payload for owner", async () => {
    const res = await GET(makeRequest(TICKET_ID, "size=320"), {
      params: Promise.resolve({ id: TICKET_ID }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=300");
    expect(res.headers.get("Vary")).toBe("Cookie");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 8))).toEqual(PNG_MAGIC);

    expect(toBufferMock).toHaveBeenCalledTimes(1);
    const [qrPayload, qrOptions] = toBufferMock.mock.calls[0] as [
      string,
      { type: string; width: number; margin: number; errorCorrectionLevel: string },
    ];
    expect(qrOptions).toMatchObject({
      type: "png",
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
    });
    expect(verifyTicketQr(qrPayload, TEST_SECRET)).toEqual({
      ok: true,
      payload: {
        id: TICKET_ID,
        name: "Indie Night Saigon - VIP / A1",
      },
    });
  });

  it("returns 200 with default size 300 and omits seat suffix for standing tickets", async () => {
    getTicketForQrEndpointMock.mockResolvedValue({
      ticketId: TICKET_ID,
      ownerUserId: OWNER_ID,
      eventTitle: "Indie Night Saigon",
      zoneName: "GA Standing",
      seatLabel: null,
      status: "ACTIVE",
    });

    const res = await GET(makeRequest(TICKET_ID), {
      params: Promise.resolve({ id: TICKET_ID }),
    });

    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 8))).toEqual(PNG_MAGIC);

    const [qrPayload, qrOptions] = toBufferMock.mock.calls[0] as [
      string,
      { width: number },
    ];
    expect(qrOptions.width).toBe(300);
    expect(verifyTicketQr(qrPayload, TEST_SECRET)).toEqual({
      ok: true,
      payload: {
        id: TICKET_ID,
        name: "Indie Night Saigon - GA Standing",
      },
    });
  });

  it("allows ADMIN to download QR for another user's ticket", async () => {
    getCurrentUserMock.mockResolvedValue(makeUser({ id: ADMIN_ID, platformRole: "ADMIN" }));

    const res = await GET(makeRequest(TICKET_ID, "size=100"), {
      params: Promise.resolve({ id: TICKET_ID }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 8))).toEqual(PNG_MAGIC);
    expect((toBufferMock.mock.calls[0]?.[1] as { width: number }).width).toBe(100);
  });

  it("accepts upper bound size=1000", async () => {
    const res = await GET(makeRequest(TICKET_ID, "size=1000"), {
      params: Promise.resolve({ id: TICKET_ID }),
    });
    expect(res.status).toBe(200);
    expect((toBufferMock.mock.calls[0]?.[1] as { width: number }).width).toBe(1000);
  });
});
