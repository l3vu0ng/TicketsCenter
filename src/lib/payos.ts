import { getEnv } from "./env";

export interface CreatePaymentLinkInput {
  orderCode: number;
  txnRef: string;
  amount: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  expiredAtEpochSeconds: number;
}

export interface PaymentLinkResult {
  checkoutUrl: string;
  providerReference: string;
}

export interface PaymentGatewayStatus {
  status: "CAPTURED" | "FAILED" | "UNKNOWN";
  providerReference?: string;
  amountPaid?: number;
}

export interface PaymentGateway {
  readonly provider: "PAYOS" | "MOCK";
  createLink(input: CreatePaymentLinkInput): Promise<PaymentLinkResult>;
  queryStatus(orderCode: number, expectedAmount: number): Promise<PaymentGatewayStatus>;
}

class MockPaymentGateway implements PaymentGateway {
  readonly provider = "MOCK" as const;

  async createLink(input: CreatePaymentLinkInput): Promise<PaymentLinkResult> {
    const appUrl = getEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    return {
      checkoutUrl: `${appUrl}/payments/mock/${encodeURIComponent(input.txnRef)}`,
      providerReference: `MOCK-${input.orderCode}`,
    };
  }

  async queryStatus(): Promise<PaymentGatewayStatus> {
    return { status: "UNKNOWN" };
  }
}

class PayosPaymentGateway implements PaymentGateway {
  readonly provider = "PAYOS" as const;

  private async getClient() {
    const env = getEnv();
    if (!env.PAYOS_CLIENT_ID || !env.PAYOS_API_KEY || !env.PAYOS_CHECKSUM_KEY) {
      throw new Error("Missing PAYOS_CLIENT_ID / PAYOS_API_KEY / PAYOS_CHECKSUM_KEY");
    }
    const { PayOS } = await import("@payos/node");
    return new PayOS({
      clientId: env.PAYOS_CLIENT_ID,
      apiKey: env.PAYOS_API_KEY,
      checksumKey: env.PAYOS_CHECKSUM_KEY,
    });
  }

  async createLink(input: CreatePaymentLinkInput): Promise<PaymentLinkResult> {
    const payos = await this.getClient();
    const res = await payos.paymentRequests.create({
      orderCode: input.orderCode,
      amount: input.amount,
      description: input.description.slice(0, 25),
      returnUrl: input.returnUrl,
      cancelUrl: input.cancelUrl,
      expiredAt: input.expiredAtEpochSeconds,
    });
    return {
      checkoutUrl: res.checkoutUrl,
      providerReference: res.paymentLinkId,
    };
  }

  async queryStatus(orderCode: number, expectedAmount: number): Promise<PaymentGatewayStatus> {
    const payos = await this.getClient();
    const info = await payos.paymentRequests.get(orderCode);
    if (info.status === "PAID" && info.amount === expectedAmount && info.amountPaid === expectedAmount) {
      return {
        status: "CAPTURED",
        providerReference: info.id,
        amountPaid: info.amountPaid,
      };
    }
    if (info.status === "CANCELLED" || info.status === "EXPIRED") {
      return { status: "FAILED", providerReference: info.id };
    }
    return { status: "UNKNOWN", providerReference: info.id };
  }
}

export function getPaymentGateway(): PaymentGateway {
  return getEnv().PAYMENT_PROVIDER === "payos"
    ? new PayosPaymentGateway()
    : new MockPaymentGateway();
}
