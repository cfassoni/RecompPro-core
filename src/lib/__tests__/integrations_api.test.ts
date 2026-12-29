import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { NextRequest } from "next/server";
import { ensureTablesExist } from "@/db/initDb";
import { GET as getIntegrations } from "@/app/api/integrations/route";
import { POST as connectFitdays } from "@/app/api/integrations/fitdays/connect/route";
import { POST as selectProfile } from "@/app/api/integrations/fitdays/select-profile/route";
import { POST as syncFitdays } from "@/app/api/integrations/fitdays/sync/route";
import {
  DELETE as disconnectFitdays,
  PATCH as patchFitdaysConfig,
} from "@/app/api/integrations/fitdays/route";
import { db } from "@/db/client";
import { users, userIntegrations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { createAccessToken } from "@/lib/auth";
import type { ClientOptions, Session } from "fitdays-api";

const mockBehavior = vi.hoisted(() => ({
  onListWeightRecordsSince: null as null | ((opts: { onSessionChange?: (s: Session) => void }) => Promise<unknown>),
  onListAllWeightRecords: null as null | ((opts: { onSessionChange?: (s: Session) => void }) => Promise<unknown>),
  loginWithPasswordHashes: null as null | ((opts: { onSessionChange?: (s: Session) => void }) => Promise<Session>),
}));

// Mock @/lib/fitdays/client preserving real errors/guards
vi.mock("@/lib/fitdays/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fitdays/client")>();
  return {
    ...actual,
    RecompFitdaysClient: class {
      baseUrl = "https://us-api.fitdays.com";
      country = "US";
      clientId = "MOCK-CLIENT-ID";
      session: Session | null = {
        accessToken: "mock-access-token",
        accessTokenExpiresAt: 1800000000,
        refreshToken: "mock-refresh-token",
        refreshTokenExpiresAt: 1830000000,
        accountId: "acc-101",
      };
      private readonly onSessionChange?: (s: Session) => void;

      constructor(opts: ClientOptions = {}) {
        if (opts.baseUrl) this.baseUrl = opts.baseUrl;
        if (opts.country) this.country = opts.country;
        if (opts.clientId) this.clientId = opts.clientId;
        this.onSessionChange = opts.onSessionChange;
      }

      loginWithPlainPassword = vi.fn().mockImplementation(async () => {
        const s: Session = {
          accessToken: "mock-access-token",
          accessTokenExpiresAt: 1800000000,
          refreshToken: "mock-refresh-token",
          refreshTokenExpiresAt: 1830000000,
          accountId: "acc-101",
        };
        this.session = s;
        this.onSessionChange?.(s);
        return {
          session: s,
          passwordHash: "MOCK_V2_HASH",
          passwordHashV1: "MOCK_V1_HASH",
        };
      });

      loginWithPasswordHashes = vi.fn().mockImplementation(async () => {
        if (mockBehavior.loginWithPasswordHashes) {
          const s = await mockBehavior.loginWithPasswordHashes({
            onSessionChange: this.onSessionChange,
          });
          this.session = s;
          this.onSessionChange?.(s);
          return s;
        }
        const s: Session = {
          accessToken: "reauth-access-token",
          accessTokenExpiresAt: 1800005000,
          refreshToken: "reauth-refresh-token",
          refreshTokenExpiresAt: 1830005000,
          accountId: "acc-101",
        };
        this.session = s;
        this.onSessionChange?.(s);
        return s;
      });

      getAccountInfo = vi.fn().mockResolvedValue({
        accountId: "acc-101",
        activeAccountUserId: "au-1001",
        adminAccountUserId: "au-1001",
        createdAt: 1700000000,
        username: "fitdays@example.com",
      });

      listAccountUsers = vi.fn().mockResolvedValue([
        {
          accountUserId: "au-1001",
          nickname: "Test User",
          isAdmin: 1,
          shortId: 1001,
          type: 0,
          createdAt: 1700000000,
          updatedAt: 1700000000,
        },
        {
          accountUserId: "au-1002",
          nickname: "Family Member",
          isAdmin: 0,
          shortId: 1002,
          type: 1,
          createdAt: 1700000000,
          updatedAt: 1700000000,
        },
      ]);

      listDevices = vi.fn().mockResolvedValue([
        {
          productName: "My Fitdays Scale",
          bleName: "Fitdays-Scale",
          model: "CF516",
          mac: "AA:BB:CC:DD:EE:FF",
          sn: "SN123",
          bindAt: 1700000000,
          firmwareVersion: "1.0",
          hardwareVersion: "1.0",
          iotDeviceId: "iot-1",
          iotProductId: "prod-1",
          subType: 0,
          type: 1,
        },
      ]);

      listAllWeightRecords = vi.fn().mockImplementation(async () => {
        if (mockBehavior.onListAllWeightRecords) {
          return mockBehavior.onListAllWeightRecords({
            onSessionChange: this.onSessionChange,
          });
        }
        return [
          {
            accountId: "acc-101",
            accountUserId: "au-1001",
            appDataId: "app-1",
            claimType: 0,
            createdAt: 1718000000,
            dataAt: 1718000000,
            dataSourceType: 1,
            displayUnit: 1,
            iotDeviceId: "iot-1",
            recordId: "rec-1",
            weight: 72.0,
            weightLb: 158.73,
            bodyCompositionInfo: {
              bmi: 23.5,
              bmr: 1700,
              bodyFat: 18.0,
              bodyScore: 86,
              bodyType: 1,
              boneMass: 3.1,
              fatMass: 12.96,
              lbm: 59.04,
              muscle: 78.0,
              muscleMass: 56.16,
              obesityDegree: 0,
              physicalAge: 26,
              protein: 19.0,
              proteinMass: 13.68,
              skeletalMuscle: 42.0,
              skeletalMuscleMass: 30.24,
              smi: 7.9,
              subcutaneousFat: 14.0,
              subcutaneousFatMass: 10.08,
              visceralFat: 6,
              water: 58.0,
              waterMass: 41.76,
              whr: 0.84,
            },
            hrInfo: { hr: 62 },
          },
        ];
      });

      listWeightRecordsSince = vi.fn().mockImplementation(async () => {
        if (mockBehavior.onListWeightRecordsSince) {
          return mockBehavior.onListWeightRecordsSince({
            onSessionChange: this.onSessionChange,
          });
        }
        return [];
      });
    },
  };
});

function makeV2Credentials() {
  return {
    apiVersion: 2,
    email: "fitdays@example.com",
    passwordHash: "HASH_V2",
    passwordHashV1: "HASH_V1",
    clientId: "MOCK-CLIENT-ID",
    session: {
      accessToken: "initial-at",
      accessTokenExpiresAt: 1800000000,
      refreshToken: "initial-rt",
      refreshTokenExpiresAt: 1830000000,
      accountId: "acc-101",
    },
  };
}

describe("Integrations API Routes (FitDays 2.0)", () => {
  let testUserId: number;
  let authToken: string;

  beforeAll(async () => {
    await ensureTablesExist();
  });

  beforeEach(async () => {
    mockBehavior.onListWeightRecordsSince = null;
    mockBehavior.onListAllWeightRecords = null;
    mockBehavior.loginWithPasswordHashes = null;

    await db.delete(userIntegrations);
    await db.delete(users);

    const [insertedUser] = await db
      .insert(users)
      .values({
        email: "integration_test@example.com",
        hashedPassword: "hashed_test_password",
        emailConfirmed: true,
        createdAt: new Date(),
      })
      .returning();

    testUserId = insertedUser.id;
    authToken = await createAccessToken({
      sub: "integration_test@example.com",
      userId: testUserId,
      email: "integration_test@example.com",
    });
  });

  it("should return empty list when no integrations are configured", async () => {
    const req = new NextRequest("http://localhost/api/integrations", {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const res = await getIntegrations(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual([]);
  });

  it("should connect Fitdays 2.0 account, encrypt v2 credentials, and discover profiles", async () => {
    const req = new NextRequest("http://localhost/api/integrations/fitdays/connect", {
      method: "POST",
      body: JSON.stringify({
        email: "fitdays@example.com",
        password: "secret_password",
        region: "us",
      }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
    });

    const res = await connectFitdays(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.activeAccountUserId).toBe("au-1001");
    expect(json.profiles).toHaveLength(2);
    expect(json.profiles[0]).toEqual({
      accountUserId: "au-1001",
      nickname: "Test User",
      isAdmin: true,
      shortId: 1001,
    });
    expect(json.devices).toHaveLength(1);

    const stored = await db.query.userIntegrations.findFirst({
      where: eq(userIntegrations.userId, testUserId),
    });
    expect(stored).toBeDefined();
    expect(stored?.accountIdentifier).toBe("fitdays@example.com");
    expect(stored?.encryptedCredentials).toContain('"v":1');
    expect(stored?.encryptedCredentials).not.toContain("secret_password");

    const decrypted = decryptJson<Record<string, unknown>>(stored!.encryptedCredentials);
    expect(decrypted.apiVersion).toBe(2);
    expect(decrypted.passwordHash).toBe("MOCK_V2_HASH");
    expect(decrypted.passwordHashV1).toBe("MOCK_V1_HASH");
  });

  it("should select member profile by accountUserId and perform initial sync", async () => {
    await db.insert(userIntegrations).values({
      userId: testUserId,
      provider: "fitdays",
      accountIdentifier: "fitdays@example.com",
      encryptedCredentials: encryptJson(makeV2Credentials()),
      configJson: JSON.stringify({
        apiVersion: 2,
        region: "us",
        profiles: [{ accountUserId: "au-1001", nickname: "Test User" }],
        devices: [],
        skipWeightOnly: true,
      }),
      status: "connected",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const req = new NextRequest("http://localhost/api/integrations/fitdays/select-profile", {
      method: "POST",
      body: JSON.stringify({
        accountUserId: "au-1001",
        syncNow: true,
      }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
    });

    const res = await selectProfile(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.selectedAccountUserId).toBe("au-1001");
    expect(json.result.inserted).toBe(1);
  });

  it("should trigger incremental sync and persist rotated tokens onSessionChange", async () => {
    await db.insert(userIntegrations).values({
      userId: testUserId,
      provider: "fitdays",
      accountIdentifier: "fitdays@example.com",
      encryptedCredentials: encryptJson(makeV2Credentials()),
      configJson: JSON.stringify({
        apiVersion: 2,
        region: "us",
        selectedAccountUserId: "au-1001",
        skipWeightOnly: true,
      }),
      status: "connected",
      lastSyncedAt: new Date(Date.now() - 3600000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    mockBehavior.onListWeightRecordsSince = async ({ onSessionChange }) => {
      onSessionChange?.({
        accessToken: "rotated-at",
        accessTokenExpiresAt: 1800009999,
        refreshToken: "rotated-rt",
        refreshTokenExpiresAt: 1830009999,
        accountId: "acc-101",
      });
      return [];
    };

    const req = new NextRequest("http://localhost/api/integrations/fitdays/sync", {
      method: "POST",
      body: JSON.stringify({ forceFull: false }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
    });

    const res = await syncFitdays(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.lastSyncedAt).toBeDefined();

    const updated = await db.query.userIntegrations.findFirst({
      where: eq(userIntegrations.userId, testUserId),
    });
    const decrypted = decryptJson<{ session: Session }>(updated!.encryptedCredentials);
    expect(decrypted.session.accessToken).toBe("rotated-at");
    expect(decrypted.session.refreshToken).toBe("rotated-rt");
  });

  it("should auto re-authenticate on REFRESH_TOKEN_INVALID_CODE (10605) and persist new session", async () => {
    const { FitDaysApiError, REFRESH_TOKEN_INVALID_CODE } = await import("@/lib/fitdays/client");

    await db.insert(userIntegrations).values({
      userId: testUserId,
      provider: "fitdays",
      accountIdentifier: "fitdays@example.com",
      encryptedCredentials: encryptJson(makeV2Credentials()),
      configJson: JSON.stringify({
        apiVersion: 2,
        region: "us",
        selectedAccountUserId: "au-1001",
        skipWeightOnly: true,
      }),
      status: "connected",
      lastSyncedAt: new Date(Date.now() - 3600000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    let callCount = 0;
    mockBehavior.onListWeightRecordsSince = async () => {
      callCount++;
      if (callCount === 1) {
        throw new FitDaysApiError(REFRESH_TOKEN_INVALID_CODE, { code: REFRESH_TOKEN_INVALID_CODE }, "Refresh token invalid");
      }
      return [];
    };

    const req = new NextRequest("http://localhost/api/integrations/fitdays/sync", {
      method: "POST",
      body: JSON.stringify({ forceFull: false }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
    });

    const res = await syncFitdays(req);
    expect(res.status).toBe(200);
    expect(callCount).toBe(2);

    const updated = await db.query.userIntegrations.findFirst({
      where: eq(userIntegrations.userId, testUserId),
    });
    const decrypted = decryptJson<{ session: Session }>(updated!.encryptedCredentials);
    expect(decrypted.session.accessToken).toBe("reauth-access-token");
    expect(decrypted.session.refreshToken).toBe("reauth-refresh-token");
  });

  it("should flag legacy v1 integrations with needsReconnect and return 409 on sync", async () => {
    await db.insert(userIntegrations).values({
      userId: testUserId,
      provider: "fitdays",
      accountIdentifier: "legacy@example.com",
      encryptedCredentials: encryptJson({
        email: "legacy@example.com",
        passwordHash: "LEGACY_HASH",
        token: "legacy-tok",
        uid: 101,
      }),
      configJson: JSON.stringify({
        selectedSuid: 1001,
        skipWeightOnly: true,
      }),
      status: "connected",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const listReq = new NextRequest("http://localhost/api/integrations", {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const listRes = await getIntegrations(listReq);
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson[0].config.needsReconnect).toBe(true);

    const syncReq = new NextRequest("http://localhost/api/integrations/fitdays/sync", {
      method: "POST",
      body: JSON.stringify({ forceFull: false }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
    });
    const syncRes = await syncFitdays(syncReq);
    expect(syncRes.status).toBe(409);
  });

  it("should update config flags via PATCH", async () => {
    await db.insert(userIntegrations).values({
      userId: testUserId,
      provider: "fitdays",
      accountIdentifier: "fitdays@example.com",
      encryptedCredentials: encryptJson(makeV2Credentials()),
      configJson: JSON.stringify({
        apiVersion: 2,
        skipWeightOnly: true,
      }),
      status: "connected",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const req = new NextRequest("http://localhost/api/integrations/fitdays", {
      method: "PATCH",
      body: JSON.stringify({
        skipWeightOnly: false,
      }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      },
    });

    const res = await patchFitdaysConfig(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.config.skipWeightOnly).toBe(false);
  });

  it("should revoke and delete integration via DELETE", async () => {
    await db.insert(userIntegrations).values({
      userId: testUserId,
      provider: "fitdays",
      accountIdentifier: "fitdays@example.com",
      encryptedCredentials: encryptJson(makeV2Credentials()),
      status: "connected",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const req = new NextRequest("http://localhost/api/integrations/fitdays", {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });

    const res = await disconnectFitdays(req);
    expect(res.status).toBe(200);

    const remaining = await db.query.userIntegrations.findMany({
      where: eq(userIntegrations.userId, testUserId),
    });
    expect(remaining).toHaveLength(0);
  });
});
