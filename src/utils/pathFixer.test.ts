import test from 'node:test';
import assert from 'node:assert/strict';
import { fixAndNormalizeOneDrivePath, normalizePathSeparators } from './pathFixer';

test('fixes and normalizes Windows and OneDrive paths correctly', () => {
  assert.equal(
    fixAndNormalizeOneDrivePath('C:\\Users\\User\\OneDrive\\متابعة البلاغات/'),
    'C:\\Users\\User\\OneDrive\\متابعة البلاغات'
  );
  assert.equal(
    fixAndNormalizeOneDrivePath('C:/Users/User/OneDrive/متابعة البلاغات'),
    'C:\\Users\\User\\OneDrive\\متابعة البلاغات'
  );
  assert.equal(
    normalizePathSeparators('/home/user/onedrive/reports'),
    '/home/user/onedrive/reports'
  );
});
