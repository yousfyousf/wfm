import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createUserRegistrationStore } from './telemetryStore.ts';

test('registered user disk store loads, saves and reloads more than 200 users without dropping the oldest', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-registered-users-no-cap-'));
  const persistFilePath = path.join(dataDir, 'registered-users.json');
  try {
    const existingUsers = Array.from({ length: 205 }, (_, index) => {
      const email = `user${index}@example.test`;
      return {
        userKey: `email_${email}`,
        email,
        name: `User ${index}`,
        status: index === 0 ? 'suspended' : 'active',
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
        addedBy: 'owner',
      };
    });
    fs.writeFileSync(persistFilePath, JSON.stringify(existingUsers));

    const store = createUserRegistrationStore({ persistFilePath });
    assert.equal(store.listUsers().length, 205);
    assert.equal(store.getByEmail('user0@example.test')?.status, 'suspended');

    store.addUser({ email: 'user205@example.test', name: 'User 205', addedBy: 'owner' });
    const saved = JSON.parse(fs.readFileSync(persistFilePath, 'utf8')) as unknown[];
    assert.equal(saved.length, 206);

    const restarted = createUserRegistrationStore({ persistFilePath });
    assert.equal(restarted.listUsers().length, 206);
    assert.equal(restarted.getByEmail('user0@example.test')?.status, 'suspended');
    assert.ok(restarted.getByEmail('user205@example.test'));
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
