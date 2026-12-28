import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  otpSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
} from "../validators";

describe("auth validators", () => {
  describe("registerSchema", () => {
    const validInput = {
      username: "  Nguyen.Van_A-01  ",
      email: "  User.Name@Example.COM ",
      name: "  Nguyễn Văn A  ",
      phone: " +84 912 345 678 ",
      password: "Password1234",
    };

    it("accepts valid input and normalizes username, email, name, and phone", () => {
      const result = registerSchema.safeParse(validInput);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.username).toBe("nguyen.van_a-01");
        expect(result.data.email).toBe("user.name@example.com");
        expect(result.data.name).toBe("Nguyễn Văn A");
        expect(result.data.phone).toBe("+84 912 345 678");
        expect(result.data.password).toBe("Password1234");
      }
    });

    it("enforces username length boundaries (3..100) and allowed charset", () => {
      expect(registerSchema.safeParse({ ...validInput, username: "ab" }).success).toBe(false);
      expect(registerSchema.safeParse({ ...validInput, username: "abc" }).success).toBe(true);
      expect(registerSchema.safeParse({ ...validInput, username: "a".repeat(100) }).success).toBe(
        true,
      );
      expect(registerSchema.safeParse({ ...validInput, username: "a".repeat(101) }).success).toBe(
        false,
      );
      expect(registerSchema.safeParse({ ...validInput, username: "bad user" }).success).toBe(false);
      expect(registerSchema.safeParse({ ...validInput, username: "user@name" }).success).toBe(
        false,
      );
    });

    it("enforces password length boundaries (12..256)", () => {
      expect(registerSchema.safeParse({ ...validInput, password: "a".repeat(11) }).success).toBe(
        false,
      );
      expect(registerSchema.safeParse({ ...validInput, password: "a".repeat(12) }).success).toBe(
        true,
      );
      expect(registerSchema.safeParse({ ...validInput, password: "a".repeat(256) }).success).toBe(
        true,
      );
      expect(registerSchema.safeParse({ ...validInput, password: "a".repeat(257) }).success).toBe(
        false,
      );
    });

    it("enforces email validity, max 320 chars, and lowercase normalization", () => {
      const parsed = registerSchema.safeParse({
        ...validInput,
        email: "  TEST@TicketsCenter.VN  ",
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.email).toBe("test@ticketscenter.vn");
      }

      expect(registerSchema.safeParse({ ...validInput, email: "not-an-email" }).success).toBe(
        false,
      );
      const longEmail = `${"a".repeat(310)}@example.com`; // 322 chars
      expect(registerSchema.safeParse({ ...validInput, email: longEmail }).success).toBe(false);
    });

    it("enforces name length boundaries (2..200)", () => {
      expect(registerSchema.safeParse({ ...validInput, name: "A" }).success).toBe(false);
      expect(registerSchema.safeParse({ ...validInput, name: "An" }).success).toBe(true);
      expect(registerSchema.safeParse({ ...validInput, name: "A".repeat(200) }).success).toBe(true);
      expect(registerSchema.safeParse({ ...validInput, name: "A".repeat(201) }).success).toBe(
        false,
      );
    });

    it("accepts optional/empty phone and validates format (8..30 chars of digits, +, space)", () => {
      const emptyPhone = registerSchema.safeParse({ ...validInput, phone: "" });
      expect(emptyPhone.success).toBe(true);
      if (emptyPhone.success) {
        expect(emptyPhone.data.phone).toBe("");
      }

      const omittedPhone = registerSchema.safeParse({
        username: "validuser",
        email: "valid@example.com",
        name: "Valid Name",
        password: "Password1234",
      });
      expect(omittedPhone.success).toBe(true);

      expect(registerSchema.safeParse({ ...validInput, phone: "1234567" }).success).toBe(false);
      expect(registerSchema.safeParse({ ...validInput, phone: "12345678" }).success).toBe(true);
      expect(registerSchema.safeParse({ ...validInput, phone: "1".repeat(30) }).success).toBe(true);
      expect(registerSchema.safeParse({ ...validInput, phone: "1".repeat(31) }).success).toBe(
        false,
      );
      expect(registerSchema.safeParse({ ...validInput, phone: "090-123-4567" }).success).toBe(
        false,
      );
      expect(registerSchema.safeParse({ ...validInput, phone: "09012345ab" }).success).toBe(false);
    });
  });

  describe("loginSchema", () => {
    it("accepts trimmed email or username and non-empty password", () => {
      const byEmail = loginSchema.safeParse({
        identifier: "  user@example.com  ",
        password: "secret",
      });
      expect(byEmail.success).toBe(true);
      if (byEmail.success) {
        expect(byEmail.data.identifier).toBe("user@example.com");
      }

      const byUsername = loginSchema.safeParse({
        identifier: "  organizer_01  ",
        password: "secret",
      });
      expect(byUsername.success).toBe(true);
      if (byUsername.success) {
        expect(byUsername.data.identifier).toBe("organizer_01");
      }
    });

    it("rejects empty identifier or empty password", () => {
      expect(loginSchema.safeParse({ identifier: "   ", password: "secret" }).success).toBe(false);
      expect(loginSchema.safeParse({ identifier: "user", password: "" }).success).toBe(false);
    });
  });

  describe("otpSchema", () => {
    it("accepts valid email and exact 6 digits", () => {
      const result = otpSchema.safeParse({
        email: "USER@Example.com",
        otp: "012345",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe("user@example.com");
        expect(result.data.otp).toBe("012345");
      }
    });

    it("rejects 5 digits, 7 digits, or non-digit characters", () => {
      expect(otpSchema.safeParse({ email: "a@b.co", otp: "12345" }).success).toBe(false);
      expect(otpSchema.safeParse({ email: "a@b.co", otp: "1234567" }).success).toBe(false);
      expect(otpSchema.safeParse({ email: "a@b.co", otp: "12345a" }).success).toBe(false);
      expect(otpSchema.safeParse({ email: "a@b.co", otp: "12 345" }).success).toBe(false);
    });
  });

  describe("forgotPasswordSchema", () => {
    it("validates and lowercases email", () => {
      const okRes = forgotPasswordSchema.safeParse({ email: "  Admin@TicketsCenter.VN " });
      expect(okRes.success).toBe(true);
      if (okRes.success) {
        expect(okRes.data.email).toBe("admin@ticketscenter.vn");
      }
      expect(forgotPasswordSchema.safeParse({ email: "bad" }).success).toBe(false);
    });
  });

  describe("resetPasswordSchema", () => {
    it("enforces email, 6-digit otp, and 12..256 char newPassword", () => {
      const okRes = resetPasswordSchema.safeParse({
        email: "USER@Example.com",
        otp: "654321",
        newPassword: "NewPassword123",
      });
      expect(okRes.success).toBe(true);
      if (okRes.success) {
        expect(okRes.data.email).toBe("user@example.com");
      }

      expect(
        resetPasswordSchema.safeParse({
          email: "user@example.com",
          otp: "65432",
          newPassword: "NewPassword123",
        }).success,
      ).toBe(false);
      expect(
        resetPasswordSchema.safeParse({
          email: "user@example.com",
          otp: "654321",
          newPassword: "short",
        }).success,
      ).toBe(false);
      expect(
        resetPasswordSchema.safeParse({
          email: "user@example.com",
          otp: "654321",
          newPassword: "x".repeat(257),
        }).success,
      ).toBe(false);
    });
  });

  describe("updateProfileSchema", () => {
    it("validates name and optional phone", () => {
      expect(updateProfileSchema.safeParse({ name: "Nguyễn B", phone: "" }).success).toBe(true);
      expect(
        updateProfileSchema.safeParse({ name: "Nguyễn B", phone: "+84 901234567" }).success,
      ).toBe(true);
      expect(updateProfileSchema.safeParse({ name: "A", phone: "" }).success).toBe(false);
      expect(updateProfileSchema.safeParse({ name: "Nguyễn B", phone: "1234" }).success).toBe(
        false,
      );
      expect(updateProfileSchema.safeParse({ name: "Nguyễn B", phone: "090-123456" }).success).toBe(
        false,
      );
    });
  });

  describe("changePasswordSchema", () => {
    it("requires non-empty currentPassword and 12..256 char newPassword", () => {
      expect(
        changePasswordSchema.safeParse({
          currentPassword: "old",
          newPassword: "NewPassword123",
        }).success,
      ).toBe(true);
      expect(
        changePasswordSchema.safeParse({
          currentPassword: "",
          newPassword: "NewPassword123",
        }).success,
      ).toBe(false);
      expect(
        changePasswordSchema.safeParse({
          currentPassword: "old",
          newPassword: "a".repeat(11),
        }).success,
      ).toBe(false);
      expect(
        changePasswordSchema.safeParse({
          currentPassword: "old",
          newPassword: "a".repeat(257),
        }).success,
      ).toBe(false);
    });
  });
});
