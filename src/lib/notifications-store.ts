import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import {
  ensurePostgresSchema,
  getActiveDrizzleDb,
  readLocalStore,
  writeLocalStore,
  type LocalNotificationReadRecord,
  type LocalNotificationRecord,
} from '../db/index.ts';
import * as schema from '../db/schema.ts';

export const NOTIFICATION_TYPES = [
  'system',
  'info',
  'success',
  'warning',
  'error',
  'security',
  'key',
  'account',
  'admin',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  targetUserId: string | null;
  actionUrl: string | null;
  createdByAdminId: string | null;
  createdByLabel: string;
  createdAt: string;
  isRead: boolean;
  readAt: string | null;
}

export interface AdminNotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  targetUserId: string | null;
  actionUrl: string | null;
  createdByAdminId: string | null;
  createdByLabel: string;
  createdAt: string;
}

export function normalizeNotificationType(input: unknown): NotificationType {
  if (typeof input === 'string') {
    const clean = input.trim().toLowerCase() as NotificationType;
    if ((NOTIFICATION_TYPES as readonly string[]).includes(clean)) {
      return clean;
    }
  }
  return 'system';
}

export function sanitizeActionUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed.length > 500) return null;
  // Allow safe internal paths or https:// URLs only (blocks javascript:, data:, etc.)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function toDtoType(raw: string): NotificationType {
  return normalizeNotificationType(raw);
}

export const notificationsStore = {
  async createNotification(input: {
    type?: unknown;
    title: string;
    message: string;
    targetUserId?: string | null;
    actionUrl?: string | null;
    createdByAdminId?: string | null;
    createdByLabel?: string;
  }): Promise<AdminNotificationDto> {
    const id = crypto.randomUUID();
    const type = normalizeNotificationType(input.type);
    const title = String(input.title || '').trim().slice(0, 140);
    const message = String(input.message || '').trim().slice(0, 1200);
    const targetUserId =
      typeof input.targetUserId === 'string' && input.targetUserId.trim()
        ? input.targetUserId.trim()
        : null;
    const actionUrl = sanitizeActionUrl(input.actionUrl);
    const createdByAdminId =
      typeof input.createdByAdminId === 'string' && input.createdByAdminId.trim()
        ? input.createdByAdminId.trim()
        : null;
    const createdByLabel = String(input.createdByLabel || 'System').trim().slice(0, 80) || 'System';
    const now = new Date();

    if (!title) {
      throw new Error('Notification title is required.');
    }
    if (!message) {
      throw new Error('Notification message is required.');
    }

    const db = getActiveDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const [inserted] = await db
        .insert(schema.notifications)
        .values({
          id,
          type,
          title,
          message,
          targetUserId,
          actionUrl,
          createdByAdminId,
          createdByLabel,
          createdAt: now,
        })
        .returning();

      return {
        id: inserted.id,
        type: toDtoType(inserted.type),
        title: inserted.title,
        message: inserted.message,
        targetUserId: inserted.targetUserId,
        actionUrl: inserted.actionUrl,
        createdByAdminId: inserted.createdByAdminId,
        createdByLabel: inserted.createdByLabel,
        createdAt: inserted.createdAt.toISOString(),
      };
    }

    const store = readLocalStore();
    const record: LocalNotificationRecord = {
      id,
      type,
      title,
      message,
      targetUserId,
      actionUrl,
      createdByAdminId,
      createdByLabel,
      createdAt: now.toISOString(),
    };
    const existing = store.notifications ?? [];
    store.notifications = [record, ...existing].slice(0, 500);
    writeLocalStore(store);

    return {
      ...record,
      type,
    };
  },

  async listForUser(userId: string, limit = 50): Promise<{
    notifications: NotificationDto[];
    unreadCount: number;
  }> {
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const db = getActiveDrizzleDb();

    if (db) {
      await ensurePostgresSchema();
      const rows = await db
        .select()
        .from(schema.notifications)
        .where(
          or(
            isNull(schema.notifications.targetUserId),
            eq(schema.notifications.targetUserId, userId)
          )
        )
        .orderBy(desc(schema.notifications.createdAt))
        .limit(safeLimit * 2);

      const ids = rows.map((r) => r.id);
      const readsMap = new Map<string, { readAt: Date | null; dismissed: boolean }>();
      if (ids.length > 0) {
        const readRows = await db
          .select()
          .from(schema.notificationReads)
          .where(
            and(
              eq(schema.notificationReads.userId, userId),
              inArray(schema.notificationReads.notificationId, ids)
            )
          );
        for (const r of readRows) {
          readsMap.set(r.notificationId, {
            readAt: r.readAt,
            dismissed: r.dismissed,
          });
        }
      }

      const visible: NotificationDto[] = [];
      let unreadCount = 0;
      for (const row of rows) {
        const meta = readsMap.get(row.id);
        if (meta?.dismissed) continue;
        const isRead = Boolean(meta?.readAt);
        if (!isRead) unreadCount += 1;
        visible.push({
          id: row.id,
          type: toDtoType(row.type),
          title: row.title,
          message: row.message,
          targetUserId: row.targetUserId,
          actionUrl: row.actionUrl,
          createdByAdminId: row.createdByAdminId,
          createdByLabel: row.createdByLabel,
          createdAt: row.createdAt.toISOString(),
          isRead,
          readAt: meta?.readAt ? meta.readAt.toISOString() : null,
        });
      }

      return {
        notifications: visible.slice(0, safeLimit),
        unreadCount,
      };
    }

    const store = readLocalStore();
    const all = (store.notifications ?? []).filter(
      (n) => !n.targetUserId || n.targetUserId === userId
    );
    const reads = (store.notificationReads ?? []).filter((r) => r.userId === userId);
    const readsMap = new Map<string, LocalNotificationReadRecord>();
    for (const r of reads) {
      readsMap.set(r.notificationId, r);
    }

    const visible: NotificationDto[] = [];
    let unreadCount = 0;
    const sorted = [...all].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    for (const n of sorted) {
      const meta = readsMap.get(n.id);
      if (meta?.dismissed) continue;
      const isRead = Boolean(meta?.readAt);
      if (!isRead) unreadCount += 1;
      visible.push({
        id: n.id,
        type: toDtoType(n.type),
        title: n.title,
        message: n.message,
        targetUserId: n.targetUserId,
        actionUrl: n.actionUrl,
        createdByAdminId: n.createdByAdminId,
        createdByLabel: n.createdByLabel,
        createdAt: n.createdAt,
        isRead,
        readAt: meta?.readAt ?? null,
      });
    }

    return {
      notifications: visible.slice(0, safeLimit),
      unreadCount,
    };
  },

  async markRead(userId: string, notificationId: string): Promise<boolean> {
    const db = getActiveDrizzleDb();
    const now = new Date();

    if (db) {
      await ensurePostgresSchema();
      const [target] = await db
        .select({ id: schema.notifications.id, targetUserId: schema.notifications.targetUserId })
        .from(schema.notifications)
        .where(eq(schema.notifications.id, notificationId))
        .limit(1);
      if (!target) return false;
      if (target.targetUserId && target.targetUserId !== userId) return false;

      await db
        .insert(schema.notificationReads)
        .values({
          id: crypto.randomUUID(),
          notificationId,
          userId,
          readAt: now,
          dismissed: false,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [schema.notificationReads.notificationId, schema.notificationReads.userId],
          set: { readAt: now },
        });
      return true;
    }

    const store = readLocalStore();
    const target = (store.notifications ?? []).find(
      (n) => n.id === notificationId && (!n.targetUserId || n.targetUserId === userId)
    );
    if (!target) return false;

    const reads = store.notificationReads ?? [];
    const existing = reads.find((r) => r.notificationId === notificationId && r.userId === userId);
    if (existing) {
      existing.readAt = now.toISOString();
    } else {
      reads.push({
        id: crypto.randomUUID(),
        notificationId,
        userId,
        readAt: now.toISOString(),
        dismissed: false,
        createdAt: now.toISOString(),
      });
    }
    store.notificationReads = reads;
    writeLocalStore(store);
    return true;
  },

  async markAllRead(userId: string): Promise<number> {
    const { notifications } = await this.listForUser(userId, 100);
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return 0;

    const db = getActiveDrizzleDb();
    const now = new Date();
    if (db) {
      await ensurePostgresSchema();
      for (const n of unread) {
        await db
          .insert(schema.notificationReads)
          .values({
            id: crypto.randomUUID(),
            notificationId: n.id,
            userId,
            readAt: now,
            dismissed: false,
            createdAt: now,
          })
          .onConflictDoUpdate({
            target: [schema.notificationReads.notificationId, schema.notificationReads.userId],
            set: { readAt: now },
          });
      }
      return unread.length;
    }

    const store = readLocalStore();
    const reads = store.notificationReads ?? [];
    for (const n of unread) {
      const existing = reads.find((r) => r.notificationId === n.id && r.userId === userId);
      if (existing) {
        existing.readAt = now.toISOString();
      } else {
        reads.push({
          id: crypto.randomUUID(),
          notificationId: n.id,
          userId,
          readAt: now.toISOString(),
          dismissed: false,
          createdAt: now.toISOString(),
        });
      }
    }
    store.notificationReads = reads;
    writeLocalStore(store);
    return unread.length;
  },

  async dismissForUser(userId: string, notificationId: string): Promise<boolean> {
    const db = getActiveDrizzleDb();
    const now = new Date();

    if (db) {
      await ensurePostgresSchema();
      const [target] = await db
        .select({ id: schema.notifications.id, targetUserId: schema.notifications.targetUserId })
        .from(schema.notifications)
        .where(eq(schema.notifications.id, notificationId))
        .limit(1);
      if (!target) return false;
      if (target.targetUserId && target.targetUserId !== userId) return false;

      await db
        .insert(schema.notificationReads)
        .values({
          id: crypto.randomUUID(),
          notificationId,
          userId,
          readAt: now,
          dismissed: true,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [schema.notificationReads.notificationId, schema.notificationReads.userId],
          set: { readAt: now, dismissed: true },
        });
      return true;
    }

    const store = readLocalStore();
    const target = (store.notifications ?? []).find(
      (n) => n.id === notificationId && (!n.targetUserId || n.targetUserId === userId)
    );
    if (!target) return false;

    const reads = store.notificationReads ?? [];
    const existing = reads.find((r) => r.notificationId === notificationId && r.userId === userId);
    if (existing) {
      existing.readAt = now.toISOString();
      existing.dismissed = true;
    } else {
      reads.push({
        id: crypto.randomUUID(),
        notificationId,
        userId,
        readAt: now.toISOString(),
        dismissed: true,
        createdAt: now.toISOString(),
      });
    }
    store.notificationReads = reads;
    writeLocalStore(store);
    return true;
  },

  async clearAllForUser(userId: string): Promise<number> {
    const { notifications } = await this.listForUser(userId, 100);
    if (notifications.length === 0) return 0;

    const db = getActiveDrizzleDb();
    const now = new Date();
    if (db) {
      await ensurePostgresSchema();
      for (const n of notifications) {
        await db
          .insert(schema.notificationReads)
          .values({
            id: crypto.randomUUID(),
            notificationId: n.id,
            userId,
            readAt: now,
            dismissed: true,
            createdAt: now,
          })
          .onConflictDoUpdate({
            target: [schema.notificationReads.notificationId, schema.notificationReads.userId],
            set: { readAt: now, dismissed: true },
          });
      }
      return notifications.length;
    }

    const store = readLocalStore();
    const reads = store.notificationReads ?? [];
    for (const n of notifications) {
      const existing = reads.find((r) => r.notificationId === n.id && r.userId === userId);
      if (existing) {
        existing.readAt = now.toISOString();
        existing.dismissed = true;
      } else {
        reads.push({
          id: crypto.randomUUID(),
          notificationId: n.id,
          userId,
          readAt: now.toISOString(),
          dismissed: true,
          createdAt: now.toISOString(),
        });
      }
    }
    store.notificationReads = reads;
    writeLocalStore(store);
    return notifications.length;
  },

  async listAdmin(limit = 100): Promise<AdminNotificationDto[]> {
    const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
    const db = getActiveDrizzleDb();

    if (db) {
      await ensurePostgresSchema();
      const rows = await db
        .select()
        .from(schema.notifications)
        .orderBy(desc(schema.notifications.createdAt))
        .limit(safeLimit);

      return rows.map((row) => ({
        id: row.id,
        type: toDtoType(row.type),
        title: row.title,
        message: row.message,
        targetUserId: row.targetUserId,
        actionUrl: row.actionUrl,
        createdByAdminId: row.createdByAdminId,
        createdByLabel: row.createdByLabel,
        createdAt: row.createdAt.toISOString(),
      }));
    }

    const store = readLocalStore();
    return [...(store.notifications ?? [])]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, safeLimit)
      .map((n) => ({
        ...n,
        type: toDtoType(n.type),
      }));
  },

  async deleteAdmin(id: string): Promise<boolean> {
    const db = getActiveDrizzleDb();
    if (db) {
      await ensurePostgresSchema();
      const deleted = await db
        .delete(schema.notifications)
        .where(eq(schema.notifications.id, id))
        .returning({ id: schema.notifications.id });
      return deleted.length > 0;
    }

    const store = readLocalStore();
    const list = store.notifications ?? [];
    const next = list.filter((n) => n.id !== id);
    if (next.length === list.length) return false;
    store.notifications = next;
    store.notificationReads = (store.notificationReads ?? []).filter((r) => r.notificationId !== id);
    writeLocalStore(store);
    return true;
  },
};
