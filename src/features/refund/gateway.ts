import { createHash } from "node:crypto";

export type RefundGatewayResult =
  | { status: "SUCCEEDED"; providerReference: string }
  | { status: "FAILED"; failureReason: string };

export interface RefundTransferInput {
  refundId: string;
  attemptNo: number;
  amount: number;
  simulateFailure?: boolean;
}

export const SimulatedRefundGateway = {
  async executeRefundTransfer(input: RefundTransferInput): Promise<RefundGatewayResult> {
    if (input.simulateFailure) {
      return {
        status: "FAILED",
        failureReason: "Cổng hoàn tiền mô phỏng tạm thời từ chối giao dịch",
      };
    }

    const digest = createHash("sha256")
      .update(input.refundId)
      .digest("hex")
      .slice(0, 8)
      .toUpperCase();

    return {
      status: "SUCCEEDED",
      providerReference: `SIM-REF-${digest}-A${input.attemptNo}`,
    };
  },
};
