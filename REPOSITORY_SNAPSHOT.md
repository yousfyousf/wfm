# REPOSITORY SNAPSHOT — نظام المتابعة (WFM)

## 1. Architecture & Modules

### Project Structure
```
wfm/
├── src/                    # Frontend (React + Vite)
│   ├── App.tsx             # Main app component
│   ├── components/         # UI components
│   ├── utils/              # Utilities (versionTracker, telemetrySync, etc.)
│   └── ...
├── server/                 # Server-side modules
│   ├── telemetryStore.ts   # User approval, sync, workspace stores
│   ├── envConfig.ts        # Environment configuration
│   └── *.test.ts           # 40+ test files
├── server.ts               # Main Express server (6000+ lines)
├── desktop-electron/       # Electron desktop app
├── mobile-android/         # Android (Capacitor)
├── python_app/             # Python PyQt6 desktop app
├── rust-core/              # Rust core library
├── rust-github-updates/    # Rust GitHub updates checker
├── .github/workflows/      # CI/CD (build-exe-apk.yml)
├── Dockerfile              # Multi-stage Docker build
├── scripts/bump-version.js # Version bumping script
└── public/                 # Static assets
```

### Data Flow
```
Client (Web/APK/EXE) → Cloud Run (Express/TS) → Neon SQL (Durable)
                                    ↓
                              In-memory stores (per-instance)
                                    ↓
                              refreshFromDurable() on each request
```

### Key Components
| Component | Role |
|-----------|------|
| `server.ts` | Express server, auth, sync, community, workspace |
| `telemetryStore.ts` | User approval, banned users, telemetry, workspaces |
| `versionTracker.ts` | Version tracking & update checks |
| `telemetrySync.ts` | Client-side sync & cooldown management |
| `App.tsx` | Main React component |

## 2. Change History

### Version Timeline
| Version | Commit | Key Changes |
|---------|--------|-------------|
| v2.0.40 | Initial | Base version |
| v2.0.96 | Various | Bug fixes, sync improvements |
| v2.0.98 | 6d84bcb | Clean debug logs, version sync |
| v2.0.99 | 1a56eaf | Async requireOperatorOrOwnerSession, durable refresh before auth |
| v2.1.0 | dd228ae | 503 on DB failure, Cloud Run deploy CI, test fixes |

### Key Improvements (v2.0.96 → v2.1.0)
1. **Auth & Sync**: `requireOperatorOrOwnerSession` now async, calls `refreshFromDurable()` before approval check
2. **Error Handling**: Durable refresh failure returns 503 instead of swallowing error
3. **CI/CD**: Added Cloud Run deploy job to workflow with post-deploy version verification
4. **Tests**: Fixed versionTracker test regex for v2.1.0

## 3. Commits & GitHub Status

### Recent Commits on main
| Commit | Message | Files |
|--------|---------|-------|
| dd228ae | chore: clean up temporary files | 2 files |
| e7ec4ed | feat: v2.1.0 - async durable refresh, Cloud Run deploy CI, 503 on DB failure | 16 files |
| 1a56eaf | chore: remove network_trace.cjs | 1 file |
| f9d171f | fix: make requireOperatorOrOwnerSession async with durable refresh before auth check | 13 files |
| 6d84bcb | clean: remove debug console logs from versionTracker.test.ts | 1 file |

### GitHub Status
- **Branch:** main (no pending branches)
- **GitHub Actions (latest):** success (5/5 jobs green)
- **GitHub Releases:** latest-build (v2.0.98, 4 assets: 3 EXE + 1 APK)
- **Cloud Run:** v2.0.98 (NOT updated to v2.1.0 — deploy needed)

## 4. Current Reality

### Resolved:
- ✅ TypeScript compiles (0 errors)
- ✅ npm run test:release: ALL PASS
- ✅ Rust tests: 8/8 + 11/11 pass
- ✅ Python tests: 7/7 pass
- ✅ GitHub Actions: 5/5 green
- ✅ Version synced across all files (2.1.0)

### Remaining:
- ❌ Cloud Run still on v2.0.98 (deploy needed with gcloud)
- ❌ Service Worker cache strategy not verified
- ❌ No E2E browser tests
- ❌ No cross-device sync tests

## 5. Verification Sources
| Information | Source | Date |
|-------------|--------|------|
| Local version 2.1.0 | `grep` on package.json, versionTracker.ts | 2026-12-26 |
| Cloud Run version 2.0.98 | `curl /api/version` | 2026-12-26 |
| GitHub Actions status | GitHub API | 2026-12-26 |
| GitHub Releases assets | GitHub API | 2026-12-26 |
| TypeScript compilation | `npx tsc --noEmit` | 2026-12-26 |
| Test results | `npm run test:release` | 2026-12-26 |
| Rust tests | `cargo test` | 2026-12-26 |
| Python tests | `python3 -m unittest` | 2026-12-26 |

---
*Snapshot generated: 2026-12-26*
*Final commit: dd228ae (main)*
*Local version: 2.1.0 | Live version: 2.0.98 (MISMATCH — deploy needed)*
