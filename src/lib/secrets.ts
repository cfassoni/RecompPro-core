/**
 * Server secret resolution.
 *
 * The app signs session tokens with JWT_SECRET (or SECRET_KEY) and, when
 * INTEGRATIONS_ENCRYPTION_KEY is not set, derives the integrations encryption
 * key from it. In production a missing or publicly known secret would let
 * anyone forge sessions, so the server refuses to start instead of silently
 * falling back to a default.
 */

/** Legacy default that used to ship in docker-compose files. Never valid in production. */
export const LEGACY_DEFAULT_SECRET = "recomp_pro_super_secret_key_12345_change_in_production";

/** Fallback used only outside production (local `next dev`, tests). */
const DEVELOPMENT_SECRET = "recomp_pro_development_only_secret";

export const MIN_SECRET_LENGTH = 16;

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function readConfiguredSecret(): string | undefined {
  const value = (process.env.JWT_SECRET || process.env.SECRET_KEY || "").trim();
  return value.length > 0 ? value : undefined;
}

/**
 * Returns a description of what is wrong with the configured secret for a
 * production deployment, or `null` when it is acceptable.
 */
export function getServerSecretProblem(): string | null {
  const secret = readConfiguredSecret();
  if (!secret) {
    return "SECRET_KEY (or JWT_SECRET) is not set.";
  }
  if (secret === LEGACY_DEFAULT_SECRET) {
    return "SECRET_KEY (or JWT_SECRET) is set to the publicly known default value.";
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    return `SECRET_KEY (or JWT_SECRET) must be at least ${MIN_SECRET_LENGTH} characters long.`;
  }
  return null;
}

/**
 * Throws in production when the server secret is missing or insecure.
 * Called once at startup from `src/instrumentation.ts`.
 */
export function assertServerSecretConfigured(): void {
  if (!isProduction()) return;
  const problem = getServerSecretProblem();
  if (problem) {
    throw new Error(
      `${problem} Set SECRET_KEY to a long random value (e.g. \`openssl rand -base64 48\`) and restart the container.`
    );
  }
}

/**
 * Returns the secret used for JWT signing and key derivation. In production it
 * never falls back to a default; outside production a fixed development secret
 * is used when none is configured.
 */
export function getServerSecret(): string {
  const secret = readConfiguredSecret();
  if (isProduction()) {
    assertServerSecretConfigured();
    return secret as string;
  }
  return secret ?? DEVELOPMENT_SECRET;
}
