# Security Summary

**App Version**: v1.3.4
**Reviewed Files**: 28
**Issues Resolved**: 14 (8 newly hardened in v1.3.4 + 6 from prior security hardening)

### Issues Resolved (v1.3.4 Deep Adversarial Audit)
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated Composio Cloud & AI Endpoints | `server.ts`, `src/utils/composioService.ts`, `src/utils/googleWorkspaceAuth.ts`, `src/components/ComposioModal.tsx` | 1063 | `/api/composio/*` routes (`status`, `connect`, `execute`, `sync-reports`, `connected-accounts/:id`, `nl-query`) accepted unauthenticated requests and trusted arbitrary client `userId` values, exposing external connected accounts and paid `COMPOSIO_API_KEY` / `GEMINI_API_KEY` quotas. | Critical | Fixed | Added `resolveCloudCallerScope` requiring either a verified Firebase Bearer ID token or an authenticated Owner Dashboard session, scoped non-owner operations strictly to the caller's Firebase UID, verified ownership before disconnecting accounts, added per-route rate limits, and wired Firebase ID token headers from `composioService.ts`. |
| User Account Enumeration | `server.ts` | 981 | `GET /api/users` returned the full list of all registered user emails and Firebase UIDs to any Firebase-authenticated caller. | High | Fixed | Restricted full user directory listing exclusively to the verified `OWNER_EMAIL` account; other signed-in users receive only their own user record. |
| Rate-Limit & Loopback Header Spoofing + Server Path Disclosure | `server.ts`, `server/securityUtils.ts`, `desktop-electron/main.cjs` | 95 | `trust proxy: true` and left-most `X-Forwarded-For` parsing allowed attackers to spoof headers to bypass rate limits; `isLoopbackRequest` trusted spoofable `Host` / `X-Forwarded-Host` headers on `/api/auto-backup` and leaked absolute disk paths; Electron `save-auto-backup` allowed absolute path overrides. | High | Fixed | Configured single-hop `trust proxy: 1`, switched rate limiting to Express-resolved `req.ip`, locked `/api/auto-backup` to direct local socket peers rejecting any proxy headers, returned relative backup paths only, confined Electron backups inside `Documents/BalaghatTrackerBackups`, and sanitized download/installer filenames. |
| Email OTP Flood, Brute Force & Missing Session Logout | `server.ts`, `src/components/OwnerDashboardView.tsx` | 678 | Distributed/spoofed IPs could repeatedly overwrite/flood owner OTP emails; OTP verify accepted arbitrary non-6-digit strings; `handleLogout` cleared client state only without revoking the server session token. | High | Fixed | Added an IP-independent 30-second OTP resend cooldown and hourly global cap, enforced strict 6-digit format validation (`isStrictSixDigitOtp`), bounded active owner sessions, added `POST /api/dashboard/logout` to revoke tokens immediately, and wired `handleLogout` to call it. |
| SSRF IPv6 Hex Mapping Bypass & Unsafe Redirects | `server/webhookSync.ts` | 64 | `isDisallowedIpv6` did not convert hex-encoded IPv4-mapped IPv6 addresses (e.g., `::ffff:7f00:1`, `::ffff:a9fe:a9fe`) or block NAT64/multicast forms, and webhook `fetch` automatically followed redirects. | High | Fixed | Added hex-pair-to-IPv4 parsing plus expanded loopback, NAT64 (`64:ff9b::`), Teredo (`2001:0:`), link-local, ULA, and multicast blocking, switched to `redirect: 'manual'` (up to 3 hops) validating each `Location` target via `isSafePublicHttpsUrl` while stripping `Authorization` headers across origins. |
| Raw HTML Email Injection | `server.ts`, `server/emailSummary.ts` | 99 | `POST /api/send-email-summary` forwarded caller-supplied `html` directly to Resend/SMTP, allowing crafted HTML phishing content to be emailed to `OWNER_EMAIL`. | High | Fixed | Ignored client-supplied `html`, clamped `subject`/`body` lengths, stripped control characters, always rendered HTML via `buildRtlEmailHtml` (which HTML-escapes every character), and added global per-recipient rate limits. |
| CSV Formula Injection, USSD `tel:` Injection & Prototype Keys | `src/components/OwnerDashboardView.tsx`, `src/utils/telemetrySync.ts`, `server.ts`, `src/App.tsx` | 365 | Operator telemetry values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` exported unescaped into dashboard CSVs, `tel:` links included raw `*`/`#` USSD/MMI characters, and nested sync/report objects did not strip `__proto__`/`constructor`/`prototype` keys. | High | Fixed | Added `neutralizeCsvCell` prefixing formula triggers, `sanitizeTelHref` blocking USSD-tainted numbers, server/client control-character sanitization, and `sanitizePlainObjectSafe` stripping prototype-polluting keys. Also hid/isolated locked DOM UI behind `AppLockModal` with a 5-failure progressive cooldown in `src/utils/dataProtection.ts`. |
| Download Header CRLF Injection & Raw IP Exposure | `server.ts`, `server/securityUtils.ts` | 284 | EXE/APK `Content-Disposition` filenames were not sanitized against quotes/CRLF, and `/api/dashboard/data` returned raw client IP addresses in JSON payloads. | Medium | Fixed | Applied `sanitizeAttachmentFilename` on binary downloads, omitted raw `ip` fields from `/api/dashboard/data` responses, and added rate limits to GitHub update routes. |

### Prior Hardening Retained
| Area | File | What It Protects Against |
|---|---|---|
| Removed Hardcoded Webhook URL | `server/webhookSync.ts`, `src/utils/realtimeOneDriveSync.ts` | Prevents packaged downloads from posting telemetry or user backups to hardcoded personal endpoints. |
| Confined Server Backup Writes | `server.ts` | Restricts `/api/auto-backup` output strictly inside `backups/` using `path.sep` prefix enforcement and `.sql` sanitization. |
| Pinned GitHub Release Repository | `server/githubUpdates.ts`, `desktop-electron/main.cjs` | Locks update checks and installer downloads strictly to `yousfyousf/wfm` over HTTPS GitHub hosts. |
| Strict `postMessage` Origin Verification | `server.ts`, `src/utils/composioService.ts` | Validates exact app origin when receiving OAuth popup completion messages. |
| Local AES-256-GCM Storage Encryption | `src/utils/dataProtection.ts` | Encrypts local report data at rest when AppLock is enabled using salted `PBKDF2-SHA256` (120k iterations) + `AES-256-GCM`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Cloud Integration Identity Scoping | `server.ts` (`resolveCloudCallerScope`) | Requires a valid Firebase ID token or Owner Dashboard Bearer token; binds non-owner requests to their verified `uid` and checks connected-account ownership before deletion. |
| Anti-Spoof Network & Rate Controls | `server.ts`, `server/securityUtils.ts` | Single-hop proxy trust (`trust proxy: 1`), bounded key rate-limiters, socket-peer loopback validation rejecting proxy headers, and global OTP/email throttles. |
| SSRF & Prototype-Pollution Hygiene | `server/webhookSync.ts` | Rejects hex/dotted mapped IPv6, NAT64, private IPv4, internal hostnames, and unsafe redirects; recursively strips `__proto__`, `constructor`, and `prototype` keys. |
| Safe Exports, Telemetry & Dialer URIs | `src/utils/telemetrySync.ts`, `src/components/OwnerDashboardView.tsx` | Escapes spreadsheet formula prefixes (`'`), strips ASCII control characters, rejects USSD `*`/`#` dialer links, and escapes HTML in outbound notification emails. |
| Local Lock & Fail-Closed UI | `src/utils/dataProtection.ts`, `src/App.tsx` | Locks local unlock verification for 30 seconds after 5 consecutive failures and hides underlying workspace containers (`aria-hidden` + `invisible`) while locked. |
| Dependency Audit | `package.json`, `bun.lock` | `bun audit` reported 4 transitive advisories (`@grpc/grpc-js` inside `firebase`/`firebase-admin`, `esbuild` inside dev tooling `vite`/`tsx`/`drizzle-kit`, and `uuid` inside `exceljs`) with no direct runtime secret leakage or exploitable app exposure. |

---

## PoC Verification

### 1. Unauthenticated Cloud Tool Execution & Account Takeover (`/api/composio/*`)
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication & Tenant Authorization on Server-Keyed API Routes |
| Impact | Critical |
| Affected File | `server.ts:1063-1380` & `src/utils/composioService.ts:64-370` |
| Test Scenario | Sending unauthenticated `POST /api/composio/execute` or `POST /api/composio/nl-query` or specifying another user's `userId`. |

#### How It Was Fixed
Added `resolveCloudCallerScope` in `server.ts` verifying either the Owner Dashboard Bearer token or `adminAuth.verifyIdToken` for Firebase ID tokens, binding non-owner `userId` values strictly to `fb_${decoded.uid}`, verifying ownership of connected accounts before deletion, and enforcing per-endpoint rate limits.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Caller invokes `POST /api/composio/execute` without a valid Bearer token or tries `userId: "victim"` | `resolveCloudCallerScope` extracts Bearer token (`server.ts:1072`) |
| 2 | Missing/invalid token fails verification (`adminAuth.verifyIdToken` / `activeOwnerSessions`); valid non-owner Firebase token overwrites `scopedUserId` with `fb_${decoded.uid}` (`server.ts:1089`) | Unauthorized calls receive HTTP `401`; non-owners cannot act on another user's `userId` |
| 3 | Rate limiter checks caller IP slot before reaching `composioClient` or `composioAiAgent` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Only authenticated users scoped to their own verified identity (or the verified owner session) can invoke Composio tools or Gemini-backed natural-language queries.

---

### 2. Loopback Check Bypass & Backup Path Disclosure (`/api/auto-backup` & Electron IPC)
#### Summary
| Field | Value |
|---|---|
| Issue Type | HTTP Header Spoofing / Arbitrary Local Directory Write |
| Impact | High |
| Affected File | `server.ts:201-460`, `server/securityUtils.ts:30-42`, `desktop-electron/main.cjs:194-220` |
| Test Scenario | Sending remote `POST /api/auto-backup` with spoofed `X-Forwarded-Host: localhost` or calling Electron `save-auto-backup` with `localDir: "C:\\Windows\\..."`. |

#### How It Was Fixed
`isLoopbackSocketRequest` rejects any request carrying `x-forwarded-for`, `x-forwarded-host`, or `forwarded` headers and verifies `req.socket.remoteAddress` directly (`127.0.0.1` / `::1`). Electron's `save-auto-backup` drops absolute-path handling and confines all paths inside `Documents/BalaghatTrackerBackups`. Express returns relative paths (`backups/<file>`) instead of full server filesystem paths.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Remote request arrives with `Host: localhost` and `X-Forwarded-Host: localhost` | `isLoopbackRequest(req)` delegates to `isLoopbackSocketRequest` (`server.ts:202`) |
| 2 | Presence of `xForwardedHost` returns `false` regardless of socket IP | Server returns `403` before touching disk (`server.ts:368`) |
| 3 | Electron `save-auto-backup` receives an absolute path | `path.isAbsolute(cleaned)` check forces fallback to `defaultDir` (`desktop-electron/main.cjs:203`) |

#### Conclusion
**Fix Verified** - Remote attackers cannot spoof loopback headers to write backup files, and Desktop backups remain strictly confined.

---

### 3. Hex IPv6 SSRF & Open Redirect Bypass in Webhook Sync
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery (SSRF) via Encoded IPv6 & HTTP 302 Redirects |
| Impact | High |
| Affected File | `server/webhookSync.ts:64-375` |
| Test Scenario | Configuring a webhook target or returning `302 Location` pointing to `https://[::ffff:7f00:1]/` or `http://169.254.169.254/latest/meta-data/`. |

#### How It Was Fixed
Extended `isDisallowedIpv6` with `hexPairToIpv4` decoding and expanded loopback/NAT64/multicast/link-local blocks, and switched `sendActionWebhook` from automatic redirect following to a manual 3-hop loop validating every `Location` target with `isSafePublicHttpsUrl` and stripping cross-origin `Authorization` headers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | URL `https://[::ffff:a9fe:a9fe]/` is checked by `isSafePublicHttpsUrl` | `isDisallowedIpv6` calls `hexPairToIpv4("a9fe:a9fe")` -> `169.254.169.254` (`server/webhookSync.ts:90`) |
| 2 | `isPrivateOrDisallowedIpv4("169.254.169.254")` returns `true` | Rejected before `fetchImpl` is invoked |
| 3 | Public webhook returns `302` redirecting to metadata endpoint | Manual redirect loop calls `isSafePublicHttpsUrl(nextUrl)` (`server/webhookSync.ts:354`), aborts immediately with status `400` |

#### Conclusion
**Fix Verified** - Covered by automated assertions in `server/webhookSync.test.ts`.

---

### 4. Raw HTML Email Injection & CSV / USSD Telemetry Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | HTML Email Injection, CSV Formula Injection (DDE), and Mobile `tel:` USSD Injection |
| Impact | High |
| Affected File | `server/emailSummary.ts:95-106`, `src/utils/telemetrySync.ts:368-378`, `src/components/OwnerDashboardView.tsx:365-400,851` |
| Test Scenario | Submitting raw `<script>` inside `html` to `/api/send-email-summary`, sending `=cmd|'/C calc'!A0` in `operatorName` exported via Dashboard CSV, or submitting `*#21#` as `operatorPhone` rendered inside an APK `tel:` link. |

#### How It Was Fixed
Stripped client `html` fields in `/api/send-email-summary` and `emailSummary.ts` so every email is rendered with `buildRtlEmailHtml` (HTML-escaping all text). Exported `neutralizeCsvCell` (prefixing leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`) and `sanitizeTelHref` (returning empty string if `*`, `#`, `;`, or `,` appear in `operatorPhone`) used in `OwnerDashboardView.tsx`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `html: "<script>..."` reaches `sendSummaryEmail` | `emailSummary.ts:104` ignores `input.html` and runs `buildRtlEmailHtml(subject, body)` |
| 2 | CSV export runs `neutralizeCsvCell("=cmd|...")` | Leading formula trigger is prefixed with `'` inside quotes (`telemetrySync.ts:371`) |
| 3 | Mobile card renders `ev.operatorPhone` containing `*#21#` | `sanitizeTelHref` detects USSD symbols and suppresses clickable `tel:` href (`OwnerDashboardView.tsx:851`) |

#### Conclusion
**Fix Verified** - Covered by automated regression tests in `server/securityAudit.test.ts` (all 133 suite tests passing).
