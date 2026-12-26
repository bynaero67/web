import express, { type Response } from 'express';
import {
  createRateLimiter,
  requireAdminMiddleware,
  verifyMutationOrigin,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  PASTE_MAX_BYTES,
  computePasteExpiresAt,
  detectPasteLanguage,
  isValidPasteExpiration,
  isValidPasteLanguage,
  isValidPasteVisibility,
  sanitizePasteTitle,
  type PasteLanguageId,
  type PasteVisibility,
} from './pastebin.ts';
import { pastebinStore } from '../db/pastebin-store.ts';

function getUserAvatarUrl(req: AuthenticatedRequest): string | null {
  const user = req.currentUser as { discordProfile?: { avatarUrl?: string | null } | null } | null;
  return user?.discordProfile?.avatarUrl ?? null;
}

function resolveAuthorLabel(req: AuthenticatedRequest): string {
  return req.currentUser?.displayUsername || req.currentUser?.username || 'Member';
}

function validateSafeIdentifier(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(trimmed)) return null;
  return trimmed;
}

export function createPastebinRouter() {
  const router = express.Router();

  const createLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    keyPrefix: 'paste-create',
  });
  const updateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 45,
    keyPrefix: 'paste-update',
  });
  const reportLimiter = createRateLimiter({
    windowMs: 60 * 60_000,
    max: 12,
    keyPrefix: 'paste-report',
  });
  const copyLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 90,
    keyPrefix: 'paste-copy',
  });

  // Public paste explorer (Fortress admin only)
  router.get('/public', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
      const rawLang = typeof req.query.language === 'string' ? req.query.language : 'all';
      const language: PasteLanguageId | 'all' = isValidPasteLanguage(rawLang) ? rawLang : 'all';
      const rawSort = typeof req.query.sort === 'string' ? req.query.sort : 'recent';
      const sort =
        rawSort === 'trending' || rawSort === 'views' || rawSort === 'recent' ? rawSort : 'recent';
      const rawLimit = Number(req.query.limit);
      const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.round(rawLimit))) : 50;

      const result = await pastebinStore.listPublicPastes({ query: q, language, sort, limit });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      console.error('[Naero Pastebin] Public list error:', err);
      res.status(500).json({ error: 'Unable to load public pastes right now.' });
    }
  });

  // Fortress admin paste library
  router.get('/', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
      const rawVis = typeof req.query.visibility === 'string' ? req.query.visibility : 'all';
      const visibility: PasteVisibility | 'all' = isValidPasteVisibility(rawVis) ? rawVis : 'all';
      const rawSort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
      const sort =
        rawSort === 'oldest' || rawSort === 'az' || rawSort === 'updated' || rawSort === 'newest'
          ? rawSort
          : 'newest';

      const result = await pastebinStore.listUserPastes({
        userId: req.currentUser!.id,
        query: q,
        visibility,
        sort,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      console.error('[Naero Pastebin] User list error:', err);
      res.status(500).json({ error: 'Unable to load your pastes right now.' });
    }
  });

  // Create a new paste
  router.post(
    '/',
    verifyMutationOrigin,
    requireAdminMiddleware,
    createLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const content = typeof body.content === 'string' ? body.content : '';
        if (!content.trim()) {
          res.status(400).json({ error: 'Paste content cannot be empty.' });
          return;
        }
        const byteLength = Buffer.byteLength(content, 'utf8');
        if (byteLength > PASTE_MAX_BYTES) {
          res.status(413).json({
            error: `Paste exceeds the maximum allowed size of ${Math.floor(PASTE_MAX_BYTES / 1000)} KB.`,
          });
          return;
        }

        const language: PasteLanguageId = isValidPasteLanguage(body.language)
          ? body.language
          : detectPasteLanguage(content);
        const visibility: PasteVisibility = isValidPasteVisibility(body.visibility)
          ? body.visibility
          : 'public';
        const expiration = isValidPasteExpiration(body.expiration) ? body.expiration : 'never';
        const expiresAt = computePasteExpiresAt(expiration);
        const title = sanitizePasteTitle(body.title, language);

        const paste = await pastebinStore.createPaste({
          userId: req.currentUser!.id,
          authorUsername: resolveAuthorLabel(req),
          authorAvatarUrl: getUserAvatarUrl(req),
          title,
          content,
          language,
          visibility,
          expiresAt,
        });

        res.status(201).json({ paste });
      } catch (err) {
        console.error('[Naero Pastebin] Create error:', err);
        res.status(500).json({ error: 'Unable to create paste right now.' });
      }
    }
  );

  // Get a single paste by ID or rawSlug with visibility & expiration enforcement
  router.get('/:id', async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = validateSafeIdentifier(String(req.params.id || ''));
      if (!id) {
        res.status(404).json({ error: 'Paste not found.' });
        return;
      }

      const viewerId = req.currentUser?.id ?? null;
      const found = await pastebinStore.findPasteByIdOrSlug(id, viewerId);
      if (!found) {
        res.status(404).json({ error: 'Paste not found.' });
        return;
      }
      if (found.expired) {
        res.status(410).json({ error: 'This paste has expired.' });
        return;
      }
      if (found.paste.visibility === 'private' && found.paste.userId !== viewerId) {
        res.status(403).json({ error: 'This paste is private.' });
        return;
      }

      const shouldTrackView = req.query.trackView !== 'false';
      if (shouldTrackView && found.paste.userId !== viewerId) {
        await pastebinStore.incrementViews(found.paste.id).catch(() => {});
        found.paste.views += 1;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({ paste: found.paste });
    } catch (err) {
      console.error('[Naero Pastebin] Read error:', err);
      res.status(500).json({ error: 'Unable to load paste right now.' });
    }
  });

  // Update a paste (owner only)
  router.patch(
    '/:id',
    verifyMutationOrigin,
    requireAdminMiddleware,
    updateLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = validateSafeIdentifier(String(req.params.id || ''));
        if (!id) {
          res.status(404).json({ error: 'Paste not found.' });
          return;
        }

        const body = req.body ?? {};
        const patch: {
          title?: string;
          content?: string;
          language?: PasteLanguageId;
          visibility?: PasteVisibility;
          expiresAt?: string | null;
        } = {};

        let resolvedLangForTitle: PasteLanguageId = 'plaintext';
        if (body.language !== undefined) {
          if (!isValidPasteLanguage(body.language)) {
            res.status(400).json({ error: 'Unsupported language.' });
            return;
          }
          patch.language = body.language;
          resolvedLangForTitle = body.language;
        }

        if (body.title !== undefined) {
          if (typeof body.title !== 'string') {
            res.status(400).json({ error: 'Invalid title.' });
            return;
          }
          if (!body.title.trim() && body.language === undefined) {
            const existing = await pastebinStore.findPasteByIdOrSlug(id);
            if (existing) resolvedLangForTitle = existing.paste.language;
          }
          patch.title = sanitizePasteTitle(body.title, resolvedLangForTitle);
        }

        if (body.content !== undefined) {
          if (typeof body.content !== 'string' || !body.content.trim()) {
            res.status(400).json({ error: 'Paste content cannot be empty.' });
            return;
          }
          if (Buffer.byteLength(body.content, 'utf8') > PASTE_MAX_BYTES) {
            res.status(413).json({
              error: `Paste exceeds the maximum allowed size of ${Math.floor(PASTE_MAX_BYTES / 1000)} KB.`,
            });
            return;
          }
          patch.content = body.content;
        }

        if (body.visibility !== undefined) {
          if (!isValidPasteVisibility(body.visibility)) {
            res.status(400).json({ error: 'Invalid visibility option.' });
            return;
          }
          patch.visibility = body.visibility;
        }

        if (body.expiration !== undefined) {
          if (!isValidPasteExpiration(body.expiration)) {
            res.status(400).json({ error: 'Invalid expiration option.' });
            return;
          }
          patch.expiresAt = computePasteExpiresAt(body.expiration);
        }

        if (Object.keys(patch).length === 0) {
          res.status(400).json({ error: 'No changes provided.' });
          return;
        }

        const updated = await pastebinStore.updatePaste(id, req.currentUser!.id, patch);
        if (!updated) {
          res.status(404).json({ error: 'Paste not found.' });
          return;
        }
        res.json({ paste: updated });
      } catch (err) {
        if ((err as { status?: number })?.status === 403) {
          res.status(403).json({ error: 'You do not have permission to edit this paste.' });
          return;
        }
        console.error('[Naero Pastebin] Update error:', err);
        res.status(500).json({ error: 'Unable to update paste right now.' });
      }
    }
  );

  // Duplicate a visible paste into the current user's library
  router.post(
    '/:id/duplicate',
    verifyMutationOrigin,
    requireAdminMiddleware,
    createLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = validateSafeIdentifier(String(req.params.id || ''));
        if (!id) {
          res.status(404).json({ error: 'Paste not found.' });
          return;
        }
        const viewerId = req.currentUser!.id;
        const found = await pastebinStore.findPasteByIdOrSlug(id, viewerId);
        if (!found) {
          res.status(404).json({ error: 'Paste not found.' });
          return;
        }
        if (found.expired) {
          res.status(410).json({ error: 'Cannot duplicate an expired paste.' });
          return;
        }
        if (found.paste.visibility === 'private' && found.paste.userId !== viewerId) {
          res.status(403).json({ error: 'This paste is private.' });
          return;
        }

        const duplicated = await pastebinStore.createPaste({
          userId: viewerId,
          authorUsername: resolveAuthorLabel(req),
          authorAvatarUrl: getUserAvatarUrl(req),
          title: sanitizePasteTitle(`${found.paste.title} (Copy)`, found.paste.language),
          content: found.paste.content,
          language: found.paste.language,
          visibility: found.paste.userId === viewerId ? found.paste.visibility : 'private',
          expiresAt: null,
        });
        res.status(201).json({ paste: duplicated });
      } catch (err) {
        console.error('[Naero Pastebin] Duplicate error:', err);
        res.status(500).json({ error: 'Unable to duplicate paste right now.' });
      }
    }
  );

  // Increment copy counter
  router.post('/:id/copy', copyLimiter, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = validateSafeIdentifier(String(req.params.id || ''));
      if (!id) {
        res.status(404).json({ error: 'Paste not found.' });
        return;
      }
      const viewerId = req.currentUser?.id ?? null;
      const found = await pastebinStore.findPasteByIdOrSlug(id, viewerId);
      if (!found || found.expired) {
        res.status(404).json({ error: 'Paste not found.' });
        return;
      }
      if (found.paste.visibility === 'private' && found.paste.userId !== viewerId) {
        res.status(403).json({ error: 'This paste is private.' });
        return;
      }
      const copyCount = await pastebinStore.incrementCopyCount(found.paste.id);
      res.json({ copyCount });
    } catch {
      res.status(500).json({ error: 'Unable to track copy count.' });
    }
  });

  // Report a paste
  router.post('/:id/report', reportLimiter, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = validateSafeIdentifier(String(req.params.id || ''));
      if (!id) {
        res.status(404).json({ error: 'Paste not found.' });
        return;
      }
      const viewerId = req.currentUser?.id ?? null;
      const found = await pastebinStore.findPasteByIdOrSlug(id, viewerId);
      if (!found || found.expired) {
        res.status(404).json({ error: 'Paste not found.' });
        return;
      }
      if (found.paste.visibility === 'private' && found.paste.userId !== viewerId) {
        res.status(403).json({ error: 'This paste is private.' });
        return;
      }

      const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 80) : '';
      if (!rawReason) {
        res.status(400).json({ error: 'Select a reason for your report.' });
        return;
      }
      const rawDetails =
        typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 1000) : null;

      const report = await pastebinStore.createReport({
        pasteId: found.paste.id,
        reporterUserId: viewerId,
        reason: rawReason,
        details: rawDetails || null,
      });
      res.status(201).json({ ok: true, reportId: report.id });
    } catch (err) {
      console.error('[Naero Pastebin] Report error:', err);
      res.status(500).json({ error: 'Unable to submit report right now.' });
    }
  });

  // Delete a paste (owner only)
  router.delete(
    '/:id',
    verifyMutationOrigin,
    requireAdminMiddleware,
    updateLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = validateSafeIdentifier(String(req.params.id || ''));
        if (!id) {
          res.status(404).json({ error: 'Paste not found.' });
          return;
        }
        const outcome = await pastebinStore.deletePaste(id, req.currentUser!.id);
        if (outcome === 'not_found') {
          res.status(404).json({ error: 'Paste not found.' });
          return;
        }
        if (outcome === 'forbidden') {
          res.status(403).json({ error: 'You do not have permission to delete this paste.' });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        console.error('[Naero Pastebin] Delete error:', err);
        res.status(500).json({ error: 'Unable to delete paste right now.' });
      }
    }
  );

  return router;
}
