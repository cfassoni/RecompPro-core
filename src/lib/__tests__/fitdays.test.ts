import { describe, it, expect, vi } from "vitest";
import {
  normalizeFitdaysRecord,
  filterFitdaysRecords,
  extractHeartRate,
  upsertFitdaysRecords,
} from "../fitdays/sync";
import {
  RecompFitdaysClient,
  hashFitdaysPassword,
  hashFitdaysLegacyPassword,
  isFitdaysCredentialsV2,
} from "../fitdays/client";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "@/db/schema";
import { sql } from "drizzle-orm";
import type { WeightRecord } from "fitdays-api";

function makeWeightRecord(overrides: Partial<WeightRecord> = {}): WeightRecord {
  return {
    accountId: "acc-1",
    accountUserId: "user-1",
    appDataId: "app-1",
    claimType: 0,
    createdAt: 1718000000,
    dataAt: 1718000000,
    dataSourceType: 1,
    displayUnit: 1,
    iotDeviceId: "dev-1",
    recordId: "rec-1",
    weight: 80.5,
    weightLb: 177.47,
    bodyCompositionInfo: {
      bmi: 24.5,
      bmr: 1750,
      bodyFat: 20.0,
      bodyScore: 88,
      bodyType: 1,
      boneMass: 3.2,
      fatMass: 16.1,
      lbm: 64.4,
      muscle: 75.0,
      muscleMass: 60.38,
      obesityDegree: 1.4,
      physicalAge: 28,
      protein: 18.0,
      proteinMass: 14.49,
      skeletalMuscle: 40.0,
      skeletalMuscleMass: 32.2,
      smi: 7.8,
      subcutaneousFat: 15.0,
      subcutaneousFatMass: 12.08,
      visceralFat: 8,
      water: 55.0,
      waterMass: 44.28,
      whr: 0.85,
    },
    hrInfo: { hr: 65, heartIndex: 3.1 },
    ...overrides,
  };
}

describe("Fitdays 2.0 Module", () => {
  describe("Heart Rate Extraction", () => {
    it("should extract positive heart rate and heart index from hrInfo", () => {
      expect(extractHeartRate({ hr: 65, heartIndex: 3.125 })).toEqual({
        heartRate: 65,
        heartIndex: 3.13,
      });
      expect(extractHeartRate({ heartRate: 72 })).toEqual({
        heartRate: 72,
        heartIndex: null,
      });
    });

    it("should return nulls when hrInfo is missing or non-positive", () => {
      expect(extractHeartRate(null)).toEqual({
        heartRate: null,
        heartIndex: null,
      });
      expect(extractHeartRate({ hr: 0 })).toEqual({
        heartRate: null,
        heartIndex: null,
      });
    });
  });

  describe("Record Normalization", () => {
    it("should normalize FitDays 2.0 WeightRecord and BodyComposition fields accurately", () => {
      const mockRecord = makeWeightRecord();
      const normalized = normalizeFitdaysRecord(mockRecord);

      expect(normalized.date.getTime()).toBe(1718000000 * 1000);
      expect(normalized.weight).toBe(80.5);
      expect(normalized.fatMass).toBe(16.1);
      expect(normalized.moistureContent).toBe(44.28);
      expect(normalized.skeletalMuscleMass).toBe(32.2);
      expect(normalized.muscleMass).toBe(60.38);
      expect(normalized.fatFreeMass).toBe(64.4);
      expect(normalized.proteinMass).toBe(14.49);
      expect(normalized.metabolicAge).toBe(28);
      expect(normalized.obesityScore).toBe(1);
      expect(normalized.bodyScore).toBe(88);
      expect(normalized.smi).toBe(7.8);
      expect(normalized.heartRate).toBe(65);
      expect(normalized.heartIndex).toBe(3.1);
      expect(normalized.targetWeight).toBe(0);
      expect(normalized.rightArmImpedanceHigh).toBeNull();
    });

    it("should fall back to percentage-based mass calculations when mass fields are absent", () => {
      const rec = makeWeightRecord({
        weight: 80,
        bodyCompositionInfo: {
          bmi: 24,
          bmr: 1700,
          bodyFat: 20,
          bodyScore: 85,
          bodyType: 1,
          boneMass: 3.1,
          fatMass: undefined as unknown as number,
          lbm: undefined as unknown as number,
          muscle: 75,
          muscleMass: undefined as unknown as number,
          obesityDegree: 0,
          physicalAge: 29,
          protein: 18,
          proteinMass: undefined as unknown as number,
          skeletalMuscle: 40,
          skeletalMuscleMass: undefined as unknown as number,
          smi: 7.5,
          subcutaneousFat: 14,
          subcutaneousFatMass: 11.2,
          visceralFat: 7,
          water: 55,
          waterMass: undefined as unknown as number,
          whr: 0.84,
        },
      });

      const normalized = normalizeFitdaysRecord(rec);
      expect(normalized.fatMass).toBe(16);
      expect(normalized.moistureContent).toBe(44);
      expect(normalized.skeletalMuscleMass).toBe(32);
      expect(normalized.muscleMass).toBe(60);
      expect(normalized.proteinMass).toBe(14.4);
      expect(normalized.fatFreeMass).toBe(64);
    });
  });

  describe("Record Filtering", () => {
    it("should filter by string accountUserId and weight-only preference", () => {
      const records: WeightRecord[] = [
        makeWeightRecord({ recordId: "r1", accountUserId: "u-10" }),
        makeWeightRecord({ recordId: "r2", accountUserId: "u-20" }),
        makeWeightRecord({
          recordId: "r3",
          accountUserId: "u-10",
          bodyCompositionInfo: null,
        }),
        makeWeightRecord({
          recordId: "r4",
          accountUserId: "u-10",
          bodyCompositionInfo: {
            ...makeWeightRecord().bodyCompositionInfo!,
            bodyFat: 0,
          },
        }),
      ];

      const filtered = filterFitdaysRecords(records, {
        selectedAccountUserId: "u-10",
        skipWeightOnly: true,
      });

      expect(filtered).toHaveLength(1);
      expect(filtered[0].recordId).toBe("r1");

      const withWeightOnly = filterFitdaysRecords(records, {
        selectedAccountUserId: "u-10",
        skipWeightOnly: false,
      });
      expect(withWeightOnly).toHaveLength(3);
      expect(withWeightOnly.map((r) => r.recordId)).toEqual(["r1", "r3", "r4"]);
    });
  });

  describe("Upsert Transaction Logic", () => {
    it("should insert new records and update existing records matching the canonical minute", async () => {
      const client = createClient({ url: ":memory:" });
      const testDb = drizzle(client, { schema });

      await testDb.run(sql`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE,
          hashed_password TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);

      await testDb.run(sql`
        CREATE TABLE recomp_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          date DATETIME NOT NULL,
          starred INTEGER NOT NULL DEFAULT 0,
          weight REAL NOT NULL,
          bmi REAL NOT NULL,
          body_fat_pct REAL NOT NULL,
          subcutaneous_fat_pct REAL NOT NULL,
          heart_rate REAL,
          heart_index REAL,
          visceral_fat REAL NOT NULL,
          body_water_pct REAL NOT NULL,
          skeletal_muscle_mass_pct REAL NOT NULL,
          muscle_mass REAL NOT NULL,
          bone_mass REAL NOT NULL,
          protein_pct REAL NOT NULL,
          bmr REAL NOT NULL,
          metabolic_age REAL NOT NULL,
          fat_mass REAL NOT NULL,
          moisture_content REAL NOT NULL,
          skeletal_muscle_mass REAL NOT NULL,
          muscle_rate_pct REAL NOT NULL,
          protein_mass REAL NOT NULL,
          obesity_score INTEGER NOT NULL,
          fat_free_mass REAL NOT NULL,
          smi REAL,
          body_score REAL NOT NULL,
          target_weight REAL NOT NULL,
          weight_control REAL NOT NULL,
          fat_control REAL NOT NULL,
          muscle_control REAL NOT NULL,
          right_arm_fat_mass REAL,
          right_arm_fat_pct REAL,
          right_arm_fat_level TEXT,
          right_arm_muscle_mass REAL,
          right_arm_muscle_pct REAL,
          right_arm_muscle_level TEXT,
          right_arm_impedance_high REAL,
          right_arm_impedance_low REAL,
          left_arm_fat_mass REAL,
          left_arm_fat_pct REAL,
          left_arm_fat_level TEXT,
          left_arm_muscle_mass REAL,
          left_arm_muscle_pct REAL,
          left_arm_muscle_level TEXT,
          left_arm_impedance_high REAL,
          left_arm_impedance_low REAL,
          trunk_fat_mass REAL,
          trunk_fat_pct REAL,
          trunk_fat_level TEXT,
          trunk_muscle_mass REAL,
          trunk_muscle_pct REAL,
          trunk_muscle_level TEXT,
          trunk_impedance_high REAL,
          trunk_impedance_low REAL,
          right_leg_fat_mass REAL,
          right_leg_fat_pct REAL,
          right_leg_fat_level TEXT,
          right_leg_muscle_mass REAL,
          right_leg_muscle_pct REAL,
          right_leg_muscle_level TEXT,
          right_leg_impedance_high REAL,
          right_leg_impedance_low REAL,
          left_leg_fat_mass REAL,
          left_leg_fat_pct REAL,
          left_leg_fat_level TEXT,
          left_leg_muscle_mass REAL,
          left_leg_muscle_pct REAL,
          left_leg_muscle_level TEXT,
          left_leg_impedance_high REAL,
          left_leg_impedance_low REAL,
          UNIQUE(user_id, date)
        );
      `);

      await testDb.run(
        sql`INSERT INTO users (id, email, hashed_password, created_at) VALUES (1, 'u@example.com', 'h', 1700000000);`
      );

      const date1 = new Date("2026-06-10T08:30:15Z");
      const date2 = new Date("2026-06-11T08:30:45Z");

      const rawRecord1 = makeWeightRecord({
        dataAt: Math.floor(date1.getTime() / 1000),
        weight: 80.0,
      });

      const rawRecord2 = makeWeightRecord({
        recordId: "rec-2",
        dataAt: Math.floor(date2.getTime() / 1000),
        weight: 79.5,
      });

      const res1 = await upsertFitdaysRecords(
        1,
        [normalizeFitdaysRecord(rawRecord1), normalizeFitdaysRecord(rawRecord2)],
        testDb
      );
      expect(res1.inserted).toBe(2);
      expect(res1.updated).toBe(0);

      const updatedRawRecord1 = makeWeightRecord({
        dataAt: Math.floor(date1.getTime() / 1000),
        weight: 80.2,
      });

      const res2 = await upsertFitdaysRecords(
        1,
        [normalizeFitdaysRecord(updatedRawRecord1)],
        testDb
      );
      expect(res2.inserted).toBe(0);
      expect(res2.updated).toBe(1);

      const rows = (await testDb.all(
        sql`SELECT id, weight, date FROM recomp_records WHERE user_id = 1 ORDER BY date ASC`
      )) as Array<{ id: number; weight: number; date: string }>;
      expect(rows).toHaveLength(2);
      expect(rows[0].weight).toBe(80.2);
    });
  });

  describe("RecompFitdaysClient", () => {
    it("should compute uppercase double-MD5 hashes for v2 and legacy passwords", () => {
      const v2Hash = hashFitdaysPassword("secret123");
      const v1Hash = hashFitdaysLegacyPassword("secret123");
      expect(v2Hash).toMatch(/^[0-9A-F]{32}$/);
      expect(v1Hash).toMatch(/^[0-9A-F]{32}$/);
      expect(v2Hash).not.toBe(v1Hash);
    });

    it("should validate v2 stored credentials guard", () => {
      expect(
        isFitdaysCredentialsV2({
          apiVersion: 2,
          email: "u@example.com",
          passwordHash: "H2",
          passwordHashV1: "H1",
          clientId: "CID",
          session: {
            accessToken: "at",
            accessTokenExpiresAt: 1000,
            refreshToken: "rt",
            refreshTokenExpiresAt: 2000,
            accountId: "acc",
          },
        })
      ).toBe(true);

      expect(
        isFitdaysCredentialsV2({
          email: "u@example.com",
          passwordHash: "H1",
          token: "legacy",
          uid: 101,
        })
      ).toBe(false);
    });

    it("should re-authenticate with stored password hashes and fire onSessionChange", async () => {
      const onSessionChange = vi.fn();
      const mockFetch = vi.fn().mockResolvedValueOnce({
        status: 200,
        text: async () =>
          JSON.stringify({
            code: 0,
            msg: "ok",
            data: {
              accessInfo: { accessToken: "new-at", expireAt: 1800000000 },
              refreshInfo: { refreshToken: "new-rt", expireAt: 1830000000 },
              accountInfo: { accountId: "acc-42" },
            },
          }),
      }) as unknown as typeof fetch;

      const client = new RecompFitdaysClient({
        fetchImpl: mockFetch,
        onSessionChange,
      });

      const session = await client.loginWithPasswordHashes(
        "user@example.com",
        "HASH_V2",
        "HASH_V1"
      );

      expect(session).toEqual({
        accessToken: "new-at",
        accessTokenExpiresAt: 1800000000,
        refreshToken: "new-rt",
        refreshTokenExpiresAt: 1830000000,
        accountId: "acc-42",
      });
      expect(client.session).toEqual(session);
      expect(onSessionChange).toHaveBeenCalledWith(session);
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/app/account/login"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            credentials: {
              identifier: "user@example.com",
              passwordHash: "HASH_V2",
              passwordHashV1: "HASH_V1",
            },
            type: 1,
          }),
        })
      );
    });

    it("should stop incremental pagination once records are older than cutoff", async () => {
      const client = new RecompFitdaysClient();
      const listSpy = vi
        .spyOn(client, "listWeightRecords")
        .mockResolvedValueOnce({
          list: [
            makeWeightRecord({ recordId: "r-new", dataAt: 2000 }),
            makeWeightRecord({ recordId: "r-edge", dataAt: 1700 }),
          ],
          page: { current: 1, size: 2, total: 4, pages: 2 },
        })
        .mockResolvedValueOnce({
          list: [
            makeWeightRecord({ recordId: "r-old-1", dataAt: 1000 }),
            makeWeightRecord({ recordId: "r-old-2", dataAt: 900 }),
          ],
          page: { current: 2, size: 2, total: 4, pages: 2 },
        });

      // since = 1800, overlap = 300 => cutoff = 1500
      // Page 1 last record is 1700 >= 1500 so it fetches page 2, where last is 900 < 1500 and stops.
      const res = await client.listWeightRecordsSince(1800, {
        overlapSeconds: 300,
        pageSize: 2,
      });

      expect(listSpy).toHaveBeenCalledTimes(2);
      expect(res.map((r) => r.recordId)).toEqual(["r-new", "r-edge"]);

      // Now test stopping on page 1 when last record is already below cutoff
      listSpy.mockClear();
      listSpy.mockResolvedValueOnce({
        list: [
          makeWeightRecord({ recordId: "r-new", dataAt: 2000 }),
          makeWeightRecord({ recordId: "r-old", dataAt: 1000 }),
        ],
        page: { current: 1, size: 2, total: 10, pages: 5 },
      });

      const resSinglePage = await client.listWeightRecordsSince(1800, {
        overlapSeconds: 300,
        pageSize: 2,
      });
      expect(listSpy).toHaveBeenCalledTimes(1);
      expect(resSinglePage.map((r) => r.recordId)).toEqual(["r-new"]);
    });
  });
});
