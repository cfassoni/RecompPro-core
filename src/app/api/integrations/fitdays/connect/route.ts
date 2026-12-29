import { NextResponse } from "next/server";
import { withAuth } from "@/lib/withAuth";
import { db } from "@/db/client";
import { userIntegrations } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { RecompFitdaysClient } from "@/lib/fitdays/client";
import type { FitdaysStoredCredentialsV2, Session } from "@/lib/fitdays/client";
import { encryptJson } from "@/lib/crypto";
import { normalizeFitdaysRegion } from "@/lib/services/integrationsService";

export const POST = withAuth(async (req, { user }) => {
  try {
    const body = await req.json();
    const { email, password, country, region } = body;

    if (!email || !password) {
      return NextResponse.json(
        { detail: "Email and password are required" },
        { status: 400 }
      );
    }

    const normalizedRegion = normalizeFitdaysRegion(region);
    let latestSession: Session | null = null;

    const client = new RecompFitdaysClient({
      country,
      region: normalizedRegion,
      onSessionChange: (newSession) => {
        latestSession = newSession;
      },
    });

    let loginResult;
    try {
      loginResult = await client.loginWithPlainPassword(email, password);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { detail: `Fitdays authentication failed: ${msg}` },
        { status: 400 }
      );
    }

    const { passwordHash, passwordHashV1 } = loginResult;

    // Discover account info, member profiles, and bound devices
    let activeAccountUserId = "";
    let rawUsers: Awaited<ReturnType<typeof client.listAccountUsers>> = [];
    let rawDevices: Awaited<ReturnType<typeof client.listDevices>> = [];

    try {
      const [accountInfo, usersList, devicesList] = await Promise.all([
        client.getAccountInfo(),
        client.listAccountUsers(),
        client.listDevices().catch(() => []),
      ]);
      activeAccountUserId = accountInfo.activeAccountUserId || "";
      rawUsers = usersList;
      rawDevices = devicesList;
    } catch {
      rawUsers = [];
      rawDevices = [];
    }

    const profiles = rawUsers.map((u) => ({
      accountUserId: u.accountUserId,
      nickname: u.nickname,
      isAdmin: u.isAdmin === 1,
      shortId: u.shortId,
    }));

    const devices = rawDevices.map((d) => ({
      name: d.productName || d.bleName || d.model,
      model: d.model,
      mac: d.mac,
    }));

    const resolvedActiveId =
      activeAccountUserId || profiles[0]?.accountUserId || "";

    const activeSession = latestSession ?? client.session ?? loginResult.session;
    const storedCredentials: FitdaysStoredCredentialsV2 = {
      apiVersion: 2,
      email,
      passwordHash,
      passwordHashV1,
      clientId: client.clientId,
      session: activeSession,
    };

    const encryptedCredentials = encryptJson(storedCredentials);

    const config = {
      apiVersion: 2,
      region: normalizedRegion,
      baseUrl: client.baseUrl,
      country: client.country,
      skipWeightOnly: true,
      selectedAccountUserId: resolvedActiveId,
      selectedProfileName:
        profiles.find((p) => p.accountUserId === resolvedActiveId)?.nickname ||
        profiles[0]?.nickname ||
        email,
      profiles,
      devices,
    };

    const existing = await db.query.userIntegrations.findFirst({
      where: and(
        eq(userIntegrations.userId, user.id),
        eq(userIntegrations.provider, "fitdays")
      ),
    });

    if (existing) {
      await db
        .update(userIntegrations)
        .set({
          accountIdentifier: email,
          encryptedCredentials,
          configJson: JSON.stringify(config),
          status: "connected",
          lastSyncError: null,
          updatedAt: new Date(),
        })
        .where(eq(userIntegrations.id, existing.id));
    } else {
      await db.insert(userIntegrations).values({
        userId: user.id,
        provider: "fitdays",
        accountIdentifier: email,
        encryptedCredentials,
        configJson: JSON.stringify(config),
        status: "connected",
        lastSyncError: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    return NextResponse.json({
      success: true,
      activeAccountUserId: resolvedActiveId || undefined,
      profiles,
      devices,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Connect Fitdays error:", msg);
    return NextResponse.json(
      { detail: `Failed to connect Fitdays: ${msg}` },
      { status: 500 }
    );
  }
});
