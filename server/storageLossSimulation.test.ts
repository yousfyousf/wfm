import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildFullBackupEnvelope } from './fullBackup.ts';
import { createOwnerSessionStore } from './securityUtils.ts';
import { hashDeviceSecret } from './telemetryStore.ts';
import { WELCOME_PINNED_POST_ID, WELCOME_PINNED_POST_TEXT } from './socialStore.ts';

/**
 * Ephemeral-storage-loss simulation (v2.0.36): boot a real server, approve a
 * user (password + bound device) and edit the pinned post, download the full
 * backup, wipe DATA_DIR completely (a republish without DATABASE_URL),
 * reboot, prove the loss, then restore from the owner device copy + backup
 * file and prove the user is approved again with no new owner approval.
 */

const DEVICE_SECRET = 'd'.repeat(64);
const PASSWORD = 'correct horse battery';
const SIGNING_SECRET = 'storage-loss-simulation-signing-secret-0123456789';
const PINNED_TITLE = 'عنوان المالك المحفوظ';
const PINNED_TEXT = 'نص المنشور المثبت بعد تعديل المالك — يجب أن يبقى بعد إعادة النشر.';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

test(
  'storage loss simulation: wipe DATA_DIR, restore pinned from owner device + approvals from backup',
  { timeout: 180_000 },
  async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-storage-loss-'));
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    let child: ChildProcess | null = null;
    let serverLog = '';

    const startServer = async (databaseUrl = 'not-a-postgres-url') => {
      serverLog = '';
      child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
        cwd: path.resolve(import.meta.dirname, '..'),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(port),
          DATA_DIR: dataDir,
          DASHBOARD_SECRET_KEY: SIGNING_SECRET,
          // Exercise the configuration/status mismatch without a DB connection.
          DATABASE_URL: databaseUrl,
          SQL_HOST: '',
          SQL_USER: '',
          SQL_PASSWORD: '',
          SQL_DB_NAME: '',
          SQL_PORT: '',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout?.on('data', (d) => (serverLog += d));
      child.stderr?.on('data', (d) => (serverLog += d));
      for (let i = 0; i < 120; i += 1) {
        try {
          const res = await fetch(`${base}/api/version`);
          if (res.ok) return;
        } catch {
          // not up yet
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      throw new Error(`server did not start:\n${serverLog}`);
    };
    const stopServer = async () => {
      if (!child) return;
      const proc = child;
      child = null;
      proc.kill('SIGTERM');
      await Promise.race([
        new Promise((r) => proc.once('exit', r)),
        new Promise((r) => setTimeout(r, 5_000)),
      ]);
      proc.kill('SIGKILL');
    };
    const call = async (
      method: string,
      route: string,
      body?: unknown,
      headers: Record<string, string> = {}
    ): Promise<{ status: number; json: any; text: string }> => {
      const res = await fetch(`${base}${route}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        // raw text kept
      }
      return { status: res.status, json, text };
    };
    const mintOwnerToken = () =>
      createOwnerSessionStore({
        persistFilePath: path.join(dataDir, 'owner-sessions.json'),
        signingSecret: SIGNING_SECRET,
      }).createSession('owner@example.com', { isOwner: true });

    try {
      // ---- Boot 1: approve a user, edit the pinned post, add a post. ----
      await startServer();
      let ownerHeaders = { authorization: `Bearer ${mintOwnerToken()}` };

      let r = await call('POST', '/api/dashboard/user-requests', {
        userKey: 'dev_sim',
        deviceId: 'dev_sim',
        operatorName: 'مستخدم المحاكاة',
        operatorPhone: '0553333333',
        deviceSecretHash: hashDeviceSecret(DEVICE_SECRET),
        password: PASSWORD,
      });
      assert.equal(r.status, 200, r.text);
      r = await call('POST', '/api/dashboard/users/dev_sim/approve', {}, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.status, 'approved');
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_sim', operatorPhone: '0553333333', password: PASSWORD },
        { 'x-device-secret': DEVICE_SECRET }
      );
      assert.equal(r.status, 200, r.text);
      const publicId = r.json.canonicalKey as string;
      assert.ok(publicId);
      assert.equal(r.json.canonicalKey, publicId);
      let operatorHeaders = { 'x-operator-token': r.json.operatorToken as string };

      r = await call('POST', '/api/telemetry/snapshot', {
        deviceId: 'dev_sim',
        operatorName: 'مستخدم المحاكاة',
        operatorPhone: '0553333333',
        version: '2.0.36',
        reports: [{ id: 'report_account_restore', workOrder: 'WO-ACCOUNT-RESTORE', createdAt: '2026-12-20T10:00:00.000Z' }],
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('POST', '/api/customer-sync/diff', {
        deviceId: 'dev_sim',
        operatorName: 'مستخدم المحاكاة',
        operatorPhone: '0553333333',
        knownVersion: 0,
        changed: [{ key: 'customer_account_restore', name: 'عميل استعادة النسخة' }],
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      const noteRestoreFixture = {
        id: 'note_account_restore',
        title: 'ملاحظة الاستعادة',
        content: 'تعود من النسخة السابقة',
        color: 'sky',
        pinned: false,
        checklist: [],
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      };
      r = await call('PUT', '/api/notes', {
        deviceId: 'dev_sim',
        operatorName: 'مستخدم المحاكاة',
        operatorPhone: '0553333333',
        notes: [noteRestoreFixture],
        deletedNoteIds: [],
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      const voiceTranscript = {
        id: 'voice_account_restore',
        text: 'ابحث عن العداد في الحي',
        createdAt: '2026-12-20T10:30:00.000Z',
      };
      r = await call('PUT', '/api/voice-search-history', {
        deviceId: 'dev_sim', history: [voiceTranscript],
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.deepEqual(r.json.history, [voiceTranscript]);
      r = await call('GET', '/api/voice-search-history');
      assert.ok(r.status === 401 || r.status === 403, `expected auth failure, got ${r.status}`);
      r = await call('GET', '/api/voice-search-history', undefined, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.deepEqual(r.json.history, [voiceTranscript]);

      // Owner edits the pinned welcome post (title + text).
      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      const pinnedBefore = r.json.posts.find((p: any) => p.id === WELCOME_PINNED_POST_ID);
      assert.ok(pinnedBefore, 'welcome pinned post exists');
      r = await call(
        'PATCH',
        `/api/dashboard/posts/${WELCOME_PINNED_POST_ID}`,
        { title: PINNED_TITLE, text: PINNED_TEXT, isPinned: true },
        ownerHeaders
      );
      assert.equal(r.status, 200, r.text);

      r = await call(
        'POST',
        '/api/dashboard/posts',
        { text: 'منشور عادي قبل فقد التخزين', isPinned: false },
        ownerHeaders
      );
      assert.equal(r.status, 201, r.text);
      const normalPostId = r.json.post.id as string;

      // system-status must warn clearly that no durable DB is configured.
      r = await call('GET', '/api/dashboard/system-status', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.databaseUrlConfigured, true);
      assert.equal(r.json.sqlConfigured, false);
      assert.equal(r.json.durableStorageConfigured, false);
      assert.ok(String(r.json.persistenceWarning || '').includes('DATABASE_URL'));

      // Non-owner cannot download the sensitive backup.
      r = await call('GET', '/api/dashboard/full-backup');
      assert.ok(r.status === 401 || r.status === 403, `expected auth failure, got ${r.status}`);

      // Owner downloads the full backup before the "update".
      r = await call('GET', '/api/dashboard/full-backup', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      const backup = r.json;
      assert.equal(backup.kind, 'wfm-full-server-backup');
      assert.ok(String(backup.warning).includes('حساس'));
      assert.ok(backup.counts.userApprovals >= 1);
      assert.ok(
        backup.data.userApprovals.some(
          (a: any) => a.userKey === 'dev_sim' && a.status === 'approved' && a.passwordHash
        ),
        'backup carries the approved user with credential hash'
      );
      assert.ok(
        backup.data.userWorkspaces.some((w: any) =>
          w.userKey === publicId && w.reports.some((report: any) => report.id === 'report_account_restore')
        ),
        'workspace backup is keyed by stable account publicId'
      );
      assert.equal(
        backup.data.customerSync.entries.customer_account_restore.record.name,
        'عميل استعادة النسخة'
      );
      assert.ok(backup.data.notes[publicId].some((note: any) => note.id === 'note_account_restore'));
      assert.ok(backup.data.voiceSearchHistory[publicId].some((item: any) => item.id === 'voice_account_restore'));
      assert.ok(
        backup.data.posts.some((p: any) => p.id === WELCOME_PINNED_POST_ID && p.text === PINNED_TEXT)
      );

      // Older backups used device IDs as workspace/note keys. Keep the
      // approved account record so restore can migrate those keys to publicId.
      backup.data.userWorkspaces[0].userKey = 'dev_sim';
      backup.data.notes.dev_sim = backup.data.notes[publicId];
      delete backup.data.notes[publicId];
      backup.data.voiceSearchHistory.dev_sim = backup.data.voiceSearchHistory[publicId];
      delete backup.data.voiceSearchHistory[publicId];

      // Delete these records after the backup. Ordinary sync and ordinary
      // backup restore must both honor the new tombstones.
      r = await call('DELETE', `/api/dashboard/users/${publicId}/reports/report_account_restore`, {
        mode: 'dashboard_and_user',
      }, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('POST', '/api/customer-sync/diff', {
        deviceId: 'dev_sim', operatorName: 'مستخدم المحاكاة', operatorPhone: '0553333333',
        knownVersion: 0, deletedKeys: ['customer_account_restore'],
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('PUT', '/api/notes', {
        deviceId: 'dev_sim', operatorName: 'مستخدم المحاكاة', operatorPhone: '0553333333',
        notes: [], deletedNoteIds: ['note_account_restore'],
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      r = await call('DELETE', `/api/dashboard/posts/${normalPostId}`, undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);

      r = await call('POST', '/api/dashboard/full-backup/restore', {
        backup,
        restoreSelection: {
          posts: [], comments: [], chats: [], templates: [], customerSync: [], media: [],
          telemetryEvents: [], workspaceReports: [], notes: [],
        },
      }, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(r.json.counts.userWorkspaces >= 1);
      assert.equal(r.json.counts.customerSyncEntries, 0, 'deleted customer is not revived without selection');
      r = await call('POST', '/api/workspace/restore', {
        operatorName: 'مستخدم المحاكاة', operatorPhone: '0553333333',
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(!r.json.reports.some((report: any) => report.id === 'report_account_restore'), 'ordinary restore keeps report tombstone');
      r = await call('GET', '/api/notes', undefined, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(!r.json.notes.some((note: any) => note.id === 'note_account_restore'), 'ordinary restore keeps note tombstone');
      r = await call('POST', '/api/customer-sync/diff', {
        deviceId: 'dev_sim', operatorName: 'مستخدم المحاكاة', operatorPhone: '0553333333', knownVersion: 0,
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(!r.json.incoming.some((record: any) => record.key === 'customer_account_restore'), 'ordinary restore keeps customer tombstone');
      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(!r.json.posts.some((p: any) => p.id === normalPostId), 'ordinary restore keeps post tombstone');

      r = await call('POST', '/api/dashboard/full-backup/restore', {
        backup,
        restoreSelection: {
          posts: [], comments: [], chats: [], templates: [], customerSync: ['customer_account_restore'], media: [],
          telemetryEvents: [], workspaceReports: [], notes: [],
        },
      }, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.explicitRestoreSelections, 1);
      r = await call('POST', '/api/workspace/restore', {
        operatorName: 'مستخدم المحاكاة', operatorPhone: '0553333333',
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(!r.json.reports.some((report: any) => report.id === 'report_account_restore'), 'unselected report tombstone remains after selective restore');
      r = await call('GET', '/api/notes', undefined, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(!r.json.notes.some((note: any) => note.id === 'note_account_restore'), 'unselected note tombstone remains after selective restore');
      r = await call('GET', '/api/voice-search-history', undefined, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(r.json.history.some((item: any) => item.id === 'voice_account_restore'));
      r = await call('POST', '/api/customer-sync/diff', {
        deviceId: 'dev_sim', operatorName: 'مستخدم المحاكاة', operatorPhone: '0553333333', knownVersion: 0,
      }, operatorHeaders);
      assert.equal(r.status, 200, r.text);
      assert.ok(r.json.incoming.some((record: any) => record.key === 'customer_account_restore'));
      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      assert.ok(!r.json.posts.some((p: any) => p.id === normalPostId), 'unselected post tombstone remains after selective restore');

      // ---- Republish without DATABASE_URL: DATA_DIR wiped entirely. ----
      await stopServer();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.mkdirSync(dataDir, { recursive: true });

      // ---- Boot 2: prove the loss. ----
      await startServer();
      ownerHeaders = { authorization: `Bearer ${mintOwnerToken()}` };

      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      const pinnedAfterWipe = r.json.posts.find((p: any) => p.id === WELCOME_PINNED_POST_ID);
      assert.ok(pinnedAfterWipe, 'factory pinned post recreated');
      assert.equal(pinnedAfterWipe.text, WELCOME_PINNED_POST_TEXT);
      assert.ok(!r.json.posts.some((p: any) => p.id === normalPostId), 'normal post lost');

      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_sim', operatorPhone: '0553333333', password: PASSWORD },
        { 'x-device-secret': DEVICE_SECRET }
      );
      assert.notEqual(r.status, 200, 'approved user is forgotten after wipe');

      // Non-owner cannot restore the pinned post or the backup.
      r = await call('POST', '/api/dashboard/pinned-post/restore', { text: PINNED_TEXT });
      assert.ok(r.status === 401 || r.status === 403);
      r = await call('POST', '/api/dashboard/full-backup/restore', { backup });
      assert.ok(r.status === 401 || r.status === 403);

      // ---- Restore 1: owner-device pinned copy (dashboard guard). ----
      r = await call(
        'POST',
        '/api/dashboard/pinned-post/restore',
        { title: PINNED_TITLE, text: PINNED_TEXT, authorName: 'إدارة نظام المتابعة' },
        ownerHeaders
      );
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.restored, true);
      assert.equal(r.json.post.text, PINNED_TEXT);

      // A second (stale) push must not overwrite the edited server post.
      r = await call(
        'POST',
        '/api/dashboard/pinned-post/restore',
        { title: 'قديم', text: 'نسخة جهاز قديمة لا يجب أن تكسب' },
        ownerHeaders
      );
      assert.equal(r.status, 409, r.text);
      assert.equal(r.json.code, 'already_edited');

      // ---- Restore 2: full backup safe-merge. ----
      r = await call(
        'POST',
        '/api/dashboard/full-backup/restore',
        { backup },
        ownerHeaders
      );
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.durableStorageConfigured, false);
      assert.ok(String(r.json.persistenceWarning || '').includes('DATABASE_URL'));

      // User is approved again — password + bound device work, no re-approval.
      r = await call(
        'POST',
        '/api/operator/session',
        { deviceId: 'dev_sim', operatorPhone: '0553333333', password: PASSWORD },
        { 'x-device-secret': DEVICE_SECRET }
      );
      assert.equal(r.status, 200, r.text);
      assert.ok(r.json.operatorToken);
      assert.equal(r.json.canonicalKey, publicId, 'password login after restore resolves to the same account ID');
      operatorHeaders = { 'x-operator-token': r.json.operatorToken as string };

      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      const pinnedFinal = r.json.posts.find((p: any) => p.id === WELCOME_PINNED_POST_ID);
      assert.equal(pinnedFinal.text, PINNED_TEXT);
      assert.equal(pinnedFinal.title, PINNED_TITLE);
      assert.ok(
        r.json.posts.some((p: any) => p.id === normalPostId),
        'normal post restored from backup'
      );

      // A syntactically configured local-only SQL endpoint must fail the full
      // archive read clearly; port 1 is deliberately closed and never reaches
      // a live database.
      await stopServer();
      await startServer('postgresql://test:test@127.0.0.1:1/wfm');
      ownerHeaders = { authorization: `Bearer ${mintOwnerToken()}` };
      r = await call('GET', '/api/dashboard/full-backup', undefined, ownerHeaders);
      assert.equal(r.status, 503, r.text);
      assert.match(r.text, /تعذر إنشاء النسخة كاملة/);

      const neverMergedPostId = 'post_sql_restore_must_fail_first';
      const selectedSqlBackup = buildFullBackupEnvelope({
        appVersion: 'test',
        data: {
          posts: [{
            id: neverMergedPostId,
            authorKey: 'owner',
            authorName: 'Owner',
            text: 'Must not merge when selected SQL restore fails',
            createdAt: '2026-12-20T12:00:00.000Z',
            updatedAt: '2026-12-20T12:00:00.000Z',
          }],
          telemetryEvents: {
            events: [{
              id: 'sql_777', sqlRowId: 777, deviceId: 'restore-device', operatorName: 'Restore user',
              operatorPhone: null, actionSummary: 'Selected SQL archive event', actionType: 'UPDATE',
              version: '2.0.95', timestamp: '2026-12-20T12:00:00.000Z', ip: null,
            }],
            deletedIds: [],
          },
        },
      });
      r = await call('POST', '/api/dashboard/full-backup/restore', {
        backup: selectedSqlBackup,
        restoreSelection: { posts: [neverMergedPostId], telemetryEvents: ['sql_777'] },
      }, ownerHeaders);
      assert.equal(r.status, 503, r.text);
      assert.equal(r.json.code, 'telemetry_sql_restore_failed');
      assert.match(r.json.error, /لم يبدأ دمج بقية بيانات النسخة/);
      r = await call('GET', '/api/dashboard/posts', undefined, ownerHeaders);
      assert.equal(r.status, 200, r.text);
      assert.deepEqual(
        r.json.posts.some((post: any) => post.id === neverMergedPostId),
        false,
        'a selected SQL restore failure must happen before other stores merge'
      );
    } finally {
      await stopServer();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }
);
