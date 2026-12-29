import { normalizeToMinute, formatRecordDateKey } from "@/lib/dateUtils";
import { db } from "@/db/client";
import { recompRecords } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { WeightRecord } from "fitdays-api";

const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface NormalizedFitdaysRecord {
  date: Date;
  weight: number;
  bmi: number;
  bodyFatPct: number;
  subcutaneousFatPct: number;
  heartRate: number | null;
  heartIndex: number | null;
  visceralFat: number;
  bodyWaterPct: number;
  skeletalMuscleMassPct: number;
  muscleMass: number;
  boneMass: number;
  proteinPct: number;
  bmr: number;
  metabolicAge: number;
  fatMass: number;
  moistureContent: number;
  skeletalMuscleMass: number;
  muscleRatePct: number;
  proteinMass: number;
  obesityScore: number;
  fatFreeMass: number;
  smi: number;
  bodyScore: number;
  targetWeight: number;
  weightControl: number;
  fatControl: number;
  muscleControl: number;

  rightArmFatMass: number | null;
  rightArmFatPct: number | null;
  rightArmFatLevel: string | null;
  rightArmMuscleMass: number | null;
  rightArmMusclePct: number | null;
  rightArmMuscleLevel: string | null;
  rightArmImpedanceHigh: number | null;
  rightArmImpedanceLow: number | null;

  leftArmFatMass: number | null;
  leftArmFatPct: number | null;
  leftArmFatLevel: string | null;
  leftArmMuscleMass: number | null;
  leftArmMusclePct: number | null;
  leftArmMuscleLevel: string | null;
  leftArmImpedanceHigh: number | null;
  leftArmImpedanceLow: number | null;

  trunkFatMass: number | null;
  trunkFatPct: number | null;
  trunkFatLevel: string | null;
  trunkMuscleMass: number | null;
  trunkMusclePct: number | null;
  trunkMuscleLevel: string | null;
  trunkImpedanceHigh: number | null;
  trunkImpedanceLow: number | null;

  rightLegFatMass: number | null;
  rightLegFatPct: number | null;
  rightLegFatLevel: string | null;
  rightLegMuscleMass: number | null;
  rightLegMusclePct: number | null;
  rightLegMuscleLevel: string | null;
  rightLegImpedanceHigh: number | null;
  rightLegImpedanceLow: number | null;

  leftLegFatMass: number | null;
  leftLegFatPct: number | null;
  leftLegFatLevel: string | null;
  leftLegMuscleMass: number | null;
  leftLegMusclePct: number | null;
  leftLegMuscleLevel: string | null;
  leftLegImpedanceHigh: number | null;
  leftLegImpedanceLow: number | null;
}

function readPositiveNumber(
  obj: Record<string, unknown>,
  keys: string[]
): number | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      return round2(val);
    }
  }
  return null;
}

/**
 * Defensively extracts heart rate and heart index from FitDays 2.0 `hrInfo`.
 */
export function extractHeartRate(hrInfo?: null | Record<string, unknown>): {
  heartRate: number | null;
  heartIndex: number | null;
} {
  if (!hrInfo || typeof hrInfo !== "object") {
    return { heartRate: null, heartIndex: null };
  }

  const heartRate = readPositiveNumber(hrInfo, ["hr", "heartRate", "bpm"]);
  const heartIndex = readPositiveNumber(hrInfo, ["heartIndex", "cardiacIndex"]);
  return { heartRate, heartIndex };
}

/**
 * Converts a FitDays 2.0 WeightRecord (with BodyComposition) to a NormalizedFitdaysRecord.
 */
export function normalizeFitdaysRecord(
  rec: WeightRecord
): NormalizedFitdaysRecord {
  const date = new Date(rec.dataAt * 1000);
  const weight = round2(rec.weight ?? 0);
  const bc = rec.bodyCompositionInfo ?? undefined;

  const bfr = bc?.bodyFat ?? 0;
  const vwc = bc?.water ?? 0;
  const rosm = bc?.skeletalMuscle ?? 0;
  const rom = bc?.muscle ?? 0;
  const pp = bc?.protein ?? 0;

  const fatMass = round2(
    typeof bc?.fatMass === "number" && Number.isFinite(bc.fatMass)
      ? bc.fatMass
      : (weight * bfr) / 100
  );
  const moistureContent = round2(
    typeof bc?.waterMass === "number" && Number.isFinite(bc.waterMass)
      ? bc.waterMass
      : (weight * vwc) / 100
  );
  const skeletalMuscleMass = round2(
    typeof bc?.skeletalMuscleMass === "number" &&
      Number.isFinite(bc.skeletalMuscleMass)
      ? bc.skeletalMuscleMass
      : (weight * rosm) / 100
  );
  const muscleMass = round2(
    typeof bc?.muscleMass === "number" && Number.isFinite(bc.muscleMass)
      ? bc.muscleMass
      : (weight * rom) / 100
  );
  const proteinMass = round2(
    typeof bc?.proteinMass === "number" && Number.isFinite(bc.proteinMass)
      ? bc.proteinMass
      : (weight * pp) / 100
  );
  const fatFreeMass = round2(
    typeof bc?.lbm === "number" && Number.isFinite(bc.lbm)
      ? bc.lbm
      : weight - fatMass
  );

  const { heartRate, heartIndex } = extractHeartRate(rec.hrInfo);

  return {
    date,
    weight,
    bmi: round2(bc?.bmi ?? 0),
    bodyFatPct: round2(bfr),
    subcutaneousFatPct: round2(bc?.subcutaneousFat ?? 0),
    heartRate,
    heartIndex,
    visceralFat: round2(bc?.visceralFat ?? 0),
    bodyWaterPct: round2(vwc),
    skeletalMuscleMassPct: round2(rosm),
    muscleMass,
    boneMass: round2(bc?.boneMass ?? 0),
    proteinPct: round2(pp),
    bmr: Math.round(bc?.bmr ?? 0),
    metabolicAge: Math.round(bc?.physicalAge ?? 0),
    fatMass,
    moistureContent,
    skeletalMuscleMass,
    muscleRatePct: round2(rom),
    proteinMass,
    obesityScore: Math.round(bc?.obesityDegree ?? 0),
    fatFreeMass,
    smi: round2(bc?.smi ?? 0),
    bodyScore: round2(bc?.bodyScore ?? 0),
    targetWeight: 0,
    weightControl: 0,
    fatControl: 0,
    muscleControl: 0,

    rightArmFatMass: null,
    rightArmFatPct: null,
    rightArmFatLevel: null,
    rightArmMuscleMass: null,
    rightArmMusclePct: null,
    rightArmMuscleLevel: null,
    rightArmImpedanceHigh: null,
    rightArmImpedanceLow: null,

    leftArmFatMass: null,
    leftArmFatPct: null,
    leftArmFatLevel: null,
    leftArmMuscleMass: null,
    leftArmMusclePct: null,
    leftArmMuscleLevel: null,
    leftArmImpedanceHigh: null,
    leftArmImpedanceLow: null,

    trunkFatMass: null,
    trunkFatPct: null,
    trunkFatLevel: null,
    trunkMuscleMass: null,
    trunkMusclePct: null,
    trunkMuscleLevel: null,
    trunkImpedanceHigh: null,
    trunkImpedanceLow: null,

    rightLegFatMass: null,
    rightLegFatPct: null,
    rightLegFatLevel: null,
    rightLegMuscleMass: null,
    rightLegMusclePct: null,
    rightLegMuscleLevel: null,
    rightLegImpedanceHigh: null,
    rightLegImpedanceLow: null,

    leftLegFatMass: null,
    leftLegFatPct: null,
    leftLegFatLevel: null,
    leftLegMuscleMass: null,
    leftLegMusclePct: null,
    leftLegMuscleLevel: null,
    leftLegImpedanceHigh: null,
    leftLegImpedanceLow: null,
  };
}

export interface SyncFilterOptions {
  selectedAccountUserId: string;
  skipWeightOnly?: boolean;
}

/**
 * Filters FitDays 2.0 weight records by selected member `accountUserId` and weight-only preference.
 */
export function filterFitdaysRecords(
  weightList: WeightRecord[],
  opts: SyncFilterOptions
): WeightRecord[] {
  const skipWeightOnly = opts.skipWeightOnly ?? true;

  return weightList.filter((w) => {
    if (w.accountUserId !== opts.selectedAccountUserId) return false;

    if (skipWeightOnly) {
      if (!w.bodyCompositionInfo || !(w.bodyCompositionInfo.bodyFat > 0)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Deduplicates and upserts normalized records into recomp_records for a given user.
 */
export async function upsertFitdaysRecords(
  userId: number,
  records: NormalizedFitdaysRecord[],
  targetDb: typeof db = db
): Promise<{ inserted: number; updated: number; totalProcessed: number }> {
  if (records.length === 0) {
    return { inserted: 0, updated: 0, totalProcessed: 0 };
  }

  // Deduplicate within this batch by minute key
  const batchByMinute = new Map<string, NormalizedFitdaysRecord>();
  for (const rec of records) {
    const normalizedDate = normalizeToMinute(rec.date);
    const key = formatRecordDateKey(normalizedDate);
    if (!key) continue;
    batchByMinute.set(key, { ...rec, date: normalizedDate });
  }

  const deduplicated = Array.from(batchByMinute.values());
  let inserted = 0;
  let updated = 0;

  await targetDb.transaction(async (tx) => {
    const existingRows = await tx.query.recompRecords.findMany({
      where: eq(recompRecords.userId, userId),
    });

    const existingByMinute = new Map<string, (typeof existingRows)[0]>();
    for (const row of existingRows) {
      const key = formatRecordDateKey(row.date);
      if (key) {
        existingByMinute.set(key, row);
      }
    }

    for (const item of deduplicated) {
      const key = formatRecordDateKey(item.date);
      const existing = key ? existingByMinute.get(key) : undefined;

      const payload = {
        weight: item.weight,
        bmi: item.bmi,
        bodyFatPct: item.bodyFatPct,
        subcutaneousFatPct: item.subcutaneousFatPct,
        heartRate: item.heartRate,
        heartIndex: item.heartIndex,
        visceralFat: item.visceralFat,
        bodyWaterPct: item.bodyWaterPct,
        skeletalMuscleMassPct: item.skeletalMuscleMassPct,
        muscleMass: item.muscleMass,
        boneMass: item.boneMass,
        proteinPct: item.proteinPct,
        bmr: item.bmr,
        metabolicAge: item.metabolicAge,
        fatMass: item.fatMass,
        moistureContent: item.moistureContent,
        skeletalMuscleMass: item.skeletalMuscleMass,
        muscleRatePct: item.muscleRatePct,
        proteinMass: item.proteinMass,
        obesityScore: item.obesityScore,
        fatFreeMass: item.fatFreeMass,
        smi: item.smi,
        bodyScore: item.bodyScore,
        targetWeight: item.targetWeight,
        weightControl: item.weightControl,
        fatControl: item.fatControl,
        muscleControl: item.muscleControl,

        rightArmFatMass: item.rightArmFatMass,
        rightArmFatPct: item.rightArmFatPct,
        rightArmFatLevel: item.rightArmFatLevel,
        rightArmMuscleMass: item.rightArmMuscleMass,
        rightArmMusclePct: item.rightArmMusclePct,
        rightArmMuscleLevel: item.rightArmMuscleLevel,
        rightArmImpedanceHigh: item.rightArmImpedanceHigh,
        rightArmImpedanceLow: item.rightArmImpedanceLow,

        leftArmFatMass: item.leftArmFatMass,
        leftArmFatPct: item.leftArmFatPct,
        leftArmFatLevel: item.leftArmFatLevel,
        leftArmMuscleMass: item.leftArmMuscleMass,
        leftArmMusclePct: item.leftArmMusclePct,
        leftArmMuscleLevel: item.leftArmMuscleLevel,
        leftArmImpedanceHigh: item.leftArmImpedanceHigh,
        leftArmImpedanceLow: item.leftArmImpedanceLow,

        trunkFatMass: item.trunkFatMass,
        trunkFatPct: item.trunkFatPct,
        trunkFatLevel: item.trunkFatLevel,
        trunkMuscleMass: item.trunkMuscleMass,
        trunkMusclePct: item.trunkMusclePct,
        trunkMuscleLevel: item.trunkMuscleLevel,
        trunkImpedanceHigh: item.trunkImpedanceHigh,
        trunkImpedanceLow: item.trunkImpedanceLow,

        rightLegFatMass: item.rightLegFatMass,
        rightLegFatPct: item.rightLegFatPct,
        rightLegFatLevel: item.rightLegFatLevel,
        rightLegMuscleMass: item.rightLegMuscleMass,
        rightLegMusclePct: item.rightLegMusclePct,
        rightLegMuscleLevel: item.rightLegMuscleLevel,
        rightLegImpedanceHigh: item.rightLegImpedanceHigh,
        rightLegImpedanceLow: item.rightLegImpedanceLow,

        leftLegFatMass: item.leftLegFatMass,
        leftLegFatPct: item.leftLegFatPct,
        leftLegFatLevel: item.leftLegFatLevel,
        leftLegMuscleMass: item.leftLegMuscleMass,
        leftLegMusclePct: item.leftLegMusclePct,
        leftLegMuscleLevel: item.leftLegMuscleLevel,
        leftLegImpedanceHigh: item.leftLegImpedanceHigh,
        leftLegImpedanceLow: item.leftLegImpedanceLow,
      };

      if (existing) {
        await tx
          .update(recompRecords)
          .set({
            date: item.date,
            ...payload,
          })
          .where(eq(recompRecords.id, existing.id));
        updated++;
      } else {
        await tx.insert(recompRecords).values({
          userId,
          date: item.date,
          starred: false,
          ...payload,
        });
        inserted++;
      }
    }
  });

  return {
    inserted,
    updated,
    totalProcessed: deduplicated.length,
  };
}
