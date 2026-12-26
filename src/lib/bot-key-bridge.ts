import { fortressStore } from '../db/fortress-store.ts';
import {
  generateOpaqueToken,
  hmacTokenHash,
  sealSecretText,
  unsealSecretText,
  verifyAntiBypassToken,
} from './fortress-security.ts';
import {
  ALL_VERIFICATION_PROVIDERS,
  PROVIDER_META,
  normalizeVerificationProvider,
} from './verification-providers.ts';
import { PROVIDER_LOGO_SEEDS } from './media-host.ts';
import type { VerificationProvider } from '../types/naero.ts';

export type BotPlatform = 'discord' | 'telegram';

export const ACTIVE_LINK_PENDING_MESSAGE =
  'your link is still sitting bro complete it then you can request another one';

export interface BotPlanDto {
  id: string;
  slug: string;
  name: string;
  durationHours: number;
  checkpointCount: number;
  description: string;
}

export interface BotKeyLinkResult {
  outcome: 'created' | 'already_active' | 'next_checkpoint' | 'claimed' | 'no_active_link' | 'error';
  message: string;
  url?: string;
  handoffUrl?: string;
  isDynamicLootlabs?: boolean;
  planId?: string;
  planName?: string;
  durationHours?: number;
  completedCheckpoints?: number;
  requiredCheckpoints?: number;
  remainingSeconds?: number;
  expiresAt?: string;
  key?: string;
  keyPreview?: string;
  alreadyClaimed?: boolean;
}

function makeOwnerKey(platform: BotPlatform, userId: string): string {
  const safeId = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new Error('Missing platform user ID.');
  }
  return `${platform}:${safeId}`;
}

export async function resolveBotPublicBaseUrl(): Promise<string> {
  const envUrl =
    process.env['APP_URL']?.trim() ||
    process.env['BETTER_AUTH_URL']?.trim() ||
    process.env['PUBLIC_URL']?.trim() ||
    '';
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const appSettings = await fortressStore.getAppSettings().catch(() => null);
  const configured = appSettings?.websiteUrl?.trim() || '';
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return 'https://naero.cyou';
}

export interface BotProviderDto {
  id: VerificationProvider;
  label: string;
  description: string;
  enabled: boolean;
  configured: boolean;
  iconUrl: string;
  mediaId: string;
}

export async function listBotKeyPlans(): Promise<{
  plans: BotPlanDto[];
  lootlabsEnabled: boolean;
  providers: BotProviderDto[];
}> {
  const [plans, ll, lv, wi, baseUrl] = await Promise.all([
    fortressStore.listAccessPlans(true),
    fortressStore.getLootlabsSettings(),
    fortressStore.getMonetizationProviderSettings('linkvertise').catch(() => null),
    fortressStore.getMonetizationProviderSettings('workink').catch(() => null),
    resolveBotPublicBaseUrl(),
  ]);

  const seedByProvider = new Map(PROVIDER_LOGO_SEEDS.map((s) => [s.provider, s.id]));
  const providers: BotProviderDto[] = ALL_VERIFICATION_PROVIDERS.map((id) => {
    const meta = PROVIDER_META[id];
    const mediaId = seedByProvider.get(id) || '';
    const iconUrl = mediaId ? `${baseUrl}/api/media/${mediaId}` : `${baseUrl}${meta.iconUrl}`;
    let enabled = false;
    let configured = false;
    if (id === 'lootlabs') {
      enabled = Boolean(ll.enabled);
      configured = Boolean(
        ll.dynamicLinkEnabled && ll.apiTokenEncrypted
          ? true
          : ll.checkpointLinks?.some((c) => c.enabled && c.url?.trim())
      );
    } else if (id === 'linkvertise' && lv) {
      enabled = Boolean(lv.enabled);
      configured = Boolean(
        lv.linkUrl?.trim() ||
          lv.apiKeyEncrypted ||
          lv.fullScriptApiEncrypted ||
          lv.checkpointLinks?.some((c) => c.enabled && c.url?.trim())
      );
    } else if (id === 'workink' && wi) {
      enabled = Boolean(wi.enabled);
      configured = Boolean(
        wi.linkUrl?.trim() ||
          wi.apiKeyEncrypted ||
          wi.checkpointLinks?.some((c) => c.enabled && c.url?.trim())
      );
    }
    return {
      id,
      label: meta.label,
      description: meta.description,
      enabled,
      configured,
      iconUrl,
      mediaId,
    };
  });

  return {
    plans: plans.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      durationHours: p.durationHours,
      checkpointCount: p.checkpointCount,
      description: p.description,
    })),
    lootlabsEnabled: ll.enabled,
    providers,
  };
}

/**
 * Resolves the current active/incomplete/ready-to-claim link for a Discord or Telegram user.
 * Automatically clears stale expired or already-claimed records.
 */
export async function getBotKeyLinkStatus(input: {
  platform: BotPlatform;
  userId: string;
}): Promise<BotKeyLinkResult> {
  const ownerKey = makeOwnerKey(input.platform, input.userId);
  const link = await fortressStore.getBotKeyLinkByOwner(ownerKey);
  if (!link) {
    return {
      outcome: 'no_active_link',
      message: 'No active verification link right now. Pick a duration to generate one.',
    };
  }

  const rawSessionToken = unsealSecretText(link.sealedSessionToken);
  if (!rawSessionToken) {
    await fortressStore.deleteBotKeyLink(ownerKey);
    return {
      outcome: 'no_active_link',
      message: 'Your previous link expired. Pick a duration to generate a fresh one.',
    };
  }

  const found = await fortressStore.getVerificationSessionByToken(rawSessionToken);
  if (!found || found.session.status === 'expired' || found.remainingSeconds <= 0) {
    await fortressStore.deleteBotKeyLink(ownerKey);
    return {
      outcome: 'no_active_link',
      message: 'Your previous link expired. Pick a duration to generate a fresh one.',
    };
  }

  const { session, checkpoints, remainingSeconds } = found;
  if (session.status === 'claimed') {
    await fortressStore.deleteBotKeyLink(ownerKey);
    const activeKey = await fortressStore.findLatestActiveKeyForBotOwner(ownerKey);
    if (activeKey) {
      return {
        outcome: 'claimed',
        alreadyClaimed: true,
        message: 'Your key was already claimed!',
        key: activeKey.key,
        keyPreview: activeKey.keyPreview,
        planName: activeKey.tier,
        expiresAt: activeKey.expiresAt.toISOString(),
      };
    }
    return {
      outcome: 'no_active_link',
      message: 'No active verification link right now. Pick a duration to generate one.',
    };
  }

  if (session.status === 'completed' || session.completedCheckpoints >= session.requiredCheckpoints) {
    return claimBotKeyFromLink(input);
  }

  // If the user finished a checkpoint on a multi-checkpoint plan, advance them to the next fresh link
  const nextCp = checkpoints.find((c) => c.status === 'available');
  const inProgressCp = checkpoints.find((c) => c.status === 'in_progress');
  if (!inProgressCp && nextCp && session.completedCheckpoints > 0) {
    const baseUrl = await resolveBotPublicBaseUrl();
    const rawHandoff = generateOpaqueToken(24);
    const handoffUrl = `${baseUrl}/api/access/bot-handoff/${rawHandoff}`;
    let activeUrl = handoffUrl;
    let isDynamic = false;
    try {
      const started = await fortressStore.startCheckpointRedirect(rawSessionToken, nextCp.checkpointIndex);
      activeUrl = started.redirectUrl;
      isDynamic = started.dynamicGenerated;
    } catch {
      activeUrl = handoffUrl;
      isDynamic = false;
    }

    await fortressStore.upsertBotKeyLink({
      ownerKey,
      platform: input.platform,
      platformUserId: link.platformUserId,
      userTag: link.userTag,
      sessionId: session.id,
      sealedSessionToken: link.sealedSessionToken,
      handoffTokenHash: hmacTokenHash(rawHandoff),
      planId: session.planId,
      planName: session.planName,
      durationHours: session.durationHours,
      activeUrl,
      isDynamicLootlabs: isDynamic,
      expiresAt: new Date(session.expiresAt),
    });

    return {
      outcome: 'next_checkpoint',
      message: `Checkpoint ${nextCp.checkpointIndex - 1} done! Complete Checkpoint ${nextCp.checkpointIndex}/${session.requiredCheckpoints} below to unlock your key.`,
      url: activeUrl,
      handoffUrl,
      isDynamicLootlabs: isDynamic,
      planId: session.planId,
      planName: session.planName,
      durationHours: session.durationHours,
      completedCheckpoints: session.completedCheckpoints,
      requiredCheckpoints: session.requiredCheckpoints,
      remainingSeconds,
      expiresAt: new Date(session.expiresAt).toISOString(),
    };
  }

  return {
    outcome: 'already_active',
    message: ACTIVE_LINK_PENDING_MESSAGE,
    url: link.activeUrl,
    isDynamicLootlabs: link.isDynamicLootlabs,
    planId: session.planId,
    planName: session.planName,
    durationHours: session.durationHours,
    completedCheckpoints: session.completedCheckpoints,
    requiredCheckpoints: session.requiredCheckpoints,
    remainingSeconds,
    expiresAt: new Date(session.expiresAt).toISOString(),
  };
}

/**
 * Generates a fresh per-user LootLabs verification link for the requested duration plan.
 * Strictly blocks creating a second link while the user's current link is still active/incomplete.
 */
export async function requestBotKeyLink(input: {
  platform: BotPlatform;
  userId: string;
  userTag?: string | null;
  planId: string;
  provider?: VerificationProvider | string | null;
}): Promise<BotKeyLinkResult> {
  const ownerKey = makeOwnerKey(input.platform, input.userId);
  const provider = normalizeVerificationProvider(input.provider);

  // Enforce 1 active link per user: if one is already sitting there, return it with the reminder message
  const existing = await getBotKeyLinkStatus({
    platform: input.platform,
    userId: input.userId,
  });
  if (
    existing.outcome === 'already_active' ||
    existing.outcome === 'next_checkpoint' ||
    existing.outcome === 'claimed'
  ) {
    return existing;
  }

  const plan = await fortressStore.getAccessPlanById(input.planId.trim());
  if (!plan || !plan.enabled) {
    return {
      outcome: 'error',
      message: 'That key duration plan is unavailable right now. Please pick another duration.',
    };
  }

  const created = await fortressStore.createVerificationSession({
    planId: plan.id,
    provider,
    userId: null,
    guestId: ownerKey,
    ipAddress: null,
    userAgent: `naero-${input.platform}-bot`,
    replaceExisting: false,
  });

  const baseUrl = await resolveBotPublicBaseUrl();
  const rawHandoff = generateOpaqueToken(24);
  const handoffUrl = `${baseUrl}/api/access/bot-handoff/${rawHandoff}`;

  let activeUrl = handoffUrl;
  let isDynamicLootlabs = false;

  try {
    const started = await fortressStore.startCheckpointRedirect(created.rawSessionToken, 1);
    activeUrl = started.redirectUrl;
    isDynamicLootlabs = started.dynamicGenerated;
  } catch {
    // If LootLabs API/checkpoint URL isn't configured yet, send the user through the unique website handoff link
    activeUrl = handoffUrl;
    isDynamicLootlabs = false;
  }

  const sealedToken = sealSecretText(created.rawSessionToken);
  await fortressStore.upsertBotKeyLink({
    ownerKey,
    platform: input.platform,
    platformUserId: String(input.userId).trim(),
    userTag: input.userTag ? String(input.userTag).slice(0, 120) : null,
    sessionId: created.session.id,
    sealedSessionToken: sealedToken,
    handoffTokenHash: hmacTokenHash(rawHandoff),
    planId: plan.id,
    planName: plan.name,
    durationHours: plan.durationHours,
    activeUrl,
    isDynamicLootlabs,
    expiresAt: created.session.expiresAt,
  });

  const providerLabel = PROVIDER_META[provider].label;
  return {
    outcome: 'created',
    message: isDynamicLootlabs
      ? `Fresh ${plan.name} **${providerLabel}** link created just for you! Complete checkpoint 1/${plan.checkpointCount}, then click Claim Key.`
      : `Fresh ${plan.name} **${providerLabel}** verification session created! Open your link below to complete verification and claim your key.`,
    url: activeUrl,
    handoffUrl,
    isDynamicLootlabs,
    planId: plan.id,
    planName: plan.name,
    durationHours: plan.durationHours,
    completedCheckpoints: 0,
    requiredCheckpoints: plan.checkpointCount,
    remainingSeconds: Math.max(0, Math.floor((created.session.expiresAt.getTime() - Date.now()) / 1000)),
    expiresAt: created.session.expiresAt.toISOString(),
  };
}

/**
 * Checks if the user's active bot verification link is finished and atomically claims their Naero key.
 * If still incomplete, returns the pending reminder and their active link URL.
 */
export async function claimBotKeyFromLink(input: {
  platform: BotPlatform;
  userId: string;
}): Promise<BotKeyLinkResult> {
  const ownerKey = makeOwnerKey(input.platform, input.userId);
  const link = await fortressStore.getBotKeyLinkByOwner(ownerKey);
  if (!link) {
    return {
      outcome: 'no_active_link',
      message: 'You do not have an active verification link yet. Pick a duration to start!',
    };
  }

  const rawSessionToken = unsealSecretText(link.sealedSessionToken);
  if (!rawSessionToken) {
    await fortressStore.deleteBotKeyLink(ownerKey);
    return {
      outcome: 'no_active_link',
      message: 'Your previous link expired. Pick a duration to get a new one.',
    };
  }

  const found = await fortressStore.getVerificationSessionByToken(rawSessionToken);
  if (!found || found.session.status === 'expired' || found.remainingSeconds <= 0) {
    await fortressStore.deleteBotKeyLink(ownerKey);
    return {
      outcome: 'no_active_link',
      message: 'Your previous link expired. Pick a duration to get a new one.',
    };
  }

  const { session, checkpoints, remainingSeconds } = found;
  if (session.status !== 'completed' && session.status !== 'claimed') {
    const nextCp = checkpoints.find((c) => c.status === 'available');
    const inProgressCp = checkpoints.find((c) => c.status === 'in_progress');
    if (!inProgressCp && nextCp && session.completedCheckpoints > 0) {
      const baseUrl = await resolveBotPublicBaseUrl();
      const rawHandoff = generateOpaqueToken(24);
      const handoffUrl = `${baseUrl}/api/access/bot-handoff/${rawHandoff}`;
      let activeUrl = handoffUrl;
      let isDynamic = false;
      try {
        const started = await fortressStore.startCheckpointRedirect(rawSessionToken, nextCp.checkpointIndex);
        activeUrl = started.redirectUrl;
        isDynamic = started.dynamicGenerated;
      } catch {
        activeUrl = handoffUrl;
        isDynamic = false;
      }
      await fortressStore.upsertBotKeyLink({
        ownerKey,
        platform: input.platform,
        platformUserId: link.platformUserId,
        userTag: link.userTag,
        sessionId: session.id,
        sealedSessionToken: link.sealedSessionToken,
        handoffTokenHash: hmacTokenHash(rawHandoff),
        planId: session.planId,
        planName: session.planName,
        durationHours: session.durationHours,
        activeUrl,
        isDynamicLootlabs: isDynamic,
        expiresAt: new Date(session.expiresAt),
      });
      return {
        outcome: 'next_checkpoint',
        message: `Checkpoint ${nextCp.checkpointIndex - 1} done! Open Checkpoint ${nextCp.checkpointIndex}/${session.requiredCheckpoints} below to continue.`,
        url: activeUrl,
        handoffUrl,
        isDynamicLootlabs: isDynamic,
        planId: session.planId,
        planName: session.planName,
        durationHours: session.durationHours,
        completedCheckpoints: session.completedCheckpoints,
        requiredCheckpoints: session.requiredCheckpoints,
        remainingSeconds,
        expiresAt: new Date(session.expiresAt).toISOString(),
      };
    }

    return {
      outcome: 'already_active',
      message: ACTIVE_LINK_PENDING_MESSAGE,
      url: link.activeUrl,
      isDynamicLootlabs: link.isDynamicLootlabs,
      planId: session.planId,
      planName: session.planName,
      durationHours: session.durationHours,
      completedCheckpoints: session.completedCheckpoints,
      requiredCheckpoints: session.requiredCheckpoints,
      remainingSeconds,
      expiresAt: new Date(session.expiresAt).toISOString(),
    };
  }

  const claimed = await fortressStore.claimKeyForVerificationSession({
    rawSessionToken,
    ipAddress: null,
  });
  if (!claimed.ok || !claimed.key) {
    return {
      outcome: 'already_active',
      message: claimed.reason || ACTIVE_LINK_PENDING_MESSAGE,
      url: link.activeUrl,
      isDynamicLootlabs: link.isDynamicLootlabs,
      planId: session.planId,
      planName: session.planName,
      durationHours: session.durationHours,
      completedCheckpoints: session.completedCheckpoints,
      requiredCheckpoints: session.requiredCheckpoints,
      remainingSeconds,
      expiresAt: new Date(session.expiresAt).toISOString(),
    };
  }

  await fortressStore.deleteBotKeyLink(ownerKey);

  return {
    outcome: 'claimed',
    alreadyClaimed: Boolean(claimed.alreadyClaimed),
    message: claimed.alreadyClaimed
      ? 'You already claimed this key!'
      : `Your ${claimed.planName || link.planName} Naero key is ready!`,
    key: claimed.key,
    keyPreview: claimed.keyPreview,
    planName: claimed.planName || link.planName,
    durationHours: session.durationHours,
    expiresAt: claimed.expiresAt ? new Date(claimed.expiresAt).toISOString() : undefined,
  };
}

export async function getBotOwnerActiveKey(input: {
  platform: BotPlatform;
  userId: string;
}) {
  const ownerKey = makeOwnerKey(input.platform, input.userId);
  return fortressStore.findLatestActiveKeyForBotOwner(ownerKey);
}

/**
 * Resolves a raw session token from a signed LootLabs anti-bypass return token ONLY for guest/bot sessions
 * (so users clicking a LootLabs link straight from Discord or Telegram get verified even without a browser cookie).
 */
export async function resolveBotSessionTokenFromAntiBypass(abToken: string): Promise<{
  rawSessionToken: string;
  sessionId: string;
} | null> {
  const clean = abToken.trim();
  if (!clean) return null;
  const settings = await fortressStore.getLootlabsSettings();
  const customSecret = unsealSecretText(settings.antiBypassTokenEncrypted);
  const verified = verifyAntiBypassToken(clean, customSecret);
  if (!verified.valid || !verified.payload) return null;
  const link = await fortressStore.getBotKeyLinkBySessionId(verified.payload.s);
  if (!link) return null;
  const rawSessionToken = unsealSecretText(link.sealedSessionToken);
  if (!rawSessionToken) return null;
  return { rawSessionToken, sessionId: link.sessionId };
}
