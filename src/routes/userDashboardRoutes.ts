import { Router } from 'express';
import { requireOwnerSession } from '../middleware/auth';
import { telemetryStore } from '../utils/telemetryStore';
import { userWorkspacesStore } from '../utils/userWorkspacesStore';
import { bannedUsersStore } from '../utils/bannedUsersStore';

const router = Router();

/**
 * Get dashboard data for owner (session-scoped)
 */
router.get('/api/dashboard/data', requireOwnerSession, async (req, res) => {
  try {
    // Get recent telemetry events (last 200)
    const sqlEvents = await telemetryStore.getRecentTelemetryEvents(200);
    const merged = telemetryStore.mergeWithSqlEvents(sqlEvents, APP_VERSION);
    
    // Count unique devices (isolation: only owner's data)
    const uniqueDevices = new Set(merged.map(c => c.deviceId)).size;

    res.json({
      ok: true,
      ownerEmail: OWNER_EMAIL,
      totalActionsCount: merged.length,
      uniqueDevicesCount: uniqueDevices,
      events: merged,
      version: APP_VERSION,
    });
  } catch (err) {
    console.error('Failed to get dashboard data:', err);
    res.status(500).json({ 
      ok: false, 
      error: 'حدث خطأ أثناء جلب بيانات لوحة التحكم.' 
    });
  }
});

/**
 * Get user summaries (owner only)
 * Returns user summaries with ban status (isolation: owner's users only)
 */
router.get('/api/dashboard/users', requireOwnerSession, (req, res) => {
  try {
    const summaries = userWorkspacesStore.listSummaries();
    const seenKeys = new Set<string>();
    const enrichedUsers = summaries.map(u => {
      seenKeys.add(u.userKey);
      const ban = bannedUsersStore.isBanned({
        userKey: u.userKey,
        deviceId: u.deviceId,
        operatorPhone: u.operatorPhone,
      });
      return {
        ...u,
        isBanned: Boolean(ban),
        bannedAt: ban?.bannedAt,
        bannedReason: ban?.reason,
        bannedBy: ban?.bannedBy,
      };
    });

    // Include banned users not in active workspaces
    for (const ban of bannedUsersStore.listBans()) {
      if (!seenKeys.has(ban.userKey)) {
        enrichedUsers.push({
          userKey: ban.userKey,
          deviceId: ban.deviceId || ban.userKey,
          operatorName: ban.operatorName || 'مستخدم محظور',
          operatorPhone: ban.operatorPhone || '',
          version: APP_VERSION,
          lastSyncedAt: ban.bannedAt,
          reportsCount: 0,
          customColumnsCount: 0,
          activityLogsCount: 0,
          isBanned: true,
          bannedAt: ban.bannedAt,
          bannedReason: ban.reason,
          bannedBy: ban.bannedBy,
        });
      }
    }

    res.json({
      ok: true,
      users: enrichedUsers,
    });
  } catch (err) {
    console.error('Failed to get dashboard users:', err);
    res.status(500).json({ ok: false, error: 'حدث خطأ أثناء جلب بيانات المستخدمين.' });
  }
});

/**
 * Get specific user details (owner only)
 */
router.get('/api/dashboard/users/:userKey', requireOwnerSession, (req, res) => {
  try {
    const workspace = userWorkspacesStore.getWorkspace(req.params.userKey);
    const directBan = bannedUsersStore.getBan(req.params.userKey);
    
    if (!workspace && !directBan) {
      return res.status(404).json({ 
        ok: false, 
        error: 'ملف المستخدم المطلوب غير موجود.' 
      });
    }

    const ban = workspace
      ? bannedUsersStore.isBanned({
          userKey: workspace.userKey,
          deviceId: workspace.deviceId,
          operatorPhone: workspace.operatorPhone,
        })
      : directBan;

    res.json({
      ok: true,
      workspace: {
        ...(workspace || {
          userKey: directBan!.userKey,
          deviceId: directBan!.deviceId || directBan!.userKey,
          operatorName: directBan!.operatorName || 'مستخدم محظور',
          operatorPhone: directBan!.operatorPhone || '',
          version: APP_VERSION,
          lastSyncedAt: directBan!.bannedAt,
          reports: [],
          customColumns: [],
          activityLogs: [],
        }),
        isBanned: Boolean(ban),
        bannedAt: ban?.bannedAt,
        bannedReason: ban?.reason,
        bannedBy: ban?.bannedBy,
      },
    });
  } catch (err) {
    console.error('Failed to get user details:', err);
    res.status(500).json({ 
      ok: false, 
      error: 'حدث خطأ أثناء fetching user details.' 
    });
  }
});

/**
 * Ban user (owner only)
 * Isolated: only affects specified userKey, no impact on other users
 */
router.post('/api/dashboard/users/:userKey/ban', requireOwnerSession, (req, res) => {
  try {
    const cleanKey = req.params.userKey;
    const body = req.body || {};
    
    const reason = (body.reason || 'تم حظر المستخدم من لوحة تحكم المالك').toString();
    const operatorName = (body.operatorName || workspace?.operatorName || 'مستخدم_عام').toString();
    const operatorPhone = (body.operatorPhone || workspace?.operatorPhone || '').toString();
    const deviceId = (body.deviceId || workspace?.deviceId || cleanKey).toString();

    const ban = bannedUsersStore.banUser({
      userKey: cleanKey,
      deviceId,
      operatorName,
      operatorPhone,
      uid: body.uid?.toString(),
      reason,
      bannedBy: req.user?.email || 'unknown',
    });

    // Record audit event (isolation: specific user only)
    telemetryStore.recordEvent({
      deviceId,
      operatorName,
      operatorPhone,
      actionType: 'BAN_USER',
      actionSummary: `حظر المستخدم (${operatorName}) - السبب: ${ban.reason}`,
      version: APP_VERSION,
      metadata: {
        targetUserKey: ban.userKey,
        bannedBy: req.user?.email || 'unknown',
      },
    });

    res.json({ 
      ok: true, 
      ban 
    });
  } catch (err) {
    console.error('Failed to ban user:', err);
    res.status(500).json({ 
      ok: false, 
      error: 'تعذر حظر المستخدم.' 
    });
  }
});

/**
 * Unban user (owner only)
 */
router.post('/api/dashboard/users/:userKey/unban', requireOwnerSession, (req, res) => {
  try {
    const cleanKey = req.params.userKey;
    const removed = bannedUsersStore.unbanUser(cleanKey);
    
    if (removed) {
      telemetryStore.recordEvent({
        deviceId: workspace?.deviceId || cleanKey,
        operatorName: workspace?.operatorName || 'مستخدم_عام',
        operatorPhone: workspace?.operatorPhone || '',
        actionType: 'UNBAN_USER',
        actionSummary: `فك حظر المستخدم (${removed.operatorName})`,
        version: APP_VERSION,
        metadata: {
          targetUserKey: cleanKey,
          unbannedBy: req.user?.email || 'unknown',
        },
      });
    }

    res.json({ 
      ok: true, 
      userKey: cleanKey, 
      unbanned: Boolean(removed) 
    });
  } catch (err) {
    console.error('Failed to unban user:', err);
    res.status(500).json({ 
      ok: false, 
      error: 'تعذر فك الحظر عن المستخدم.' 
    });
  }
});

/**
 * Delete user workspace (owner only)
 */
router.delete('/api/dashboard/users/:userKey', requireOwnerSession, (req, res) => {
  try {
    const deleted = userWorkspacesStore.deleteWorkspace(req.params.userKey);
    if (!deleted) {
      return res.status(404).json({ 
        ok: false, 
        error: 'ملف المستخدم المطلوب غير موجود.' 
      });
    }
    
    res.json({ 
      ok: true, 
      deletedKey: req.params.userKey 
    });
  } catch (err) {
    console.error('Failed to delete user workspace:', err);
    res.status(500).json({ 
      ok: false, 
      error: 'تعذر حذف ملف المستخدم.' 
    });
  }
});

export default router;
