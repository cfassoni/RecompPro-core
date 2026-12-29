import { NextResponse } from "next/server";
import { withAuth } from "@/lib/withAuth";
import { db } from "@/db/client";
import { userIntegrations } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import {
  filterFitdaysRecords,
  normalizeFitdaysRecord,
  upsertFitdaysRecords,
} from "@/lib/fitdays/sync";
import { executeWithFitdaysSession } from "@/lib/services/integrationsService";
import type { FitdaysConfig } from "@/lib/services/integrationsService";
import { isServiceError } from "@/lib/services/errors";

export const POST = withAuth(async (req, { user }) => {
  try {
    const body = await req.json();
    const { accountUserId, syncNow = true } = body;

    if (typeof accountUserId !== "string" || accountUserId.trim().length === 0) {
      return NextResponse.json(
        { detail: "A member profile accountUserId is required" },
        { status: 400 }
      );
    }

    const integration = await db.query.userIntegrations.findFirst({
      where: and(
        eq(userIntegrations.userId, user.id),
        eq(userIntegrations.provider, "fitdays")
      ),
    });

    if (!integration) {
      return NextResponse.json(
        { detail: "Fitdays integration not found" },
        { status: 404 }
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

    const profiles = config.profiles || [];
    const matchedProfile = profiles.find(
      (p) => p.accountUserId === accountUserId
    );

    config.selectedAccountUserId = accountUserId;
    if (matchedProfile) {
      config.selectedProfileName = matchedProfile.nickname;
    }

    let syncResult = { inserted: 0, updated: 0, totalProcessed: 0 };

    if (syncNow) {
      const records = await executeWithFitdaysSession(
        integration,
        config,
        (client) =>
          client.listAllWeightRecords({ includeBodyComposition: true })
      );

      const filtered = filterFitdaysRecords(records, {
        selectedAccountUserId: accountUserId,
        skipWeightOnly: config.skipWeightOnly ?? true,
      });

      const normalized = filtered.map(normalizeFitdaysRecord);
      syncResult = await upsertFitdaysRecords(user.id, normalized, db);
    }

    await db
      .update(userIntegrations)
      .set({
        configJson: JSON.stringify(config),
        lastSyncedAt: syncNow ? new Date() : integration.lastSyncedAt,
        lastSyncError: null,
        status: "connected",
        updatedAt: new Date(),
      })
      .where(eq(userIntegrations.id, integration.id));

    return NextResponse.json({
      success: true,
      selectedAccountUserId: accountUserId,
      selectedProfileName: config.selectedProfileName,
      result: syncResult,
    });
  } catch (err: unknown) {
    if (isServiceError(err)) {
      return NextResponse.json({ detail: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Select Fitdays profile error:", msg);
    return NextResponse.json(
      { detail: `Failed to select profile: ${msg}` },
      { status: 500 }
    );
  }
});
