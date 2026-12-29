import { db } from "@/db/client";
import { userIntegrations } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { decryptJson, encryptJson } from "@/lib/crypto";
import {
  FitDaysApiError,
  REFRESH_TOKEN_INVALID_CODE,
  RecompFitdaysClient,
  isFitdaysCredentialsV2,
} from "@/lib/fitdays/client";
import type {
  FitdaysStoredCredentialsV2,
  Region,
  Session,
} from "@/lib/fitdays/client";
import {
  filterFitdaysRecords,
  normalizeFitdaysRecord,
  upsertFitdaysRecords,
} from "@/lib/fitdays/sync";
import { HevyClient } from "@/lib/hevy/client";
import { syncHevyWorkouts } from "@/lib/hevy/sync";
import { ServiceError } from "./errors";

const SECRET_CONFIG_KEYS = new Set([
  "webhookToken",
  "webhookPath",
  "webhookSecret",
  "apiKey",
  "token",
  "accessToken",
  "refreshToken",
  "passwordHash",
  "passwordHashV1",
  "session",
  "clientId",
]);

export interface FitdaysConfig {
  apiVersion?: number;
  region?: Region;
  baseUrl?: string;
  country?: string;
  selectedAccountUserId?: string;
  selectedSuid?: number;
  selectedProfileName?: string;
  skipWeightOnly?: boolean;
  profiles?: Array<{
    accountUserId?: string;
    suid?: number;
    nickname: string;
    isAdmin?: boolean;
    shortId?: number;
  }>;
  devices?: Array<{
    name: string;
    model: string;
    mac: string;
  }>;
  [key: string]: unknown;
}

const VALID_REGIONS = new Set<Region>(["us", "eu", "cn"]);

export function normalizeFitdaysRegion(region?: unknown): Region {
  if (typeof region === "string" && VALID_REGIONS.has(region as Region)) {
    return region as Region;
  }
  return "us";
}

function redactIntegrationConfig(
  config: Record<string, unknown>,
  needsReconnect: boolean
): Record<string, unknown> {
  const safe: Record<string, unknown> = {
    apiVersion: config.apiVersion,
    region: config.region,
    baseUrl: config.baseUrl,
    selectedAccountUserId: config.selectedAccountUserId,
    selectedSuid: config.selectedSuid,
    selectedProfileName: config.selectedProfileName,
    skipWeightOnly: config.skipWeightOnly ?? true,
    needsReconnect,
    profiles: config.profiles ?? [],
    devices: config.devices ?? [],
    hasWebhookConfigured: Boolean(config.webhookToken),
  };

  for (const [key, value] of Object.entries(config)) {
    if (!SECRET_CONFIG_KEYS.has(key) && !(key in safe)) {
      safe[key] = value;
    }
  }

  return safe;
}

/**
 * Lists connected user integrations. When `redactSecrets` is true (MCP surface), strips webhook tokens/paths.
 */
export async function listIntegrations(
  userId: number,
  options: { redactSecrets?: boolean } = {}
) {
  const list = await db.query.userIntegrations.findMany({
    where: eq(userIntegrations.userId, userId),
  });

  return list.map((item) => {
    let config: Record<string, unknown> = {};
    if (item.configJson) {
      try {
        config = JSON.parse(item.configJson);
      } catch {
        config = {};
      }
    }

    const needsReconnect =
      item.provider === "fitdays" && config.apiVersion !== 2;

    const formattedConfig = options.redactSecrets
      ? redactIntegrationConfig(config, needsReconnect)
      : {
          apiVersion: config.apiVersion,
          region: config.region,
          baseUrl: config.baseUrl,
          selectedAccountUserId: config.selectedAccountUserId,
          selectedSuid: config.selectedSuid,
          selectedProfileName: config.selectedProfileName,
          skipWeightOnly: config.skipWeightOnly ?? true,
          needsReconnect,
          profiles: config.profiles ?? [],
          devices: config.devices ?? [],
          webhookToken: config.webhookToken,
          webhookPath: config.webhookToken
            ? `/api/integrations/hevy/webhook/${config.webhookToken}`
            : undefined,
          ...config,
        };

    return {
      id: item.id,
      provider: item.provider,
      accountIdentifier: item.accountIdentifier,
      status: item.status,
      lastSyncedAt: item.lastSyncedAt ? item.lastSyncedAt.toISOString() : null,
      lastSyncError: item.lastSyncError,
      config: formattedConfig,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  });
}

const RECONNECT_REQUIRED_MSG =
  "Fitdays 2.0 requires reconnecting your account in Profile > Integrations.";

/**
 * Runs a FitDays 2.0 operation using the stored session, persisting rotated tokens
 * on `onSessionChange` and automatically re-authenticating once on `REFRESH_TOKEN_INVALID_CODE` (10605).
 */
export async function executeWithFitdaysSession<T>(
  integration: typeof userIntegrations.$inferSelect,
  config: FitdaysConfig,
  fn: (client: RecompFitdaysClient) => Promise<T>
): Promise<T> {
  if (config.apiVersion !== 2) {
    await db
      .update(userIntegrations)
      .set({
        lastSyncError: RECONNECT_REQUIRED_MSG,
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));

    throw new ServiceError(
      RECONNECT_REQUIRED_MSG,
      409,
      "FITDAYS_RECONNECT_REQUIRED"
    );
  }

  let rawCredentials: unknown;
  try {
    rawCredentials = decryptJson<unknown>(integration.encryptedCredentials);
  } catch {
    throw new ServiceError(
      RECONNECT_REQUIRED_MSG,
      409,
      "FITDAYS_RECONNECT_REQUIRED"
    );
  }

  if (!isFitdaysCredentialsV2(rawCredentials)) {
    await db
      .update(userIntegrations)
      .set({
        lastSyncError: RECONNECT_REQUIRED_MSG,
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));

    throw new ServiceError(
      RECONNECT_REQUIRED_MSG,
      409,
      "FITDAYS_RECONNECT_REQUIRED"
    );
  }

  const credentials: FitdaysStoredCredentialsV2 = rawCredentials;
  let latestSession: Session = credentials.session;
  let sessionChanged = false;

  const client = new RecompFitdaysClient({
    region: normalizeFitdaysRegion(config.region),
    baseUrl: config.baseUrl,
    country: config.country,
    clientId: credentials.clientId,
    onSessionChange: (newSession) => {
      latestSession = newSession;
      sessionChanged = true;
    },
  });

  client.session = credentials.session;

  const persistSessionIfChanged = async () => {
    if (!sessionChanged) return;
    const updatedCredentials: FitdaysStoredCredentialsV2 = {
      ...credentials,
      session: latestSession,
    };
    await db
      .update(userIntegrations)
      .set({
        encryptedCredentials: encryptJson(updatedCredentials),
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));
  };

  try {
    const result = await fn(client);
    await persistSessionIfChanged();
    return result;
  } catch (err: unknown) {
    if (
      err instanceof FitDaysApiError &&
      err.code === REFRESH_TOKEN_INVALID_CODE
    ) {
      try {
        await client.loginWithPasswordHashes(
          credentials.email,
          credentials.passwordHash,
          credentials.passwordHashV1
        );
        const retryResult = await fn(client);
        await persistSessionIfChanged();
        return retryResult;
      } catch (retryErr: unknown) {
        await persistSessionIfChanged();
        const errorMsg =
          retryErr instanceof Error ? retryErr.message : String(retryErr);
        await db
          .update(userIntegrations)
          .set({
            lastSyncError: errorMsg,
            updatedAt: new Date(),
          })
          .where(eq(userIntegrations.id, integration.id));

        throw new ServiceError(
          `Sync failed: ${errorMsg}`,
          502,
          "FITDAYS_SYNC_FAILED"
        );
      }
    }

    await persistSessionIfChanged();
    const errorMsg = err instanceof Error ? err.message : String(err);
    await db
      .update(userIntegrations)
      .set({
        lastSyncError: errorMsg,
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));

    throw new ServiceError(
      `Sync failed: ${errorMsg}`,
      502,
      "FITDAYS_SYNC_FAILED"
    );
  }
}

/**
 * Triggers an incremental or full Fitdays 2.0 Cloud sync for the configured member profile.
 */
export async function triggerFitdaysSync(
  userId: number,
  options: { forceFull?: boolean } = {}
) {
  const forceFull = Boolean(options.forceFull);

  const integration = await db.query.userIntegrations.findFirst({
    where: and(
      eq(userIntegrations.userId, userId),
      eq(userIntegrations.provider, "fitdays")
    ),
  });

  if (!integration) {
    throw new ServiceError(
      "Fitdays integration not found",
      404,
      "INTEGRATION_NOT_FOUND"
    );
  }

  if (integration.status !== "connected") {
    throw new ServiceError(
      "Fitdays integration is disconnected or inactive",
      400,
      "INTEGRATION_DISCONNECTED"
    );
  }

  let config: FitdaysConfig = {};
  if (integration.configJson) {
    try {
      config = JSON.parse(integration.configJson) as FitdaysConfig;
    } catch {
      config = {};
    }
  }

  if (config.apiVersion !== 2) {
    await db
      .update(userIntegrations)
      .set({
        lastSyncError: RECONNECT_REQUIRED_MSG,
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));

    throw new ServiceError(
      RECONNECT_REQUIRED_MSG,
      409,
      "FITDAYS_RECONNECT_REQUIRED"
    );
  }

  const selectedAccountUserId = config.selectedAccountUserId;
  if (!selectedAccountUserId) {
    throw new ServiceError(
      "No member profile selected for this integration",
      400,
      "NO_PROFILE_SELECTED"
    );
  }

  const records = await executeWithFitdaysSession(
    integration,
    config,
    async (client) => {
      if (forceFull || !integration.lastSyncedAt) {
        return client.listAllWeightRecords({ includeBodyComposition: true });
      }
      const syncTimeSeconds = Math.floor(
        integration.lastSyncedAt.getTime() / 1000
      );
      return client.listWeightRecordsSince(syncTimeSeconds, {
        includeBodyComposition: true,
      });
    }
  );

  const filtered = filterFitdaysRecords(records, {
    selectedAccountUserId,
    skipWeightOnly: config.skipWeightOnly ?? true,
  });

  const normalized = filtered.map(normalizeFitdaysRecord);
  const result = await upsertFitdaysRecords(userId, normalized, db);
  const syncedAt = new Date();

  await db
    .update(userIntegrations)
    .set({
      configJson: JSON.stringify(config),
      lastSyncedAt: syncedAt,
      lastSyncError: null,
      updatedAt: syncedAt,
    })
    .where(eq(userIntegrations.id, integration.id));

  return {
    success: true,
    result,
    lastSyncedAt: syncedAt.toISOString(),
  };
}

/**
 * Triggers an incremental or full Hevy workout sync for the user.
 */
export async function triggerHevySync(
  userId: number,
  options: { forceFull?: boolean; pageSize?: number } = {}
) {
  const forceFull = Boolean(options.forceFull);
  const pageSize = options.pageSize ?? 10;

  const integration = await db.query.userIntegrations.findFirst({
    where: and(
      eq(userIntegrations.userId, userId),
      eq(userIntegrations.provider, "hevy")
    ),
  });

  if (!integration) {
    throw new ServiceError(
      "Hevy integration not configured",
      404,
      "INTEGRATION_NOT_FOUND"
    );
  }

  if (integration.status !== "connected") {
    throw new ServiceError(
      "Hevy integration is not connected",
      400,
      "INTEGRATION_DISCONNECTED"
    );
  }

  const credentials = decryptJson<{ apiKey: string }>(
    integration.encryptedCredentials
  );

  const client = new HevyClient({ apiKey: credentials.apiKey });

  try {
    const syncResult = await syncHevyWorkouts(client, userId, {
      forceFull,
      pageSize,
    });

    await db
      .update(userIntegrations)
      .set({
        lastSyncedAt: new Date(),
        lastSyncError: null,
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));

    return {
      success: true,
      message: "Workouts synchronized successfully",
      syncedWorkouts: syncResult.inserted,
      totalWorkouts: syncResult.total,
      ...syncResult,
    };
  } catch (syncErr: unknown) {
    const errorMsg =
      syncErr instanceof Error ? syncErr.message : String(syncErr);
    await db
      .update(userIntegrations)
      .set({
        lastSyncError: errorMsg,
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));

    throw new ServiceError(
      `Hevy sync failed: ${errorMsg}`,
      502,
      "HEVY_SYNC_FAILED"
    );
  }
}
