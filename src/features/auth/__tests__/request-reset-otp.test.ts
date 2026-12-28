import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendVerificationOTPMock, dbSelectMock } = vi.hoisted(() => ({
  sendVerificationOTPMock: vi.fn(),
  dbSelectMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      sendVerificationOTP: sendVerificationOTPMock,
    },
  },
}));

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: dbSelectMock,
  },
}));

import { requestResetOtpAction } from "../actions";

function mockQuerySequence(results: unknown[][]) {
  let callIndex = 0;
  dbSelectMock.mockImplementation(() => {
    const rows = results[callIndex] ?? [];
    callIndex += 1;
    const chain = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => Promise.resolve(rows),
    };
    return chain;
  });
}

describe("requestResetOtpAction anti-enumeration & cooldown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends OTP for an active user outside cooldown and returns neutral ok response", async () => {
    mockQuerySequence([
      [], // no recent verification row
      [{ id: "user-1", status: "ACTIVE" }],
    ]);

    const result = await requestResetOtpAction({ email: "active@example.com" });

    expect(sendVerificationOTPMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      ok: true,
      data: {
        message:
          "Nếu email tồn tại trong hệ thống, mã OTP đặt lại mật khẩu đã được gửi đến hộp thư của bạn.",
        cooldownSeconds: 60,
      },
    });
  });

  it("suppresses resend during 60s cooldown while returning the exact same neutral ok response", async () => {
    mockQuerySequence([
      [{ createdAt: new Date(Date.now() - 15_000) }], // 15s ago -> 45s remaining
    ]);

    const result = await requestResetOtpAction({ email: "active@example.com" });

    expect(sendVerificationOTPMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: true,
      data: {
        message:
          "Nếu email tồn tại trong hệ thống, mã OTP đặt lại mật khẩu đã được gửi đến hộp thư của bạn.",
        cooldownSeconds: 60,
      },
    });
  });

  it("returns the exact same neutral ok response for non-existent and disabled emails", async () => {
    mockQuerySequence([[], []]);
    const missingRes = await requestResetOtpAction({ email: "missing@example.com" });

    mockQuerySequence([[], [{ id: "user-2", status: "DISABLED" }]]);
    const disabledRes = await requestResetOtpAction({ email: "disabled@example.com" });

    expect(sendVerificationOTPMock).not.toHaveBeenCalled();
    expect(missingRes).toEqual(disabledRes);
    expect(missingRes.ok).toBe(true);
    if (missingRes.ok) {
      expect(missingRes.data.cooldownSeconds).toBe(60);
    }
  });
});
