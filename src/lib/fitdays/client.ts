import { createHash } from "node:crypto";
import {
  ACCESS_TOKEN_INVALID_CODE,
  APP_VER,
  FitDaysApiError,
  FitDaysClient,
  REFRESH_TOKEN_INVALID_CODE,
  REGION_HOSTS,
} from "fitdays-api";
import type {
  AccountInfo,
  AccountUser,
  BodyComposition,
  ClientOptions,
  Device,
  HeightRecord,
  Page,
  Region,
  Session,
  WeightListOptions,
  WeightRecord,
} from "fitdays-api";

export {
  ACCESS_TOKEN_INVALID_CODE,
  APP_VER,
  FitDaysApiError,
  FitDaysClient,
  REFRESH_TOKEN_INVALID_CODE,
  REGION_HOSTS,
};

export type {
  AccountInfo,
  AccountUser,
  BodyComposition,
  ClientOptions,
  Device,
  HeightRecord,
  Page,
  Region,
  Session,
  WeightListOptions,
  WeightRecord,
};

const FITDAYS_APP_NAME = "Fitdays2";
const FITDAYS_APP_PACKAGE = "cn.fitdays.fitdays";
const FITDAYS_DEVICE_OS = "android";
const FITDAYS_LEGACY_SALT = "hx";
const FITDAYS_LOGIN_PATH = "api/app/account/login";

function md5Hex(input: string): string {
  return createHash("md5").update(input, "utf8").digest("hex");
}

function doubleMd5(input: string): string {
  return md5Hex(md5Hex(input).toUpperCase()).toUpperCase();
}

/**
 * Computes the FitDays 2.0 `passwordHash` digest (uppercase double-MD5).
 */
export function hashFitdaysPassword(plaintext: string): string {
  return doubleMd5(plaintext);
}

/**
 * Computes the legacy `passwordHashV1` digest (uppercase double-MD5 with `"hx"` salt)
 * required so accounts migrated from FitDays 1.x can authenticate on 2.0.
 */
export function hashFitdaysLegacyPassword(plaintext: string): string {
  return doubleMd5(plaintext + FITDAYS_LEGACY_SALT);
}

export interface FitdaysStoredCredentialsV2 {
  apiVersion: 2;
  email: string;
  passwordHash: string;
  passwordHashV1: string;
  clientId: string;
  session: Session;
}

/**
 * Type guard verifying that decrypted credentials belong to a FitDays 2.0 connection.
 */
export function isFitdaysCredentialsV2(
  value: unknown
): value is FitdaysStoredCredentialsV2 {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (v.apiVersion !== 2) return false;
  if (
    typeof v.email !== "string" ||
    typeof v.passwordHash !== "string" ||
    typeof v.passwordHashV1 !== "string" ||
    typeof v.clientId !== "string"
  ) {
    return false;
  }
  if (!v.session || typeof v.session !== "object") return false;
  const s = v.session as Record<string, unknown>;
  return (
    typeof s.accessToken === "string" &&
    s.accessToken.length > 0 &&
    typeof s.refreshToken === "string" &&
    s.refreshToken.length > 0 &&
    typeof s.accountId === "string" &&
    s.accountId.length > 0 &&
    typeof s.accessTokenExpiresAt === "number" &&
    typeof s.refreshTokenExpiresAt === "number"
  );
}

interface LoginResponsePayload {
  code?: number;
  msg?: string;
  data?: {
    accessInfo?: {
      accessToken?: string;
      expireAt?: number;
    };
    refreshInfo?: {
      refreshToken?: string;
      expireAt?: number;
    };
    accountInfo?: {
      accountId?: string;
    };
  };
}

export class RecompFitdaysClient extends FitDaysClient {
  private readonly customFetch: typeof fetch;
  private readonly sessionChangeCallback?: (session: Session) => void;

  constructor(opts: ClientOptions = {}) {
    super(opts);
    this.customFetch = opts.fetchImpl ?? fetch;
    this.sessionChangeCallback = opts.onSessionChange;
  }

  /**
   * Authenticates with a plaintext identifier + password using the FitDays 2.0 SDK,
   * returning both the active session and the non-reversible double-MD5 hashes for encrypted storage.
   */
  public loginWithPlainPassword = async (
    identifier: string,
    plainPassword: string
  ): Promise<{
    session: Session;
    passwordHash: string;
    passwordHashV1: string;
  }> => {
    const session = await this.login(identifier, plainPassword);
    return {
      session,
      passwordHash: hashFitdaysPassword(plainPassword),
      passwordHashV1: hashFitdaysLegacyPassword(plainPassword),
    };
  };

  /**
   * Re-authenticates unattended using stored `passwordHash` + `passwordHashV1` digests
   * when the FitDays 2.0 refresh token is invalidated (e.g. error 10605 after mobile app login).
   */
  public loginWithPasswordHashes = async (
    identifier: string,
    passwordHash: string,
    passwordHashV1: string
  ): Promise<Session> => {
    const url = `${this.baseUrl}/${FITDAYS_LOGIN_PATH}`;
    const res = await this.customFetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": `Fitdays/${APP_VER}`,
        "x-wl-app": FITDAYS_APP_NAME,
        "x-wl-app-package": FITDAYS_APP_PACKAGE,
        "x-wl-app-ver": APP_VER,
        "x-wl-client-id": this.clientId,
        "x-wl-country": this.country,
        "x-wl-device-model": this.deviceModel,
        "x-wl-device-os": FITDAYS_DEVICE_OS,
        "x-wl-language": this.language,
        "x-wl-timezone": this.timezone,
      },
      body: JSON.stringify({
        credentials: {
          identifier,
          passwordHash,
          passwordHashV1,
        },
        type: 1,
      }),
    });

    const text = await res.text();
    let parsed: LoginResponsePayload;
    try {
      parsed = JSON.parse(text) as LoginResponsePayload;
    } catch {
      throw new FitDaysApiError(
        res.status,
        text,
        `Non-JSON response: ${text.slice(0, 200)}`
      );
    }

    if (typeof parsed.code !== "number") {
      throw new FitDaysApiError(
        res.status,
        parsed,
        `Unexpected response: ${text.slice(0, 200)}`
      );
    }

    if (parsed.code !== 0) {
      const msg =
        parsed.msg === undefined || parsed.msg === ""
          ? `FitDays API error ${parsed.code}`
          : parsed.msg;
      throw new FitDaysApiError(parsed.code, parsed, msg);
    }

    const accessInfo = parsed.data?.accessInfo;
    const refreshInfo = parsed.data?.refreshInfo;
    const accountId = parsed.data?.accountInfo?.accountId;

    if (
      !accessInfo?.accessToken ||
      typeof accessInfo.expireAt !== "number" ||
      !refreshInfo?.refreshToken ||
      typeof refreshInfo.expireAt !== "number" ||
      !accountId
    ) {
      throw new FitDaysApiError(
        parsed.code,
        parsed,
        "Failed to log in: response is missing tokens or accountId"
      );
    }

    this.session = {
      accessToken: accessInfo.accessToken,
      accessTokenExpiresAt: accessInfo.expireAt,
      accountId,
      refreshToken: refreshInfo.refreshToken,
      refreshTokenExpiresAt: refreshInfo.expireAt,
    };

    this.sessionChangeCallback?.(this.session);
    return this.session;
  };

  /**
   * Fetches weight records newer than `sinceUnixSeconds` (minus a small overlap window)
   * by walking newest-first pages and stopping as soon as records are older than the cutoff.
   */
  public listWeightRecordsSince = async (
    sinceUnixSeconds: number,
    opts: {
      includeBodyComposition?: boolean;
      overlapSeconds?: number;
      pageSize?: number;
    } = {}
  ): Promise<WeightRecord[]> => {
    const includeBodyComposition = opts.includeBodyComposition ?? true;
    const overlapSeconds = opts.overlapSeconds ?? 300;
    const pageSize = opts.pageSize ?? 100;
    const cutoff = Math.max(0, sinceUnixSeconds - overlapSeconds);

    const collected: WeightRecord[] = [];

    for (let page = 1; ; page++) {
      const result = await this.listWeightRecords({
        page,
        pageSize,
        includeBodyComposition,
      });

      if (result.list.length === 0) {
        return collected;
      }

      for (const record of result.list) {
        if (record.dataAt >= cutoff) {
          collected.push(record);
        }
      }

      const lastRecord = result.list[result.list.length - 1];
      if (
        (lastRecord && lastRecord.dataAt < cutoff) ||
        page >= result.page.pages
      ) {
        return collected;
      }
    }
  };
}
