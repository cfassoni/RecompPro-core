import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  assertServerSecretConfigured,
  getServerSecret,
  getServerSecretProblem,
  LEGACY_DEFAULT_SECRET,
} from "../secrets";

describe("Server secret resolution", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.JWT_SECRET;
    delete process.env.SECRET_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  function setNodeEnv(value: string) {
    (process.env as Record<string, string>).NODE_ENV = value;
  }

  describe("in production", () => {
    beforeEach(() => setNodeEnv("production"));

    it("throws when no secret is configured", () => {
      expect(getServerSecretProblem()).toMatch(/not set/);
      expect(() => assertServerSecretConfigured()).toThrow(/SECRET_KEY/);
      expect(() => getServerSecret()).toThrow(/SECRET_KEY/);
    });

    it("treats a whitespace-only secret as missing", () => {
      process.env.SECRET_KEY = "   ";
      expect(() => assertServerSecretConfigured()).toThrow(/not set/);
    });

    it("rejects the legacy built-in default", () => {
      process.env.JWT_SECRET = LEGACY_DEFAULT_SECRET;
      expect(() => assertServerSecretConfigured()).toThrow(/publicly known default/);
    });

    it("rejects secrets that are too short", () => {
      process.env.SECRET_KEY = "short";
      expect(() => assertServerSecretConfigured()).toThrow(/at least 16/);
    });

    it("accepts a strong SECRET_KEY", () => {
      process.env.SECRET_KEY = "a-strong-random-secret-value-1234";
      expect(() => assertServerSecretConfigured()).not.toThrow();
      expect(getServerSecret()).toBe("a-strong-random-secret-value-1234");
    });

    it("prefers JWT_SECRET over SECRET_KEY", () => {
      process.env.JWT_SECRET = "jwt-secret-value-0123456789";
      process.env.SECRET_KEY = "secret-key-value-0123456789";
      expect(getServerSecret()).toBe("jwt-secret-value-0123456789");
    });
  });

  describe("outside production", () => {
    beforeEach(() => setNodeEnv("test"));

    it("does not throw and falls back to a development secret", () => {
      expect(() => assertServerSecretConfigured()).not.toThrow();
      const secret = getServerSecret();
      expect(secret.length).toBeGreaterThan(0);
      expect(secret).not.toBe(LEGACY_DEFAULT_SECRET);
    });

    it("uses the configured secret when present", () => {
      process.env.SECRET_KEY = "dev-secret";
      expect(getServerSecret()).toBe("dev-secret");
    });
  });
});
