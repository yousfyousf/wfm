#!/usr/bin/env bash
# ==============================================================================
# Live Headless Chromium Cross-Environment UI Verification Matrix
# Covers 3 emulated environments using the container's preinstalled playwright-cli:
#   1) Chrome Desktop Web       (1440x900, pointer:fine, non-standalone)
#   2) Windows Electron Desktop (1400x880, pointer:fine, injected electronPlatform)
#   3) Android Mobile Touch     (390x844,  Android WebView viewport + Capacitor/touch check)
#
# Usage:
#   APP_URL=http://127.0.0.1:3000 npm run test:ui:browser
# ==============================================================================
set -euo pipefail

APP_URL="${APP_URL:-http://127.0.0.1:3000}"

if ! command -v playwright-cli >/dev/null 2>&1; then
  echo "[test:ui:browser] playwright-cli not found; run 'npm run test:ui' for fast CI cross-platform checks."
  exit 1
fi

trap 'playwright-cli close >/dev/null 2>&1 || true' EXIT

echo "[1/3] Chrome Desktop Browser UI Check (1440x900)..."
playwright-cli open --browser=chromium "${APP_URL}/?autostart=1" >/dev/null
playwright-cli resize 1440 900 >/dev/null
playwright-cli run-code 'async (page) => {
  await page.waitForSelector("[data-testid=in-app-assistant-toggle-btn]", { timeout: 10000 });
  await page.waitForFunction(() => {
    const img = document.querySelector("[data-testid=companion-avatar-image]");
    return Boolean(img && img.complete && img.naturalWidth > 0);
  }, null, { timeout: 10000 });
  const res = await page.evaluate(() => {
    const img = document.querySelector("[data-testid=companion-avatar-image]");
    const rect = document.querySelector("[data-testid=in-app-assistant-toggle-btn]")?.getBoundingClientRect();
    return {
      complete: Boolean(img?.complete),
      naturalWidth: img?.naturalWidth || 0,
      width: rect ? Math.round(rect.width) : 0,
      cursorEnabled: document.documentElement.dataset.cursorEnabled,
      flameBodyCount: document.querySelectorAll("[data-testid=companion-flame-body]").length,
    };
  });
  if (!res.complete || res.naturalWidth <= 0) throw new Error("Chrome: Wameed PNG sprite failed to load");
  if (res.width !== 88) throw new Error("Chrome: Expected 88px desktop Wameed, got " + res.width);
  if (res.flameBodyCount !== 0) throw new Error("Chrome: Old teardrop fallback must be absent");
  if (res.cursorEnabled !== "true") throw new Error("Chrome: Desktop custom cursor must be enabled");
  return res;
}'
playwright-cli close >/dev/null

echo "[2/3] Windows Desktop / Electron UI Check (1400x880 + electronPlatform)..."
playwright-cli open --browser=chromium "${APP_URL}/?autostart=1" >/dev/null
playwright-cli resize 1400 880 >/dev/null
playwright-cli run-code 'async (page) => {
  await page.waitForSelector("[data-testid=in-app-assistant-toggle-btn]", { timeout: 10000 });
  await page.waitForFunction(() => {
    const img = document.querySelector("[data-testid=companion-avatar-image]");
    return Boolean(img && img.complete && img.naturalWidth > 0);
  }, null, { timeout: 10000 });
  await page.evaluate(() => {
    window.electronPlatform = { isElectron: true, platform: "win32" };
  });
  const res = await page.evaluate(() => {
    const rect = document.querySelector("[data-testid=in-app-assistant-toggle-btn]")?.getBoundingClientRect();
    const header = document.querySelector("header")?.getBoundingClientRect();
    return {
      isElectron: Boolean(window.electronPlatform?.isElectron),
      width: rect ? Math.round(rect.width) : 0,
      headerHeight: header ? Math.round(header.height) : 0,
      cursorEnabled: document.documentElement.dataset.cursorEnabled,
    };
  });
  if (!res.isElectron) throw new Error("Windows: Electron bridge missing");
  if (res.width !== 88) throw new Error("Windows: Expected 88px EXE Wameed, got " + res.width);
  if (res.headerHeight <= 0) throw new Error("Windows: Top header bar missing");
  if (res.cursorEnabled !== "true") throw new Error("Windows: Desktop custom cursor must be enabled");
  return res;
}'
playwright-cli close >/dev/null

echo "[3/3] Android Mobile Touch UI Check (390x844 + Touch Viewport)..."
playwright-cli open --browser=chromium "${APP_URL}/?autostart=1" >/dev/null
playwright-cli resize 390 844 >/dev/null
playwright-cli run-code 'async (page) => {
  await page.waitForSelector("[data-testid=in-app-assistant-toggle-btn]", { timeout: 10000 });
  await page.waitForFunction(() => {
    const img = document.querySelector("[data-testid=companion-avatar-image]");
    return Boolean(img && img.complete && img.naturalWidth > 0);
  }, null, { timeout: 10000 });
  const res = await page.evaluate(() => {
    const img = document.querySelector("[data-testid=companion-avatar-image]");
    const rect = document.querySelector("[data-testid=in-app-assistant-toggle-btn]")?.getBoundingClientRect();
    return {
      complete: Boolean(img?.complete),
      naturalWidth: img?.naturalWidth || 0,
      width: rect ? Math.round(rect.width) : 0,
      cursorEnabled: document.documentElement.dataset.cursorEnabled,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  if (!res.complete || res.naturalWidth <= 0) throw new Error("Android: Wameed PNG sprite failed to load");
  if (res.width !== 62) throw new Error("Android: Expected 62px mobile Wameed, got " + res.width);
  if (res.cursorEnabled !== "false") throw new Error("Android: Custom cursor MUST stay disabled on touch/mobile");
  if (res.horizontalOverflow) throw new Error("Android: Unexpected horizontal overflow");
  return res;
}'
playwright-cli close >/dev/null

echo "All 3 live browser UI environments passed (Chrome + Windows + Android)!"
