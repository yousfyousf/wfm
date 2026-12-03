# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Personal Webhook URL | `server/webhookSync.ts` & `src/utils/realtimeOneDriveSync.ts` | 1 | A personal Google Apps Script URL was embedded in client and server defaults, allowing downloaded builds to post to or inspect the developer's private Drive endpoint. | High | Fixed | Removed the hardcoded URL across all client and server modules; sync now runs only when an individual user configures their own HTTPS URL or connects their personal account via OAuth. |
| Leftover Local Backup Files | `backups/` | — | Pre-existing `.json` and `.sql` backup dumps resided in the workspace and could leak prior test or developer data into packaged archives. | High | Fixed | Deleted the leftover backup files (`balaghat_sqlite_backup_2026-12-04.json` and `.sql`) and kept `backups/` excluded in `.gitignore`. |
| Unconfined Backup File Path | `server.ts` | 219 | Client-supplied backup directory paths in `/api/auto-backup` could escape the dedicated `backups/` folder via relative or absolute paths. | High | Fixed | Confined all resolved backup paths inside `defaultBackupDir` (`backups/`) with an explicit `path.sep` prefix check and sanitized `.sql` filenames. |
| Unpinned Update Repository & Token Forwarding | `server/githubUpdates.ts`, `server.ts`, `desktop-electron/main.cjs`, `src/utils/versionTracker.ts`, `src/utils/operatorProfile.ts` | 40 | Client parameters could override the GitHub update repository, submit tokens from the browser, or accept arbitrary external asset URLs. | High | Fixed | Pinned update and release asset lookups strictly to `yousfyousf/wfm` (with optional server-side `GITHUB_REPO` override), removed client token forwarding, and restricted asset downloads to HTTPS `github.com/yousfyousf/wfm/` and GitHub CDN hosts. |
| Wildcard `postMessage` Origin | `server.ts` & `src/utils/composioService.ts` | 541 | OAuth callback HTML used `window.opener.postMessage(payload, '*')`, allowing any opener origin to receive connection status events. | Medium | Fixed | Restricted `postMessage` target origin to the verified app origin (`window.location.origin`) and enforced strict origin matching in the client listener. |
| Plaintext Local Report Storage & Secret Leakage in Backups | `src/utils/autoBackup.ts`, `src/utils/dataProtection.ts`, `src/App.tsx` | 33 | Local report records were always stored unencrypted in browser storage, and exported SQL/JSON backups included webhook settings fields. | High | Fixed | Added optional user passcode lock (`PBKDF2-SHA256` with 120,000 iterations + `AES-256-GCM` encryption via WebCrypto) that purges plaintext report storage, and stripped token/secret/webhook keys from backups and sync payloads. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Local Data Encryption & Passcode Lock | `src/utils/dataProtection.ts` | Uses separated salted `PBKDF2-SHA256` authentication hashes (constant-time compared) and `AES-256-GCM` with fresh random 12-byte IVs to encrypt browser-stored reports when enabled. |
| Official Repository Pinning | `server/githubUpdates.ts`, `desktop-electron/main.cjs` | Both Express routes and Electron updater IPC validate URLs against `yousfyousf/wfm` before checking versions or downloading installers. |
| Backup & Sync Metadata Hygiene | `src/utils/autoBackup.ts`, `server/webhookSync.ts` | Filters out keys matching `token`, `secret`, `password`, `apikey`, or `webhook` before generating `.sql`/`.json` snapshots or forwarding webhooks. |
| Server-Side OAuth & Secrets | `.env.example`, `server.ts` | GitHub tokens (`GITHUB_TOKEN`) and Composio keys (`COMPOSIO_API_KEY`) are read exclusively from server environment variables and never persisted to client settings. |
| Dependency Audit | `package.json` | Read-only dependency audit reported 3 transitive advisories inside `firebase` (`@grpc/grpc-js`) and `exceljs` (`uuid`) with no direct app-level secret exposure. |

## PoC Verification

### Unconfined Backup Directory Traversal in `/api/auto-backup`
#### Summary
| Field | Value |
|---|---|
| Issue Type | File Path Escape / Arbitrary Directory Write |
| Impact | High |
| Affected File | `server.ts:219-245` |
| Test Scenario | Sending `POST /api/auto-backup` with `{ localDir: "../../etc", sqlFilename: "../pwned.sql" }`. |

#### How It Was Fixed
The backup handler resolves `localDir` relative to `defaultBackupDir` (`backups/`), strips leading slashes and drive letters, verifies the resolved path starts with `defaultBackupDir + path.sep`, and sanitizes `sqlFilename` with `path.basename` plus a `.sql` extension check.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/auto-backup` receives `localDir: "../../etc"` | Input enters handler |
| 2 | `path.resolve(defaultBackupDir, cleanedRel)` resolves outside `backups/` | Checked against `defaultBackupDir + path.sep` at `server.ts:225` |
| 3 | Prefix check fails; `targetDir` stays locked to `defaultBackupDir` and filename is reduced via `path.basename` | **Handled Safely** |

#### Conclusion
**Fix Verified** - User-controlled backup folder names and filenames cannot write outside the application's `backups/` directory.

### Arbitrary Update Repository & Download URL Override
#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted Update Source Injection |
| Impact | High |
| Affected File | `server/githubUpdates.ts:44-57` & `desktop-electron/main.cjs:288-315` |
| Test Scenario | Calling `GET /api/github-updates?repo=attacker/evil` or triggering `install-in-app-update` with `https://evil.example.org/payload.exe`. |

#### How It Was Fixed
Removed `repo` and `token` query/header inputs on the server update endpoints, pinned the repository constant to `yousfyousf/wfm`, and added strict HTTPS host and repository path checks (`isTrustedGitHubDownloadUrl` and `isPinnedGitHubReleaseUrl`) before returning or downloading any release asset.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Untrusted `repo` query param or external asset URL arrives | Handler ignores query params (`server.ts`) |
| 2 | Asset URL check evaluates `isTrustedGitHubDownloadUrl` (`server/githubUpdates.ts:44`) / `isPinnedGitHubReleaseUrl` (`desktop-electron/main.cjs:288`) | Host fails `github.com/yousfyousf/wfm/` allowlist |
| 3 | External URL is rejected and replaced with `/api/download-exe` or aborted before download | **Handled Safely** |

#### Conclusion
**Fix Verified** - Update checks and installer downloads only ever contact the pinned `yousfyousf/wfm` repository and official GitHub release hosts.
