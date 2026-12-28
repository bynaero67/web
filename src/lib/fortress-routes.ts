import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import {
  dbStore,
  getDatabaseDiagnostics,
  getDatabaseUrl,
  isPostgresActive,
  probePostgresConnection,
} from '../db/index.ts';
import {
  fortressStore,
  isLifetimeExpiry,
  LIFETIME_EXPIRES_AT_ISO,
  MAX_FINITE_KEY_HOURS,
  type IntegrationProvider,
} from '../db/fortress-store.ts';
import type { CheckpointLinkConfig } from '../db/schema.ts';
import {
  claimBotKeyFromLink,
  getBotKeyLinkStatus,
  getBotOwnerActiveKey,
  listBotKeyPlans,
  requestBotKeyLink,
  resolveBotSessionTokenFromAntiBypass,
  type BotPlatform,
} from './bot-key-bridge.ts';
import { syncAllLocalMediaToSupabaseStorage } from './media-host.ts';
import { notificationsStore, normalizeNotificationType, sanitizeActionUrl } from './notifications-store.ts';
import { buildZipBuffer, collectArchiveEntries, createMemoryArchiveEntry } from './zip-builder.ts';
import {
  clearAuthCookie,
  createRateLimiter,
  getAuthBaseUrl,
  getAuthSecretStatus,
  isEmailConfiguredAdmin,
  parseCookies,
  requireAdminMiddleware,
  requireAuthMiddleware,
  setAuthCookie,
  validateEmailFormat,
  type AuthenticatedRequest,
} from './auth.ts';
import { sendSupportEmail, sendSupportReportEmail } from './email.ts';
import {
  generateOpaqueToken,
  getEncryptionStatus,
  isMaskedOrPlaceholderSecret,
  isUrlAllowed,
  maskSecretPreview,
  unsealSecretText,
} from './fortress-security.ts';
import {
  ObfuscatorError,
  mapLegacyPresetToProfile,
  obfuscateLuau,
  type BannerColorMode,
  type BannerStyle,
  type IdentifierStyle,
  type ObfuscationProfile,
  type OutputFormatMode,
  type StringEncodingMode,
} from './obfuscator/index.ts';
import { sanitizeValidationNonce, signValidationReceipt } from './loader-integrity.ts';
import {
  getActiveLoaderCount,
  getLoaderMetricsRangeConfig,
  getPeakActiveUsersInWindow,
  LOADER_ACTIVE_WINDOW_MS,
  parseLoaderMetricsRange,
} from './loader-telemetry.ts';
import {
  ALL_VERIFICATION_PROVIDERS,
  buildLinkvertiseDynamicUrl,
  buildProviderCheckpointUrl,
  normalizeVerificationProvider,
  parseLinkvertiseFullScript,
  PROVIDER_META,
  validateProviderLinkUrl,
} from './verification-providers.ts';
import {
  buildDownloadableBotEnv,
  deployHostedBotSlashCommands,
  getDiscordBotProfile,
  getHostedBotSnapshot,
  getStructuredDiscordSettings,
  listHostedBotPanels,
  postAllHostedPanels,
  listHostedGuildChannels,
  mergeRawEnvWithExistingVault,
  parseRawEnvText,
  postHostedBotMessage,
  publishHostedOnboardingPanel,
  pushLiveBotPresence,
  removeHostedBotPanel,
  removeHostedCustomPanel,
  restartHostedBot,
  runHostedRebuilder,
  sanitizeNameStyleInput,
  sanitizeOnboardingInput,
  sanitizePanelBannerUrl,
  sanitizePresenceLogoUrl,
  sanitizeYoutubeChannelUrl,
  sendDiscordUserMessage,
  sendHostedBotPanel,
  sendHostedCustomPanel,
  startHostedBot,
  stopHostedBot,
  syncDiscordVaultSecrets,
  syncHostedYoutubeLatest,
  syncOldDiscordRequests,
  testDiscordConnection,
  updateDiscordBotProfile,
  updateStructuredDiscordSettings,
  validateParsedBotEnv,
  wipeAndRemakeHostedPanels,
} from './bot-host.ts';
import { getBotPromptEngineStatus, runBotPrompt } from './bot-prompt.ts';
import {
  ALL_LOADER_ENDPOINTS,
  GAME_LOADER_ENDPOINTS,
  TOOL_LOADER_ENDPOINTS,
  findLoaderEndpointById,
} from './loaderEndpoints.ts';
import {
  createGuildInvite,
  deleteGuildInvite,
  listGuildInvites,
  updateCleanInviteLink,
} from './bot-invites.ts';
import {
  buildDownloadableTelegramEnv,
  getHostedTelegramSnapshot,
  getStructuredTelegramSettings,
  listTelegramChats,
  mergeRawTelegramEnvWithExistingVault,
  mergeTelegramTokenWithExistingVault,
  postTelegramMessage,
  restartHostedTelegramBot,
  sendTelegramUserMessage,
  startHostedTelegramBot,
  stopHostedTelegramBot,
  syncTelegramVaultSecrets,
  testTelegramConnection,
  updateStructuredTelegramSettings,
  updateTelegramBotConfig,
  validateParsedTelegramEnv,
} from './telegram-host.ts';
import {
  getSanitizedSupabaseSettingsSummary,
  hydrateSupabaseRuntimeFromVault,
  resolveSupabaseRuntimeConfig,
  runLoaderDiagnostics,
  setSupabaseRuntimeVaultCache,
  syncLoaderSettingsToSupabase,
  syncLoaderVersionToSupabase,
  testSupabaseConnection,
} from './supabase-loader-sync.ts';
import { registerRbxBridgeAdminRoutes } from './rbx-bridge.ts';
import { registerRbxBridgeEditorRoutes } from './rbx-bridge-editor.ts';

export const VERIFICATION_SESSION_COOKIE = 'naero_verif_session';
const GUEST_COOKIE = 'naero_guest_id';

const validatorLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 35,
  keyPrefix: 'lua-validate',
});

const claimLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  keyPrefix: 'key-claim',
});

const postbackLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 90,
  keyPrefix: 'lootlabs-postback',
});

const adminMutationLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  keyPrefix: 'fortress-admin',
});

const supportReportLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 6,
  keyPrefix: 'support-report',
});

function getClientIp(req: Request): string | null {
  return (
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    null
  );
}

function getOrCreateVisitorGuestId(req: Request, res: Response): string {
  const cookies = parseCookies(req);
  let gid = cookies[GUEST_COOKIE];
  if (!gid || !/^[a-f0-9-]{16,64}$/i.test(gid)) {
    gid = crypto.randomUUID();
    setAuthCookie(res, GUEST_COOKIE, gid, 30 * 24 * 60 * 60 * 1000, req);
  }
  return gid;
}

function isLootlabsDynamicReady(settings: {
  dynamicLinkEnabled: boolean;
  apiTokenEncrypted: string | null;
}): boolean {
  return Boolean(
    settings.dynamicLinkEnabled &&
      (settings.apiTokenEncrypted || process.env['LOOTLABS_API_TOKEN']?.trim())
  );
}

export function createPublicAccessRouter(): Router {
  const router = Router();

  // Public access plans + existing active session check
  router.get('/access/plans', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [plans, settings, providers] = await Promise.all([
        fortressStore.listAccessPlans(true),
        fortressStore.getLootlabsSettings(),
        fortressStore.getVerificationProvidersSummary(),
      ]);
      const cookies = parseCookies(req);
      const rawToken = cookies[VERIFICATION_SESSION_COOKIE];
      let activeSession: {
        id: string;
        planId: string;
        planName: string;
        provider: string;
        status: string;
        completedCheckpoints: number;
        requiredCheckpoints: number;
        elapsedSeconds: number;
        remainingSeconds: number;
      } | null = null;

      if (rawToken && req.currentUser) {
        const existing = await fortressStore.getVerificationSessionByToken(rawToken);
        if (
          existing &&
          (!existing.session.userId || existing.session.userId === req.currentUser.id) &&
          (existing.session.status === 'active' || existing.session.status === 'completed')
        ) {
          activeSession = {
            id: existing.session.id,
            planId: existing.session.planId,
            planName: existing.session.planName,
            provider: normalizeVerificationProvider(existing.session.provider),
            status: existing.session.status,
            completedCheckpoints: existing.session.completedCheckpoints,
            requiredCheckpoints: existing.session.requiredCheckpoints,
            elapsedSeconds: existing.elapsedSeconds,
            remainingSeconds: existing.remainingSeconds,
          };
        }
      }

      const anyProviderEnabled = providers.some((p) => p.enabled);

      res.json({
        plans,
        providers,
        lootlabsEnabled: anyProviderEnabled || settings.enabled,
        activeSession,
        requiresAuth: !req.currentUser,
      });
    } catch (err) {
      console.error('Failed to list access plans:', err);
      res.status(500).json({ error: 'Unable to load access plans.' });
    }
  });

  // Start or resume a persistent verification session (signed-in accounts required)
  router.post(
    '/access/sessions',
    requireAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const planId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
        const replaceExisting = Boolean(req.body?.replaceExisting);
        const requestedProviderRaw =
          typeof req.body?.provider === 'string' ? req.body.provider.trim().toLowerCase() : '';
        if (!planId) {
          res.status(400).json({ error: 'Select an access plan first.' });
          return;
        }
        const providersSummary = await fortressStore.getVerificationProvidersSummary();
        const enabledProviders = providersSummary.filter((p) => p.enabled);
        let chosenProvider = requestedProviderRaw
          ? normalizeVerificationProvider(requestedProviderRaw)
          : enabledProviders[0]?.id ?? 'lootlabs';
        const chosenMeta = providersSummary.find((p) => p.id === chosenProvider);
        if (requestedProviderRaw && chosenMeta && !chosenMeta.enabled) {
          res.status(400).json({
            error: `${chosenMeta.label} verification is currently paused. Choose another enabled provider.`,
          });
          return;
        }

        const cookies = parseCookies(req);
        const existingRaw = cookies[VERIFICATION_SESSION_COOKIE];
        if (existingRaw && !replaceExisting) {
          const existing = await fortressStore.getVerificationSessionByToken(existingRaw);
          if (
            existing &&
            (!existing.session.userId || existing.session.userId === req.currentUser!.id) &&
            (existing.session.status === 'active' || existing.session.status === 'completed')
          ) {
            if (
              existing.session.planId !== planId ||
              normalizeVerificationProvider(existing.session.provider) !== chosenProvider
            ) {
              res.status(409).json({
                error:
                  'An active verification session is already running. Finish it or start a new session explicitly.',
                activeSession: {
                  id: existing.session.id,
                  planId: existing.session.planId,
                  planName: existing.session.planName,
                  completedCheckpoints: existing.session.completedCheckpoints,
                  requiredCheckpoints: existing.session.requiredCheckpoints,
                },
              });
              return;
            }
            const settings = await fortressStore.getLootlabsSettings();
            const dynamicReady = isLootlabsDynamicReady(settings);
            res.json({
              resumed: true,
              lootlabsEnabled: settings.enabled,
              dynamicLinkReady: dynamicReady,
              session: {
                id: existing.session.id,
                planId: existing.session.planId,
                planName: existing.session.planName,
                durationHours: existing.session.durationHours,
                requiredCheckpoints: existing.session.requiredCheckpoints,
                completedCheckpoints: existing.session.completedCheckpoints,
                status: existing.session.status,
                startedAt: existing.session.startedAt,
                expiresAt: existing.session.expiresAt,
              },
              checkpoints: existing.checkpoints.map((c) => {
                const linkCfg = settings.checkpointLinks.find((l) => l.index === c.checkpointIndex);
                return {
                  index: c.checkpointIndex,
                  title: linkCfg?.label || c.title,
                  status: c.status,
                  configured: Boolean(linkCfg?.url?.trim() || c.targetUrl || dynamicReady),
                  dynamicGenerated: Boolean(c.dynamicApiGenerated),
                  startedAt: c.startedAt,
                  completedAt: c.completedAt,
                };
              }),
              elapsedSeconds: existing.elapsedSeconds,
              remainingSeconds: existing.remainingSeconds,
            });
            return;
          }
        }

        const created = await fortressStore.createVerificationSession({
          planId,
          provider: chosenProvider,
          userId: req.currentUser!.id,
          guestId: null,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'] ?? null,
          replaceExisting,
        });

      const settings = await fortressStore.getLootlabsSettings();
      const dynamicReady = isLootlabsDynamicReady(settings);
      setAuthCookie(
        res,
        VERIFICATION_SESSION_COOKIE,
        created.rawSessionToken,
        Math.max(10, settings.sessionTtlMinutes) * 60 * 1000,
        req
      );

      res.status(201).json({
        resumed: false,
        session: {
          id: created.session.id,
          planId: created.session.planId,
          planName: created.session.planName,
          provider: normalizeVerificationProvider(created.session.provider),
          durationHours: created.session.durationHours,
          requiredCheckpoints: created.session.requiredCheckpoints,
          completedCheckpoints: created.session.completedCheckpoints,
          status: created.session.status,
          startedAt: created.session.startedAt,
          expiresAt: created.session.expiresAt,
        },
        checkpoints: created.checkpoints.map((c) => ({
          index: c.checkpointIndex,
          title: c.title,
          status: c.status,
          configured: Boolean(c.targetUrl || dynamicReady),
          startedAt: c.startedAt,
          completedAt: c.completedAt,
        })),
        elapsedSeconds: 0,
        remainingSeconds: Math.max(
          0,
          Math.floor((created.session.expiresAt.getTime() - Date.now()) / 1000)
        ),
      });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to start verification session.';
        res.status(400).json({ error: msg });
      }
    }
  );

  // Retrieve current verification session & authoritative server-side timer
  router.get('/access/sessions/current', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const cookies = parseCookies(req);
      const rawToken = cookies[VERIFICATION_SESSION_COOKIE];
      if (!rawToken) {
        res.status(404).json({ error: 'No active verification session found.' });
        return;
      }

      const found = await fortressStore.getVerificationSessionByToken(rawToken);
      if (!found) {
        clearAuthCookie(res, VERIFICATION_SESSION_COOKIE, req);
        res.status(404).json({ error: 'Verification session not found or expired.' });
        return;
      }

      const sessionProvider = normalizeVerificationProvider(found.session.provider);
      const providerMeta = PROVIDER_META[sessionProvider];
      const settings = await fortressStore.getLootlabsSettings();
      let providerEnabled = settings.enabled;
      let dynamicReady = isLootlabsDynamicReady(settings);
      let checkpointLinks = settings.checkpointLinks;

      if (sessionProvider === 'linkvertise' || sessionProvider === 'workink') {
        const ps = await fortressStore.getMonetizationProviderSettings(sessionProvider);
        providerEnabled = ps.enabled;
        dynamicReady = Boolean(
          (sessionProvider === 'linkvertise' && ps.publisherId) ||
            ps.linkUrl.trim() ||
            ps.checkpointLinks.some((c) => Boolean(c.url?.trim()))
        );
        checkpointLinks = ps.checkpointLinks;
      }

      res.json({
        lootlabsEnabled: providerEnabled,
        dynamicLinkReady: dynamicReady,
        provider: sessionProvider,
        providerLabel: providerMeta.label,
        providerIconUrl: providerMeta.iconUrl,
        session: {
          id: found.session.id,
          planId: found.session.planId,
          planName: found.session.planName,
          provider: sessionProvider,
          durationHours: found.session.durationHours,
          requiredCheckpoints: found.session.requiredCheckpoints,
          completedCheckpoints: found.session.completedCheckpoints,
          status: found.session.status,
          startedAt: found.session.startedAt,
          completedAt: found.session.completedAt,
          claimedAt: found.session.claimedAt,
          expiresAt: found.session.expiresAt,
          canClaim:
            found.session.status === 'completed' || found.session.status === 'claimed',
        },
        checkpoints: found.checkpoints.map((c) => {
          const linkCfg = checkpointLinks.find((l) => l.index === c.checkpointIndex);
          return {
            index: c.checkpointIndex,
            title: linkCfg?.label || c.title,
            status: c.status,
            configured: Boolean(linkCfg?.url?.trim() || c.targetUrl || dynamicReady),
            dynamicGenerated: Boolean(c.dynamicApiGenerated),
            startedAt: c.startedAt,
            completedAt: c.completedAt,
          };
        }),
        elapsedSeconds: found.elapsedSeconds,
        remainingSeconds: found.remainingSeconds,
      });
    } catch (err) {
      console.error('Failed to read verification session:', err);
      res.status(500).json({ error: 'Unable to retrieve verification status.' });
    }
  });

  // Start next available checkpoint & return fresh per-user LootLabs redirect URL
  router.post(
    '/access/sessions/checkpoints/:index/start',
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cookies = parseCookies(req);
        const rawToken = cookies[VERIFICATION_SESSION_COOKIE];
        if (!rawToken) {
          res.status(401).json({ error: 'No active verification session.' });
          return;
        }
        const existing = await fortressStore.getVerificationSessionByToken(rawToken);
        if (!existing) {
          res.status(401).json({ error: 'Verification session not found or expired.' });
          return;
        }
        const isBotGuestSession =
          !existing.session.userId &&
          Boolean(
            existing.session.guestId &&
              (existing.session.guestId.startsWith('discord:') ||
                existing.session.guestId.startsWith('telegram:'))
          );
        if (!isBotGuestSession) {
          if (!req.currentUser) {
            res.status(401).json({ error: 'Sign in to continue verification.' });
            return;
          }
          if (existing.session.userId && existing.session.userId !== req.currentUser.id) {
            res.status(403).json({ error: 'Verification session belongs to another account.' });
            return;
          }
        }
        const index = Number(req.params.index);
        if (!Number.isInteger(index) || index < 1 || index > 10) {
          res.status(400).json({ error: 'Invalid checkpoint index.' });
          return;
        }

        const liveOrigin = getAuthBaseUrl(req);
        const started = await fortressStore.startCheckpointRedirect(rawToken, index, {
          baseOrigin: liveOrigin,
        });
        if (isBotGuestSession && existing.session.guestId) {
          const [platformRaw, platformUserId] = existing.session.guestId.split(':');
          if (platformRaw === 'discord' || platformRaw === 'telegram') {
            const existingLink = await fortressStore.getBotKeyLinkByOwner(existing.session.guestId);
            if (existingLink) {
              await fortressStore.upsertBotKeyLink({
                ownerKey: existing.session.guestId,
                platform: platformRaw,
                platformUserId: platformUserId || existingLink.platformUserId,
                userTag: existingLink.userTag,
                sessionId: existing.session.id,
                sealedSessionToken: existingLink.sealedSessionToken,
                handoffTokenHash: existingLink.handoffTokenHash,
                planId: existing.session.planId,
                planName: existing.session.planName,
                durationHours: existing.session.durationHours,
                activeUrl: started.redirectUrl,
                isDynamicLootlabs: started.dynamicGenerated,
                expiresAt: new Date(existing.session.expiresAt),
              });
            }
          }
        }
        res.json({
          redirectUrl: started.redirectUrl,
          checkpointIndex: index,
          dynamicGenerated: started.dynamicGenerated,
          linkMode: started.linkMode,
          warning: started.warning,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to start checkpoint.';
        res.status(400).json({ error: msg });
      }
    }
  );

  // Verify single-use HMAC anti-bypass token when LootLabs redirects back to returnUrl
  router.post(
    '/access/sessions/checkpoints/:index/verify-return',
    claimLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const index = Number(req.params.index);
        if (!Number.isInteger(index) || index < 1 || index > 10) {
          res.status(400).json({ ok: false, error: 'Invalid checkpoint index.' });
          return;
        }
        const abToken = typeof req.body?.ab === 'string' ? req.body.ab.trim() : '';
        const clickId = typeof req.body?.clickId === 'string' ? req.body.clickId.trim() : null;
        if (!abToken || abToken.length > 1024) {
          res.status(400).json({ ok: false, error: 'Missing or invalid anti-bypass return token.' });
          return;
        }

        const cookies = parseCookies(req);
        let rawToken = cookies[VERIFICATION_SESSION_COOKIE] || '';
        let resolvedFromBotToken = false;

        if (!rawToken) {
          const botResolved = await resolveBotSessionTokenFromAntiBypass(abToken);
          if (botResolved) {
            rawToken = botResolved.rawSessionToken;
            resolvedFromBotToken = true;
          }
        }

        if (!rawToken) {
          res.status(401).json({ ok: false, error: 'No active verification session found.' });
          return;
        }

        const existing = await fortressStore.getVerificationSessionByToken(rawToken);
        if (!existing) {
          res.status(404).json({ ok: false, error: 'Verification session not found or expired.' });
          return;
        }

        const isBotGuestSession =
          !existing.session.userId &&
          Boolean(
            existing.session.guestId &&
              (existing.session.guestId.startsWith('discord:') ||
                existing.session.guestId.startsWith('telegram:'))
          );

        if (!isBotGuestSession && !req.currentUser) {
          res.status(401).json({ ok: false, error: 'Sign in to verify this checkpoint.' });
          return;
        }

        const verified = await fortressStore.verifyCheckpointAntiBypassReturn({
          rawSessionToken: rawToken,
          checkpointIndex: index,
          abToken,
          clickId,
          userId: req.currentUser?.id ?? existing.session.guestId ?? 'guest',
          sourceIp: getClientIp(req),
        });

        if (verified.accepted && (resolvedFromBotToken || isBotGuestSession)) {
          const settings = await fortressStore.getLootlabsSettings();
          setAuthCookie(
            res,
            VERIFICATION_SESSION_COOKIE,
            rawToken,
            Math.max(10, settings.sessionTtlMinutes) * 60 * 1000,
            req
          );
        }

        res.status(verified.statusCode).json({
          ok: verified.accepted,
          alreadyCompleted: Boolean(verified.alreadyCompleted),
          message: verified.reason,
          allCompleted: Boolean(verified.allCompleted),
        });
      } catch (err) {
        console.error('Anti-bypass return verification error:', err);
        res.status(500).json({ ok: false, error: 'Unable to verify checkpoint return token.' });
      }
    }
  );

  // Atomic & idempotent key claim (supports both signed-in accounts and bot-linked guest sessions)
  router.post(
    '/keys/claim',
    claimLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cookies = parseCookies(req);
        const rawToken = cookies[VERIFICATION_SESSION_COOKIE];
        if (!rawToken) {
          res.status(403).json({
            ok: false,
            error: 'Direct access denied. Complete an active verification session first.',
          });
          return;
        }

        const existing = await fortressStore.getVerificationSessionByToken(rawToken);
        if (!existing) {
          res.status(403).json({
            ok: false,
            error: 'No active verification session found. Complete verification first.',
          });
          return;
        }

        const isBotGuestSession =
          !existing.session.userId &&
          Boolean(
            existing.session.guestId &&
              (existing.session.guestId.startsWith('discord:') ||
                existing.session.guestId.startsWith('telegram:'))
          );

        if (!isBotGuestSession) {
          if (!req.currentUser) {
            res.status(401).json({ ok: false, error: 'Sign in required to claim this key.' });
            return;
          }
          if (existing.session.userId && existing.session.userId !== req.currentUser.id) {
            res.status(403).json({ ok: false, error: 'Verification session belongs to a different account.' });
            return;
          }
        }

        const result = await fortressStore.claimKeyForVerificationSession({
          rawSessionToken: rawToken,
          ipAddress: getClientIp(req),
        });

        if (!result.ok) {
          await fortressStore.recordAuditLog({
            eventType: 'claim_rejected',
            actorType: req.currentUser ? 'user' : 'system',
            actorId: req.currentUser?.id ?? null,
            actorLabel: req.currentUser?.displayUsername || existing.session.guestId || 'Guest Session',
            result: 'rejected',
            ipAddress: getClientIp(req),
            metadata: { reason: result.reason },
          });
          res.status(result.statusCode).json({ ok: false, error: result.reason });
          return;
        }

        if (isBotGuestSession && existing.session.guestId) {
          await fortressStore.deleteBotKeyLink(existing.session.guestId).catch(() => {});
        }

        if (!result.alreadyClaimed) {
          await fortressStore.recordAuditLog({
            eventType: 'claim_successful',
            actorType: req.currentUser ? 'user' : 'system',
            actorId: req.currentUser?.id ?? null,
            actorLabel: req.currentUser?.displayUsername || existing.session.guestId || 'Guest Session',
            targetType: 'access_key',
            result: 'success',
            ipAddress: getClientIp(req),
            metadata: { planName: result.planName, keyPreview: result.keyPreview },
          });
        }

        res.json({
          ok: true,
          alreadyClaimed: result.alreadyClaimed,
          key: result.key,
          keyPreview: result.keyPreview,
          planName: result.planName,
          expiresAt: result.expiresAt,
        });
      } catch (err) {
        console.error('Claim key error:', err);
        res.status(500).json({ ok: false, error: 'Unable to process key claim right now.' });
      }
    }
  );

  // Lua Loader Key Validator endpoint (server-authoritative, never executes Lua)
  router.post(['/keys/validate', '/keys/verify'], validatorLimiter, async (req: Request, res: Response) => {
    try {
      const rawKey = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
      const loaderVersion =
        typeof req.body?.loaderVersion === 'string'
          ? req.body.loaderVersion.trim().slice(0, 32)
          : undefined;
      const userId =
        typeof req.body?.userId === 'string' ? req.body.userId.trim().slice(0, 64) : undefined;
      const nonce = sanitizeValidationNonce(req.body?.nonce);

      if (!rawKey || rawKey.length < 8 || rawKey.length > 80) {
        await fortressStore.recordAnalyticsEvent({
          eventType: 'key_validate_fail',
          statusCode: 400,
          metadata: { reason: 'malformed_input' },
        });
        res.status(400).json({ valid: false, status: 'invalid', message: 'Invalid license key.' });
        return;
      }

      const result = await fortressStore.validateLuaKey({
        rawKey,
        loaderVersion,
        userId,
        consumeUse: true,
      });

      await fortressStore.recordAnalyticsEvent({
        eventType: result.valid ? 'key_validate_ok' : 'key_validate_fail',
        userId: userId ?? null,
        statusCode: result.valid ? 200 : 403,
        metadata: {
          status: result.status,
          loaderVersion: loaderVersion || null,
          keyPreview: result.keyPreview || null,
        },
      });

      if (result.valid) {
        await fortressStore.recordAuditLog({
          eventType: 'key_redemption',
          actorType: 'system',
          actorLabel: 'Lua Key Validator',
          targetType: 'access_key',
          targetId: result.keyId ?? null,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            keyPreview: result.keyPreview,
            loaderVersion: loaderVersion || null,
            tier: result.tier,
          },
        });
      }

      const serverTime = new Date().toISOString();
      const lifetime = Boolean(result.expiresAt && isLifetimeExpiry(result.expiresAt));
      const expiresAtIso =
        !result.expiresAt || lifetime ? null : new Date(result.expiresAt).toISOString();
      const receipt = signValidationReceipt({
        valid: result.valid,
        status: result.status,
        tier: result.tier ?? null,
        expiresAt: expiresAtIso,
        nonce,
        loaderVersion: loaderVersion ?? null,
        serverTime,
      });

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.status(result.valid ? 200 : 403).json({
        valid: result.valid,
        status: result.status,
        tier: result.tier ?? null,
        expiresAt: expiresAtIso,
        isLifetime: lifetime,
        remainingUses: result.remainingUses ?? null,
        serverTime,
        ...(nonce ? { nonce } : {}),
        integrityToken: receipt.integrityToken,
        message:
          result.status === 'valid'
            ? 'Key verified.'
            : result.status === 'expired'
              ? 'License key has expired.'
              : result.status === 'revoked'
                ? 'License key has been revoked.'
                : result.status === 'suspended'
                  ? 'License key is suspended.'
                  : result.status === 'usage_limit_reached'
                    ? 'License key usage limit reached.'
                    : 'License key is invalid.',
      });
    } catch (err) {
      console.error('Lua validate error:', err);
      await fortressStore.recordAnalyticsEvent({
        eventType: 'api_error',
        statusCode: 500,
        metadata: { endpoint: '/api/keys/validate' },
      });
      res.status(500).json({ valid: false, status: 'invalid', message: 'Validation unavailable.' });
    }
  });

  // Documented LootLabs S2S Postback Handler (supports GET & POST, puid/click_id, unique_id, secret validation)
  const handlePostback = async (req: Request, res: Response) => {
    try {
      const clickId =
        (typeof req.query.puid === 'string' && req.query.puid) ||
        (typeof req.body?.puid === 'string' && req.body.puid) ||
        (typeof req.query.subid === 'string' && req.query.subid) ||
        (typeof req.query.sub_id === 'string' && req.query.sub_id) ||
        (typeof req.query.click_token === 'string' && req.query.click_token) ||
        (typeof req.query.click_id === 'string' && req.query.click_id) ||
        (typeof req.body?.click_id === 'string' && req.body.click_id) ||
        '';
      const providerClickId =
        (typeof req.query.click_id === 'string' && req.query.click_id) ||
        (typeof req.body?.click_id === 'string' && req.body.click_id) ||
        null;
      const uniqueId =
        (typeof req.query.unique_id === 'string' && req.query.unique_id) ||
        (typeof req.query.transaction_id === 'string' && req.query.transaction_id) ||
        (typeof req.body?.unique_id === 'string' && req.body.unique_id) ||
        (typeof req.body?.transaction_id === 'string' && req.body.transaction_id) ||
        null;
      const providedSecret =
        req.params.secret ||
        (typeof req.query.secret === 'string' && req.query.secret) ||
        (typeof req.query.token === 'string' && req.query.token) ||
        (req.headers['x-lootlabs-secret'] as string) ||
        (req.headers['x-postback-secret'] as string) ||
        (typeof req.body?.secret === 'string' && req.body.secret) ||
        null;

      const providedAntiBypassToken =
        (typeof req.query.anti_bypass_token === 'string' && req.query.anti_bypass_token) ||
        (typeof req.query.ab_token === 'string' && req.query.ab_token) ||
        (req.headers['x-anti-bypass-token'] as string) ||
        (typeof req.body?.anti_bypass_token === 'string' && req.body.anti_bypass_token) ||
        null;

      if (!clickId.trim()) {
        await fortressStore.recordAuditLog({
          eventType: 'postback_rejected',
          actorType: 'provider',
          actorLabel: 'LootLabs Postback',
          result: 'rejected',
          ipAddress: getClientIp(req),
          metadata: { reason: 'missing_click_id' },
        });
        res.status(400).json({ ok: false, error: 'Missing required click_id parameter.' });
        return;
      }

      const result = await fortressStore.processLootlabsPostback({
        clickId,
        uniqueId,
        providedSecret,
        providedAntiBypassToken,
        sourceIp: getClientIp(req),
        rawSummary: {
          method: req.method,
          clickId: clickId.slice(0, 12) + '…',
          hasProviderClickId: Boolean(providerClickId),
          hasUniqueId: Boolean(uniqueId),
          hasAntiBypassToken: Boolean(providedAntiBypassToken),
          reportedIp:
            (typeof req.query.ip === 'string' && req.query.ip) ||
            (typeof req.body?.ip === 'string' && req.body.ip) ||
            null,
        },
      });

      if (result.accepted) {
        await fortressStore.recordAuditLog({
          eventType: 'checkpoint_completed',
          actorType: 'provider',
          actorLabel: 'LootLabs Postback',
          targetType: 'verification_session',
          targetId: result.sessionId ?? null,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            checkpointIndex: result.checkpointIndex,
            allCompleted: result.allCompleted,
          },
        });
      }

      res.status(result.statusCode).json({
        ok: result.accepted,
        duplicate: Boolean(result.duplicate),
        message: result.reason,
        checkpointIndex: result.checkpointIndex ?? null,
        allCompleted: Boolean(result.allCompleted),
      });
    } catch (err) {
      console.error('LootLabs postback handler error:', err);
      res.status(500).json({ ok: false, error: 'Postback processing failure.' });
    }
  };

  router.get('/lootlabs/postback', postbackLimiter, handlePostback);
  router.post('/lootlabs/postback', postbackLimiter, handlePostback);
  router.get('/lootlabs/postback/:secret', postbackLimiter, handlePostback);
  router.post('/lootlabs/postback/:secret', postbackLimiter, handlePostback);

  // Real server-side Anti-Bypass Redirect endpoint:
  // - Callback mode (?ab=...&cp=...): verifies single-use HMAC anti-bypass token server-side & 302 redirects to /claim or /verify
  // - Launch mode (?go=1 or /access/lootlabs/go): mints a fresh LootLabs link using saved tasks/theme/ad-tier & 302 redirects to LootLabs
  const handleAntiBypassRedirect = async (req: AuthenticatedRequest, res: Response) => {
    const goFresh =
      req.path.endsWith('/go') ||
      String(req.query.go || '').toLowerCase() === '1' ||
      String(req.query.go || '').toLowerCase() === 'true' ||
      String(req.query.action || '').toLowerCase() === 'fresh';

    const redirectWithError = (message: string) => {
      res.redirect(302, `/verify?ab_error=${encodeURIComponent(message.slice(0, 180))}`);
    };

    try {
      const cookies = parseCookies(req);
      let rawToken = cookies[VERIFICATION_SESSION_COOKIE] || '';
      const abToken = typeof req.query.ab === 'string' ? req.query.ab.trim() : '';
      const clickId =
        (typeof req.query.click_id === 'string' && req.query.click_id.trim()) ||
        (typeof req.query.puid === 'string' && req.query.puid.trim()) ||
        null;
      const cpParam = Number(req.query.cp);

      const routeProvider: 'lootlabs' | 'linkvertise' | 'workink' = req.path.includes('linkvertise')
        ? 'linkvertise'
        : req.path.includes('workink')
          ? 'workink'
          : 'lootlabs';

      // Launch mode: mint a fresh customized link (LootLabs API / Linkvertise Full Script API / Work.ink callback) and 302 redirect straight into it
      if (goFresh && !abToken) {
        if (!rawToken) {
          res.redirect(302, `/keys?provider=${routeProvider}`);
          return;
        }
        const existing = await fortressStore.getVerificationSessionByToken(rawToken);
        if (!existing || existing.session.status !== 'active') {
          res.redirect(302, `/keys?provider=${routeProvider}`);
          return;
        }
        if (existing.session.provider && existing.session.provider !== routeProvider) {
          res.redirect(302, `/keys?provider=${routeProvider}`);
          return;
        }
        const isBotGuest =
          !existing.session.userId &&
          Boolean(
            existing.session.guestId &&
              (existing.session.guestId.startsWith('discord:') ||
                existing.session.guestId.startsWith('telegram:'))
          );
        if (!isBotGuest && existing.session.userId) {
          if (!req.currentUser || req.currentUser.id !== existing.session.userId) {
            redirectWithError('Sign in to launch your verification checkpoint.');
            return;
          }
        }
        const targetCp =
          Number.isInteger(cpParam) && cpParam >= 1 && cpParam <= 10
            ? existing.checkpoints.find((c) => c.checkpointIndex === cpParam)
            : existing.checkpoints.find(
                (c) => c.status === 'available' || c.status === 'in_progress'
              );
        if (!targetCp) {
          res.redirect(302, '/claim');
          return;
        }
        const started = await fortressStore.startCheckpointRedirect(rawToken, targetCp.checkpointIndex, {
          baseOrigin: getAuthBaseUrl(req),
        });
        res.redirect(302, started.redirectUrl);
        return;
      }

      // Callback mode: verify signed anti-bypass token server-side before redirecting to /verify or /claim
      if (!abToken || abToken.length > 1024) {
        redirectWithError('Missing or invalid anti-bypass token on redirect.');
        return;
      }
      if (!Number.isInteger(cpParam) || cpParam < 1 || cpParam > 10) {
        redirectWithError('Invalid checkpoint index on redirect.');
        return;
      }

      let resolvedFromBotToken = false;
      if (!rawToken) {
        const botResolved = await resolveBotSessionTokenFromAntiBypass(abToken);
        if (botResolved) {
          rawToken = botResolved.rawSessionToken;
          resolvedFromBotToken = true;
        }
      }
      if (!rawToken) {
        redirectWithError('No active verification session found. Open Get Access to start.');
        return;
      }

      const existing = await fortressStore.getVerificationSessionByToken(rawToken);
      if (!existing) {
        redirectWithError('Verification session not found or expired.');
        return;
      }
      const isBotGuest =
        !existing.session.userId &&
        Boolean(
          existing.session.guestId &&
            (existing.session.guestId.startsWith('discord:') ||
              existing.session.guestId.startsWith('telegram:'))
        );
      if (!isBotGuest && existing.session.userId && (!req.currentUser || req.currentUser.id !== existing.session.userId)) {
        redirectWithError('Sign in with the account that started this verification session.');
        return;
      }

      const providerHash = typeof req.query.hash === 'string' ? req.query.hash.trim() : null;
      const workinkToken = typeof req.query.token === 'string' ? req.query.token.trim() : null;
      const verified = await fortressStore.verifyCheckpointAntiBypassReturn({
        rawSessionToken: rawToken,
        checkpointIndex: cpParam,
        abToken,
        clickId,
        providerHash,
        workinkToken,
        userId: req.currentUser?.id ?? existing.session.guestId ?? 'guest',
        sourceIp: getClientIp(req),
      });

      if (verified.accepted && (resolvedFromBotToken || isBotGuest)) {
        const settings = await fortressStore.getLootlabsSettings();
        setAuthCookie(
          res,
          VERIFICATION_SESSION_COOKIE,
          rawToken,
          Math.max(10, settings.sessionTtlMinutes) * 60 * 1000,
          req
        );
      }

      if (!verified.accepted) {
        redirectWithError(verified.reason || 'Anti-bypass verification rejected.');
        return;
      }

      if (verified.allCompleted) {
        res.redirect(302, `/verify?verified=1&cp=${cpParam}&done=1`);
        return;
      }
      res.redirect(302, `/verify?verified=1&cp=${cpParam}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to process anti-bypass redirect.';
      redirectWithError(msg);
    }
  };

  router.get('/access/lootlabs/redirect', claimLimiter, handleAntiBypassRedirect);
  router.get('/access/lootlabs/go', claimLimiter, handleAntiBypassRedirect);
  router.get('/lootlabs/redirect', claimLimiter, handleAntiBypassRedirect);
  router.get('/access/linkvertise/redirect', claimLimiter, handleAntiBypassRedirect);
  router.get('/access/linkvertise/go', claimLimiter, handleAntiBypassRedirect);
  router.get('/linkvertise/redirect', claimLimiter, handleAntiBypassRedirect);
  router.get('/access/workink/redirect', claimLimiter, handleAntiBypassRedirect);
  router.get('/access/workink/go', claimLimiter, handleAntiBypassRedirect);
  router.get('/workink/redirect', claimLimiter, handleAntiBypassRedirect);

  // Per-user handoff link from Discord/Telegram -> sets HTTP-only verification cookie & opens /verify
  router.get('/access/bot-handoff/:token', async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || '').trim();
      if (!token || token.length < 16 || token.length > 256) {
        res.redirect(302, '/keys');
        return;
      }
      const link = await fortressStore.getBotKeyLinkByHandoffToken(token);
      if (!link || new Date(link.expiresAt).getTime() <= Date.now()) {
        res.redirect(302, '/keys');
        return;
      }
      const rawSessionToken = unsealSecretText(link.sealedSessionToken);
      if (!rawSessionToken) {
        res.redirect(302, '/keys');
        return;
      }
      const found = await fortressStore.getVerificationSessionByToken(rawSessionToken);
      if (!found || found.session.status === 'expired' || found.remainingSeconds <= 0) {
        await fortressStore.deleteBotKeyLink(link.ownerKey).catch(() => {});
        res.redirect(302, '/keys');
        return;
      }
      const settings = await fortressStore.getLootlabsSettings();
      setAuthCookie(
        res,
        VERIFICATION_SESSION_COOKIE,
        rawSessionToken,
        Math.max(10, settings.sessionTtlMinutes) * 60 * 1000,
        req
      );
      res.redirect(302, '/verify');
    } catch {
      res.redirect(302, '/keys');
    }
  });

  // Server-to-server HTTP bridge for externally hosted Discord/Telegram bots (requires NAERO_BOT_API_SECRET)
  const requireBotBridgeAuth = (req: Request, res: Response): boolean => {
    const expected = process.env['NAERO_BOT_API_SECRET']?.trim() || '';
    if (!expected) {
      res.status(503).json({
        error: 'Bot HTTP bridge is disabled. Set NAERO_BOT_API_SECRET on the server to enable external bot calls.',
      });
      return false;
    }
    const authHeader = String(req.headers['authorization'] || '');
    const provided = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : String(req.headers['x-naero-bot-secret'] || '').trim();
    const a = Buffer.from(expected);
    const b = Buffer.from(provided);
    if (!provided || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid bot bridge credentials.' });
      return false;
    }
    return true;
  };

  const parsePlatform = (raw: unknown): BotPlatform | null => {
    if (raw === 'discord' || raw === 'telegram') return raw;
    return null;
  };

  router.get('/bot-bridge/plans', async (req: Request, res: Response) => {
    if (!requireBotBridgeAuth(req, res)) return;
    try {
      res.json(await listBotKeyPlans());
    } catch {
      res.status(500).json({ error: 'Unable to load access plans.' });
    }
  });

  router.post('/bot-bridge/key-link/status', async (req: Request, res: Response) => {
    if (!requireBotBridgeAuth(req, res)) return;
    const platform = parsePlatform(req.body?.platform);
    const userId = String(req.body?.userId || '').trim();
    if (!platform || !userId) {
      res.status(400).json({ error: 'platform and userId are required.' });
      return;
    }
    try {
      res.json(await getBotKeyLinkStatus({ platform, userId }));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Status check failed.' });
    }
  });

  router.post('/bot-bridge/key-link/request', async (req: Request, res: Response) => {
    if (!requireBotBridgeAuth(req, res)) return;
    const platform = parsePlatform(req.body?.platform);
    const userId = String(req.body?.userId || '').trim();
    const planId = String(req.body?.planId || '').trim();
    const userTag = typeof req.body?.userTag === 'string' ? req.body.userTag : null;
    const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim() : null;
    if (!platform || !userId || !planId) {
      res.status(400).json({ error: 'platform, userId, and planId are required.' });
      return;
    }
    try {
      res.json(await requestBotKeyLink({ platform, userId, userTag, planId, provider }));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create key link.' });
    }
  });

  router.post('/bot-bridge/key-link/claim', async (req: Request, res: Response) => {
    if (!requireBotBridgeAuth(req, res)) return;
    const platform = parsePlatform(req.body?.platform);
    const userId = String(req.body?.userId || '').trim();
    if (!platform || !userId) {
      res.status(400).json({ error: 'platform and userId are required.' });
      return;
    }
    try {
      res.json(await claimBotKeyFromLink({ platform, userId }));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to claim key.' });
    }
  });

  router.post('/bot-bridge/my-key', async (req: Request, res: Response) => {
    if (!requireBotBridgeAuth(req, res)) return;
    const platform = parsePlatform(req.body?.platform);
    const userId = String(req.body?.userId || '').trim();
    if (!platform || !userId) {
      res.status(400).json({ error: 'platform and userId are required.' });
      return;
    }
    try {
      const key = await getBotOwnerActiveKey({ platform, userId });
      res.json({
        key: key
          ? {
              key: key.key,
              keyPreview: key.keyPreview,
              tier: key.tier,
              status: key.status,
              expiresAt: key.expiresAt.toISOString(),
              createdAt: key.createdAt.toISOString(),
            }
          : null,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load key.' });
    }
  });

  // Persistent Notifications (Authenticated User)
  router.get('/notifications', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = Number(req.query.limit) || 50;
      const data = await notificationsStore.listForUser(req.currentUser!.id, limit);
      res.json(data);
    } catch (err) {
      console.error('List notifications error:', err);
      res.status(500).json({ error: 'Unable to load notifications.' });
    }
  });

  router.post(
    '/notifications/read-all',
    requireAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const updated = await notificationsStore.markAllRead(req.currentUser!.id);
        res.json({ updated });
      } catch (err) {
        console.error('Mark all notifications read error:', err);
        res.status(500).json({ error: 'Unable to mark notifications as read.' });
      }
    }
  );

  router.post(
    '/notifications/:id/read',
    requireAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const ok = await notificationsStore.markRead(req.currentUser!.id, String(req.params.id || ''));
        if (!ok) {
          res.status(404).json({ error: 'Notification not found.' });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        console.error('Mark notification read error:', err);
        res.status(500).json({ error: 'Unable to update notification.' });
      }
    }
  );

  router.delete(
    '/notifications/:id',
    requireAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const ok = await notificationsStore.dismissForUser(
          req.currentUser!.id,
          String(req.params.id || '')
        );
        if (!ok) {
          res.status(404).json({ error: 'Notification not found.' });
          return;
        }
        res.json({ deleted: true });
      } catch (err) {
        console.error('Dismiss notification error:', err);
        res.status(500).json({ error: 'Unable to remove notification.' });
      }
    }
  );

  router.delete(
    '/notifications',
    requireAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cleared = await notificationsStore.clearAllForUser(req.currentUser!.id);
        res.json({ cleared });
      } catch (err) {
        console.error('Clear notifications error:', err);
        res.status(500).json({ error: 'Unable to clear notifications.' });
      }
    }
  );

  // Public website support form submission -> stored in unified Support Reports & emailed to support@naero.cyou
  router.post(
    '/support/report',
    supportReportLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const rawEmail =
          typeof body.email === 'string' && body.email.trim()
            ? body.email.trim().toLowerCase()
            : req.currentUser?.email?.toLowerCase() || '';
        if (!rawEmail || !validateEmailFormat(rawEmail)) {
          res.status(400).json({ error: 'Please enter a valid email address so we can reply.' });
          return;
        }

        const reporterName = (
          (typeof body.name === 'string' && body.name.trim()) ||
          req.currentUser?.displayUsername ||
          req.currentUser?.username ||
          rawEmail.split('@')[0] ||
          'Visitor'
        ).slice(0, 64);

        const discordHandle =
          typeof body.discordHandle === 'string' ? body.discordHandle.trim().slice(0, 64) : '';
        const gameOrScript =
          typeof body.gameOrScript === 'string' ? body.gameOrScript.trim().slice(0, 120) : '';
        const rawCategory =
          typeof body.category === 'string' ? body.category.trim().toLowerCase() : 'support';
        const categoryMap: Record<string, 'support' | 'script-support' | 'bug-report' | 'game-request' | 'key-help'> = {
          support: 'support',
          'script-support': 'script-support',
          'bug-report': 'bug-report',
          'game-request': 'game-request',
          'key-help': 'key-help',
          account: 'support',
          bug: 'bug-report',
          discord: 'support',
          billing: 'support',
          custom: 'support',
        };
        const mappedCategory = categoryMap[rawCategory] || 'support';
        const problemPreset =
          typeof body.problemPreset === 'string' ? body.problemPreset.trim().slice(0, 100) : '';
        const customProblem =
          typeof body.customProblem === 'string' ? body.customProblem.trim().slice(0, 140) : '';
        const subject = (customProblem || problemPreset || 'Website Support Request').slice(0, 140);
        const details = typeof body.details === 'string' ? body.details.trim().slice(0, 3000) : '';

        if (subject.length < 3) {
          res.status(400).json({ error: 'Please choose a problem or describe your issue subject.' });
          return;
        }
        if (details.length < 10) {
          res.status(400).json({ error: 'Please provide at least 10 characters of detail about the problem.' });
          return;
        }

        const created = await fortressStore.createDiscordRequest({
          category: mappedCategory,
          discordUserId: req.currentUser?.id || `web:${crypto.createHash('sha256').update(rawEmail).digest('hex').slice(0, 12)}`,
          discordUsername: reporterName,
          discordTag: rawEmail,
          discordAvatarUrl:
            typeof req.currentUser?.discordProfile?.avatarUrl === 'string'
              ? req.currentUser.discordProfile.avatarUrl
              : null,
          guildId: 'website',
          channelId: 'website-support-form',
          channelName: 'naero.cyou',
          subject,
          details,
          extraMeta: {
            platform: 'website',
            email: rawEmail,
            problemPreset: problemPreset || 'Custom Problem',
            ...(discordHandle ? { discordHandle } : {}),
            ...(gameOrScript ? { gameOrScript } : {}),
            ...(req.currentUser?.id ? { userId: req.currentUser.id } : {}),
            source: 'website_support_form',
          },
        });

        const [emailCfg, dedicatedApiKey] = await Promise.all([
          fortressStore.getSupportEmailConfig().catch(() => null),
          fortressStore.getUnsealedIntegrationSecret('resend', 'SUPPORT_RESEND_API_KEY').catch(() => null),
        ]);

        const emailResult = await sendSupportReportEmail({
          ticketCode: created.ticketCode,
          to: 'support@naero.cyou',
          apiKey: dedicatedApiKey,
          fromEmail: emailCfg?.fromEmail || null,
          fromName: emailCfg?.fromName || 'Naero Support Portal',
          reporterEmail: rawEmail,
          reporterName,
          discordHandle: discordHandle || null,
          problemCategory: problemPreset || rawCategory,
          problemTitle: subject,
          gameOrScript: gameOrScript || null,
          details,
        });

        res.status(201).json({
          ok: true,
          ticketCode: created.ticketCode,
          targetEmail: emailResult.targetEmail,
          emailDelivered: emailResult.sent,
          emailProvider: emailResult.provider,
          message: emailResult.sent
            ? `Report ${created.ticketCode} sent to ${emailResult.targetEmail} and logged in our support queue.`
            : `Report ${created.ticketCode} logged in our support queue for ${emailResult.targetEmail}.`,
        });
      } catch (err) {
        console.error('Public website support report error:', err);
        res.status(500).json({ error: 'Unable to submit support report right now. Please try again.' });
      }
    }
  );

  const getKeyDefaults = async () => {
    try {
      const raw = await fortressStore.getUnsealedIntegrationSecret('ui', 'GET_KEY_LINK_CONFIG');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const provRaw = typeof parsed.preferredProvider === 'string' ? parsed.preferredProvider.trim().toLowerCase() : '';
      const preferredProvider: 'lootlabs' | 'linkvertise' | 'workink' =
        provRaw === 'lootlabs' || provRaw === 'linkvertise' || provRaw === 'workink'
          ? provRaw
          : 'lootlabs';
      return {
        preferredProvider,
        preferredPlanId:
          typeof parsed.preferredPlanId === 'string' ? parsed.preferredPlanId.trim().slice(0, 64) : '',
        preferredPlanSlug:
          typeof parsed.preferredPlanSlug === 'string' ? parsed.preferredPlanSlug.trim().slice(0, 64) : '',
        preferredDurationHours:
          typeof parsed.preferredDurationHours === 'number' && Number.isFinite(parsed.preferredDurationHours)
            ? Math.max(1, Math.min(8760, Math.round(parsed.preferredDurationHours)))
            : 24,
        autoStart: parsed.autoStart !== false,
        autoLaunch: Boolean(parsed.autoLaunch),
        buttonLabel:
          typeof parsed.buttonLabel === 'string' && parsed.buttonLabel.trim()
            ? parsed.buttonLabel.trim().slice(0, 64)
            : 'Get Key',
        description:
          typeof parsed.description === 'string' && parsed.description.trim()
            ? parsed.description.trim().slice(0, 200)
            : 'Complete a quick verification to unlock your key.',
      };
    } catch {
      return null;
    }
  };

  router.get('/access/get-key-defaults', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const saved = await getKeyDefaults();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        defaults: saved ?? {
          preferredProvider: 'lootlabs',
          preferredPlanId: '',
          preferredPlanSlug: '24h',
          preferredDurationHours: 24,
          autoStart: true,
          autoLaunch: false,
          buttonLabel: 'Get Key',
          description: 'Complete a quick verification to unlock your key.',
        },
      });
    } catch {
      res.status(500).json({ error: 'Unable to load key link settings.' });
    }
  });

  router.get('/get-key', claimLimiter, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [plans, providers, saved] = await Promise.all([
        fortressStore.listAccessPlans(true),
        fortressStore.getVerificationProvidersSummary(),
        getKeyDefaults(),
      ]);

      const enabledProviders = providers.filter((p) => p.enabled);
      const rawProv = typeof req.query.provider === 'string' ? req.query.provider.trim().toLowerCase() : '';
      const explicitProv =
        rawProv === 'lootlabs' || rawProv === 'linkvertise' || rawProv === 'workink'
          ? rawProv
          : rawProv === 'work.ink'
            ? 'workink'
            : null;
      const chosenProvider =
        explicitProv ??
        (saved?.preferredProvider && ALL_VERIFICATION_PROVIDERS.includes(saved.preferredProvider)
          ? saved.preferredProvider
          : enabledProviders[0]?.id ?? 'lootlabs');
      const providerInfo = providers.find((p) => p.id === chosenProvider) ?? null;

      const rawPlan = typeof req.query.plan === 'string' ? req.query.plan.trim().toLowerCase() : '';
      const rawDuration = typeof req.query.duration === 'string' ? Number(req.query.duration) : NaN;
      const targetPlan =
        (rawPlan
          ? plans.find((p) => p.id.toLowerCase() === rawPlan || p.slug.toLowerCase() === rawPlan)
          : null) ??
        (Number.isFinite(rawDuration) && rawDuration > 0
          ? plans.find((p) => p.durationHours === Math.round(rawDuration))
          : null) ??
        (saved?.preferredPlanId
          ? plans.find((p) => p.id === saved.preferredPlanId)
          : null) ??
        (saved?.preferredPlanSlug
          ? plans.find((p) => p.slug.toLowerCase() === saved.preferredPlanSlug.toLowerCase())
          : null) ??
        (saved?.preferredDurationHours
          ? plans.find((p) => p.durationHours === saved.preferredDurationHours)
          : null) ??
        plans[0] ??
        null;

      const autoParam = typeof req.query.auto === 'string' ? req.query.auto.trim().toLowerCase() : '';
      const autoStart =
        autoParam === '0' || autoParam === 'false'
          ? false
          : autoParam === '1' || autoParam === 'true'
            ? true
            : saved?.autoStart !== false;

      const launchParam = typeof req.query.launch === 'string' ? req.query.launch.trim().toLowerCase() : '';
      const autoLaunch =
        launchParam === '0' || launchParam === 'false'
          ? false
          : launchParam === '1' || launchParam === 'true'
            ? true
            : Boolean(saved?.autoLaunch);

      const getAccessParams = new URLSearchParams();
      getAccessParams.set('provider', chosenProvider);
      if (targetPlan) {
        getAccessParams.set('plan', targetPlan.slug || targetPlan.id);
      }
      if (autoStart) getAccessParams.set('auto', '1');
      if (autoLaunch) getAccessParams.set('launch', '1');
      const getAccessPath = `/get-access?${getAccessParams.toString()}`;

      if (String(req.query.format || '').toLowerCase() === 'json') {
        const origin = getAuthBaseUrl(req).replace(/\/+$/, '');
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          provider: chosenProvider,
          providerEnabled: Boolean(providerInfo?.enabled),
          planId: targetPlan?.id ?? null,
          planSlug: targetPlan?.slug ?? null,
          planName: targetPlan?.name ?? null,
          durationHours: targetPlan?.durationHours ?? null,
          autoStart,
          autoLaunch,
          keySystemUrl: `${origin}${getAccessPath}`,
          directUrl: `${origin}/api/get-key?${getAccessParams.toString()}`,
        });
        return;
      }

      if (!targetPlan || !providerInfo?.enabled || !req.currentUser || !autoStart) {
        res.redirect(302, getAccessPath);
        return;
      }

      const cookies = parseCookies(req);
      const existingRaw = cookies[VERIFICATION_SESSION_COOKIE];
      if (existingRaw) {
        const existing = await fortressStore.getVerificationSessionByToken(existingRaw);
        if (
          existing &&
          (!existing.session.userId || existing.session.userId === req.currentUser.id) &&
          (existing.session.status === 'active' || existing.session.status === 'completed')
        ) {
          if (
            existing.session.planId === targetPlan.id &&
            normalizeVerificationProvider(existing.session.provider) === chosenProvider
          ) {
            if (autoLaunch && existing.session.status === 'active') {
              const nextCp = existing.checkpoints.find(
                (c) => c.status === 'available' || c.status === 'in_progress'
              );
              if (nextCp) {
                try {
                  const started = await fortressStore.startCheckpointRedirect(
                    existingRaw,
                    nextCp.checkpointIndex,
                    { baseOrigin: getAuthBaseUrl(req) }
                  );
                  const dest = new URL(started.redirectUrl);
                  if (dest.protocol === 'https:' || dest.protocol === 'http:') {
                    res.redirect(302, dest.toString());
                    return;
                  }
                } catch {
                  // Fall back to verify screen if provider redirect cannot launch yet
                }
              }
            }
            res.redirect(302, '/verify');
            return;
          }
          res.redirect(302, getAccessPath);
          return;
        }
      }

      const created = await fortressStore.createVerificationSession({
        planId: targetPlan.id,
        provider: chosenProvider,
        userId: req.currentUser.id,
        guestId: null,
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'] ?? null,
        replaceExisting: false,
      });

      const settings = await fortressStore.getLootlabsSettings();
      setAuthCookie(
        res,
        VERIFICATION_SESSION_COOKIE,
        created.rawSessionToken,
        Math.max(10, settings.sessionTtlMinutes) * 60 * 1000,
        req
      );

      if (autoLaunch) {
        try {
          const started = await fortressStore.startCheckpointRedirect(created.rawSessionToken, 1, {
            baseOrigin: getAuthBaseUrl(req),
          });
          const dest = new URL(started.redirectUrl);
          if (dest.protocol === 'https:' || dest.protocol === 'http:') {
            res.redirect(302, dest.toString());
            return;
          }
        } catch {
          // Fall back to verify screen if provider redirect cannot launch yet
        }
      }

      res.redirect(302, '/verify');
    } catch (err) {
      console.error('Get-key redirect error:', err);
      res.redirect(302, '/get-access');
    }
  });

  return router;
}

export function createFortressAdminRouter(): Router {
  const router = Router();

  // Safe clearance status endpoint (never leaks admin data)
  router.get('/status', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const adminCount = await fortressStore.countActiveAdmins();
      const canBootstrap =
        adminCount === 0 &&
        Boolean(req.currentUser?.emailVerified) &&
        (!process.env['NAERO_ADMIN_EMAILS']?.trim() ||
          isEmailConfiguredAdmin(req.currentUser?.email || ''));
      res.json({
        authenticated: Boolean(req.currentUser),
        isAdmin: Boolean(req.isAdmin),
        role: req.isAdmin ? req.adminRole?.role || req.currentUser?.role || 'admin' : null,
        bootstrapAvailable: adminCount === 0,
        canCurrentUserBootstrap: canBootstrap,
      });
    } catch (err) {
      console.error('Fortress status error:', err);
      res.status(500).json({ error: 'Unable to inspect Fortress status.' });
    }
  });

  // Locked one-time bootstrap ONLY when zero admins exist yet
  router.post(
    '/bootstrap',
    requireAuthMiddleware,
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.currentUser!;
        if (!user.emailVerified) {
          res.status(403).json({ error: 'Email verification is required before claiming Fortress access.' });
          return;
        }
        const adminCount = await fortressStore.countActiveAdmins();
        if (adminCount > 0) {
          await fortressStore.recordAuditLog({
            eventType: 'admin_bootstrap_rejected',
            actorType: 'user',
            actorId: user.id,
            actorLabel: user.displayUsername,
            result: 'rejected',
            ipAddress: getClientIp(req),
            metadata: { reason: 'admins_already_initialized' },
          });
          res.status(403).json({ error: 'Fortress administrators are already initialized.' });
          return;
        }

        const configuredSecret = process.env['FORTRESS_BOOTSTRAP_SECRET']?.trim();
        if (configuredSecret) {
          const provided = typeof req.body?.bootstrapSecret === 'string' ? req.body.bootstrapSecret.trim() : '';
          const expectedDigest = crypto.createHash('sha256').update(configuredSecret).digest();
          const providedDigest = crypto.createHash('sha256').update(provided).digest();
          if (!provided || !crypto.timingSafeEqual(expectedDigest, providedDigest)) {
            res.status(403).json({ error: 'Invalid Fortress bootstrap secret.' });
            return;
          }
        }
        if (process.env['NAERO_ADMIN_EMAILS']?.trim() && !isEmailConfiguredAdmin(user.email)) {
          res.status(403).json({ error: 'Your verified email is not listed in NAERO_ADMIN_EMAILS.' });
          return;
        }

        const role = await fortressStore.grantAdminRole({
          userId: user.id,
          role: 'super_admin',
          permissions: ['*'],
          grantedBy: 'fortress_bootstrap',
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_login',
          actorType: 'admin',
          actorId: user.id,
          actorLabel: user.displayUsername,
          targetType: 'admin_role',
          targetId: role.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'initial_super_admin_bootstrap' },
        });

        res.status(201).json({ initialized: true, role: role.role });
      } catch (err) {
        console.error('Fortress bootstrap error:', err);
        res.status(500).json({ error: 'Unable to initialize Fortress administrator.' });
      }
    }
  );

  // Everything below this line requires verified Fortress Admin session!
  router.use(requireAdminMiddleware);

  // Analytics & Dashboard KPIs
  router.get('/analytics', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const range = typeof req.query.range === 'string' ? req.query.range : '7d';
      const now = new Date();
      let from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      let to = now;

      if (range === '24h') {
        from = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      } else if (range === '30d') {
        from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      } else if (range === '90d') {
        from = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      } else if (range === 'custom') {
        const rawFrom = typeof req.query.from === 'string' ? new Date(req.query.from) : null;
        const rawTo = typeof req.query.to === 'string' ? new Date(req.query.to) : null;
        if (rawFrom && !Number.isNaN(rawFrom.getTime())) from = rawFrom;
        if (rawTo && !Number.isNaN(rawTo.getTime())) to = rawTo;
      }

      const data = await fortressStore.getAnalytics({ from, to });
      res.json({ range, from, to, ...data });
    } catch (err) {
      console.error('Fortress analytics error:', err);
      res.status(500).json({ error: 'Unable to aggregate analytics data.' });
    }
  });

  // Keys Management
  router.get('/keys', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const status = typeof req.query.status === 'string' ? req.query.status : 'all';
      const limit = Number(req.query.limit) || 120;
      const keys = await fortressStore.listAdminKeys({ search, status, limit });
      res.json({
        keys: keys.map((k) => ({
          id: k.id,
          keyPreview: k.keyPreview,
          keyPrefix: k.keyPrefix,
          planId: k.planId,
          tier: k.tier,
          status: k.effectiveStatus,
          rawStatus: k.status,
          maxUses: k.maxUses,
          usageCount: k.usageCount,
          boundUserId: k.boundUserId,
          username: k.username,
          redeemedUsername: k.redeemedUsername,
          allowedLoaderVersion: k.allowedLoaderVersion,
          notes: k.notes,
          redeemedAt: k.redeemedAt,
          lastValidatedAt: k.lastValidatedAt,
          expiresAt: k.expiresAt,
          isLifetime: isLifetimeExpiry(k.expiresAt),
          createdAt: k.createdAt,
        })),
      });
    } catch (err) {
      console.error('Fortress list keys error:', err);
      res.status(500).json({ error: 'Unable to load access keys.' });
    }
  });

  router.post(
    '/keys/generate',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const count = Math.min(100, Math.max(1, Number(req.body?.count) || 1));
        const prefix =
          typeof req.body?.prefix === 'string' && req.body.prefix.trim() ? req.body.prefix : 'NR';
        const rawExp = req.body?.expirationHours;
        const isLifetime =
          req.body?.lifetime === true ||
          req.body?.neverExpires === true ||
          rawExp === 0 ||
          rawExp === '0' ||
          rawExp === null ||
          rawExp === 'inf' ||
          rawExp === 'lifetime';
        const parsedExp = Number(rawExp);
        if (!isLifetime && rawExp !== undefined && (!Number.isFinite(parsedExp) || parsedExp < 0)) {
          res.status(400).json({ error: 'Expiration hours must be 0 (lifetime) or a positive number.' });
          return;
        }
        const expirationHours = isLifetime
          ? 0
          : Math.min(MAX_FINITE_KEY_HOURS, Math.max(1, Number.isFinite(parsedExp) && parsedExp > 0 ? parsedExp : 24));
        const maxUses = Math.min(100000, Math.max(0, Number(req.body?.maxUses ?? 1)));
        const planId = typeof req.body?.planId === 'string' && req.body.planId ? req.body.planId : null;
        const tier =
          typeof req.body?.tier === 'string' && req.body.tier.trim()
            ? req.body.tier.trim()
            : 'Fortress';
        const boundUserId =
          typeof req.body?.boundUserId === 'string' && req.body.boundUserId.trim()
            ? req.body.boundUserId.trim()
            : null;
        const allowedLoaderVersion =
          typeof req.body?.allowedLoaderVersion === 'string'
            ? req.body.allowedLoaderVersion.trim()
            : null;
        const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : null;

        if (boundUserId) {
          const targetUser = await dbStore.findUserById(boundUserId);
          if (!targetUser) {
            res.status(400).json({ error: 'Specified bound user ID was not found.' });
            return;
          }
        }

        const generated = await fortressStore.generateAdminKeys({
          count,
          prefix,
          expirationHours,
          lifetime: isLifetime,
          maxUses,
          planId,
          tier,
          boundUserId,
          allowedLoaderVersion,
          notes,
          createdByAdminId: req.currentUser!.id,
        });

        await fortressStore.recordAuditLog({
          eventType: 'key_generation',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'access_key',
          targetId: generated.length === 1 ? generated[0].record.id : `bulk:${generated.length}`,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            count: generated.length,
            prefix,
            expirationHours,
            lifetime: isLifetime,
            maxUses,
            tier,
          },
        });
        await fortressStore.recordAnalyticsEvent({
          eventType: 'key_generated',
          planId,
          userId: req.currentUser!.id,
          statusCode: 201,
          metadata: { count: generated.length, source: 'fortress_admin' },
        });
        notificationsStore
          .createNotification({
            type: 'key',
            title:
              generated.length === 1
                ? 'Access key generated'
                : `${generated.length} access keys generated`,
            message:
              generated.length === 1
                ? `${req.currentUser!.displayUsername} created key ${generated[0].record.keyPreview} (${tier}).`
                : `${req.currentUser!.displayUsername} generated ${generated.length} ${tier} keys.`,
            targetUserId: boundUserId || req.currentUser!.id,
            actionUrl: '/fortress/keys',
            createdByAdminId: req.currentUser!.id,
            createdByLabel: req.currentUser!.displayUsername,
          })
          .catch(() => {});

        // Return plaintext keys ONLY in this creation response
        res.status(201).json({
          generated: generated.map((item) => ({
            id: item.record.id,
            plaintextKey: item.plaintextKey,
            keyPreview: item.record.keyPreview,
            tier: item.record.tier,
            maxUses: item.record.maxUses,
            expiresAt: item.record.expiresAt,
            isLifetime: isLifetimeExpiry(item.record.expiresAt),
            createdAt: item.record.createdAt,
          })),
        });
      } catch (err) {
        console.error('Fortress key generation error:', err);
        res.status(500).json({ error: 'Unable to generate keys.' });
      }
    }
  );

  router.patch(
    '/keys/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const existing = await fortressStore.findAdminKeyById(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Access key not found.' });
          return;
        }
        const patch: Parameters<typeof fortressStore.updateAdminKey>[1] = {};
        if (
          typeof req.body?.status === 'string' &&
          ['active', 'unclaimed', 'suspended', 'revoked'].includes(req.body.status)
        ) {
          patch.status = req.body.status;
        }
        if (req.body?.notes !== undefined) {
          patch.notes = typeof req.body.notes === 'string' ? req.body.notes.trim() || null : null;
        }
        if (req.body?.maxUses !== undefined) {
          patch.maxUses = Math.max(0, Number(req.body.maxUses) || 0);
        }
        if (
          req.body?.lifetime === true ||
          req.body?.neverExpires === true ||
          req.body?.expirationHours === 0 ||
          req.body?.expirationHours === '0' ||
          req.body?.expirationHours === null
        ) {
          patch.expiresAt = new Date(LIFETIME_EXPIRES_AT_ISO);
        } else if (req.body?.expirationHours !== undefined) {
          const parsedHrs = Number(req.body.expirationHours);
          if (!Number.isFinite(parsedHrs) || parsedHrs < 0) {
            res.status(400).json({ error: 'Expiration hours must be 0 (lifetime) or a positive number.' });
            return;
          }
          const hrs = Math.min(MAX_FINITE_KEY_HOURS, Math.max(1, parsedHrs));
          patch.expiresAt = new Date(Date.now() + hrs * 60 * 60 * 1000);
        }
        if (req.body?.allowedLoaderVersion !== undefined) {
          patch.allowedLoaderVersion =
            typeof req.body.allowedLoaderVersion === 'string'
              ? req.body.allowedLoaderVersion.trim() || null
              : null;
        }

        const updated = await fortressStore.updateAdminKey(req.params.id, patch);
        await fortressStore.recordAuditLog({
          eventType: patch.status === 'revoked' ? 'key_revocation' : 'key_modification',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'access_key',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { keyPreview: existing.keyPreview, updatedFields: Object.keys(patch) },
        });
        if (patch.status && patch.status !== existing.status) {
          notificationsStore
            .createNotification({
              type: patch.status === 'revoked' ? 'security' : 'key',
              title: `Key status updated: ${patch.status}`,
              message: `${existing.keyPreview} was changed from ${existing.status} to ${patch.status} by ${req.currentUser!.displayUsername}.`,
              targetUserId: existing.boundUserId || req.currentUser!.id,
              actionUrl: '/fortress/keys',
              createdByAdminId: req.currentUser!.id,
              createdByLabel: req.currentUser!.displayUsername,
            })
            .catch(() => {});
        }
        res.json({ key: updated });
      } catch (err) {
        console.error('Fortress key update error:', err);
        res.status(500).json({ error: 'Unable to update key.' });
      }
    }
  );

  router.post(
    '/keys/bulk-revoke',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const uniqueIds: string[] = Array.from(
          new Set(
            rawIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          )
        ).slice(0, 100);

        if (uniqueIds.length === 0) {
          res.status(400).json({ error: 'Provide at least one valid key ID to revoke.' });
          return;
        }

        const revokedIds: string[] = [];
        for (const id of uniqueIds) {
          const existing = await fortressStore.findAdminKeyById(id);
          if (!existing || existing.status === 'revoked') continue;
          await fortressStore.updateAdminKey(id, { status: 'revoked' });
          revokedIds.push(id);
        }

        await fortressStore.recordAuditLog({
          eventType: 'key_revocation',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'access_key',
          targetId: `bulk:${revokedIds.length}`,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'bulk_revoke', requested: uniqueIds.length, revoked: revokedIds.length },
        });
        if (revokedIds.length > 0) {
          notificationsStore
            .createNotification({
              type: 'security',
              title: `${revokedIds.length} access ${revokedIds.length === 1 ? 'key' : 'keys'} revoked`,
              message: `${req.currentUser!.displayUsername} revoked ${revokedIds.length} selected access ${revokedIds.length === 1 ? 'key' : 'keys'}.`,
              targetUserId: req.currentUser!.id,
              actionUrl: '/fortress/keys',
              createdByAdminId: req.currentUser!.id,
              createdByLabel: req.currentUser!.displayUsername,
            })
            .catch(() => {});
        }
        res.json({ revokedCount: revokedIds.length, revokedIds });
      } catch (err) {
        console.error('Fortress bulk revoke error:', err);
        res.status(500).json({ error: 'Unable to bulk revoke keys.' });
      }
    }
  );

  router.post(
    '/keys/:id/revoke',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const existing = await fortressStore.findAdminKeyById(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Access key not found.' });
          return;
        }
        const updated = await fortressStore.updateAdminKey(req.params.id, { status: 'revoked' });
        await fortressStore.recordAuditLog({
          eventType: 'key_revocation',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'access_key',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { keyPreview: existing.keyPreview },
        });
        await fortressStore.recordAnalyticsEvent({
          eventType: 'key_revoked',
          userId: req.currentUser!.id,
          metadata: { keyId: req.params.id },
        });
        notificationsStore
          .createNotification({
            type: 'security',
            title: 'Access key revoked',
            message: `${existing.keyPreview} was revoked by ${req.currentUser!.displayUsername}.`,
            targetUserId: existing.boundUserId || req.currentUser!.id,
            actionUrl: '/fortress/keys',
            createdByAdminId: req.currentUser!.id,
            createdByLabel: req.currentUser!.displayUsername,
          })
          .catch(() => {});
        res.json({ key: updated });
      } catch (err) {
        console.error('Fortress key revoke error:', err);
        res.status(500).json({ error: 'Unable to revoke key.' });
      }
    }
  );

  // Admin Notifications Management
  router.get('/notifications', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = Number(req.query.limit) || 100;
      const notifications = await notificationsStore.listAdmin(limit);
      res.json({ notifications });
    } catch (err) {
      console.error('Fortress list notifications error:', err);
      res.status(500).json({ error: 'Unable to load notifications.' });
    }
  });

  router.post(
    '/notifications',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
        const type = normalizeNotificationType(req.body?.type);
        const targetUserId =
          typeof req.body?.targetUserId === 'string' && req.body.targetUserId.trim()
            ? req.body.targetUserId.trim()
            : null;
        const actionUrl = sanitizeActionUrl(req.body?.actionUrl);

        if (!title || title.length > 140) {
          res.status(400).json({ error: 'Title is required and must be 140 characters or fewer.' });
          return;
        }
        if (!message || message.length > 1200) {
          res.status(400).json({ error: 'Message is required and must be 1200 characters or fewer.' });
          return;
        }
        if (targetUserId) {
          const targetUser = await dbStore.findUserById(targetUserId);
          if (!targetUser) {
            res.status(400).json({ error: 'Target user ID was not found.' });
            return;
          }
        }
        if (req.body?.actionUrl && String(req.body.actionUrl).trim() && !actionUrl) {
          res.status(400).json({ error: 'Action URL must be a relative path (/...) or http(s) URL.' });
          return;
        }

        const created = await notificationsStore.createNotification({
          type,
          title,
          message,
          targetUserId,
          actionUrl,
          createdByAdminId: req.currentUser!.id,
          createdByLabel: req.currentUser!.displayUsername,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_notification_sent',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: targetUserId ? 'user' : 'broadcast',
          targetId: targetUserId || created.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { type, title, notificationId: created.id },
        });

        res.status(201).json({ notification: created });
      } catch (err) {
        console.error('Fortress create notification error:', err);
        res.status(500).json({ error: 'Unable to publish notification.' });
      }
    }
  );

  router.delete(
    '/notifications/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const deleted = await notificationsStore.deleteAdmin(String(req.params.id || ''));
        if (!deleted) {
          res.status(404).json({ error: 'Notification not found.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'admin_notification_deleted',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'notification',
          targetId: String(req.params.id || ''),
          result: 'success',
          ipAddress: getClientIp(req),
        });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Fortress delete notification error:', err);
        res.status(500).json({ error: 'Unable to delete notification.' });
      }
    }
  );

  router.delete(
    '/keys/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const existing = await fortressStore.findAdminKeyById(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Access key not found.' });
          return;
        }
        await fortressStore.deleteAdminKey(req.params.id);
        await fortressStore.recordAuditLog({
          eventType: 'key_modification',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'access_key',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'deleted', keyPreview: existing.keyPreview },
        });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Fortress key delete error:', err);
        res.status(500).json({ error: 'Unable to delete key.' });
      }
    }
  );

  // Admin Key Validator Diagnostic (dry-run without consuming a key use unless requested)
  router.post('/keys/test-validate', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const rawKey = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
      const loaderVersion =
        typeof req.body?.loaderVersion === 'string' ? req.body.loaderVersion.trim() : undefined;
      const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : undefined;
      const consumeUse = Boolean(req.body?.consumeUse);

      if (!rawKey) {
        res.status(400).json({ error: 'Provide a license key to inspect.' });
        return;
      }

      const result = await fortressStore.validateLuaKey({
        rawKey,
        loaderVersion,
        userId,
        consumeUse,
      });
      res.json(result);
    } catch (err) {
      console.error('Fortress test-validate error:', err);
      res.status(500).json({ error: 'Unable to test key.' });
    }
  });

  // Users Management
  router.get('/users', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const users = await fortressStore.listUsersAdmin(search);
      res.json({ users });
    } catch (err) {
      console.error('Fortress list users error:', err);
      res.status(500).json({ error: 'Unable to list users.' });
    }
  });

  router.post(
    '/users/:id/status',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
        if (req.params.id === req.currentUser!.id && status === 'suspended') {
          res.status(400).json({ error: 'You cannot suspend your own administrator account.' });
          return;
        }
        const ok = await fortressStore.setUserStatusAdmin(req.params.id, status);
        if (!ok) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'user',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: `user_${status}` },
        });
        res.json({ ok: true, status });
      } catch (err) {
        console.error('Fortress user status error:', err);
        res.status(500).json({ error: 'Unable to update user status.' });
      }
    }
  );

  router.post(
    '/users/:id/revoke-keys',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const revokedCount = await fortressStore.revokeAllKeysForUserAdmin(req.params.id);
        await fortressStore.recordAuditLog({
          eventType: 'key_revocation',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'user',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { revokedCount },
        });
        res.json({ revokedCount });
      } catch (err) {
        console.error('Fortress revoke user keys error:', err);
        res.status(500).json({ error: 'Unable to revoke user keys.' });
      }
    }
  );

  router.post(
    '/users/:id/role',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const role =
          req.body?.role === 'super_admin' || req.body?.role === 'admin' || req.body?.role === 'moderator'
            ? req.body.role
            : null;
        if (!role) {
          res.status(400).json({ error: 'Invalid role selection.' });
          return;
        }
        const granted = await fortressStore.grantAdminRole({
          userId: req.params.id,
          role,
          permissions: role === 'moderator' ? ['keys:read', 'verification:read'] : ['*'],
          grantedBy: req.currentUser!.id,
        });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'user',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { assignedRole: role },
        });
        res.json({ role: granted });
      } catch (err) {
        console.error('Fortress role update error:', err);
        res.status(500).json({ error: 'Unable to update administrator role.' });
      }
    }
  );

  // Access Plans & Verification Monitor
  router.get('/plans', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const plans = await fortressStore.listAccessPlans(false);
      res.json({ plans });
    } catch (err) {
      console.error('Fortress list plans error:', err);
      res.status(500).json({ error: 'Unable to fetch access plans.' });
    }
  });

  router.patch(
    '/plans/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const patch: Record<string, unknown> = {};
        if (typeof req.body?.name === 'string' && req.body.name.trim()) {
          patch.name = req.body.name.trim();
        }
        if (typeof req.body?.description === 'string') {
          patch.description = req.body.description.trim();
        }
        if (typeof req.body?.durationHours === 'number' && req.body.durationHours >= 1) {
          patch.durationHours = Math.min(8760, Math.round(req.body.durationHours));
        }
        if (typeof req.body?.checkpointCount === 'number' && req.body.checkpointCount >= 1) {
          patch.checkpointCount = Math.min(10, Math.round(req.body.checkpointCount));
        }
        if (typeof req.body?.enabled === 'boolean') {
          patch.enabled = req.body.enabled;
        }
        const updated = await fortressStore.updateAccessPlan(req.params.id, patch);
        if (!updated) {
          res.status(404).json({ error: 'Access plan not found.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'access_plan',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { updatedFields: Object.keys(patch) },
        });
        res.json({ plan: updated });
      } catch (err) {
        console.error('Fortress update plan error:', err);
        res.status(500).json({ error: 'Unable to update access plan.' });
      }
    }
  );

  router.get('/verification', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [sessions, events] = await Promise.all([
        fortressStore.listVerificationSessionsAdmin(60),
        fortressStore.listCheckpointEventsAdmin(60),
      ]);
      res.json({
        sessions: sessions.map((s) => ({
          id: s.id,
          planId: s.planId,
          planName: s.planName,
          durationHours: s.durationHours,
          requiredCheckpoints: s.requiredCheckpoints,
          completedCheckpoints: s.completedCheckpoints,
          status: s.status,
          userId: s.userId,
          startedAt: s.startedAt,
          completedAt: s.completedAt,
          claimedAt: s.claimedAt,
          expiresAt: s.expiresAt,
          checkpoints: s.checkpoints.map((c) => ({
            index: c.checkpointIndex,
            title: c.title,
            status: c.status,
            startedAt: c.startedAt,
            completedAt: c.completedAt,
          })),
        })),
        events,
      });
    } catch (err) {
      console.error('Fortress verification monitor error:', err);
      res.status(500).json({ error: 'Unable to fetch verification monitor data.' });
    }
  });

  // LootLabs & Redirect / Security Settings
  router.get('/lootlabs', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const s = await fortressStore.getLootlabsSettings();
      const liveOrigin = getAuthBaseUrl(req);
      res.json({
        settings: {
          enabled: s.enabled,
          hasApiToken: Boolean(s.apiTokenEncrypted),
          hasPostbackSecret: Boolean(s.postbackSecretHash),
          postbackSecretPreview: s.postbackSecretPreview,
          hasAntiBypassToken: Boolean(s.antiBypassTokenEncrypted),
          antiBypassTokenPreview: s.antiBypassTokenPreview,
          antiBypassEnabled: s.antiBypassEnabled,
          dynamicLinkEnabled: s.dynamicLinkEnabled,
          dynamicTierId: s.dynamicTierId,
          dynamicTaskCount: s.dynamicTaskCount,
          dynamicTheme: s.dynamicTheme,
          dynamicThumbnail: s.dynamicThumbnail,
          antiBypassRedirectEndpoint: `${liveOrigin}/api/access/lootlabs/redirect`,
          launchFreshRedirectUrl: `${liveOrigin}/api/access/lootlabs/go`,
          publicVerificationUrl: s.publicVerificationUrl,
          returnUrl: s.returnUrl,
          postbackUrl: s.postbackUrl,
          claimUrl: s.claimUrl,
          loaderUrl: s.loaderUrl,
          sessionTtlMinutes: s.sessionTtlMinutes,
          allowedRedirectDomains: s.allowedRedirectDomains,
          checkpointLinks: s.checkpointLinks,
          updatedAt: s.updatedAt,
        },
      });
    } catch (err) {
      console.error('Fortress get lootlabs error:', err);
      res.status(500).json({ error: 'Unable to load LootLabs configuration.' });
    }
  });

  router.put(
    '/lootlabs',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const allowedDomains = Array.isArray(body.allowedRedirectDomains)
          ? (body.allowedRedirectDomains as unknown[])
              .map((d) => (typeof d === 'string' ? d.trim().toLowerCase() : ''))
              .filter(Boolean)
          : (await fortressStore.getLootlabsSettings()).allowedRedirectDomains;

        const liveOrigin = getAuthBaseUrl(req);
        let liveOriginHost = '';
        try {
          liveOriginHost = new URL(liveOrigin).hostname.toLowerCase();
        } catch {
          liveOriginHost = '';
        }
        const effectiveAllowedDomains =
          liveOriginHost && !allowedDomains.includes(liveOriginHost)
            ? [...allowedDomains, liveOriginHost]
            : allowedDomains;

        // Validate every admin-supplied endpoint & checkpoint URL server-side against allowlist (plus active origin)
        const urlFields: Array<[string, string | undefined, boolean]> = [
          ['publicVerificationUrl', body.publicVerificationUrl, true],
          ['returnUrl', body.returnUrl, true],
          ['postbackUrl', body.postbackUrl, true],
          ['claimUrl', body.claimUrl, true],
          ['loaderUrl', body.loaderUrl, true],
        ];

        for (const [field, val, allowLocal] of urlFields) {
          if (typeof val === 'string' && val.trim()) {
            const check = isUrlAllowed(val, effectiveAllowedDomains, {
              allowRelative: false,
              allowLocalhost: allowLocal,
            });
            if (!check.valid) {
              res.status(400).json({ error: `${field}: ${check.reason}` });
              return;
            }
          }
        }

        let cleanedLinks: CheckpointLinkConfig[] | undefined;
        if (Array.isArray(body.checkpointLinks)) {
          cleanedLinks = [];
          for (const rawItem of body.checkpointLinks) {
            const item = rawItem as Partial<CheckpointLinkConfig>;
            const index = Number(item.index);
            if (!Number.isInteger(index) || index < 1 || index > 10) continue;
            const url = typeof item.url === 'string' ? item.url.trim() : '';
            if (url) {
              const check = isUrlAllowed(url, allowedDomains, { allowLocalhost: false });
              if (!check.valid) {
                res.status(400).json({ error: `Checkpoint ${index}: ${check.reason}` });
                return;
              }
            }
            cleanedLinks.push({
              index,
              label:
                typeof item.label === 'string' && item.label.trim()
                  ? item.label.trim()
                  : `Checkpoint ${index}`,
              url,
              enabled: Boolean(url) && item.enabled !== false,
            });
          }
          cleanedLinks.sort((a, b) => a.index - b.index);
        }

        const existingLootlabs = await fortressStore.getLootlabsSettings();
        let generatedSecretPlain: string | null = null;
        const suppliedSecret =
          typeof body.postbackSecret === 'string' ? body.postbackSecret.trim() : '';
        if (body.rotatePostbackSecret || (!existingLootlabs.postbackSecretHash && !suppliedSecret)) {
          generatedSecretPlain = generateOpaqueToken(24);
        }

        let generatedAntiBypassPlain: string | null = null;
        const suppliedAntiBypass =
          typeof body.antiBypassToken === 'string' ? body.antiBypassToken.trim() : '';
        if (body.rotateAntiBypassToken) {
          generatedAntiBypassPlain = `ab_${generateOpaqueToken(24)}`;
        }

        let cleanedThumbnail: string | null | undefined = undefined;
        if (body.dynamicThumbnail === null) {
          cleanedThumbnail = null;
        } else if (typeof body.dynamicThumbnail === 'string') {
          const thumbTrim = body.dynamicThumbnail.trim();
          if (!thumbTrim) {
            cleanedThumbnail = null;
          } else {
            try {
              const parsedThumb = new URL(thumbTrim);
              if (parsedThumb.protocol !== 'https:') {
                res.status(400).json({ error: 'dynamicThumbnail: Thumbnail URL must start with https://.' });
                return;
              }
              cleanedThumbnail = parsedThumb.toString();
            } catch {
              res.status(400).json({ error: 'dynamicThumbnail: Enter a valid HTTPS thumbnail URL.' });
              return;
            }
          }
        }

        const updated = await fortressStore.updateLootlabsSettings({
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          apiTokenPlain:
            typeof body.apiToken === 'string' && body.apiToken.trim()
              ? body.apiToken.trim()
              : body.clearApiToken
                ? null
                : undefined,
          postbackSecretPlain:
            generatedSecretPlain ??
            (suppliedSecret || undefined),
          antiBypassTokenPlain:
            generatedAntiBypassPlain ??
            (suppliedAntiBypass
              ? suppliedAntiBypass
              : body.clearAntiBypassToken
                ? null
                : undefined),
          antiBypassEnabled:
            typeof body.antiBypassEnabled === 'boolean' ? body.antiBypassEnabled : undefined,
          dynamicLinkEnabled:
            typeof body.dynamicLinkEnabled === 'boolean' ? body.dynamicLinkEnabled : undefined,
          dynamicTierId:
            typeof body.dynamicTierId === 'number' && Number.isFinite(body.dynamicTierId)
              ? Math.min(4, Math.max(1, Math.round(body.dynamicTierId)))
              : undefined,
          dynamicTaskCount:
            typeof body.dynamicTaskCount === 'number' && Number.isFinite(body.dynamicTaskCount)
              ? Math.min(5, Math.max(1, Math.round(body.dynamicTaskCount)))
              : undefined,
          dynamicTheme:
            typeof body.dynamicTheme === 'number' && Number.isFinite(body.dynamicTheme)
              ? Math.min(5, Math.max(1, Math.round(body.dynamicTheme)))
              : undefined,
          dynamicThumbnail: cleanedThumbnail,
          publicVerificationUrl:
            typeof body.publicVerificationUrl === 'string' ? body.publicVerificationUrl.trim() : undefined,
          returnUrl: typeof body.returnUrl === 'string' ? body.returnUrl.trim() : undefined,
          postbackUrl: typeof body.postbackUrl === 'string' ? body.postbackUrl.trim() : undefined,
          claimUrl: typeof body.claimUrl === 'string' ? body.claimUrl.trim() : undefined,
          loaderUrl: typeof body.loaderUrl === 'string' ? body.loaderUrl.trim() : undefined,
          sessionTtlMinutes:
            typeof body.sessionTtlMinutes === 'number'
              ? Math.min(240, Math.max(5, Math.round(body.sessionTtlMinutes)))
              : undefined,
          allowedRedirectDomains: allowedDomains,
          checkpointLinks: cleanedLinks,
          updatedByAdminId: req.currentUser!.id,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'lootlabs_settings',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            enabled: updated.enabled,
            antiBypassEnabled: updated.antiBypassEnabled,
            dynamicLinkEnabled: updated.dynamicLinkEnabled,
            configuredCheckpoints: updated.checkpointLinks.filter((c) => Boolean(c.url)).length,
            secretRotated: Boolean(generatedSecretPlain),
            antiBypassRotated: Boolean(generatedAntiBypassPlain),
          },
        });

        res.json({
          settings: {
            enabled: updated.enabled,
            hasApiToken: Boolean(updated.apiTokenEncrypted),
            hasPostbackSecret: Boolean(updated.postbackSecretHash),
            postbackSecretPreview: updated.postbackSecretPreview,
            hasAntiBypassToken: Boolean(updated.antiBypassTokenEncrypted),
            antiBypassTokenPreview: updated.antiBypassTokenPreview,
            antiBypassEnabled: updated.antiBypassEnabled,
            dynamicLinkEnabled: updated.dynamicLinkEnabled,
            dynamicTierId: updated.dynamicTierId,
            dynamicTaskCount: updated.dynamicTaskCount,
            dynamicTheme: updated.dynamicTheme,
            dynamicThumbnail: updated.dynamicThumbnail,
            antiBypassRedirectEndpoint: `${liveOrigin}/api/access/lootlabs/redirect`,
            launchFreshRedirectUrl: `${liveOrigin}/api/access/lootlabs/go`,
            publicVerificationUrl: updated.publicVerificationUrl,
            returnUrl: updated.returnUrl,
            postbackUrl: updated.postbackUrl,
            claimUrl: updated.claimUrl,
            loaderUrl: updated.loaderUrl,
            sessionTtlMinutes: updated.sessionTtlMinutes,
            allowedRedirectDomains: updated.allowedRedirectDomains,
            checkpointLinks: updated.checkpointLinks,
            updatedAt: updated.updatedAt,
          },
          // Display newly generated secrets ONCE so admin can copy/verify safely
          ...(generatedSecretPlain
            ? {
                newPostbackSecret: generatedSecretPlain,
                postbackSecretPreview: maskSecretPreview(generatedSecretPlain),
              }
            : {}),
          ...(generatedAntiBypassPlain
            ? {
                newAntiBypassToken: generatedAntiBypassPlain,
                antiBypassTokenPreview: maskSecretPreview(generatedAntiBypassPlain),
              }
            : {}),
        });
      } catch (err) {
        console.error('Fortress update lootlabs error:', err);
        res.status(500).json({ error: 'Unable to save LootLabs settings.' });
      }
    }
  );

  const handleGenerateFreshLootlabsLink = async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body ?? {};
      const existing = await fortressStore.getLootlabsSettings();
      const liveOrigin = getAuthBaseUrl(req);
      let destinationOverride: string | undefined;

      if (typeof body.destinationUrl === 'string' && body.destinationUrl.trim()) {
        const check = isUrlAllowed(body.destinationUrl.trim(), existing.allowedRedirectDomains, {
          allowRelative: false,
          allowLocalhost: true,
        });
        const matchesLiveOrigin = (() => {
          try {
            return new URL(body.destinationUrl.trim()).origin === liveOrigin;
          } catch {
            return false;
          }
        })();
        if (!check.valid && !matchesLiveOrigin) {
          res.status(400).json({ ok: false, error: `destinationUrl: ${check.reason}` });
          return;
        }
        destinationOverride = check.normalized || body.destinationUrl.trim();
      }

      let thumbnailOverride: string | null | undefined;
      if (body.thumbnail === null) {
        thumbnailOverride = null;
      } else if (typeof body.thumbnail === 'string') {
        const trimmed = body.thumbnail.trim();
        if (!trimmed) {
          thumbnailOverride = null;
        } else {
          try {
            const parsed = new URL(trimmed);
            if (parsed.protocol !== 'https:') {
              res.status(400).json({ ok: false, error: 'Thumbnail URL must use https://.' });
              return;
            }
            thumbnailOverride = parsed.toString();
          } catch {
            res.status(400).json({ ok: false, error: 'Enter a valid HTTPS thumbnail URL.' });
            return;
          }
        }
      }

      let baseLootUrlOverride: string | undefined;
      if (typeof body.baseLootUrl === 'string' && body.baseLootUrl.trim()) {
        const check = isUrlAllowed(body.baseLootUrl.trim(), existing.allowedRedirectDomains, {
          allowRelative: false,
          allowLocalhost: false,
        });
        if (!check.valid) {
          res.status(400).json({ ok: false, error: `baseLootUrl: ${check.reason}` });
          return;
        }
        baseLootUrlOverride = check.normalized;
      }

      const result = await fortressStore.testFreshLootlabsLink(req.currentUser!.id, {
        baseOrigin: liveOrigin,
        title: typeof body.title === 'string' ? body.title : undefined,
        destinationUrl: destinationOverride,
        tierId: typeof body.tierId === 'number' ? body.tierId : undefined,
        numberOfTasks: typeof body.numberOfTasks === 'number' ? body.numberOfTasks : undefined,
        theme: typeof body.theme === 'number' ? body.theme : undefined,
        thumbnail: thumbnailOverride,
        baseLootUrl: baseLootUrlOverride,
      });
      res.json(result);
    } catch (err) {
      console.error('LootLabs fresh link generation error:', err);
      res.status(500).json({ ok: false, error: 'Unable to generate fresh LootLabs link.' });
    }
  };

  router.post('/lootlabs/test-link', adminMutationLimiter, handleGenerateFreshLootlabsLink);
  router.post('/lootlabs/generate-link', adminMutationLimiter, handleGenerateFreshLootlabsLink);

  // Linkvertise & Work.ink Provider Configuration Routes
  const parseManagedProvider = (raw: string): 'linkvertise' | 'workink' | null => {
    const clean = raw.trim().toLowerCase();
    if (clean === 'linkvertise') return 'linkvertise';
    if (clean === 'workink' || clean === 'work.ink') return 'workink';
    return null;
  };

  const resolveProviderProductionOrigin = async (): Promise<string> => {
    const envUrl = process.env['BETTER_AUTH_URL']?.trim() || process.env['APP_URL']?.trim();
    if (envUrl) {
      const normalized = /^https?:\/\//i.test(envUrl) ? envUrl : `https://${envUrl}`;
      return normalized.replace(/\/+$/, '');
    }
    try {
      const appSettings = await fortressStore.getAppSettings();
      const siteUrl = appSettings.websiteUrl?.trim();
      if (siteUrl && /^https?:\/\//i.test(siteUrl)) {
        return siteUrl.replace(/\/+$/, '');
      }
    } catch {
      // fall through to default production domain
    }
    return 'https://naero.cyou';
  };

  router.get('/providers/:provider', async (req: AuthenticatedRequest, res: Response) => {
    const provider = parseManagedProvider(req.params.provider);
    if (!provider) {
      res.status(400).json({ error: 'Unknown provider. Use linkvertise or workink.' });
      return;
    }
    try {
      const [s, prodOrigin] = await Promise.all([
        fortressStore.getMonetizationProviderSettings(provider),
        resolveProviderProductionOrigin(),
      ]);
      const callbackEndpoint = `${prodOrigin}/api/access/${provider}/redirect`;
      const launchEndpoint = `${prodOrigin}/api/access/${provider}/go`;
      const autoGeneratedLinkUrl =
        provider === 'linkvertise' && s.publisherId
          ? buildLinkvertiseDynamicUrl(s.publisherId, callbackEndpoint)
          : null;
      res.json({
        settings: {
          provider: s.provider,
          enabled: s.enabled,
          hasApiKey: Boolean(s.apiKeyEncrypted),
          apiKeyPreview: s.apiKeyPreview,
          hasFullScriptApi: Boolean(s.fullScriptApiEncrypted),
          fullScriptApiPreview: s.fullScriptApiPreview,
          publisherId: s.publisherId,
          linkUrl: s.linkUrl,
          antiBypassEnabled: s.antiBypassEnabled,
          hasAntiBypassToken: Boolean(s.antiBypassTokenEncrypted),
          antiBypassTokenPreview: s.antiBypassTokenPreview,
          antiBypassRedirectEndpoint: callbackEndpoint,
          defaultLaunchRedirectEndpoint: launchEndpoint,
          autoGeneratedLinkUrl,
          allowedRedirectDomains: s.allowedRedirectDomains,
          checkpointLinks: s.checkpointLinks,
          updatedAt: s.updatedAt,
        },
      });
    } catch (err) {
      console.error('Get provider settings error:', err);
      res.status(500).json({ error: 'Unable to load provider settings.' });
    }
  });

  router.put(
    '/providers/:provider',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      const provider = parseManagedProvider(req.params.provider);
      if (!provider) {
        res.status(400).json({ error: 'Unknown provider. Use linkvertise or workink.' });
        return;
      }
      try {
        const body = req.body ?? {};
        const allowedDomains = Array.isArray(body.allowedRedirectDomains)
          ? (body.allowedRedirectDomains as unknown[])
              .map((d) => String(d).trim().toLowerCase())
              .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
          : undefined;

        const current = await fortressStore.getMonetizationProviderSettings(provider);
        const effectiveDomains = allowedDomains ?? current.allowedRedirectDomains;

        const linkUrl = typeof body.linkUrl === 'string' ? body.linkUrl.trim() : undefined;
        if (linkUrl && !validateProviderLinkUrl(linkUrl, provider, effectiveDomains)) {
          res.status(400).json({
            error: `Invalid ${PROVIDER_META[provider].label} link URL. Use HTTPS and an allowed ${PROVIDER_META[provider].label} domain.`,
          });
          return;
        }

        let checkpointLinks: CheckpointLinkConfig[] | undefined;
        if (Array.isArray(body.checkpointLinks)) {
          checkpointLinks = [];
          for (const rawCp of body.checkpointLinks.slice(0, 5)) {
            if (!rawCp || typeof rawCp !== 'object') continue;
            const r = rawCp as Record<string, unknown>;
            const idx = Number(r.index);
            if (!Number.isInteger(idx) || idx < 1 || idx > 5) continue;
            const cpUrl = typeof r.url === 'string' ? r.url.trim() : '';
            if (cpUrl && !validateProviderLinkUrl(cpUrl, provider, effectiveDomains)) {
              res.status(400).json({
                error: `Invalid URL for Checkpoint ${idx}. Use HTTPS on an allowed ${PROVIDER_META[provider].label} domain.`,
              });
              return;
            }
            checkpointLinks.push({
              index: idx,
              label:
                typeof r.label === 'string' && r.label.trim()
                  ? r.label.trim().slice(0, 60)
                  : `Checkpoint ${idx}`,
              url: cpUrl,
              enabled: Boolean(r.enabled ?? true),
            });
          }
        }

        const fullScriptApi =
          typeof body.fullScriptApi === 'string' ? body.fullScriptApi.trim() : undefined;
        if (fullScriptApi && fullScriptApi.length > 8192) {
          res.status(400).json({ error: 'Full Script API snippet is too large (max 8 KB).' });
          return;
        }
        if (provider === 'linkvertise' && fullScriptApi && !isMaskedOrPlaceholderSecret(fullScriptApi)) {
          const parsed = parseLinkvertiseFullScript(fullScriptApi);
          if (!parsed.valid) {
            res.status(400).json({
              error:
                'Could not detect a Linkvertise Publisher ID in the Full Script API snippet. Paste the full script containing linkvertise(USER_ID, ...) or your numeric Publisher ID.',
            });
            return;
          }
        }

        const { settings: updated, newAntiBypassToken } =
          await fortressStore.updateMonetizationProviderSettings(
            provider,
            {
              enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
              apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
              clearApiKey: Boolean(body.clearApiKey),
              fullScriptApi,
              clearFullScriptApi: Boolean(body.clearFullScriptApi),
              linkUrl,
              antiBypassToken:
                typeof body.antiBypassToken === 'string' ? body.antiBypassToken : undefined,
              rotateAntiBypassToken: Boolean(body.rotateAntiBypassToken),
              clearAntiBypassToken: Boolean(body.clearAntiBypassToken),
              antiBypassEnabled:
                typeof body.antiBypassEnabled === 'boolean' ? body.antiBypassEnabled : undefined,
              allowedRedirectDomains: allowedDomains,
              checkpointLinks,
            },
            req.currentUser!.id
          );

        await fortressStore.recordAuditLog({
          eventType: `${provider}_settings_updated`,
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'monetization_provider',
          targetId: provider,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            enabled: updated.enabled,
            antiBypassEnabled: updated.antiBypassEnabled,
            hasApiKey: Boolean(updated.apiKeyEncrypted),
            hasFullScriptApi: Boolean(updated.fullScriptApiEncrypted),
            publisherId: updated.publisherId,
          },
        });

        const prodOrigin = await resolveProviderProductionOrigin();
        const callbackEndpoint = `${prodOrigin}/api/access/${provider}/redirect`;
        const launchEndpoint = `${prodOrigin}/api/access/${provider}/go`;
        const autoGeneratedLinkUrl =
          provider === 'linkvertise' && updated.publisherId
            ? buildLinkvertiseDynamicUrl(updated.publisherId, callbackEndpoint)
            : null;
        res.json({
          settings: {
            provider: updated.provider,
            enabled: updated.enabled,
            hasApiKey: Boolean(updated.apiKeyEncrypted),
            apiKeyPreview: updated.apiKeyPreview,
            hasFullScriptApi: Boolean(updated.fullScriptApiEncrypted),
            fullScriptApiPreview: updated.fullScriptApiPreview,
            publisherId: updated.publisherId,
            linkUrl: updated.linkUrl,
            antiBypassEnabled: updated.antiBypassEnabled,
            hasAntiBypassToken: Boolean(updated.antiBypassTokenEncrypted),
            antiBypassTokenPreview: updated.antiBypassTokenPreview,
            antiBypassRedirectEndpoint: callbackEndpoint,
            defaultLaunchRedirectEndpoint: launchEndpoint,
            autoGeneratedLinkUrl,
            allowedRedirectDomains: updated.allowedRedirectDomains,
            checkpointLinks: updated.checkpointLinks,
            updatedAt: updated.updatedAt,
          },
          newAntiBypassToken,
        });
      } catch (err) {
        console.error('Update provider settings error:', err);
        res.status(500).json({ error: 'Unable to save provider settings.' });
      }
    }
  );

  const handleGenerateProviderLink = async (req: AuthenticatedRequest, res: Response) => {
    const provider = parseManagedProvider(req.params.provider);
    if (!provider) {
      res.status(400).json({ ok: false, error: 'Unknown provider.' });
      return;
    }
    try {
      const [s, prodOrigin] = await Promise.all([
        fortressStore.getMonetizationProviderSettings(provider),
        resolveProviderProductionOrigin(),
      ]);
      const body = req.body ?? {};
      const liveOrigin = getAuthBaseUrl(req);
      const launchRedirectUrl = `${prodOrigin}/api/access/${provider}/go`;
      const defaultCallbackUrl = `${prodOrigin}/api/access/${provider}/redirect?cp=1&ab=preview_signed_token`;
      let callbackUrl = defaultCallbackUrl;

      if (typeof body.destinationUrl === 'string' && body.destinationUrl.trim()) {
        const candidate = body.destinationUrl.trim();
        let parsedDest: URL;
        try {
          parsedDest = new URL(candidate);
        } catch {
          res.status(400).json({ ok: false, error: 'Enter a valid destination URL starting with https://.' });
          return;
        }
        const matchesKnownOrigin =
          parsedDest.origin === prodOrigin || parsedDest.origin === liveOrigin;
        const allowedCheck = isUrlAllowed(candidate, s.allowedRedirectDomains, {
          allowRelative: false,
          allowLocalhost: false,
        });
        if (!matchesKnownOrigin && !allowedCheck.valid) {
          res.status(400).json({
            ok: false,
            error: `Destination URL must match your production origin (${prodOrigin}) or an allowed HTTPS domain.`,
          });
          return;
        }
        callbackUrl = parsedDest.toString();
      }

      let effectivePublisherId = s.publisherId;
      if (
        provider === 'linkvertise' &&
        typeof body.fullScriptApi === 'string' &&
        body.fullScriptApi.trim() &&
        !isMaskedOrPlaceholderSecret(body.fullScriptApi)
      ) {
        const parsedScript = parseLinkvertiseFullScript(body.fullScriptApi.trim());
        if (!parsedScript.valid || !parsedScript.publisherId) {
          res.status(400).json({
            ok: false,
            error:
              'Could not detect a Linkvertise Publisher ID. Paste your Full Script API snippet containing linkvertise(USER_ID, ...) or your numeric Publisher ID.',
          });
          return;
        }
        effectivePublisherId = parsedScript.publisherId;
      }

      let previewUrl = '';
      let mode: 'full_script_dynamic' | 'link_with_callback' | 'unconfigured' = 'unconfigured';

      if (provider === 'linkvertise' && effectivePublisherId) {
        previewUrl = buildLinkvertiseDynamicUrl(effectivePublisherId, callbackUrl);
        mode = 'full_script_dynamic';
      } else if (s.linkUrl.trim()) {
        previewUrl = buildProviderCheckpointUrl(s.linkUrl, 'preview_puid', 1, callbackUrl);
        mode = 'link_with_callback';
      }

      res.json({
        ok: Boolean(previewUrl),
        mode,
        previewUrl: previewUrl || null,
        callbackUrl,
        launchRedirectUrl,
        publisherId: effectivePublisherId,
        hasAntiBypassToken: Boolean(s.antiBypassTokenEncrypted),
        hasApiKey: Boolean(s.apiKeyEncrypted),
        error: previewUrl
          ? null
          : provider === 'linkvertise'
            ? 'Paste and save your Linkvertise Full Script API (or a default link URL) first.'
            : 'Save your default Work.ink link URL first.',
      });
    } catch (err) {
      console.error('Provider generate/test link error:', err);
      res.status(500).json({ ok: false, error: 'Unable to generate redirect link.' });
    }
  };

  router.post('/providers/:provider/test-link', adminMutationLimiter, handleGenerateProviderLink);
  router.post('/providers/:provider/generate-link', adminMutationLimiter, handleGenerateProviderLink);

  // Loader Editor, Versioning, Publish & Rollback
  router.get('/loader', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [published, versions, settings] = await Promise.all([
        fortressStore.getPublishedLoader(),
        fortressStore.listLoaderVersions(),
        fortressStore.getLoaderSettings(),
      ]);
      res.json({ published, versions, settings });
    } catch (err) {
      console.error('Fortress get loader error:', err);
      res.status(503).json({ error: err instanceof Error ? err.message : 'Unable to load shared loader versions.' });
    }
  });

  router.get('/loader/metrics', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const range = parseLoaderMetricsRange(req.query.range);
      const { spanMs, bucketCount, mode } = getLoaderMetricsRangeConfig(range);
      const to = new Date();
      const from = new Date(to.getTime() - spanMs);

      const metrics = await fortressStore.getLoaderMetrics({
        from,
        to,
        bucketCount,
        mode,
      });

      const activeNow = getActiveLoaderCount();
      const series = metrics.series.map((bucket) => ({
        label: bucket.label,
        activeUsers: getPeakActiveUsersInWindow(bucket.startMs, bucket.endMs, mode === 'minute'),
        successExecutions: bucket.successExecutions,
        failedExecutions: bucket.failedExecutions,
        totalExecutions: bucket.totalExecutions,
      }));

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        range,
        activeNow,
        activeWindowSeconds: Math.round(LOADER_ACTIVE_WINDOW_MS / 1000),
        totals: metrics.totals,
        series,
        updatedAt: to.toISOString(),
      });
    } catch (err) {
      console.error('Fortress loader metrics error:', err);
      res.status(503).json({ error: 'Unable to load loader telemetry.' });
    }
  });

  const LOADER_MAX_BYTES = 20 * 1024 * 1024;

  router.post(
    '/loader/draft',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const version = typeof req.body?.version === 'string' ? req.body.version.trim() : '';
        const code = typeof req.body?.code === 'string' ? req.body.code : '';
        const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
        if (!version || !code.trim()) {
          res.status(400).json({ error: 'Version label and Lua code are required.' });
          return;
        }
        if (Buffer.byteLength(code, 'utf8') > LOADER_MAX_BYTES) {
          res.status(400).json({ error: 'Loader source exceeds maximum allowed size (20 MB).' });
          return;
        }
        const draft = await fortressStore.saveLoaderDraft({
          version,
          code,
          notes,
          authorId: req.currentUser!.id,
          authorLabel: req.currentUser!.displayUsername,
        });
        await fortressStore.recordAuditLog({
          eventType: 'loader_draft_saved',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_version',
          targetId: draft.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { version: draft.version, checksum: draft.checksum },
        });

        // Saving loader code also publishes it so the public /api/loader endpoint
        // and the connected GUI receive the latest saved version immediately.
        const published = await fortressStore.publishLoaderVersion(draft.id, req.currentUser!.id);
        if (!published) {
          throw new Error('Loader draft was saved, but automatic publishing failed.');
        }
        const supabaseSync = await syncLoaderVersionToSupabase(published);
        await fortressStore.recordAuditLog({
          eventType: 'loader_published',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_version',
          targetId: published.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { version: published.version, checksum: published.checksum, automatic: true },
        });
        res.status(201).json({ draft, published, supabaseSync });
      } catch (err) {
        console.error('Fortress save loader draft error:', err);
        res.status(503).json({ error: err instanceof Error ? err.message : 'Unable to save shared loader draft.' });
      }
    }
  );

  router.post(
    '/loader/:id/publish',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const published = await fortressStore.publishLoaderVersion(
          req.params.id,
          req.currentUser!.id
        );
        if (!published) {
          res.status(404).json({ error: 'Loader version not found.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'loader_published',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_version',
          targetId: published.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { version: published.version, checksum: published.checksum },
        });
        const supabaseSync = await syncLoaderVersionToSupabase(published);
        res.json({ published, supabaseSync });
      } catch (err) {
        console.error('Fortress publish loader error:', err);
        res.status(503).json({ error: err instanceof Error ? err.message : 'Unable to publish shared loader version.' });
      }
    }
  );

  router.post(
    '/loader/:id/rollback',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const restored = await fortressStore.publishLoaderVersion(
          req.params.id,
          req.currentUser!.id
        );
        if (!restored) {
          res.status(404).json({ error: 'Target loader version not found.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'loader_rollback',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_version',
          targetId: restored.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { version: restored.version, checksum: restored.checksum },
        });
        const supabaseSync = await syncLoaderVersionToSupabase(restored);
        res.json({ published: restored, supabaseSync });
      } catch (err) {
        console.error('Fortress rollback loader error:', err);
        res.status(500).json({ error: 'Unable to roll back loader version.' });
      }
    }
  );

  router.put(
    '/loader/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const version = typeof req.body?.version === 'string' ? req.body.version.trim() : undefined;
        const code = typeof req.body?.code === 'string' ? req.body.code : undefined;
        const notes = typeof req.body?.notes === 'string' ? req.body.notes : undefined;

        if (typeof code === 'string' && !code.trim()) {
          res.status(400).json({ error: 'Loader code cannot be blank.' });
          return;
        }
        if (typeof code === 'string' && Buffer.byteLength(code, 'utf8') > LOADER_MAX_BYTES) {
          res.status(400).json({ error: 'Loader source exceeds maximum allowed size (20 MB).' });
          return;
        }

        const updated = await fortressStore.updateLoaderDraft(
          req.params.id,
          { version, code, notes },
          req.currentUser!.id
        );
        if (!updated) {
          res.status(404).json({ error: 'Loader draft version not found.' });
          return;
        }

        await fortressStore.recordAuditLog({
          eventType: 'loader_draft_saved',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_version',
          targetId: updated.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'draft_updated', version: updated.version, checksum: updated.checksum },
        });

        // Keep the public loader endpoint in sync whenever an existing version is saved.
        const published = await fortressStore.publishLoaderVersion(updated.id, req.currentUser!.id);
        if (!published) {
          throw new Error('Loader changes were saved, but automatic publishing failed.');
        }
        const supabaseSync = await syncLoaderVersionToSupabase(published);
        await fortressStore.recordAuditLog({
          eventType: 'loader_published',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_version',
          targetId: published.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { version: published.version, checksum: published.checksum, automatic: true },
        });
        res.json({ draft: updated, published, supabaseSync });
      } catch (err) {
        res.status(err instanceof Error && err.message.includes('Shared PostgreSQL') ? 503 : 400).json({
          error: err instanceof Error ? err.message : 'Unable to update shared loader draft.',
        });
      }
    }
  );

  router.delete(
    '/loader/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const outcome = await fortressStore.deleteLoaderVersion(req.params.id);
        if (!outcome.deleted) {
          res.status(outcome.reason === 'Loader version not found.' ? 404 : 400).json({
            error: outcome.reason || 'Unable to delete loader version.',
          });
          return;
        }

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_version',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'loader_version_deleted' },
        });
        res.json({ deleted: true, id: req.params.id });
      } catch (err) {
        console.error('Fortress delete loader version error:', err);
        res.status(500).json({ error: 'Unable to delete loader version.' });
      }
    }
  );

  router.put(
    '/loader/settings',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const patch: Record<string, unknown> = {};
        if (typeof req.body?.publicEndpoint === 'string' && req.body.publicEndpoint.trim()) {
          patch.publicEndpoint = req.body.publicEndpoint.trim();
        }
        if (typeof req.body?.requireValidKey === 'boolean') {
          patch.requireValidKey = req.body.requireValidKey;
        }
        if (typeof req.body?.autoObfuscate === 'boolean') {
          patch.autoObfuscate = req.body.autoObfuscate;
        }
        if (typeof req.body?.minLoaderVersion === 'string' && req.body.minLoaderVersion.trim()) {
          patch.minLoaderVersion = req.body.minLoaderVersion.trim();
        }
        const settings = await fortressStore.updateLoaderSettings(patch, req.currentUser!.id);
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'loader_settings',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { updatedFields: Object.keys(patch) },
        });
        const supabaseSync = await syncLoaderSettingsToSupabase(settings);
        res.json({ settings, supabaseSync });
      } catch (err) {
        console.error('Fortress loader settings error:', err);
        res.status(500).json({ error: 'Unable to update loader settings.' });
      }
    }
  );

  router.post(
    '/loader/test',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const settings = await fortressStore.getLoaderSettings();
        const published = await fortressStore.getPublishedLoader();
        // Push latest published loader + settings to Supabase REST if configured before probing
        if (published) await syncLoaderVersionToSupabase(published).catch(() => {});
        await syncLoaderSettingsToSupabase(settings).catch(() => {});

        const envPort = process.env['PORT'];
        const nginxPort = process.env['NGINX_PORT'];
        const localPort =
          envPort && envPort !== nginxPort
            ? Number(envPort)
            : Number(process.env['DEFAULT_APP_PORT'] || 3000);

        const result = await runLoaderDiagnostics({
          localPort: Number.isFinite(localPort) && localPort > 0 ? localPort : 3000,
          publicEndpoint: settings.publicEndpoint,
          testKey: typeof req.body?.testKey === 'string' ? req.body.testKey.trim() : undefined,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        console.error('Fortress loader test error:', err);
        res.status(500).json({ error: 'Unable to run Railway & Supabase loader diagnostics.' });
      }
    }
  );

  router.get('/loader/edge-function', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const edgeFilePath = path.resolve(process.cwd(), 'supabase/functions/loader/index.ts');
      const code = fs.readFileSync(edgeFilePath, 'utf8');
      res.json({
        slug: 'loader',
        filePath: 'supabase/functions/loader/index.ts',
        cliCommand: 'supabase functions deploy loader --no-verify-jwt',
        code,
      });
    } catch (err) {
      console.error('Fortress edge function read error:', err);
      res.status(500).json({ error: 'Unable to load Supabase Edge Function source.' });
    }
  });

  router.get('/loader/edge-function/download', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const edgeDir = path.resolve(process.cwd(), 'supabase/functions/loader');
      const entries = collectArchiveEntries(edgeDir, 'supabase/functions/loader');
      const archiveBuffer = buildZipBuffer(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="naero-edge-loader.zip"');
      res.setHeader('Content-Length', String(archiveBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(archiveBuffer);
    } catch (err) {
      console.error('Fortress edge function zip error:', err);
      res.status(500).json({ error: 'Unable to package Supabase Edge Function archive.' });
    }
  });

  // Audit Logs
  router.get('/logs', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const eventType = typeof req.query.eventType === 'string' ? req.query.eventType : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const limit = Number(req.query.limit) || 120;
      const logs = await fortressStore.listAuditLogs({ eventType, search, limit });
      res.json({ logs });
    } catch (err) {
      console.error('Fortress logs error:', err);
      res.status(500).json({ error: 'Unable to load activity logs.' });
    }
  });

  // Discord Bot Package Info & Protected ZIP Download
  router.get('/bot/info', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const botDir = path.resolve(process.cwd(), 'naero-bot');
      const entries = collectArchiveEntries(botDir, 'naero-bot');
      const totalBytes = entries.reduce((sum, item) => sum + item.sizeBytes, 0);
      const envBundle = await buildDownloadableBotEnv();
      res.json({
        ready: true,
        archiveName: 'naero-bot.zip',
        fileCount: entries.length,
        totalBytes,
        savedEnvReady: envBundle.hasEnv,
        savedEnvHasToken: envBundle.hasToken,
        savedEnvKeyCount: envBundle.keyCount,
        savedEnvMissingKeys: envBundle.missingKeys,
        files: entries.map((e) => ({ path: e.archivePath, sizeBytes: e.sizeBytes })),
      });
    } catch (err) {
      console.error('Fortress bot info error:', err);
      res.status(500).json({ error: 'Unable to inspect Naero Discord bot package.' });
    }
  });

  router.get('/bot/env/download', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const envBundle = await buildDownloadableBotEnv();
      if (!envBundle.hasEnv) {
        res.status(404).json({ error: 'No Discord bot .env is saved yet. Save your environment first.' });
        return;
      }

      const buf = Buffer.from(envBundle.content, 'utf8');
      await fortressStore.recordAuditLog({
        eventType: 'admin_settings_changed',
        actorType: 'admin',
        actorId: req.currentUser!.id,
        actorLabel: req.currentUser!.displayUsername,
        targetType: 'discord_bot_env',
        targetId: 'naero-bot.env',
        result: 'success',
        ipAddress: getClientIp(req),
        metadata: {
          action: 'bot_env_downloaded',
          envKeyCount: envBundle.keyCount,
          hasToken: envBundle.hasToken,
        },
      });

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="naero-bot.env"');
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Naero-Env-Keys', String(envBundle.keyCount));
      res.send(buf);
    } catch (err) {
      console.error('Fortress bot .env download error:', err);
      res.status(500).json({ error: 'Unable to export Discord bot .env.' });
    }
  });

  router.get('/bot/download', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const includeEnvParam = String(req.query['includeEnv'] ?? '1').toLowerCase();
      const includeEnv = includeEnvParam !== '0' && includeEnvParam !== 'false';

      const botDir = path.resolve(process.cwd(), 'naero-bot');
      const entries = collectArchiveEntries(botDir, 'naero-bot').filter(
        (e) => e.archivePath !== 'naero-bot/.env'
      );

      let envIncluded = false;
      let envKeyCount = 0;
      if (includeEnv) {
        const envBundle = await buildDownloadableBotEnv();
        if (envBundle.hasEnv) {
          entries.push(createMemoryArchiveEntry('naero-bot/.env', envBundle.content, 0o100600));
          envIncluded = true;
          envKeyCount = envBundle.keyCount;
        }
      }

      const archiveBuffer = buildZipBuffer(entries);

      await fortressStore.recordAuditLog({
        eventType: 'admin_settings_changed',
        actorType: 'admin',
        actorId: req.currentUser!.id,
        actorLabel: req.currentUser!.displayUsername,
        targetType: 'discord_bot_archive',
        targetId: 'naero-bot.zip',
        result: 'success',
        ipAddress: getClientIp(req),
        metadata: {
          action: 'bot_zip_downloaded',
          fileCount: entries.length,
          archiveBytes: archiveBuffer.length,
          includeEnv,
          envIncluded,
          envKeyCount,
        },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="naero-bot.zip"');
      res.setHeader('Content-Length', String(archiveBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Naero-Env-Included', envIncluded ? 'true' : 'false');
      res.setHeader('X-Naero-Env-Keys', String(envKeyCount));
      res.send(archiveBuffer);
    } catch (err) {
      console.error('Fortress bot download error:', err);
      res.status(500).json({ error: 'Unable to package Naero Discord bot archive.' });
    }
  });

  const resolveSafeBotFile = (rawArchivePath: unknown): { ok: true; archivePath: string; fullPath: string } | { ok: false; error: string } => {
    if (typeof rawArchivePath !== 'string' || !rawArchivePath.trim()) {
      return { ok: false, error: 'Missing file path.' };
    }
    const cleanArchive = rawArchivePath.trim().replace(/\\/g, '/');
    if (!cleanArchive.startsWith('naero-bot/') || cleanArchive.includes('\0') || cleanArchive.includes('..')) {
      return { ok: false, error: 'Invalid bot file path.' };
    }
    const rel = cleanArchive.slice('naero-bot/'.length);
    if (!rel || rel.startsWith('/') || rel.includes('node_modules') || rel.endsWith('.db') || rel.endsWith('.sqlite') || rel.endsWith('.zip')) {
      return { ok: false, error: 'File path cannot be modified.' };
    }
    const botDir = path.resolve(process.cwd(), 'naero-bot');
    const resolved = path.resolve(botDir, rel);
    if (!resolved.startsWith(botDir + path.sep)) {
      return { ok: false, error: 'Path escapes bot directory.' };
    }
    return { ok: true, archivePath: cleanArchive, fullPath: resolved };
  };

  router.get('/bot/file', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const check = resolveSafeBotFile(req.query.path);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      if (!fs.existsSync(check.fullPath) || !fs.statSync(check.fullPath).isFile()) {
        res.status(404).json({ error: 'Requested bot file was not found.' });
        return;
      }
      const stat = fs.statSync(check.fullPath);
      if (stat.size > 256 * 1024) {
        res.status(413).json({ error: 'File is too large to inspect inline.' });
        return;
      }
      const content = fs.readFileSync(check.fullPath, 'utf8');
      res.json({
        path: check.archivePath,
        content,
        sizeBytes: stat.size,
      });
    } catch (err) {
      console.error('Fortress bot file read error:', err);
      res.status(500).json({ error: 'Unable to read bot file.' });
    }
  });

  router.put(
    '/bot/file',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const check = resolveSafeBotFile(req.body?.path);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        const content = req.body?.content;
        if (typeof content !== 'string') {
          res.status(400).json({ error: 'File content must be a string.' });
          return;
        }
        if (Buffer.byteLength(content, 'utf8') > 256 * 1024) {
          res.status(413).json({ error: 'File content exceeds the 256 KB inline editor limit.' });
          return;
        }
        if (!fs.existsSync(check.fullPath) || !fs.statSync(check.fullPath).isFile()) {
          res.status(404).json({ error: 'Target bot file does not exist.' });
          return;
        }

        fs.writeFileSync(check.fullPath, content, 'utf8');
        const sizeBytes = fs.statSync(check.fullPath).size;

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_file',
          targetId: check.archivePath,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'bot_file_updated',
            sizeBytes,
          },
        });

        res.json({
          saved: true,
          path: check.archivePath,
          sizeBytes,
        });
      } catch (err) {
        console.error('Fortress bot file save error:', err);
        res.status(500).json({ error: 'Unable to save bot file.' });
      }
    }
  );

  // Discord Bot Website Hosting, .env Vault, Rebuilder, Slash Deploy, Messaging & Profile
  router.get('/bot/host', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const snapshot = await getHostedBotSnapshot();
      res.json(snapshot);
    } catch (err) {
      console.error('Fortress bot host status error:', err);
      res.status(500).json({ error: 'Unable to inspect hosted Discord bot state.' });
    }
  });

  router.put(
    '/bot/env',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const rawEnv = typeof req.body?.rawEnv === 'string' ? req.body.rawEnv : undefined;
        const autoStart =
          typeof req.body?.autoStart === 'boolean' ? req.body.autoStart : undefined;
        const clearEnv = Boolean(req.body?.clearEnv);

        if (clearEnv) {
          await stopHostedBot();
          await fortressStore.updateBotHostSettings(
            { rawEnvPlain: null, autoStart: false },
            req.currentUser!.id
          );
          try {
            const existingSecrets = await fortressStore.listIntegrationSecrets('discord');
            for (const entry of existingSecrets) {
              await fortressStore.deleteIntegrationSecretByKey('discord', entry.keyName);
            }
          } catch (syncErr) {
            console.warn(
              '[Naero BotHost] Could not clear mirrored discord integration secrets:',
              syncErr instanceof Error ? syncErr.message : syncErr
            );
          }
          await fortressStore.recordIntegrationStatus('discord', {
            configured: false,
            connected: false,
            statusMessage: 'Discord bot environment cleared by administrator',
          });
          const snapshot = await getHostedBotSnapshot();
          res.json({ saved: true, ...snapshot });
          return;
        }

        let finalRawEnv = rawEnv;
        let mergedVars: Record<string, string> | null = null;
        if (typeof rawEnv === 'string') {
          if (Buffer.byteLength(rawEnv, 'utf8') > 32 * 1024) {
            res.status(400).json({ error: 'Raw .env payload exceeds 32 KB limit.' });
            return;
          }
          const merged = await mergeRawEnvWithExistingVault(rawEnv);
          if (merged.errors.length > 0) {
            res.status(400).json({ error: merged.errors[0], parseErrors: merged.errors });
            return;
          }
          const validationError = validateParsedBotEnv(merged.vars);
          if (validationError) {
            res.status(400).json({ error: validationError });
            return;
          }
          finalRawEnv = merged.mergedRawEnv;
          mergedVars = merged.vars;
        }

        const autoRestartPatch =
          typeof req.body?.autoRestartOnCrash === 'boolean' ? req.body.autoRestartOnCrash : undefined;
        const alwaysOnlinePatch =
          typeof req.body?.alwaysOnline === 'boolean' ? req.body.alwaysOnline : undefined;

        await fortressStore.updateBotHostSettings(
          {
            ...(typeof finalRawEnv === 'string' ? { rawEnvPlain: finalRawEnv } : {}),
            ...(typeof autoStart === 'boolean' ? { autoStart } : {}),
            ...(autoRestartPatch !== undefined || alwaysOnlinePatch !== undefined
              ? {
                  rebuilderConfig: {
                    ...(autoRestartPatch !== undefined ? { autoRestartOnCrash: autoRestartPatch } : {}),
                    ...(alwaysOnlinePatch !== undefined ? { alwaysOnline: alwaysOnlinePatch } : {}),
                  },
                }
              : {}),
          },
          req.currentUser!.id
        );

        if (mergedVars) {
          try {
            await syncDiscordVaultSecrets(mergedVars, req.currentUser!.id);
          } catch (syncErr) {
            console.warn(
              '[Naero BotHost] Saved .env, but vault mirror sync had a warning:',
              syncErr instanceof Error ? syncErr.message : syncErr
            );
          }
        }

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_env',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'bot_env_updated',
            updatedEnv: typeof finalRawEnv === 'string',
            autoStart: typeof autoStart === 'boolean' ? autoStart : undefined,
          },
        });

        const snapshot = await getHostedBotSnapshot();
        res.json({ saved: true, ...snapshot });
      } catch (err) {
        console.error('Fortress save bot env error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to save encrypted bot .env configuration.',
        });
      }
    }
  );

  router.post(
    '/bot/start',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await startHostedBot();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_host',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'bot_started' },
        });
        const snapshot = await getHostedBotSnapshot();
        res.json({ ok: true, ...snapshot });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to start hosted Discord bot.',
        });
      }
    }
  );

  router.post(
    '/bot/stop',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await stopHostedBot();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_host',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'bot_stopped' },
        });
        const snapshot = await getHostedBotSnapshot();
        res.json({ ok: true, ...snapshot });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to stop hosted Discord bot.',
        });
      }
    }
  );

  router.post(
    '/bot/restart',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await restartHostedBot();
        const snapshot = await getHostedBotSnapshot();
        res.json({ ok: true, ...snapshot });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to restart hosted Discord bot.',
        });
      }
    }
  );

  router.post(
    '/bot/deploy-commands',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await deployHostedBotSlashCommands();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_commands',
          targetId: result.guildId,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'deploy_slash_commands',
            deployedCount: result.deployedCount,
          },
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to deploy slash commands.',
        });
      }
    }
  );

  router.put(
    '/bot/rebuilder',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const updated = await fortressStore.updateBotHostSettings(
          {
            ...(typeof body.autoStart === 'boolean' ? { autoStart: body.autoStart } : {}),
            rebuilderConfig: {
              ...(typeof body.brandName === 'string' && body.brandName.trim()
                ? { brandName: body.brandName.trim().slice(0, 48) }
                : {}),
              ...(typeof body.footerText === 'string' && body.footerText.trim()
                ? { footerText: body.footerText.trim().slice(0, 96) }
                : {}),
              ...(typeof body.accentColorHex === 'string' &&
              /^#?[0-9a-fA-F]{6}$/.test(body.accentColorHex.trim())
                ? { accentColorHex: `#${body.accentColorHex.trim().replace(/^#/, '').toUpperCase()}` }
                : {}),
              ...(typeof body.wipeBeforeRebuild === 'boolean'
                ? { wipeBeforeRebuild: body.wipeBeforeRebuild }
                : {}),
              ...(typeof body.addMissingOnly === 'boolean'
                ? { addMissingOnly: body.addMissingOnly }
                : {}),
              ...(typeof body.includeStatsChannels === 'boolean'
                ? { includeStatsChannels: body.includeStatsChannels }
                : {}),
              ...(typeof body.includeVoiceChannels === 'boolean'
                ? { includeVoiceChannels: body.includeVoiceChannels }
                : {}),
              ...(typeof body.includeSupportCategory === 'boolean'
                ? { includeSupportCategory: body.includeSupportCategory }
                : {}),
              ...(typeof body.includeCreationsCategory === 'boolean'
                ? { includeCreationsCategory: body.includeCreationsCategory }
                : {}),
              ...(typeof body.includeYoutubeCategory === 'boolean'
                ? { includeYoutubeCategory: body.includeYoutubeCategory }
                : {}),
              ...(typeof body.youtubeEnabled === 'boolean'
                ? { youtubeEnabled: body.youtubeEnabled }
                : {}),
              ...(typeof body.youtubeChannelUrl === 'string'
                ? { youtubeChannelUrl: sanitizeYoutubeChannelUrl(body.youtubeChannelUrl) }
                : {}),
              ...(typeof body.youtubePingEveryone === 'boolean'
                ? { youtubePingEveryone: body.youtubePingEveryone }
                : {}),
              ...(typeof body.syncAppearance === 'boolean'
                ? { syncAppearance: body.syncAppearance }
                : {}),
              ...(typeof body.publishPanels === 'boolean'
                ? { publishPanels: body.publishPanels }
                : {}),
              ...(typeof body.rebuildPanels === 'boolean'
                ? { rebuildPanels: body.rebuildPanels }
                : {}),
              ...(typeof body.autoRestartOnCrash === 'boolean'
                ? { autoRestartOnCrash: body.autoRestartOnCrash }
                : {}),
              ...(typeof body.alwaysOnline === 'boolean'
                ? { alwaysOnline: body.alwaysOnline }
                : {}),
              ...(body.presenceStatus &&
              ['online', 'idle', 'dnd', 'invisible'].includes(body.presenceStatus)
                ? { presenceStatus: body.presenceStatus }
                : {}),
              ...(typeof body.presenceText === 'string'
                ? { presenceText: body.presenceText.trim().slice(0, 128) }
                : {}),
              ...(typeof body.presenceLogoUrl === 'string'
                ? { presenceLogoUrl: sanitizePresenceLogoUrl(body.presenceLogoUrl) }
                : {}),
              ...(typeof body.ownerRoleName === 'string' && body.ownerRoleName.trim()
                ? { ownerRoleName: body.ownerRoleName.trim().slice(0, 64) }
                : {}),
              ...(typeof body.ownerUsername === 'string'
                ? { ownerUsername: body.ownerUsername.trim().slice(0, 64) }
                : {}),
              ...(typeof body.panelBannerUrl === 'string'
                ? { panelBannerUrl: sanitizePanelBannerUrl(body.panelBannerUrl) }
                : {}),
              ...(body.nameStyle ? { nameStyle: sanitizeNameStyleInput(body.nameStyle) } : {}),
              ...(body.onboarding ? { onboarding: sanitizeOnboardingInput(body.onboarding) } : {}),
            },
          },
          req.currentUser!.id
        );
        await pushLiveBotPresence();
        const snapshot = await getHostedBotSnapshot();
        res.json({
          saved: true,
          rebuilderConfig: updated.rebuilderConfig,
          autoStart: updated.autoStart,
          alwaysOnline: snapshot.alwaysOnline,
          autoRestartOnCrash: snapshot.autoRestartOnCrash,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to save rebuilder configuration.',
        });
      }
    }
  );

  router.post(
    '/bot/rebuilder/run',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const outcome = await runHostedRebuilder({
          adminId: req.currentUser!.id,
          brandName: typeof body.brandName === 'string' ? body.brandName : undefined,
          footerText: typeof body.footerText === 'string' ? body.footerText : undefined,
          accentColorHex: typeof body.accentColorHex === 'string' ? body.accentColorHex : undefined,
          wipeBeforeRebuild:
            typeof body.wipeBeforeRebuild === 'boolean' ? body.wipeBeforeRebuild : undefined,
          addMissingOnly:
            typeof body.addMissingOnly === 'boolean' ? body.addMissingOnly : undefined,
          includeStatsChannels:
            typeof body.includeStatsChannels === 'boolean' ? body.includeStatsChannels : undefined,
          includeVoiceChannels:
            typeof body.includeVoiceChannels === 'boolean' ? body.includeVoiceChannels : undefined,
          includeSupportCategory:
            typeof body.includeSupportCategory === 'boolean' ? body.includeSupportCategory : undefined,
          includeCreationsCategory:
            typeof body.includeCreationsCategory === 'boolean' ? body.includeCreationsCategory : undefined,
          includeYoutubeCategory:
            typeof body.includeYoutubeCategory === 'boolean' ? body.includeYoutubeCategory : undefined,
          youtubeEnabled:
            typeof body.youtubeEnabled === 'boolean' ? body.youtubeEnabled : undefined,
          youtubeChannelUrl:
            typeof body.youtubeChannelUrl === 'string' ? body.youtubeChannelUrl : undefined,
          youtubePingEveryone:
            typeof body.youtubePingEveryone === 'boolean' ? body.youtubePingEveryone : undefined,
          syncAppearance:
            typeof body.syncAppearance === 'boolean' ? body.syncAppearance : undefined,
          publishPanels:
            typeof body.publishPanels === 'boolean' ? body.publishPanels : undefined,
          rebuildPanels:
            typeof body.rebuildPanels === 'boolean' ? body.rebuildPanels : undefined,
          ownerRoleName:
            typeof body.ownerRoleName === 'string' ? body.ownerRoleName : undefined,
          ownerUsername:
            typeof body.ownerUsername === 'string' ? body.ownerUsername : undefined,
          panelBannerUrl:
            typeof body.panelBannerUrl === 'string' ? body.panelBannerUrl : undefined,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_rebuilder',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'run_server_rebuilder' },
        });

        res.json({ ok: true, ...outcome });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to run Discord server rebuilder.',
        });
      }
    }
  );

  router.post(
    '/bot/youtube/post-latest',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const outcome = await syncHostedYoutubeLatest({
          adminId: req.currentUser!.id,
          youtubeEnabled: typeof body.youtubeEnabled === 'boolean' ? body.youtubeEnabled : undefined,
          youtubeChannelUrl: typeof body.youtubeChannelUrl === 'string' ? body.youtubeChannelUrl : undefined,
          youtubePingEveryone: typeof body.youtubePingEveryone === 'boolean' ? body.youtubePingEveryone : undefined,
          forcePost: body.forcePost !== false,
        });
        res.json({ ok: true, ...outcome });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to fetch or post latest YouTube video.',
        });
      }
    }
  );

  router.get('/bot/prompt/status', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const status = await getBotPromptEngineStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to check prompt engine status.',
      });
    }
  });

  router.post(
    '/bot/prompt',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
        const mode = req.body?.mode === 'preview' ? 'preview' : 'execute';
        const outcome = await runBotPrompt({
          prompt,
          mode,
          adminId: req.currentUser!.id,
        });

        if (mode === 'execute') {
          await fortressStore.recordAuditLog({
            eventType: 'admin_settings_changed',
            actorType: 'admin',
            actorId: req.currentUser!.id,
            actorLabel: req.currentUser!.displayUsername,
            targetType: 'discord_bot_prompt',
            targetId: outcome.guildId,
            result: 'success',
            ipAddress: getClientIp(req),
            metadata: {
              action: 'run_bot_prompt',
              planner: outcome.planner,
              model: outcome.model,
              promptLength: prompt.trim().length,
              actionCount: outcome.actions.length,
              okCount: outcome.actions.filter((a) => a.status === 'ok').length,
            },
          });
        }

        res.json({ ok: true, ...outcome });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to run Discord bot prompt.';
        res.status(400).json({ error: message });
      }
    }
  );

  router.get('/bot/invites', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const overview = await listGuildInvites();
      res.json(overview);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Discord server invites.',
      });
    }
  });

  router.post(
    '/bot/invites',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const invite = await createGuildInvite({
          adminId: req.currentUser!.id,
          channelId: typeof body.channelId === 'string' ? body.channelId : '',
          maxAge: body.maxAge,
          maxUses: body.maxUses,
          temporary: Boolean(body.temporary),
          slug: typeof body.slug === 'string' ? body.slug : undefined,
          title: typeof body.title === 'string' ? body.title : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_invite',
          targetId: invite.code,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'create_invite', channelId: invite.channelId, slug: invite.clean?.slug },
        });

        res.json({ ok: true, invite });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to create Discord invite.',
        });
      }
    }
  );

  router.patch(
    '/bot/invites/:code',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const clean = await updateCleanInviteLink({
          adminId: req.currentUser!.id,
          code: String(req.params.code || ''),
          slug: typeof body.slug === 'string' ? body.slug : '',
          title: typeof body.title === 'string' ? body.title : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
        });
        res.json({ ok: true, clean });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to update clean invite link.',
        });
      }
    }
  );

  router.delete(
    '/bot/invites/:code',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const code = String(req.params.code || '');
        await deleteGuildInvite({ adminId: req.currentUser!.id, code });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_invite',
          targetId: code,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'delete_invite' },
        });
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to delete Discord invite.',
        });
      }
    }
  );

  router.post(
    '/bot/panels/wipe-remake',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const outcome = await wipeAndRemakeHostedPanels({
          adminId: req.currentUser!.id,
        });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_panels',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'wipe_and_remake_panels' },
        });
        res.json({ ok: true, ...outcome });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to wipe and remake panels.',
        });
      }
    }
  );

  router.post(
    '/bot/panels/post-all',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const outcome = await postAllHostedPanels({
          adminId: req.currentUser!.id,
        });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_panels',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'post_all_panels' },
        });
        res.json({ ok: true, ...outcome });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to post all panels.',
        });
      }
    }
  );

  router.get('/bot/panels', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const data = await listHostedBotPanels();
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to list Discord bot panels.',
      });
    }
  });

  router.post(
    '/bot/panels/send',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const panelId = typeof req.body?.panelId === 'string' ? req.body.panelId.trim() : '';
        if (!panelId) {
          res.status(400).json({ error: 'panelId is required.' });
          return;
        }
        const channelId =
          typeof req.body?.channelId === 'string' && req.body.channelId.trim()
            ? req.body.channelId.trim()
            : null;
        const result = await sendHostedBotPanel({
          panelId,
          channelId,
          forceNew: req.body?.forceNew !== false,
        });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_panels',
          targetId: panelId,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'send_panel', channelId },
        });
        res.json({ ok: true, result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to send Discord panel.',
        });
      }
    }
  );

  router.post(
    '/bot/panels/remove',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const panelId = typeof req.body?.panelId === 'string' ? req.body.panelId.trim() : '';
        if (!panelId) {
          res.status(400).json({ error: 'panelId is required.' });
          return;
        }
        const result = await removeHostedBotPanel({ panelId });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_panels',
          targetId: panelId,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'remove_panel' },
        });
        res.json({ ok: true, result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to remove Discord panel.',
        });
      }
    }
  );

  router.post(
    '/bot/panels/custom/send',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
        const description =
          typeof body.description === 'string' ? body.description.trim().slice(0, 3800) : '';
        if (!channelId) {
          res.status(400).json({ error: 'Target channel is required.' });
          return;
        }
        if (!title && !description) {
          res.status(400).json({ error: 'Title or description is required.' });
          return;
        }
        const result = await sendHostedCustomPanel({
          channelId,
          title,
          description,
          accentColorHex: typeof body.accentColorHex === 'string' ? body.accentColorHex : undefined,
          buttonMode: typeof body.buttonMode === 'string' ? body.buttonMode : 'none',
          buttonLabel: typeof body.buttonLabel === 'string' ? body.buttonLabel : undefined,
          buttonUrl: typeof body.buttonUrl === 'string' ? body.buttonUrl : undefined,
          useBanner: Boolean(body.useBanner),
        });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_panels',
          targetId: 'custom',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'send_custom_panel', channelId, buttonMode: body.buttonMode || 'none' },
        });
        res.json({ ok: true, result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to send custom Discord panel.',
        });
      }
    }
  );

  router.post(
    '/bot/panels/custom/remove',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const customPanelId =
          typeof req.body?.customPanelId === 'string' ? req.body.customPanelId.trim() : '';
        if (!customPanelId) {
          res.status(400).json({ error: 'customPanelId is required.' });
          return;
        }
        const result = await removeHostedCustomPanel({ customPanelId });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_panels',
          targetId: customPanelId,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'remove_custom_panel' },
        });
        res.json({ ok: true, result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to remove custom Discord panel.',
        });
      }
    }
  );

  router.post(
    '/bot/onboarding/publish',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const outcome = await publishHostedOnboardingPanel({
          adminId: req.currentUser!.id,
          onboarding: body.onboarding,
          forceNew: Boolean(body.forceNew),
        });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_onboarding',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'publish_onboarding_panel' },
        });
        res.json({ ok: true, ...outcome });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to publish onboarding panel.',
        });
      }
    }
  );

  router.get('/bot/channels', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const data = await listHostedGuildChannels();
      res.json(data);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to list Discord guild channels.',
      });
    }
  });

  router.post(
    '/bot/message',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId : '';
        const mode = req.body?.mode === 'plain' ? 'plain' : 'embed';
        const title = typeof req.body?.title === 'string' ? req.body.title : '';
        const content = typeof req.body?.content === 'string' ? req.body.content : '';
        const accentColorHex =
          typeof req.body?.accentColorHex === 'string' ? req.body.accentColorHex : undefined;
        const pingEveryone = Boolean(req.body?.pingEveryone);

        const sent = await postHostedBotMessage({
          channelId,
          mode,
          title,
          content,
          accentColorHex,
          pingEveryone,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_message',
          targetId: sent.channelId,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'post_bot_message', mode, messageId: sent.messageId },
        });

        res.json({ ok: true, sent });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to post message as bot.',
        });
      }
    }
  );

  router.get('/bot/profile', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const profile = await getDiscordBotProfile();
      res.json({ profile });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Discord bot profile.',
      });
    }
  });

  router.patch(
    '/bot/profile',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const presenceStatus = ['online', 'idle', 'dnd', 'invisible'].includes(body.presenceStatus)
          ? (body.presenceStatus as 'online' | 'idle' | 'dnd' | 'invisible')
          : undefined;

        const { profile, syncNotes, syncWarnings, nameStyle } = await updateDiscordBotProfile({
          adminId: req.currentUser!.id,
          avatarInput: typeof body.avatar === 'string' ? body.avatar : undefined,
          clearAvatar: Boolean(body.clearAvatar),
          bannerInput: typeof body.banner === 'string' ? body.banner : undefined,
          clearBanner: Boolean(body.clearBanner),
          bio: typeof body.bio === 'string' ? body.bio : undefined,
          username: typeof body.username === 'string' ? body.username : undefined,
          presenceStatus,
          presenceText: typeof body.presenceText === 'string' ? body.presenceText : undefined,
          presenceLogoUrl: typeof body.presenceLogoUrl === 'string' ? body.presenceLogoUrl : undefined,
          nameStyle: body.nameStyle ? sanitizeNameStyleInput(body.nameStyle) : undefined,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_bot_profile',
          targetId: profile.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'update_bot_profile', syncNotes, syncWarnings },
        });

        res.json({ ok: true, profile, syncNotes, syncWarnings, nameStyle });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to update Discord bot profile.',
        });
      }
    }
  );

  // Support, Game Requests & Key Help Inbox (Discord + Telegram tickets synced with Dashboard)
  router.get('/bot/requests', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : 'all';
      const status = typeof req.query.status === 'string' ? req.query.status : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const limit = Number(req.query.limit) || 250;
      const requests = await fortressStore.listDiscordRequests({ category, status, search, limit });
      res.json({ requests });
    } catch (err) {
      console.error('Fortress bot requests list error:', err);
      res.status(500).json({ error: 'Unable to load support and game requests.' });
    }
  });

  router.post(
    '/bot/requests/sync-old',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await syncOldDiscordRequests();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_request_sync',
          targetId: 'history',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'sync_old_discord_requests',
            imported: result.imported,
            skipped: result.skipped,
            channels: result.scannedChannels.join(','),
          },
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to sync old Discord support requests.',
        });
      }
    }
  );

  router.patch(
    '/bot/requests/:id/status',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const nextStatus = typeof req.body?.status === 'string' ? req.body.status : '';
        if (!['open', 'reviewing', 'approved', 'resolved', 'closed'].includes(nextStatus)) {
          res.status(400).json({ error: 'Invalid request status.' });
          return;
        }
        const updated = await fortressStore.updateDiscordRequestStatus(
          req.params.id,
          nextStatus as 'open' | 'reviewing' | 'approved' | 'resolved' | 'closed',
          req.currentUser!.id
        );
        if (!updated) {
          res.status(404).json({ error: 'Support request not found.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_request',
          targetId: updated.ticketCode,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'update_request_status', status: nextStatus },
        });
        res.json({ ok: true, request: updated });
      } catch (err) {
        console.error('Fortress update request status error:', err);
        res.status(500).json({ error: 'Unable to update request status.' });
      }
    }
  );

  router.post(
    '/bot/requests/:id/reply',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const target = await fortressStore.getDiscordRequestById(req.params.id);
        if (!target) {
          res.status(404).json({ error: 'Support request not found.' });
          return;
        }

        const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
        if (!rawMessage) {
          res.status(400).json({ error: 'Reply message cannot be empty.' });
          return;
        }

        const nextStatus = ['open', 'reviewing', 'approved', 'resolved', 'closed'].includes(req.body?.status)
          ? (req.body.status as 'open' | 'reviewing' | 'approved' | 'resolved' | 'closed')
          : undefined;
        const alsoNotifyChannel = Boolean(req.body?.alsoNotifyChannel);

        const categoryLabels: Record<string, string> = {
          'game-request': 'Game Request',
          'script-support': 'Script Support',
          'bug-report': 'Bug Report',
          'key-help': 'Key Help',
          support: 'General Support',
        };
        const categoryLabel = categoryLabels[target.category] || 'Support';
        const statusLabel = (nextStatus || target.status || 'reviewing').toUpperCase();
        const platform =
          target.extraMeta?.platform === 'telegram'
            ? 'telegram'
            : target.extraMeta?.platform === 'website'
              ? 'website'
              : 'discord';

        let delivery: {
          dmDelivered: boolean;
          dmError?: string | null;
          channelMessageUrl?: string | null;
        };

        if (platform === 'telegram') {
          delivery = await sendTelegramUserMessage({
            chatId: target.discordUserId,
            ticketCode: target.ticketCode,
            subject: target.subject,
            message: rawMessage,
            statusLabel,
          });
        } else if (platform === 'website') {
          const recipientEmail = (target.extraMeta?.email || target.discordTag || '').trim();
          if (!recipientEmail || !validateEmailFormat(recipientEmail)) {
            delivery = {
              dmDelivered: false,
              dmError: 'No valid email address stored on this website report.',
              channelMessageUrl: null,
            };
          } else {
            const [cfg, dedicatedApiKey] = await Promise.all([
              fortressStore.getSupportEmailConfig().catch(() => null),
              fortressStore.getUnsealedIntegrationSecret('resend', 'SUPPORT_RESEND_API_KEY').catch(() => null),
            ]);
            const emailRes = await sendSupportEmail({
              to: recipientEmail,
              recipientUsername: target.discordUsername,
              apiKey: dedicatedApiKey,
              fromEmail: cfg?.fromEmail || 'support@naero.cyou',
              fromName: cfg?.fromName || 'Naero Support',
              replyTo: cfg?.replyTo || 'support@naero.cyou',
              category: `${categoryLabel.toUpperCase()} · ${target.ticketCode}`,
              headline: `Re: ${target.subject} [${target.ticketCode}]`,
              summary: `An update on your support report (${statusLabel}).`,
              messageLabel: 'STAFF REPLY',
              messageBody: rawMessage,
            });
            delivery = {
              dmDelivered: emailRes.sent,
              dmError: emailRes.error || null,
              channelMessageUrl: null,
            };
          }
        } else {
          delivery = await sendDiscordUserMessage({
            discordUserId: target.discordUserId,
            ticketCode: target.ticketCode,
            categoryLabel,
            subject: target.subject,
            message: rawMessage,
            statusLabel,
            channelId: target.channelId,
            alsoNotifyChannel,
          });
        }

        const updated = await fortressStore.appendDiscordRequestMessage(
          target.id,
          {
            senderType: 'admin',
            senderName: req.currentUser!.displayUsername || 'Staff',
            senderId: req.currentUser!.id,
            content: rawMessage,
            deliveredVia: delivery.dmDelivered
              ? platform === 'telegram'
                ? 'telegram_dm'
                : platform === 'website'
                  ? 'email'
                  : 'discord_dm'
              : delivery.channelMessageUrl
                ? 'discord_channel'
                : 'system',
            deliveryError: delivery.dmError,
          },
          req.currentUser!.id,
          nextStatus
        );

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_request_reply',
          targetId: target.ticketCode,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'send_request_reply',
            platform,
            dmDelivered: delivery.dmDelivered,
            channelNotified: Boolean(delivery.channelMessageUrl),
            statusAfter: updated?.status || target.status,
          },
        });

        res.json({ ok: true, request: updated, delivery });
      } catch (err) {
        console.error('Fortress reply request error:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to send reply to user.',
        });
      }
    }
  );

  // Naero Luau AST + Cipher Obfuscation Engine endpoint (admin-only)
  router.post(
    '/obfuscate',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const code =
          typeof body.code === 'string'
            ? body.code
            : typeof body.script === 'string'
              ? body.script
              : '';
        if (!code.trim()) {
          res.status(400).json({ error: 'Provide Lua/Luau source code to obfuscate.' });
          return;
        }
        if (Buffer.byteLength(code, 'utf8') > 20 * 1024 * 1024) {
          res.status(400).json({ error: 'Source code exceeds the 20 MB obfuscator limit.' });
          return;
        }

        const profile: ObfuscationProfile =
          typeof body.profile === 'string'
            ? mapLegacyPresetToProfile(body.profile)
            : mapLegacyPresetToProfile(typeof body.preset === 'string' ? body.preset : undefined);

        const shardCount =
          typeof body.shardCount === 'number'
            ? Math.max(1, Math.min(12, Math.round(body.shardCount)))
            : undefined;

        const rawTransforms =
          body.transforms && typeof body.transforms === 'object' ? body.transforms : {};
        const rawBanner =
          body.banner && typeof body.banner === 'object' ? body.banner : {};

        const transformsOverride: Record<string, unknown> = {};
        for (const key of [
          'stripComments',
          'renameIdentifiers',
          'protectStrings',
          'protectConstants',
          'constantBooleans',
          'opaquePredicates',
          'controlFlowFlattening',
          'antiTamper',
          'cipherEnvelope',
        ] as const) {
          if (typeof rawTransforms[key] === 'boolean') {
            transformsOverride[key] = rawTransforms[key];
          } else if (typeof body[key] === 'boolean') {
            transformsOverride[key] = body[key];
          }
        }
        if (typeof rawTransforms.identifierStyle === 'string') {
          transformsOverride.identifierStyle = rawTransforms.identifierStyle as IdentifierStyle;
        } else if (typeof body.identifierStyle === 'string') {
          transformsOverride.identifierStyle = body.identifierStyle as IdentifierStyle;
        }
        if (typeof rawTransforms.stringEncoding === 'string') {
          transformsOverride.stringEncoding = rawTransforms.stringEncoding as StringEncodingMode;
        } else if (typeof body.stringEncoding === 'string') {
          transformsOverride.stringEncoding = body.stringEncoding as StringEncodingMode;
        }

        const bannerEnabled =
          typeof rawBanner.enabled === 'boolean'
            ? rawBanner.enabled
            : typeof body.includeAsciiBanner === 'boolean'
              ? body.includeAsciiBanner
              : true;

        const bannerStyle = (
          typeof rawBanner.style === 'string'
            ? rawBanner.style
            : typeof body.bannerStyle === 'string'
              ? body.bannerStyle
              : 'blood_drip'
        ) as BannerStyle;

        const bannerColorMode = (
          typeof rawBanner.colorMode === 'string'
            ? rawBanner.colorMode
            : typeof body.bannerColorMode === 'string'
              ? body.bannerColorMode
              : 'ansi24'
        ) as BannerColorMode;

        const bannerCommentMode =
          rawBanner.commentMode === 'line' || body.bannerCommentMode === 'line'
            ? 'line'
            : 'block';

        const watermark =
          typeof rawBanner.watermark === 'string' && rawBanner.watermark.trim()
            ? rawBanner.watermark.trim().slice(0, 80)
            : typeof body.watermark === 'string' && body.watermark.trim()
              ? body.watermark.trim().slice(0, 80)
              : undefined;

        const runtimeMode =
          body.runtimeMode === 'ast_direct' || body.runtimeMode === 'envelope'
            ? body.runtimeMode
            : undefined;
        const integrityMode =
          body.integrityMode === 'entangled' ||
          body.integrityMode === 'standard' ||
          body.integrityMode === 'off'
            ? body.integrityMode
            : undefined;

        const outputFormat: OutputFormatMode =
          body.outputFormat === 'readable' ? 'readable' : 'compact';

        const result = obfuscateLuau(code, {
          profile,
          runtimeMode,
          integrityMode,
          version:
            typeof body.version === 'string' && body.version.trim()
              ? body.version.trim().slice(0, 24)
              : '1.0.0',
          seed: typeof body.seed === 'string' ? body.seed.slice(0, 128) : undefined,
          outputFormat,
          compatibilityMode:
            typeof body.compatibilityMode === 'boolean' ? body.compatibilityMode : true,
          robloxGuard: typeof body.robloxGuard === 'boolean' ? body.robloxGuard : false,
          shardCount,
          transforms: transformsOverride,
          banner: {
            enabled: bannerEnabled,
            style: bannerStyle,
            colorMode: bannerColorMode,
            includeMetadata:
              typeof rawBanner.includeMetadata === 'boolean' ? rawBanner.includeMetadata : true,
            commentMode: bannerCommentMode,
            watermark,
          },
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'cipher_obfuscator',
          targetId: result.checksum,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'luau_ast_obfuscate_v3',
            profile: result.profile,
            runtimeMode: result.runtimeMode,
            integrityMode: result.integrityMode,
            preset: result.preset,
            originalBytes: result.originalBytes,
            obfuscatedBytes: result.obfuscatedBytes,
            expansionRatio: result.expansionRatio,
            totalDurationMs: result.totalDurationMs,
            validationPassed: result.validationPassed,
            identifiersRenamed: result.stats.identifiersRenamed,
            stringsProtected: result.stats.stringsProtected,
          },
        });

        res.json(result);
      } catch (err) {
        if (err instanceof ObfuscatorError) {
          res.status(err.code === 'TRANSFORM_ERROR' ? 500 : 400).json({
            error: err.message,
            code: err.code,
            location: err.location ?? null,
          });
          return;
        }
        console.error('Luau obfuscation error:', err);
        res.status(500).json({ error: 'Obfuscator failed to process the provided script.' });
      }
    }
  );

  // Python Telegram Bot Package Info, ZIP Download, Inline File Editor & Website Hosting
  router.get('/telegram/info', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const tgDir = path.resolve(process.cwd(), 'naero-telegram-bot');
      const entries = collectArchiveEntries(tgDir, 'naero-telegram-bot');
      const totalBytes = entries.reduce((sum, item) => sum + item.sizeBytes, 0);
      const envBundle = await buildDownloadableTelegramEnv();
      res.json({
        ready: true,
        archiveName: 'naero-telegram-bot.zip',
        fileCount: entries.length,
        totalBytes,
        savedEnvReady: envBundle.hasEnv,
        savedEnvHasToken: envBundle.hasToken,
        savedEnvKeyCount: envBundle.keyCount,
        savedEnvMissingKeys: envBundle.missingKeys,
        files: entries.map((e) => ({ path: e.archivePath, sizeBytes: e.sizeBytes })),
      });
    } catch (err) {
      console.error('Fortress telegram info error:', err);
      res.status(500).json({ error: 'Unable to inspect Naero Telegram bot package.' });
    }
  });

  router.get('/telegram/env/download', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const envBundle = await buildDownloadableTelegramEnv();
      if (!envBundle.hasEnv) {
        res.status(404).json({ error: 'No Telegram bot .env is saved yet. Save your environment first.' });
        return;
      }

      const buf = Buffer.from(envBundle.content, 'utf8');
      await fortressStore.recordAuditLog({
        eventType: 'admin_settings_changed',
        actorType: 'admin',
        actorId: req.currentUser!.id,
        actorLabel: req.currentUser!.displayUsername,
        targetType: 'telegram_bot_env',
        targetId: 'naero-telegram-bot.env',
        result: 'success',
        ipAddress: getClientIp(req),
        metadata: {
          action: 'telegram_env_downloaded',
          envKeyCount: envBundle.keyCount,
          hasToken: envBundle.hasToken,
        },
      });

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="naero-telegram-bot.env"');
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Naero-Env-Keys', String(envBundle.keyCount));
      res.send(buf);
    } catch (err) {
      console.error('Fortress telegram .env download error:', err);
      res.status(500).json({ error: 'Unable to export Telegram bot .env.' });
    }
  });

  router.get('/telegram/download', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const includeEnvParam = String(req.query['includeEnv'] ?? '1').toLowerCase();
      const includeEnv = includeEnvParam !== '0' && includeEnvParam !== 'false';

      const tgDir = path.resolve(process.cwd(), 'naero-telegram-bot');
      const entries = collectArchiveEntries(tgDir, 'naero-telegram-bot').filter(
        (e) => e.archivePath !== 'naero-telegram-bot/.env'
      );

      let envIncluded = false;
      let envKeyCount = 0;
      if (includeEnv) {
        const envBundle = await buildDownloadableTelegramEnv();
        if (envBundle.hasEnv) {
          entries.push(createMemoryArchiveEntry('naero-telegram-bot/.env', envBundle.content, 0o100600));
          envIncluded = true;
          envKeyCount = envBundle.keyCount;
        }
      }

      const archiveBuffer = buildZipBuffer(entries);

      await fortressStore.recordAuditLog({
        eventType: 'admin_settings_changed',
        actorType: 'admin',
        actorId: req.currentUser!.id,
        actorLabel: req.currentUser!.displayUsername,
        targetType: 'telegram_bot_archive',
        targetId: 'naero-telegram-bot.zip',
        result: 'success',
        ipAddress: getClientIp(req),
        metadata: {
          action: 'telegram_zip_downloaded',
          fileCount: entries.length,
          archiveBytes: archiveBuffer.length,
          includeEnv,
          envIncluded,
          envKeyCount,
        },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="naero-telegram-bot.zip"');
      res.setHeader('Content-Length', String(archiveBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Naero-Env-Included', envIncluded ? 'true' : 'false');
      res.setHeader('X-Naero-Env-Keys', String(envKeyCount));
      res.send(archiveBuffer);
    } catch (err) {
      console.error('Fortress telegram download error:', err);
      res.status(500).json({ error: 'Unable to package Naero Telegram bot archive.' });
    }
  });

  const resolveSafeTelegramFile = (
    rawArchivePath: unknown
  ): { ok: true; archivePath: string; fullPath: string } | { ok: false; error: string } => {
    if (typeof rawArchivePath !== 'string' || !rawArchivePath.trim()) {
      return { ok: false, error: 'Missing Telegram bot file path.' };
    }
    const cleanArchive = rawArchivePath.trim().replace(/\\/g, '/');
    if (!cleanArchive.startsWith('naero-telegram-bot/') || cleanArchive.includes('\0') || cleanArchive.includes('..')) {
      return { ok: false, error: 'Invalid Telegram bot file path.' };
    }
    const rel = cleanArchive.slice('naero-telegram-bot/'.length);
    if (
      !rel ||
      rel.startsWith('/') ||
      rel.includes('.venv') ||
      rel.includes('__pycache__') ||
      rel.startsWith('data/') ||
      rel.endsWith('.db') ||
      rel.endsWith('.sqlite') ||
      rel.endsWith('.zip') ||
      rel.endsWith('.pyc')
    ) {
      return { ok: false, error: 'File path cannot be modified.' };
    }
    const tgDir = path.resolve(process.cwd(), 'naero-telegram-bot');
    const resolved = path.resolve(tgDir, rel);
    if (!resolved.startsWith(tgDir + path.sep)) {
      return { ok: false, error: 'Path escapes Telegram bot directory.' };
    }
    return { ok: true, archivePath: cleanArchive, fullPath: resolved };
  };

  router.get('/telegram/file', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const check = resolveSafeTelegramFile(req.query.path);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      if (!fs.existsSync(check.fullPath) || !fs.statSync(check.fullPath).isFile()) {
        res.status(404).json({ error: 'Requested Telegram bot file was not found.' });
        return;
      }
      const stat = fs.statSync(check.fullPath);
      if (stat.size > 256 * 1024) {
        res.status(413).json({ error: 'File is too large to inspect inline.' });
        return;
      }
      const content = fs.readFileSync(check.fullPath, 'utf8');
      res.json({
        path: check.archivePath,
        content,
        sizeBytes: stat.size,
      });
    } catch (err) {
      console.error('Fortress telegram file read error:', err);
      res.status(500).json({ error: 'Unable to read Telegram bot file.' });
    }
  });

  router.put(
    '/telegram/file',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const check = resolveSafeTelegramFile(req.body?.path);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        const content = req.body?.content;
        if (typeof content !== 'string') {
          res.status(400).json({ error: 'File content must be a string.' });
          return;
        }
        if (Buffer.byteLength(content, 'utf8') > 256 * 1024) {
          res.status(413).json({ error: 'File content exceeds the 256 KB inline editor limit.' });
          return;
        }
        if (!fs.existsSync(check.fullPath) || !fs.statSync(check.fullPath).isFile()) {
          res.status(404).json({ error: 'Target Telegram bot file does not exist.' });
          return;
        }

        fs.writeFileSync(check.fullPath, content, 'utf8');
        const sizeBytes = fs.statSync(check.fullPath).size;

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_bot_file',
          targetId: check.archivePath,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'telegram_file_updated', sizeBytes },
        });

        res.json({
          saved: true,
          path: check.archivePath,
          sizeBytes,
        });
      } catch (err) {
        console.error('Fortress telegram file save error:', err);
        res.status(500).json({ error: 'Unable to save Telegram bot file.' });
      }
    }
  );

  router.get('/telegram/host', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const snapshot = await getHostedTelegramSnapshot();
      res.json(snapshot);
    } catch (err) {
      console.error('Fortress telegram host status error:', err);
      res.status(500).json({ error: 'Unable to inspect hosted Telegram bot state.' });
    }
  });

  router.put(
    '/telegram/env',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const rawEnv = typeof req.body?.rawEnv === 'string' ? req.body.rawEnv : undefined;
        const botToken = typeof req.body?.botToken === 'string' ? req.body.botToken : undefined;
        const ownerIdInput = typeof req.body?.ownerId === 'string' ? req.body.ownerId : undefined;
        const channelIdInput = typeof req.body?.channelId === 'string' ? req.body.channelId : undefined;
        const autoStart =
          typeof req.body?.autoStart === 'boolean' ? req.body.autoStart : undefined;
        const clearEnv = Boolean(req.body?.clearEnv);

        if (clearEnv) {
          await stopHostedTelegramBot();
          await fortressStore.updateTelegramBotSettings(
            { rawEnvPlain: null, autoStart: false },
            req.currentUser!.id
          );
          await fortressStore.recordIntegrationStatus('telegram', {
            configured: false,
            connected: false,
            statusMessage: 'Telegram bot environment cleared by administrator',
          });
          const snapshot = await getHostedTelegramSnapshot();
          res.json({ saved: true, ...snapshot });
          return;
        }

        let finalRawEnv = rawEnv;
        let mergedVars: Record<string, string> | null = null;
        if (typeof botToken === 'string') {
          if (Buffer.byteLength(botToken, 'utf8') > 1024) {
            res.status(400).json({ error: 'Telegram bot token payload is too large.' });
            return;
          }
          const merged = await mergeTelegramTokenWithExistingVault({
            botToken,
            ownerId: ownerIdInput,
            channelId: channelIdInput,
          });
          const validationError = validateParsedTelegramEnv(merged.vars);
          if (validationError) {
            res.status(400).json({ error: validationError });
            return;
          }
          finalRawEnv = merged.mergedRawEnv;
          mergedVars = merged.vars;
        } else if (typeof rawEnv === 'string') {
          if (Buffer.byteLength(rawEnv, 'utf8') > 32 * 1024) {
            res.status(400).json({ error: 'Raw .env payload exceeds 32 KB limit.' });
            return;
          }
          const merged = await mergeRawTelegramEnvWithExistingVault(rawEnv);
          if (merged.errors.length > 0) {
            res.status(400).json({ error: merged.errors[0], parseErrors: merged.errors });
            return;
          }
          const validationError = validateParsedTelegramEnv(merged.vars);
          if (validationError) {
            res.status(400).json({ error: validationError });
            return;
          }
          finalRawEnv = merged.mergedRawEnv;
          mergedVars = merged.vars;
        }

        const alwaysOnlinePatch =
          typeof req.body?.alwaysOnline === 'boolean' ? req.body.alwaysOnline : undefined;
        const autoRestartPatch =
          typeof req.body?.autoRestartOnCrash === 'boolean' ? req.body.autoRestartOnCrash : undefined;

        await fortressStore.updateTelegramBotSettings(
          {
            ...(typeof finalRawEnv === 'string' ? { rawEnvPlain: finalRawEnv } : {}),
            ...(typeof autoStart === 'boolean' ? { autoStart } : {}),
            ...(alwaysOnlinePatch !== undefined || autoRestartPatch !== undefined
              ? {
                  config: {
                    ...(alwaysOnlinePatch !== undefined ? { alwaysOnline: alwaysOnlinePatch } : {}),
                    ...(autoRestartPatch !== undefined ? { autoRestartOnCrash: autoRestartPatch } : {}),
                  },
                }
              : {}),
          },
          req.currentUser!.id
        );

        if (mergedVars) {
          await syncTelegramVaultSecrets(mergedVars, req.currentUser!.id);
        }

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_bot_env',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'telegram_env_updated',
            updatedEnv: typeof finalRawEnv === 'string',
            autoStart: typeof autoStart === 'boolean' ? autoStart : undefined,
          },
        });

        const snapshot = await getHostedTelegramSnapshot();
        res.json({ saved: true, ...snapshot });
      } catch (err) {
        console.error('Fortress save telegram env error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to save encrypted Telegram .env configuration.',
        });
      }
    }
  );

  router.post(
    '/telegram/start',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await startHostedTelegramBot();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_bot_host',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'telegram_started' },
        });
        const snapshot = await getHostedTelegramSnapshot();
        res.json({ ok: true, ...snapshot });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to start hosted Telegram bot.',
        });
      }
    }
  );

  router.post(
    '/telegram/stop',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await stopHostedTelegramBot();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_bot_host',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'telegram_stopped' },
        });
        const snapshot = await getHostedTelegramSnapshot();
        res.json({ ok: true, ...snapshot });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to stop hosted Telegram bot.',
        });
      }
    }
  );

  router.post(
    '/telegram/restart',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await restartHostedTelegramBot();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_bot_host',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'telegram_restarted' },
        });
        const snapshot = await getHostedTelegramSnapshot();
        res.json({ ok: true, ...snapshot });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to restart hosted Telegram bot.',
        });
      }
    }
  );

  router.put(
    '/telegram/config',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const updated = await updateTelegramBotConfig(
          {
            ...(typeof body.brandName === 'string' && body.brandName.trim()
              ? { brandName: body.brandName.trim().slice(0, 48) }
              : {}),
            ...(typeof body.welcomeText === 'string' && body.welcomeText.trim()
              ? { welcomeText: body.welcomeText.trim().slice(0, 900) }
              : {}),
            ...(typeof body.footerText === 'string' && body.footerText.trim()
              ? { footerText: body.footerText.trim().slice(0, 96) }
              : {}),
            ...(typeof body.supportEnabled === 'boolean' ? { supportEnabled: body.supportEnabled } : {}),
            ...(typeof body.verifyEnabled === 'boolean' ? { verifyEnabled: body.verifyEnabled } : {}),
            ...(typeof body.keyClaimEnabled === 'boolean' ? { keyClaimEnabled: body.keyClaimEnabled } : {}),
            ...(typeof body.loaderMenuEnabled === 'boolean'
              ? { loaderMenuEnabled: body.loaderMenuEnabled }
              : {}),
            ...(typeof body.alwaysOnline === 'boolean' ? { alwaysOnline: body.alwaysOnline } : {}),
            ...(typeof body.autoRestartOnCrash === 'boolean'
              ? { autoRestartOnCrash: body.autoRestartOnCrash }
              : {}),
          },
          req.currentUser!.id,
          typeof body.autoStart === 'boolean' ? body.autoStart : undefined
        );

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_bot_config',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'telegram_config_updated' },
        });

        const snapshot = await getHostedTelegramSnapshot();
        res.json({
          saved: true,
          config: updated.config,
          autoStart: updated.autoStart,
          alwaysOnline: snapshot.alwaysOnline,
          autoRestartOnCrash: snapshot.autoRestartOnCrash,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to save Telegram bot configuration.',
        });
      }
    }
  );

  router.get('/telegram/chats', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const data = await listTelegramChats();
      res.json(data);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to list Telegram chats.',
      });
    }
  });

  router.post(
    '/telegram/message',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId : undefined;
        const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
        const content = typeof req.body?.content === 'string' ? req.body.content : '';

        const sent = await postTelegramMessage({ chatId, title, content });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_bot_message',
          targetId: sent.chatId,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'post_telegram_message', messageId: sent.messageId },
        });

        res.json({ ok: true, sent });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to send Telegram message.',
        });
      }
    }
  );

  // Active Session Management & Security Revocation
  router.get('/auth/sessions', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const sessions = await dbStore.listActiveSessionsForAdmin();
      res.json({
        currentSessionId: req.sessionId ?? null,
        sessions,
      });
    } catch (err) {
      console.error('Fortress list active sessions error:', err);
      res.status(500).json({ error: 'Unable to list active authentication sessions.' });
    }
  });

  router.delete(
    '/auth/sessions/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const targetId = req.params.id;
        const revoked = await dbStore.revokeSessionById(targetId);
        if (!revoked) {
          res.status(404).json({ error: 'Session not found or already expired.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'auth_session',
          targetId,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'session_revoked' },
        });
        res.json({ revoked: true, id: targetId });
      } catch (err) {
        console.error('Fortress revoke session error:', err);
        res.status(500).json({ error: 'Unable to revoke session.' });
      }
    }
  );

  router.post(
    '/auth/revoke-other-sessions',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const keepId = req.sessionId || '';
        const revokedCount = await dbStore.revokeOtherSessionsForUser(req.currentUser!.id, keepId);
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'auth_session',
          targetId: req.currentUser!.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'revoke_other_sessions', revokedCount },
        });
        res.json({ ok: true, revokedCount });
      } catch (err) {
        console.error('Fortress revoke other sessions error:', err);
        res.status(500).json({ error: 'Unable to revoke other sessions.' });
      }
    }
  );

  // Centralized Permanent Settings, Encrypted Vault, Connection Statuses & Backup
  router.get('/settings/overview', async (req: AuthenticatedRequest, res: Response) => {
    try {
      await hydrateSupabaseRuntimeFromVault();
      const [
        appSettings,
        dbProbe,
        integrationStatuses,
        lootlabsSettings,
        discordSettings,
        telegramSettings,
        publishedLoader,
        loaderSettings,
        secrets,
        activeSessions,
      ] = await Promise.all([
        fortressStore.getAppSettings(),
        probePostgresConnection(),
        fortressStore.listIntegrationStatuses(),
        fortressStore.getLootlabsSettings(),
        getStructuredDiscordSettings(),
        getStructuredTelegramSettings(),
        fortressStore.getPublishedLoader(),
        fortressStore.getLoaderSettings(),
        fortressStore.listIntegrationSecrets(),
        dbStore.listActiveSessionsForAdmin(),
      ]);

      const authStatus = getAuthSecretStatus();
      const encryptionStatus = getEncryptionStatus();
      const dbDiag = getDatabaseDiagnostics();
      const supabaseSettings = getSanitizedSupabaseSettingsSummary();
      const postgresConfigured = Boolean(getDatabaseUrl());
      const missingEnvVars: string[] = [];
      if (!postgresConfigured) missingEnvVars.push('SUPABASE_DATABASE_URL (or DATABASE_URL)');
      if (!supabaseSettings.hasUrl) missingEnvVars.push('SUPABASE_URL');
      if (!supabaseSettings.hasServiceRoleKey) missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');
      if (!authStatus.persistentEnvConfigured) missingEnvVars.push('AUTH_SECRET');
      if (!encryptionStatus.configured) missingEnvVars.push('FORTRESS_ENCRYPTION_KEY');

      res.json({
        appSettings,
        authDiagnostics: {
          authSecretPersistent: authStatus.persistentEnvConfigured,
          authSecretSource: authStatus.source,
          encryptionKeyPersistent: encryptionStatus.configured,
          encryptionKeySource: encryptionStatus.primaryKeySource,
          postgresConfigured,
          postgresActive: isPostgresActive(),
          databaseConnected: dbProbe.connected,
          databaseError: dbProbe.error,
          databaseProvider: dbDiag.provider,
          databaseSourceEnvVar: dbDiag.sourceEnvVar,
          databasePoolerMode: dbDiag.poolerMode,
          supabaseProjectRef: supabaseSettings.projectRef,
          supabaseConfigured: supabaseSettings.configured,
          supabaseUrlConfigured: supabaseSettings.hasUrl,
          supabaseServiceKeyConfigured: supabaseSettings.hasServiceRoleKey,
          missingEnvVars,
        },
        supabaseSettings,
        integrationStatuses: integrationStatuses.map((s) => ({
          ...s,
          integration: s.provider,
        })),
        lootlabsSummary: {
          enabled: lootlabsSettings.enabled,
          hasApiToken: Boolean(lootlabsSettings.apiTokenEncrypted),
          hasPostbackSecret: Boolean(lootlabsSettings.postbackSecretHash),
          postbackSecretPreview: lootlabsSettings.postbackSecretPreview,
          hasAntiBypassToken: Boolean(lootlabsSettings.antiBypassTokenEncrypted),
          antiBypassTokenPreview: lootlabsSettings.antiBypassTokenPreview,
          antiBypassEnabled: lootlabsSettings.antiBypassEnabled,
          dynamicLinkEnabled: lootlabsSettings.dynamicLinkEnabled,
          dynamicTierId: lootlabsSettings.dynamicTierId,
          dynamicTaskCount: lootlabsSettings.dynamicTaskCount,
          dynamicTheme: lootlabsSettings.dynamicTheme,
          dynamicThumbnail: lootlabsSettings.dynamicThumbnail,
          antiBypassRedirectEndpoint: `${getAuthBaseUrl(req)}/api/access/lootlabs/redirect`,
          publicVerificationUrl: lootlabsSettings.publicVerificationUrl,
          returnUrl: lootlabsSettings.returnUrl,
          postbackUrl: lootlabsSettings.postbackUrl,
          claimUrl: lootlabsSettings.claimUrl,
          loaderUrl: lootlabsSettings.loaderUrl,
          sessionTtlMinutes: lootlabsSettings.sessionTtlMinutes,
          allowedRedirectDomains: lootlabsSettings.allowedRedirectDomains,
          updatedAt: lootlabsSettings.updatedAt,
        },
        discordSettings,
        telegramSettings,
        loaderSummary: {
          published: publishedLoader,
          settings: loaderSettings,
        },
        secrets,
        activeSessions,
        currentSessionId: req.sessionId ?? null,
      });
    } catch (err) {
      console.error('Fortress settings overview error:', err);
      res.status(500).json({ error: 'Unable to load permanent settings overview.' });
    }
  });

  router.put(
    '/settings/general',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const patch: {
          appName?: string;
          websiteUrl?: string;
          maintenanceMode?: boolean;
          maintenanceMessage?: string;
          allowRegistrations?: boolean;
          requireEmailVerification?: boolean;
          sessionTtlHours?: number;
          apiRateLimitPerMin?: number;
          loaderDefaultEndpoint?: string;
        } = {};

        if (typeof body.appName === 'string' && body.appName.trim()) {
          patch.appName = body.appName.trim().slice(0, 64);
        }
        if (typeof body.websiteUrl === 'string' && body.websiteUrl.trim()) {
          patch.websiteUrl = body.websiteUrl.trim().slice(0, 256);
        }
        if (typeof body.maintenanceMode === 'boolean') {
          patch.maintenanceMode = body.maintenanceMode;
        }
        if (typeof body.maintenanceMessage === 'string') {
          patch.maintenanceMessage = body.maintenanceMessage.trim().slice(0, 500);
        }
        if (typeof body.allowRegistrations === 'boolean') {
          patch.allowRegistrations = body.allowRegistrations;
        }
        if (typeof body.requireEmailVerification === 'boolean') {
          patch.requireEmailVerification = body.requireEmailVerification;
        }
        if (typeof body.sessionTtlHours === 'number' && Number.isFinite(body.sessionTtlHours)) {
          patch.sessionTtlHours = Math.min(4320, Math.max(1, Math.round(body.sessionTtlHours)));
        }
        const rawRateLimit =
          typeof body.apiRateLimitPerMin === 'number'
            ? body.apiRateLimitPerMin
            : typeof body.defaultRateLimitPerMin === 'number'
              ? body.defaultRateLimitPerMin
              : undefined;
        if (typeof rawRateLimit === 'number' && Number.isFinite(rawRateLimit)) {
          patch.apiRateLimitPerMin = Math.min(1000, Math.max(5, Math.round(rawRateLimit)));
        }
        if (typeof body.loaderDefaultEndpoint === 'string' && body.loaderDefaultEndpoint.trim()) {
          patch.loaderDefaultEndpoint = body.loaderDefaultEndpoint.trim().slice(0, 256);
        }

        const appSettings = await fortressStore.updateAppSettings(patch, req.currentUser!.id);
        if (patch.loaderDefaultEndpoint) {
          await fortressStore.updateLoaderSettings(
            { publicEndpoint: patch.loaderDefaultEndpoint },
            req.currentUser!.id
          );
        }

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'app_settings',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { updatedFields: Object.keys(patch) },
        });

        res.json({ saved: true, appSettings });
      } catch (err) {
        console.error('Fortress update general settings error:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to save general settings.',
        });
      }
    }
  );

  router.put(
    '/settings/toggle-style',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const raw = typeof req.body?.toggleStyle === 'string' ? req.body.toggleStyle.trim().toLowerCase() : '';
        const allowed = new Set(['minimal', 'glass', 'neon_crimson', 'mechanical', 'magnetic']);
        if (!allowed.has(raw)) {
          res.status(400).json({ error: 'Invalid toggle style.' });
          return;
        }
        await fortressStore.upsertIntegrationSecret({
          integration: 'ui',
          keyName: 'TOGGLE_STYLE',
          label: 'Global Toggle Appearance',
          category: 'ui',
          valuePlain: raw,
          isSecret: false,
          updatedByAdminId: req.currentUser!.id,
        });
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'app_settings',
          targetId: 'toggle_style',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { toggleStyle: raw },
        });
        res.json({ saved: true, toggleStyle: raw });
      } catch (err) {
        console.error('Fortress update toggle style error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to save toggle appearance.',
        });
      }
    }
  );

  router.put(
    '/settings/discord',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const discordSettings = await updateStructuredDiscordSettings(
          {
            botToken: typeof body.botToken === 'string' ? body.botToken : undefined,
            clientId: typeof body.clientId === 'string' ? body.clientId : undefined,
            guildId: typeof body.guildId === 'string' ? body.guildId : undefined,
            ownerId: typeof body.ownerId === 'string' ? body.ownerId : undefined,
            roleIdsJson: typeof body.roleIdsJson === 'string' ? body.roleIdsJson : undefined,
            channelIdsJson:
              typeof body.channelIdsJson === 'string' ? body.channelIdsJson : undefined,
            verificationConfigJson:
              typeof body.verificationConfigJson === 'string'
                ? body.verificationConfigJson
                : undefined,
            autoStart: typeof body.autoStart === 'boolean' ? body.autoStart : undefined,
          },
          req.currentUser!.id
        );

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'discord_structured_settings',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            tokenUpdated: Boolean(
              typeof body.botToken === 'string' && !isMaskedOrPlaceholderSecret(body.botToken)
            ),
            autoStart: discordSettings.autoStart,
          },
        });

        res.json({ saved: true, discordSettings });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to save Discord settings.',
        });
      }
    }
  );

  router.post(
    '/settings/discord/test',
    adminMutationLimiter,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await testDiscordConnection();
        res.json(result);
      } catch (err) {
        res.status(500).json({
          configured: false,
          connected: false,
          error: err instanceof Error ? err.message : 'Discord connection test failed.',
        });
      }
    }
  );

  router.put(
    '/settings/telegram',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const telegramSettings = await updateStructuredTelegramSettings(
          {
            botToken: typeof body.botToken === 'string' ? body.botToken : undefined,
            ownerId: typeof body.ownerId === 'string' ? body.ownerId : undefined,
            channelId: typeof body.channelId === 'string' ? body.channelId : undefined,
            chatIdsJson: typeof body.chatIdsJson === 'string' ? body.chatIdsJson : undefined,
            autoStart: typeof body.autoStart === 'boolean' ? body.autoStart : undefined,
            config:
              body.config && typeof body.config === 'object'
                ? (body.config as Record<string, unknown>)
                : undefined,
          },
          req.currentUser!.id
        );

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'telegram_structured_settings',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            tokenUpdated: Boolean(
              typeof body.botToken === 'string' && !isMaskedOrPlaceholderSecret(body.botToken)
            ),
            autoStart: telegramSettings.autoStart,
          },
        });

        res.json({ saved: true, telegramSettings });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to save Telegram settings.',
        });
      }
    }
  );

  router.post(
    '/settings/telegram/test',
    adminMutationLimiter,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await testTelegramConnection();
        res.json(result);
      } catch (err) {
        res.status(500).json({
          configured: false,
          connected: false,
          error: err instanceof Error ? err.message : 'Telegram connection test failed.',
        });
      }
    }
  );

  router.put(
    '/settings/supabase',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const updatedKeys: string[] = [];

        const saveVaultField = async (opts: {
          keyName: string;
          label: string;
          category: string;
          isSecret: boolean;
          raw: unknown;
          validate?: (val: string) => string | null;
        }) => {
          if (typeof opts.raw !== 'string') return;
          const val = opts.raw.trim();
          if (!val || isMaskedOrPlaceholderSecret(val)) return;
          if (opts.validate) {
            const errMsg = opts.validate(val);
            if (errMsg) throw new Error(errMsg);
          }
          await fortressStore.upsertIntegrationSecret({
            integration: 'supabase',
            keyName: opts.keyName,
            label: opts.label,
            category: opts.category,
            valuePlain: val,
            isSecret: opts.isSecret,
            updatedByAdminId: req.currentUser!.id,
          });
          updatedKeys.push(opts.keyName);
        };

        await saveVaultField({
          keyName: 'SUPABASE_URL',
          label: 'Supabase Project URL',
          category: 'config',
          isSecret: false,
          raw: body.supabaseUrl,
          validate: (v) =>
            /^https?:\/\/[a-z0-9.-]+/i.test(v) ? null : 'Supabase URL must start with https://',
        });
        await saveVaultField({
          keyName: 'SUPABASE_SERVICE_ROLE_KEY',
          label: 'Supabase Service Role Key',
          category: 'token',
          isSecret: true,
          raw: body.serviceRoleKey,
        });
        await saveVaultField({
          keyName: 'SUPABASE_ANON_KEY',
          label: 'Supabase Anon / Publishable Key',
          category: 'credential',
          isSecret: true,
          raw: body.anonKey,
        });
        await saveVaultField({
          keyName: 'SUPABASE_DATABASE_URL',
          label: 'Supabase PostgreSQL Connection URL',
          category: 'credential',
          isSecret: true,
          raw: body.databaseUrl,
          validate: (v) =>
            /^postgres(?:ql)?:\/\//i.test(v)
              ? null
              : 'Supabase PostgreSQL URI must start with postgresql:// or postgres://',
        });
        await saveVaultField({
          keyName: 'NAERO_EDGE_LOADER_URL',
          label: 'Supabase Edge Loader URL',
          category: 'config',
          isSecret: false,
          raw: body.edgeLoaderUrl,
          validate: (v) =>
            /^https?:\/\/[a-z0-9.-]+/i.test(v) ? null : 'Edge Loader URL must start with https://',
        });
        await saveVaultField({
          keyName: 'SUPABASE_MEDIA_BUCKET',
          label: 'Supabase Media Storage Bucket',
          category: 'config',
          isSecret: false,
          raw: body.bucketName,
        });

        // Update runtime cache from newly saved values (if provided) and hydrate existing vault
        setSupabaseRuntimeVaultCache({
          ...(typeof body.supabaseUrl === 'string' && body.supabaseUrl.trim() && !isMaskedOrPlaceholderSecret(body.supabaseUrl)
            ? { supabaseUrl: body.supabaseUrl.trim() }
            : {}),
          ...(typeof body.serviceRoleKey === 'string' && body.serviceRoleKey.trim() && !isMaskedOrPlaceholderSecret(body.serviceRoleKey)
            ? { serviceRoleKey: body.serviceRoleKey.trim() }
            : {}),
          ...(typeof body.anonKey === 'string' && body.anonKey.trim() && !isMaskedOrPlaceholderSecret(body.anonKey)
            ? { anonKey: body.anonKey.trim() }
            : {}),
          ...(typeof body.databaseUrl === 'string' && body.databaseUrl.trim() && !isMaskedOrPlaceholderSecret(body.databaseUrl)
            ? { databaseUrl: body.databaseUrl.trim() }
            : {}),
          ...(typeof body.edgeLoaderUrl === 'string' && body.edgeLoaderUrl.trim() && !isMaskedOrPlaceholderSecret(body.edgeLoaderUrl)
            ? { edgeLoaderUrl: body.edgeLoaderUrl.trim() }
            : {}),
          ...(typeof body.bucketName === 'string' && body.bucketName.trim()
            ? { bucketName: body.bucketName.trim() }
            : {}),
        });
        await hydrateSupabaseRuntimeFromVault();

        const connectionTest = await testSupabaseConnection();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'supabase_settings',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            updatedKeys,
            databaseConnected: connectionTest.databaseConnected,
            restConnected: connectionTest.restConnected,
          },
        });

        res.json({
          saved: true,
          supabaseSettings: getSanitizedSupabaseSettingsSummary(),
          connectionTest,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to save Supabase settings.',
        });
      }
    }
  );

  router.post(
    '/settings/supabase/test',
    adminMutationLimiter,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        await hydrateSupabaseRuntimeFromVault();
        const result = await testSupabaseConnection();
        res.json(result);
      } catch (err) {
        res.status(500).json({
          configured: false,
          connected: false,
          checks: [],
          error: err instanceof Error ? err.message : 'Supabase connection test failed.',
        });
      }
    }
  );

  router.post(
    '/settings/supabase/sync',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await hydrateSupabaseRuntimeFromVault();
        const supaCfg = resolveSupabaseRuntimeConfig();
        if (!supaCfg.configured) {
          res.status(400).json({
            error: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first to sync with Supabase.',
          });
          return;
        }
        const [publishedLoader, loaderSettings] = await Promise.all([
          fortressStore.getPublishedLoader(),
          fortressStore.getLoaderSettings(),
        ]);
        const loaderSync = publishedLoader
          ? await syncLoaderVersionToSupabase(publishedLoader)
          : { synced: false, error: 'No published loader version found.' };
        const settingsSync = await syncLoaderSettingsToSupabase(loaderSettings);
        const mediaSync = await syncAllLocalMediaToSupabaseStorage();

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'supabase_sync',
          targetId: supaCfg.projectRef || 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            loaderSynced: loaderSync.synced,
            settingsSynced: settingsSync.synced,
            mediaSynced: mediaSync.synced,
            mediaFailed: mediaSync.failed,
          },
        });

        res.json({
          ok: true,
          loaderSync,
          settingsSync,
          mediaSync,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to sync assets to Supabase.',
        });
      }
    }
  );

  router.get('/settings/supabase/schema', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const schemaPath = path.resolve(process.cwd(), 'supabase', 'schema.sql');
      const sqlText = fs.readFileSync(schemaPath, 'utf8');
      res.json({
        filePath: 'supabase/schema.sql',
        sql: sqlText,
      });
    } catch (err) {
      console.error('Supabase schema read error:', err);
      res.status(500).json({ error: 'Unable to read supabase/schema.sql.' });
    }
  });

  router.get('/secrets', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const integration =
        typeof req.query.integration === 'string'
          ? (req.query.integration as IntegrationProvider)
          : undefined;
      const secrets = await fortressStore.listIntegrationSecrets(integration);
      res.json({ secrets });
    } catch (err) {
      console.error('Fortress list secrets error:', err);
      res.status(500).json({ error: 'Unable to list encrypted integration secrets.' });
    }
  });

  router.put(
    '/secrets',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const validProviders: IntegrationProvider[] = [
          'lootlabs',
          'discord',
          'telegram',
          'resend',
          'supabase',
          'database',
          'custom',
        ];
        const rawIntegration = typeof body.integration === 'string' ? body.integration.trim() : '';
        if (!validProviders.includes(rawIntegration as IntegrationProvider)) {
          res.status(400).json({ error: 'Invalid integration provider.' });
          return;
        }
        const integration = rawIntegration as IntegrationProvider;
        const keyName =
          typeof body.keyName === 'string'
            ? body.keyName.trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, '_').slice(0, 64)
            : '';
        if (!keyName) {
          res.status(400).json({ error: 'Secret key name is required.' });
          return;
        }

        const value = typeof body.value === 'string' ? body.value.trim() : '';
        if (!value || isMaskedOrPlaceholderSecret(value)) {
          res.status(400).json({
            error:
              'Enter a real secret or configuration value (blank or masked values cannot overwrite saved secrets).',
          });
          return;
        }

        const label =
          typeof body.label === 'string' && body.label.trim()
            ? body.label.trim().slice(0, 96)
            : keyName;
        const category =
          typeof body.category === 'string' && body.category.trim()
            ? body.category.trim().slice(0, 32)
            : 'credential';
        const isSecret = typeof body.isSecret === 'boolean' ? body.isSecret : true;

        const saved = await fortressStore.upsertIntegrationSecret({
          integration,
          keyName,
          label,
          category,
          valuePlain: value,
          isSecret,
          updatedByAdminId: req.currentUser!.id,
        });
        if (!saved) {
          res.status(400).json({
            error:
              'Enter a real secret or configuration value (blank or masked values cannot overwrite saved secrets).',
          });
          return;
        }

        if (integration === 'lootlabs') {
          if (keyName === 'LOOTLABS_API_TOKEN') {
            await fortressStore.updateLootlabsSettings({
              apiTokenPlain: value,
              updatedByAdminId: req.currentUser!.id,
            });
          } else if (keyName === 'LOOTLABS_ANTI_BYPASS_TOKEN') {
            await fortressStore.updateLootlabsSettings({
              antiBypassTokenPlain: value,
              updatedByAdminId: req.currentUser!.id,
            });
          } else if (keyName === 'LOOTLABS_POSTBACK_SECRET') {
            await fortressStore.updateLootlabsSettings({
              postbackSecretPlain: value,
              updatedByAdminId: req.currentUser!.id,
            });
          }
        } else if (integration === 'supabase') {
          setSupabaseRuntimeVaultCache({
            ...(keyName === 'SUPABASE_URL' ? { supabaseUrl: value } : {}),
            ...(keyName === 'SUPABASE_SERVICE_ROLE_KEY' ? { serviceRoleKey: value } : {}),
            ...(keyName === 'SUPABASE_ANON_KEY' ? { anonKey: value } : {}),
            ...(keyName === 'SUPABASE_DATABASE_URL' ? { databaseUrl: value } : {}),
            ...(keyName === 'NAERO_EDGE_LOADER_URL' ? { edgeLoaderUrl: value } : {}),
            ...(keyName === 'SUPABASE_MEDIA_BUCKET' ? { bucketName: value } : {}),
          });
          await hydrateSupabaseRuntimeFromVault();
          await testSupabaseConnection().catch(() => null);
        } else if (
          integration === 'resend' ||
          integration === 'database' ||
          integration === 'custom'
        ) {
          await fortressStore.recordIntegrationStatus(integration, {
            configured: true,
            connected: true,
            statusMessage: `Credential ${keyName} saved in encrypted vault`,
          });
        }

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'integration_secret',
          targetId: saved.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { integration, keyName, isSecret },
        });

        res.json({ saved: true, secret: saved });
      } catch (err) {
        console.error('Fortress upsert secret error:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to store integration secret.',
        });
      }
    }
  );

  router.delete(
    '/secrets/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const deleted = await fortressStore.deleteIntegrationSecretById(req.params.id);
        if (!deleted) {
          res.status(404).json({ error: 'Integration secret entry not found.' });
          return;
        }
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'integration_secret',
          targetId: req.params.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'secret_deleted' },
        });
        res.json({ deleted: true, id: req.params.id });
      } catch (err) {
        console.error('Fortress delete secret error:', err);
        res.status(500).json({ error: 'Unable to delete integration secret.' });
      }
    }
  );

  router.post(
    '/settings/backup/export',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const snapshot = await fortressStore.exportConfigurationBackup();
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'configuration_backup',
          targetId: 'export',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            loaderVersionCount: snapshot.loaderVersions.length,
            secretCount: snapshot.vaultMetadata.length,
          },
        });
        res.json({ snapshot });
      } catch (err) {
        console.error('Fortress backup export error:', err);
        res.status(500).json({ error: 'Unable to export configuration backup.' });
      }
    }
  );

  router.post(
    '/settings/backup/restore',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const snapshot = req.body?.snapshot ?? req.body;
        if (!snapshot || typeof snapshot !== 'object') {
          res.status(400).json({ error: 'Provide a valid Naero configuration backup JSON payload.' });
          return;
        }
        const summary = await fortressStore.restoreConfigurationBackup(
          snapshot as Record<string, unknown>,
          req.currentUser!.id
        );
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'configuration_backup',
          targetId: 'restore',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: summary,
        });
        res.json({ ok: true, summary });
      } catch (err) {
        console.error('Fortress backup restore error:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to restore configuration backup.',
        });
      }
    }
  );

  // ---------------- SUPPORT RESEND INBOX (ADMIN ONLY) ----------------
  router.get('/support/config', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const config = await fortressStore.getSupportEmailConfig();
      res.json({ config });
    } catch (err) {
      console.error('Fortress get support config error:', err);
      res.status(500).json({ error: 'Unable to load Support Inbox settings.' });
    }
  });

  router.put(
    '/support/config',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const fromEmail = typeof body.fromEmail === 'string' ? body.fromEmail.trim() : undefined;
        const replyTo = typeof body.replyTo === 'string' ? body.replyTo.trim() : undefined;
        const fromName = typeof body.fromName === 'string' ? body.fromName.trim() : undefined;
        const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined;

        if (fromEmail && !validateEmailFormat(fromEmail)) {
          res.status(400).json({ error: 'Enter a valid Support From email address.' });
          return;
        }
        if (replyTo && !validateEmailFormat(replyTo)) {
          res.status(400).json({ error: 'Enter a valid Reply-To email address.' });
          return;
        }

        const config = await fortressStore.saveSupportEmailConfig(
          { apiKey, fromEmail, fromName, replyTo },
          req.currentUser!.id
        );

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'support_email_config',
          targetId: 'default',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            fromEmail: config.fromEmail,
            fromName: config.fromName,
            hasReplyTo: Boolean(config.replyTo),
            apiKeyUpdated: Boolean(apiKey && !isMaskedOrPlaceholderSecret(apiKey)),
          },
        });

        res.json({ saved: true, config });
      } catch (err) {
        console.error('Fortress save support config error:', err);
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to save Support Inbox settings.',
        });
      }
    }
  );

  router.get('/support/users', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const [users, sessions] = await Promise.all([
        fortressStore.listUsersAdmin(search),
        dbStore.listActiveSessionsForAdmin(),
      ]);
      const sessionCounts = new Map<string, number>();
      for (const s of sessions) {
        sessionCounts.set(s.userId, (sessionCounts.get(s.userId) ?? 0) + 1);
      }
      const recipients = users
        .map((u) => ({
          id: u.id,
          username: u.username,
          email: u.email,
          emailVerified: u.emailVerified,
          role: u.role,
          status: u.status,
          activeSessionCount: sessionCounts.get(u.id) ?? 0,
          lastActiveAt: u.lastActiveAt,
          createdAt: u.createdAt,
        }))
        .sort((a, b) => {
          if (b.activeSessionCount !== a.activeSessionCount) {
            return b.activeSessionCount - a.activeSessionCount;
          }
          const ta = a.lastActiveAt ? new Date(a.lastActiveAt).getTime() : 0;
          const tb = b.lastActiveAt ? new Date(b.lastActiveAt).getTime() : 0;
          return tb - ta;
        });
      res.json({ users: recipients });
    } catch (err) {
      console.error('Fortress support recipients error:', err);
      res.status(500).json({ error: 'Unable to load recipient accounts.' });
    }
  });

  router.get('/support/emails', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const emails = await fortressStore.listSupportEmails(limit);
      res.json({ emails });
    } catch (err) {
      console.error('Fortress list support emails error:', err);
      res.status(500).json({ error: 'Unable to load sent support emails.' });
    }
  });

  router.post(
    '/support/send-email',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const recipientUserId =
          typeof body.recipientUserId === 'string' && body.recipientUserId.trim()
            ? body.recipientUserId.trim()
            : null;
        let recipientEmail =
          typeof body.recipientEmail === 'string' ? body.recipientEmail.trim().toLowerCase() : '';
        let recipientUsername: string | null = null;

        if (recipientUserId) {
          const target = await dbStore.findUserById(recipientUserId);
          if (!target) {
            res.status(404).json({ error: 'Selected user account was not found.' });
            return;
          }
          recipientEmail = target.email.trim().toLowerCase();
          recipientUsername = target.displayUsername;
        }

        if (!recipientEmail || !validateEmailFormat(recipientEmail)) {
          res.status(400).json({ error: 'Select a valid user or enter a valid recipient email.' });
          return;
        }

        const category = (typeof body.category === 'string' ? body.category.trim() : 'SUPPORT')
          .toUpperCase()
          .slice(0, 40) || 'SUPPORT';
        const headline = typeof body.headline === 'string' ? body.headline.trim().slice(0, 140) : '';
        const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 500) : '';
        const messageLabel =
          (typeof body.messageLabel === 'string' ? body.messageLabel.trim() : 'MESSAGE')
            .toUpperCase()
            .slice(0, 48) || 'MESSAGE';
        const messageBody =
          typeof body.messageBody === 'string' ? body.messageBody.trim().slice(0, 4000) : '';
        const noteLabel =
          (typeof body.noteLabel === 'string' ? body.noteLabel.trim() : 'NOTE FROM THE TEAM')
            .toUpperCase()
            .slice(0, 48) || 'NOTE FROM THE TEAM';
        const noteBody =
          typeof body.noteBody === 'string' ? body.noteBody.trim().slice(0, 2000) : '';

        if (!headline) {
          res.status(400).json({ error: 'Email headline / subject is required.' });
          return;
        }
        if (!messageBody) {
          res.status(400).json({ error: 'Primary message content is required.' });
          return;
        }

        const [cfg, dedicatedApiKey] = await Promise.all([
          fortressStore.getSupportEmailConfig(),
          fortressStore.getUnsealedIntegrationSecret('resend', 'SUPPORT_RESEND_API_KEY'),
        ]);

        const sendResult = await sendSupportEmail({
          to: recipientEmail,
          recipientUsername,
          apiKey: dedicatedApiKey,
          fromEmail: cfg.fromEmail,
          fromName: cfg.fromName,
          replyTo: cfg.replyTo || null,
          category,
          headline,
          summary,
          messageLabel,
          messageBody,
          noteLabel: noteBody ? noteLabel : null,
          noteBody: noteBody || null,
        });

        const status: 'sent' | 'failed' | 'preview' = sendResult.sent
          ? 'sent'
          : sendResult.provider === 'preview'
            ? 'preview'
            : 'failed';

        const record = await fortressStore.recordSupportEmail({
          recipientUserId,
          recipientEmail,
          recipientUsername,
          fromEmail: sendResult.resolvedFrom,
          replyToEmail: cfg.replyTo || null,
          category,
          subject: headline,
          summary,
          messageLabel,
          messageBody,
          noteLabel: noteBody ? noteLabel : null,
          noteBody: noteBody || null,
          provider: sendResult.provider,
          status,
          providerMessageId: sendResult.messageId ?? null,
          errorMessage: sendResult.error ?? null,
          sentByAdminId: req.currentUser!.id,
          sentByLabel: req.currentUser!.displayUsername,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'support_email',
          targetId: record.id,
          result: sendResult.sent ? 'success' : status === 'preview' ? 'success' : 'failure',
          ipAddress: getClientIp(req),
          metadata: {
            recipientEmail,
            category,
            subject: headline,
            provider: sendResult.provider,
            status,
            sent: sendResult.sent,
          },
        });

        if (!sendResult.sent && sendResult.provider === 'resend') {
          res.status(502).json({
            ok: false,
            status,
            error: sendResult.error || 'Resend rejected the support email.',
            record,
          });
          return;
        }

        res.status(sendResult.sent ? 200 : 202).json({
          ok: sendResult.sent,
          status,
          provider: sendResult.provider,
          messageId: sendResult.messageId ?? null,
          ...(sendResult.error ? { warning: sendResult.error } : {}),
          record,
        });
      } catch (err) {
        console.error('Fortress send support email error:', err);
        res.status(500).json({ error: 'Unable to send support email right now.' });
      }
    }
  );

  // ---------------- RAW LUA / TEXT HOSTING (CUSTOM SLUGS) ----------------
  const HOSTED_SCRIPT_MAX_BYTES = 20 * 1024 * 1024;
  const HOSTED_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

  const normalizeHostedSlug = (raw: string): string =>
    raw
      .trim()
      .toLowerCase()
      .replace(/\.(lua|luau|txt)$/i, '')
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);

  const resolveHostedOrigin = (req: AuthenticatedRequest): string => {
    const fwdHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '') ||
      req.get('host') ||
      '';
    const fwdProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : req.protocol || 'https';
    const isLocalHost =
      !fwdHost ||
      fwdHost.startsWith('localhost') ||
      fwdHost.startsWith('127.0.0.1') ||
      fwdHost.startsWith('0.0.0.0');
    const railwayDomain = (process.env['RAILWAY_PUBLIC_DOMAIN'] || '').trim();
    if (!isLocalHost) {
      return `${fwdProto === 'http' ? 'http' : 'https'}://${fwdHost}`;
    }
    if (railwayDomain) {
      return `https://${railwayDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
    }
    if (fwdHost) {
      return `${fwdProto === 'https' ? 'https' : 'http'}://${fwdHost}`;
    }
    return 'https://naero.cyou';
  };

  const formatHostedScriptMeta = (
    req: AuthenticatedRequest,
    item: {
      id: string;
      slug: string;
      title: string;
      description: string | null;
      contentType: string;
      enabled: boolean;
      isProtected: boolean;
      isObfuscated: boolean;
      sizeBytes: number;
      checksum: string;
      hitCount: number;
      lastAccessedAt: Date | null;
      authorLabel: string;
      createdAt: Date;
      updatedAt: Date;
    }
  ) => {
    const origin = resolveHostedOrigin(req);
    const rawUrl = `${origin}/raw/${encodeURIComponent(item.slug)}`;
    return {
      id: item.id,
      slug: item.slug,
      title: item.title,
      description: item.description,
      contentType: item.contentType,
      enabled: item.enabled,
      isProtected: Boolean(item.isProtected),
      isObfuscated: Boolean(item.isObfuscated),
      sizeBytes: item.sizeBytes,
      checksum: item.checksum,
      hitCount: item.hitCount,
      lastAccessedAt: item.lastAccessedAt ? item.lastAccessedAt.toISOString() : null,
      authorLabel: item.authorLabel,
      rawUrl,
      loadstring: `loadstring(game:HttpGet("${rawUrl}"))()`,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  };

  router.get('/hosting', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const items = await fortressStore.listHostedScripts();
      const origin = resolveHostedOrigin(req);
      res.json({
        origin,
        items: items.map((item) => formatHostedScriptMeta(req, item)),
      });
    } catch (err) {
      console.error('Fortress hosting list error:', err);
      res.status(500).json({ error: 'Unable to load hosted scripts.' });
    }
  });

  router.get('/hosting/:id', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const item = await fortressStore.getHostedScriptById(String(req.params.id || ''));
      if (!item) {
        res.status(404).json({ error: 'Hosted script not found.' });
        return;
      }
      res.json({
        item: {
          ...formatHostedScriptMeta(req, item),
          content: item.content,
        },
      });
    } catch (err) {
      console.error('Fortress hosting get error:', err);
      res.status(500).json({ error: 'Unable to load hosted script.' });
    }
  });

  router.post(
    '/hosting',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const rawSlug = typeof req.body?.slug === 'string' ? req.body.slug : '';
        const slug = normalizeHostedSlug(rawSlug);
        if (!HOSTED_SLUG_RE.test(slug)) {
          res.status(400).json({
            error: 'Slug must be 2–64 characters using lowercase letters, numbers, hyphens, or underscores.',
          });
          return;
        }

        const content = typeof req.body?.content === 'string' ? req.body.content : '';
        if (!content.trim()) {
          res.status(400).json({ error: 'Script or text content cannot be empty.' });
          return;
        }
        if (Buffer.byteLength(content, 'utf8') > HOSTED_SCRIPT_MAX_BYTES) {
          res.status(400).json({ error: 'Hosted script exceeds the 20 MB size limit.' });
          return;
        }

        const existing = await fortressStore.getHostedScriptBySlug(slug);
        if (existing) {
          res.status(409).json({ error: `Slug "${slug}" is already in use. Pick a different slug.` });
          return;
        }

        const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const title = (rawTitle || slug).slice(0, 80);
        const description =
          typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 240) : null;
        const enabled = req.body?.enabled !== false;
        const isProtected = req.body?.isProtected === true;
        const isObfuscated = req.body?.isObfuscated === true;

        const created = await fortressStore.createHostedScript({
          slug,
          title,
          description,
          content,
          contentType: 'text/plain; charset=utf-8',
          enabled,
          isProtected,
          isObfuscated,
          authorId: req.currentUser!.id,
          authorLabel: req.currentUser!.displayUsername,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'hosted_script',
          targetId: created.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'hosted_script_created',
            slug: created.slug,
            sizeBytes: created.sizeBytes,
            isProtected: created.isProtected,
            isObfuscated: created.isObfuscated,
          },
        });

        res.status(201).json({
          item: {
            ...formatHostedScriptMeta(req, created),
            content: created.content,
          },
        });
      } catch (err) {
        console.error('Fortress hosting create error:', err);
        res.status(500).json({ error: 'Unable to create hosted script.' });
      }
    }
  );

  router.put(
    '/hosting/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const existing = await fortressStore.getHostedScriptById(id);
        if (!existing) {
          res.status(404).json({ error: 'Hosted script not found.' });
          return;
        }

        let nextSlug = existing.slug;
        if (typeof req.body?.slug === 'string') {
          const normalized = normalizeHostedSlug(req.body.slug);
          if (!HOSTED_SLUG_RE.test(normalized)) {
            res.status(400).json({
              error: 'Slug must be 2–64 characters using lowercase letters, numbers, hyphens, or underscores.',
            });
            return;
          }
          if (normalized !== existing.slug) {
            const clash = await fortressStore.getHostedScriptBySlug(normalized);
            if (clash && clash.id !== existing.id) {
              res.status(409).json({
                error: `Slug "${normalized}" is already in use. Pick a different slug.`,
              });
              return;
            }
          }
          nextSlug = normalized;
        }

        let nextContent = existing.content;
        if (typeof req.body?.content === 'string') {
          if (!req.body.content.trim()) {
            res.status(400).json({ error: 'Script or text content cannot be empty.' });
            return;
          }
          if (Buffer.byteLength(req.body.content, 'utf8') > HOSTED_SCRIPT_MAX_BYTES) {
            res.status(400).json({ error: 'Hosted script exceeds the 20 MB size limit.' });
            return;
          }
          nextContent = req.body.content;
        }

        const nextTitle =
          typeof req.body?.title === 'string' && req.body.title.trim()
            ? req.body.title.trim().slice(0, 80)
            : existing.title;
        const nextDescription =
          typeof req.body?.description === 'string'
            ? req.body.description.trim().slice(0, 240)
            : existing.description;
        const nextEnabled =
          typeof req.body?.enabled === 'boolean' ? req.body.enabled : existing.enabled;
        const nextIsProtected =
          typeof req.body?.isProtected === 'boolean' ? req.body.isProtected : existing.isProtected;
        const nextIsObfuscated =
          typeof req.body?.isObfuscated === 'boolean' ? req.body.isObfuscated : existing.isObfuscated;

        const updated = await fortressStore.updateHostedScript(id, {
          slug: nextSlug,
          title: nextTitle,
          description: nextDescription,
          content: nextContent,
          enabled: nextEnabled,
          isProtected: nextIsProtected,
          isObfuscated: nextIsObfuscated,
        });

        if (!updated) {
          res.status(404).json({ error: 'Hosted script not found.' });
          return;
        }

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'hosted_script',
          targetId: updated.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'hosted_script_updated',
            slug: updated.slug,
            enabled: updated.enabled,
            isProtected: updated.isProtected,
            isObfuscated: updated.isObfuscated,
          },
        });

        res.json({
          item: {
            ...formatHostedScriptMeta(req, updated),
            content: updated.content,
          },
        });
      } catch (err) {
        console.error('Fortress hosting update error:', err);
        res.status(500).json({ error: 'Unable to update hosted script.' });
      }
    }
  );

  router.delete(
    '/hosting/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const existing = await fortressStore.getHostedScriptById(id);
        if (!existing) {
          res.status(404).json({ error: 'Hosted script not found.' });
          return;
        }
        await fortressStore.deleteHostedScript(id);
        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'hosted_script',
          targetId: id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: { action: 'hosted_script_deleted', slug: existing.slug },
        });
        res.json({ deleted: true, id });
      } catch (err) {
        console.error('Fortress hosting delete error:', err);
        res.status(500).json({ error: 'Unable to delete hosted script.' });
      }
    }
  );

  // Per-Game (/api/<slug>) & Tools Directory (/api/tools/<slug>) Loader Endpoints
  const resolveGameLoaderOrigin = (req: AuthenticatedRequest): string => {
    const fwdHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '') || req.get('host') || '';
    const fwdProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : req.protocol || 'https';
    const isLocalHost =
      !fwdHost ||
      fwdHost.startsWith('localhost') ||
      fwdHost.startsWith('127.0.0.1') ||
      fwdHost.startsWith('0.0.0.0');
    const railwayDomain = (process.env['RAILWAY_PUBLIC_DOMAIN'] || '').trim();
    if (!isLocalHost) return `${fwdProto === 'http' ? 'http' : 'https'}://${fwdHost}`;
    if (railwayDomain) return `https://${railwayDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
    return 'https://naero.cyou';
  };

  router.get('/game-loaders', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const origin = resolveGameLoaderOrigin(req);
      const mapSpec = async (spec: (typeof ALL_LOADER_ENDPOINTS)[number]) => {
        const stored = await fortressStore.getHostedScriptBySlug(spec.storageSlug);
        const fullUrl = `${origin}${spec.routePath}`;
        return {
          id: spec.id,
          kind: spec.kind,
          name: spec.name,
          slug: spec.slug,
          aliases: spec.aliases,
          routePath: spec.routePath,
          fullUrl,
          loadstring: `loadstring(game:HttpGet("${fullUrl}"))()`,
          placeId: spec.placeId,
          category: spec.category,
          description: spec.description,
          enabled: stored ? stored.enabled !== false : true,
          isProtected: stored ? stored.isProtected !== false : true,
          isObfuscated: stored ? Boolean(stored.isObfuscated) : false,
          sizeBytes: stored ? stored.sizeBytes : Buffer.byteLength(spec.starterLua, 'utf8'),
          checksum: stored ? stored.checksum : 'starter',
          hitCount: stored ? stored.hitCount : 0,
          hasCustomScript: Boolean(stored),
          updatedAt: stored ? stored.updatedAt : null,
        };
      };

      const [games, tools] = await Promise.all([
        Promise.all(GAME_LOADER_ENDPOINTS.map(mapSpec)),
        Promise.all(TOOL_LOADER_ENDPOINTS.map(mapSpec)),
      ]);

      res.json({ origin, games, tools });
    } catch (err) {
      console.error('Fortress game-loaders list error:', err);
      res.status(500).json({ error: 'Unable to load game and tool loader endpoints.' });
    }
  });

  router.get('/game-loaders/:id', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const spec = findLoaderEndpointById(String(req.params.id || ''));
      if (!spec) {
        res.status(404).json({ error: 'Loader endpoint not found.' });
        return;
      }
      const origin = resolveGameLoaderOrigin(req);
      const stored = await fortressStore.getHostedScriptBySlug(spec.storageSlug);
      const fullUrl = `${origin}${spec.routePath}`;
      res.json({
        item: {
          id: spec.id,
          kind: spec.kind,
          name: spec.name,
          slug: spec.slug,
          aliases: spec.aliases,
          routePath: spec.routePath,
          fullUrl,
          loadstring: `loadstring(game:HttpGet("${fullUrl}"))()`,
          placeId: spec.placeId,
          category: spec.category,
          description: spec.description,
          enabled: stored ? stored.enabled !== false : true,
          isProtected: stored ? stored.isProtected !== false : true,
          isObfuscated: stored ? Boolean(stored.isObfuscated) : false,
          content: stored?.content ?? spec.starterLua,
          sizeBytes: stored ? stored.sizeBytes : Buffer.byteLength(spec.starterLua, 'utf8'),
          checksum: stored ? stored.checksum : 'starter',
          hitCount: stored ? stored.hitCount : 0,
          hasCustomScript: Boolean(stored),
          updatedAt: stored ? stored.updatedAt : null,
        },
      });
    } catch (err) {
      console.error('Fortress game-loaders detail error:', err);
      res.status(500).json({ error: 'Unable to load endpoint script.' });
    }
  });

  router.put(
    '/game-loaders/:id',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const spec = findLoaderEndpointById(String(req.params.id || ''));
        if (!spec) {
          res.status(404).json({ error: 'Loader endpoint not found.' });
          return;
        }
        const content = typeof req.body?.content === 'string' ? req.body.content : '';
        if (!content.trim()) {
          res.status(400).json({ error: 'Script content cannot be empty.' });
          return;
        }
        if (Buffer.byteLength(content, 'utf8') > HOSTED_SCRIPT_MAX_BYTES) {
          res.status(400).json({ error: 'Script exceeds the 20 MB size limit.' });
          return;
        }

        const existing = await fortressStore.getHostedScriptBySlug(spec.storageSlug);
        const enabled =
          typeof req.body?.enabled === 'boolean'
            ? req.body.enabled
            : existing
              ? existing.enabled
              : true;
        const isProtected =
          typeof req.body?.isProtected === 'boolean'
            ? req.body.isProtected
            : existing
              ? existing.isProtected
              : true;
        const isObfuscated =
          typeof req.body?.isObfuscated === 'boolean'
            ? req.body.isObfuscated
            : existing
              ? existing.isObfuscated
              : false;

        const saved = existing
          ? await fortressStore.updateHostedScript(existing.id, {
              title: spec.name,
              description: `${spec.kind === 'tool' ? 'Tool' : 'Game'} loader at ${spec.routePath}`,
              content,
              enabled,
              isProtected,
              isObfuscated,
            })
          : await fortressStore.createHostedScript({
              slug: spec.storageSlug,
              title: spec.name,
              description: `${spec.kind === 'tool' ? 'Tool' : 'Game'} loader at ${spec.routePath}`,
              content,
              contentType: 'text/plain; charset=utf-8',
              enabled,
              isProtected,
              isObfuscated,
              authorId: req.currentUser!.id,
              authorLabel: req.currentUser!.displayUsername,
            });

        if (!saved) {
          res.status(500).json({ error: 'Unable to save loader script.' });
          return;
        }

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: spec.kind === 'tool' ? 'tool_loader' : 'game_loader',
          targetId: spec.id,
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            action: 'endpoint_loader_saved',
            routePath: spec.routePath,
            enabled: saved.enabled,
            isProtected: saved.isProtected,
            isObfuscated: saved.isObfuscated,
            sizeBytes: saved.sizeBytes,
          },
        });

        const origin = resolveGameLoaderOrigin(req);
        const fullUrl = `${origin}${spec.routePath}`;
        res.json({
          item: {
            id: spec.id,
            kind: spec.kind,
            name: spec.name,
            slug: spec.slug,
            aliases: spec.aliases,
            routePath: spec.routePath,
            fullUrl,
            loadstring: `loadstring(game:HttpGet("${fullUrl}"))()`,
            placeId: spec.placeId,
            category: spec.category,
            description: spec.description,
            enabled: saved.enabled,
            isProtected: saved.isProtected,
            isObfuscated: saved.isObfuscated,
            content: saved.content,
            sizeBytes: saved.sizeBytes,
            checksum: saved.checksum,
            hitCount: saved.hitCount,
            hasCustomScript: true,
            updatedAt: saved.updatedAt,
          },
        });
      } catch (err) {
        console.error('Fortress game-loaders save error:', err);
        res.status(500).json({ error: 'Unable to save endpoint loader script.' });
      }
    }
  );

  router.get('/get-key-config', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [plans, providers, raw] = await Promise.all([
        fortressStore.listAccessPlans(false),
        fortressStore.getVerificationProvidersSummary(),
        fortressStore.getUnsealedIntegrationSecret('ui', 'GET_KEY_LINK_CONFIG').catch(() => null),
      ]);
      let saved: Record<string, unknown> | null = null;
      if (raw) {
        try {
          saved = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          saved = null;
        }
      }
      const provRaw =
        saved && typeof saved.preferredProvider === 'string'
          ? saved.preferredProvider.trim().toLowerCase()
          : '';
      const preferredProvider =
        provRaw === 'lootlabs' || provRaw === 'linkvertise' || provRaw === 'workink'
          ? provRaw
          : providers.find((p) => p.enabled)?.id ?? 'lootlabs';

      const defaultPlan = plans.find((p) => p.enabled) ?? plans[0] ?? null;
      const savedPlan =
        (saved && typeof saved.preferredPlanId === 'string'
          ? plans.find((p) => p.id === saved!.preferredPlanId)
          : null) ??
        (saved && typeof saved.preferredPlanSlug === 'string'
          ? plans.find((p) => p.slug === saved!.preferredPlanSlug)
          : null) ??
        defaultPlan;

      const config = {
        preferredProvider,
        preferredPlanId: savedPlan?.id ?? '',
        preferredPlanSlug: savedPlan?.slug ?? '24h',
        preferredDurationHours: savedPlan?.durationHours ?? 24,
        autoStart: saved ? saved.autoStart !== false : true,
        autoLaunch: saved ? Boolean(saved.autoLaunch) : false,
        buttonLabel:
          saved && typeof saved.buttonLabel === 'string' && saved.buttonLabel.trim()
            ? saved.buttonLabel.trim().slice(0, 64)
            : 'Get Key',
        description:
          saved && typeof saved.description === 'string' && saved.description.trim()
            ? saved.description.trim().slice(0, 200)
            : 'Complete a quick verification to unlock your key.',
      };

      res.json({
        config,
        plans,
        providers,
        origin: getAuthBaseUrl(req).replace(/\/+$/, ''),
      });
    } catch (err) {
      console.error('Fortress get-key-config read error:', err);
      res.status(500).json({ error: 'Unable to load key link settings.' });
    }
  });

  router.put(
    '/get-key-config',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const rawProv =
          typeof body.preferredProvider === 'string'
            ? body.preferredProvider.trim().toLowerCase()
            : '';
        if (rawProv !== 'lootlabs' && rawProv !== 'linkvertise' && rawProv !== 'workink') {
          res.status(400).json({ error: 'Choose a valid verification provider.' });
          return;
        }

        const plans = await fortressStore.listAccessPlans(false);
        const requestedPlanId =
          typeof body.preferredPlanId === 'string' ? body.preferredPlanId.trim() : '';
        const requestedSlug =
          typeof body.preferredPlanSlug === 'string' ? body.preferredPlanSlug.trim().toLowerCase() : '';
        const matchedPlan =
          (requestedPlanId ? plans.find((p) => p.id === requestedPlanId) : null) ??
          (requestedSlug ? plans.find((p) => p.slug.toLowerCase() === requestedSlug) : null) ??
          plans.find((p) => p.enabled) ??
          plans[0] ??
          null;

        const buttonLabel =
          typeof body.buttonLabel === 'string' && body.buttonLabel.trim()
            ? body.buttonLabel.trim().slice(0, 64)
            : 'Get Key';
        const description =
          typeof body.description === 'string' && body.description.trim()
            ? body.description.trim().slice(0, 200)
            : 'Complete a quick verification to unlock your key.';

        const nextConfig = {
          preferredProvider: rawProv,
          preferredPlanId: matchedPlan?.id ?? '',
          preferredPlanSlug: matchedPlan?.slug ?? '24h',
          preferredDurationHours: matchedPlan?.durationHours ?? 24,
          autoStart: body.autoStart !== false,
          autoLaunch: Boolean(body.autoLaunch),
          buttonLabel,
          description,
        };

        await fortressStore.upsertIntegrationSecret({
          integration: 'ui',
          keyName: 'GET_KEY_LINK_CONFIG',
          label: 'Get Key Link Defaults',
          category: 'ui',
          valuePlain: JSON.stringify(nextConfig),
          isSecret: false,
          updatedByAdminId: req.currentUser!.id,
        });

        await fortressStore.recordAuditLog({
          eventType: 'admin_settings_changed',
          actorType: 'admin',
          actorId: req.currentUser!.id,
          actorLabel: req.currentUser!.displayUsername,
          targetType: 'app_settings',
          targetId: 'get_key_link_config',
          result: 'success',
          ipAddress: getClientIp(req),
          metadata: {
            preferredProvider: nextConfig.preferredProvider,
            preferredPlanSlug: nextConfig.preferredPlanSlug,
            autoStart: nextConfig.autoStart,
            autoLaunch: nextConfig.autoLaunch,
          },
        });

        res.json({ saved: true, config: nextConfig });
      } catch (err) {
        console.error('Fortress get-key-config save error:', err);
        res.status(500).json({ error: 'Unable to save key link settings.' });
      }
    }
  );

  registerRbxBridgeAdminRoutes(router, adminMutationLimiter);
  registerRbxBridgeEditorRoutes(router, adminMutationLimiter);

  return router;
}
