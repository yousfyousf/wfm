//! Rust port of `server/githubUpdates.ts`.
//!
//! Checks the pinned GitHub repository for a newer release / `version.json`
//! and returns trusted download metadata (with URL allow-listing), mirroring
//! the TypeScript contract exactly.

use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PINNED_GITHUB_REPO: &str = "yousfyousf/wfm";
const DEFAULT_GITHUB_REPO: &str = PINNED_GITHUB_REPO;
#[cfg(feature = "http")]
const REQUEST_TIMEOUT_MS: u64 = 10_000;
const DEFAULT_CURRENT_VERSION: &str = "2.0.26";

pub type BoxFuture<T> = Pin<Box<dyn Future<Output = T> + Send + 'static>>;

// ---------------------------------------------------------------------------
// Data types (mirror the TypeScript interfaces)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct GitHubUpdatesEnv {
    pub github_token: Option<String>,
    pub gh_token: Option<String>,
    pub github_repo: Option<String>,
}

impl Default for GitHubUpdatesEnv {
    fn default() -> Self {
        Self::from_process_env()
    }
}

impl GitHubUpdatesEnv {
    /// Reads the token/repo variables from the process environment.
    pub fn from_process_env() -> Self {
        Self {
            github_token: std::env::var("GITHUB_TOKEN").ok(),
            gh_token: std::env::var("GH_TOKEN").ok(),
            github_repo: std::env::var("GITHUB_REPO").ok(),
        }
    }

    /// Mirrors `env.GITHUB_TOKEN || env.GH_TOKEN || ''`.
    pub fn token(&self) -> String {
        self.github_token
            .as_ref()
            .or(self.gh_token.as_ref())
            .map(|t| t.trim().to_string())
            .unwrap_or_default()
    }
}

#[derive(Debug, Clone, Default)]
pub struct CheckParams {
    pub current_version: Option<String>,
    pub local_published_date: Option<String>,
    pub channel: Option<String>,
}

/// Raw HTTP result of a GET performed by a [`Fetcher`].
#[derive(Debug, Clone)]
pub struct FetchResult {
    /// HTTP status, or `0` when the request itself failed (network / timeout).
    pub status: u16,
    /// Parsed JSON body when available.
    pub data: Option<Value>,
}

impl FetchResult {
    pub fn http(status: u16, data: Option<Value>) -> Self {
        Self { status, data }
    }

    /// A transport-level failure (mirrors a throwing `fetch` in the TS code).
    pub fn transport_failure() -> Self {
        Self {
            status: 0,
            data: None,
        }
    }

    /// Mirrors the TS `res.ok` (2xx).
    pub fn is_ok(&self) -> bool {
        (200..300).contains(&self.status)
    }

    pub fn is_transport_failure(&self) -> bool {
        self.status == 0
    }
}

/// Abstraction over HTTP GET so the client can be tested with a mock.
#[async_trait]
pub trait Fetcher: Send + Sync {
    async fn get(&self, url: &str, headers: &HashMap<String, String>) -> FetchResult;
}

/// Test helper: wrap a *synchronous* responder as a [`Fetcher`]. Mock responses
/// are immediate (no real I/O), so a sync closure keeps the lifetimes simple.
pub struct MockFetcher {
    responder: Arc<dyn Fn(&str, &HashMap<String, String>) -> FetchResult + Send + Sync>,
}

impl MockFetcher {
    pub fn new<F>(responder: F) -> Self
    where
        F: Fn(&str, &HashMap<String, String>) -> FetchResult + Send + Sync + 'static,
    {
        Self {
            responder: Arc::new(responder),
        }
    }
}

#[async_trait]
impl Fetcher for MockFetcher {
    async fn get(&self, url: &str, headers: &HashMap<String, String>) -> FetchResult {
        (self.responder)(url, headers)
    }
}

// ---------------------------------------------------------------------------
// Pure helpers (mirror the exported functions)
// ---------------------------------------------------------------------------

/// Mirrors `normalizeGitHubRepoSlug`.
pub fn normalize_github_repo_slug(raw: Option<&str>) -> String {
    let trimmed = raw.unwrap_or("").trim();
    if trimmed.is_empty() {
        return DEFAULT_GITHUB_REPO.to_string();
    }

    let mut without_url = trimmed.to_string();
    if let Some(rest) = without_url
        .strip_prefix("https://github.com/")
        .or_else(|| without_url.strip_prefix("http://github.com/"))
    {
        without_url = rest.to_string();
    }
    while without_url.ends_with(".git") {
        without_url.truncate(without_url.len() - 4);
    }
    while without_url.starts_with('/') {
        without_url.remove(0);
    }
    while without_url.ends_with('/') {
        without_url.pop();
    }

    let parts: Vec<&str> = without_url.split('/').filter(|p| !p.is_empty()).collect();
    if parts.len() >= 2 {
        let clean = |p: &str| -> String {
            p.chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
                .collect()
        };
        let owner = clean(parts[0]);
        let repo = clean(parts[1]);
        if !owner.is_empty() && !repo.is_empty() {
            return format!("{owner}/{repo}");
        }
    }
    DEFAULT_GITHUB_REPO.to_string()
}

/// Mirrors `extractSemverFromText`.
pub fn extract_semver_from_text(text: Option<&str>) -> String {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"(\d+\.\d+\.\d+(?:\.\d+)?)").unwrap());
    text.and_then(|t| re.captures(t))
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .unwrap_or_default()
}

/// Mirrors `compareSemverStrings` — positive when `target` is newer than
/// `current`, zero when equal, negative when `current` is newer.
pub fn compare_semver_strings(current: &str, target: &str) -> i32 {
    fn parse(v: &str) -> [i64; 4] {
        let digits = v.trim_start_matches(|c: char| !c.is_ascii_digit());
        let mut out = [0i64; 4];
        for (i, part) in digits.split('.').take(4).enumerate() {
            out[i] = part.parse::<i64>().unwrap_or(0);
        }
        out
    }
    let c = parse(current);
    let t = parse(target);
    for i in 0..4 {
        if t[i] != c[i] {
            return t[i].saturating_sub(c[i]) as i32;
        }
    }
    0
}

/// Mirrors `isTrustedGitHubDownloadUrl` using a pure-Rust (regex) HTTPS URL
/// check so the default build has no native C dependencies.
pub fn is_trusted_github_download_url(raw_url: Option<&str>, pinned_repo: &str) -> bool {
    let Some(raw) = raw_url.map(|u| u.trim()) else {
        return false;
    };
    if raw.is_empty() {
        return false;
    }
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"^https://([^/]+)(/.*)?$").unwrap());
    let Some(caps) = re.captures(raw) else {
        return false;
    };
    let Some(host_capture) = caps.get(1) else {
        return false;
    };
    let host = host_capture.as_str().to_lowercase();
    let path = caps.get(2).map(|m| m.as_str()).unwrap_or("").to_lowercase();

    if host == "github.com" {
        return path.starts_with(&format!("/{}/", pinned_repo.to_lowercase()));
    }
    matches!(
        host.as_str(),
        "objects.githubusercontent.com" | "release-assets.githubusercontent.com"
    )
}

fn find_preview_asset<'a>(
    assets: &'a [Value],
    extension: &str,
    require_setup: bool,
    repo: &str,
) -> Option<&'a Value> {
    let suffix = format!(".{extension}");
    assets.iter().find(|asset| {
        let name = asset
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        let has_valid_size = asset
            .get("size")
            .and_then(Value::as_f64)
            .is_some_and(|size| size.is_finite() && size > 0.0);
        name.ends_with(&suffix)
            && (!require_setup || name.contains("setup"))
            && has_valid_size
            && is_trusted_github_download_url(
                asset.get("browser_download_url").and_then(Value::as_str),
                repo,
            )
    })
}

fn days_from_civil_date(year: i64, month: i64, day: i64) -> i64 {
    let adjusted_year = year - if month <= 2 { 1 } else { 0 };
    let era = adjusted_year.div_euclid(400);
    let year_of_era = adjusted_year - era * 400;
    let adjusted_month = month + if month > 2 { -3 } else { 9 };
    let day_of_year = (153 * adjusted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

fn parse_release_timestamp_nanos(value: &str) -> Option<i128> {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(
            r"^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|z|[+-]\d{2}:?\d{2})?)?$",
        )
        .unwrap()
    });
    let captures = re.captures(value.trim())?;
    let number = |index: usize| {
        captures
            .get(index)
            .and_then(|capture| capture.as_str().parse::<i64>().ok())
    };
    let year = number(1)?;
    let month = number(2)?;
    let day = number(3)?;
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        _ => return None,
    };
    if day < 1 || day > days_in_month {
        return None;
    }

    let has_time = captures.get(4).is_some();
    let hour = if has_time { number(4)? } else { 0 };
    let minute = if has_time { number(5)? } else { 0 };
    let second = if has_time { number(6)? } else { 0 };
    if hour > 23 || minute > 59 || second > 59 {
        return None;
    }

    let timezone = captures
        .get(8)
        .map(|capture| capture.as_str())
        .unwrap_or("");
    let offset_seconds = if timezone.is_empty() || timezone.eq_ignore_ascii_case("z") {
        0
    } else {
        let sign = if timezone.starts_with('+') { 1 } else { -1 };
        let digits = timezone[1..].replace(':', "");
        if digits.len() != 4 {
            return None;
        }
        let offset_hour = digits[..2].parse::<i64>().ok()?;
        let offset_minute = digits[2..].parse::<i64>().ok()?;
        if offset_hour > 23 || offset_minute > 59 {
            return None;
        }
        sign * (offset_hour * 3_600 + offset_minute * 60)
    };

    let fraction = captures
        .get(7)
        .map(|capture| capture.as_str())
        .unwrap_or("");
    let mut fractional_nanos = 0_i128;
    for (index, digit) in fraction.chars().take(9).enumerate() {
        fractional_nanos += (digit.to_digit(10)? as i128) * 10_i128.pow(8 - index as u32);
    }

    let seconds = (days_from_civil_date(year, month, day) as i128) * 86_400
        + (hour * 3_600 + minute * 60 + second - offset_seconds) as i128;
    Some(seconds * 1_000_000_000 + fractional_nanos)
}

fn preview_release_version_and_timestamp(release: &Value, repo: &str) -> Option<(String, i128)> {
    if release.get("prerelease").and_then(Value::as_bool) != Some(true)
        || release.get("draft").and_then(Value::as_bool) != Some(false)
    {
        return None;
    }

    let tag = release
        .get("tag_name")
        .and_then(Value::as_str)
        .unwrap_or("");
    let name = release.get("name").and_then(Value::as_str).unwrap_or("");
    let version = extract_semver_from_text(Some(tag));
    let version = if version.is_empty() {
        extract_semver_from_text(Some(name))
    } else {
        version
    };
    if version.is_empty() {
        return None;
    }

    let published_at = release.get("published_at").and_then(Value::as_str)?;
    let published_nanos = parse_release_timestamp_nanos(published_at)?;
    let assets = release.get("assets").and_then(Value::as_array)?;
    if find_preview_asset(assets, "exe", true, repo).is_none()
        || find_preview_asset(assets, "apk", false, repo).is_none()
    {
        return None;
    }

    let mut newest_nanos = published_nanos;
    if let Some(updated_at) = release.get("updated_at").and_then(Value::as_str) {
        if let Some(timestamp) = parse_release_timestamp_nanos(updated_at) {
            newest_nanos = newest_nanos.max(timestamp);
        }
    }
    for asset in assets {
        for field in ["updated_at", "created_at"] {
            if let Some(timestamp) = asset
                .get(field)
                .and_then(Value::as_str)
                .and_then(parse_release_timestamp_nanos)
            {
                newest_nanos = newest_nanos.max(timestamp);
            }
        }
    }
    Some((version, newest_nanos))
}

fn select_latest_complete_preview_release(releases: &[Value], repo: &str) -> Option<Value> {
    let mut best: Option<(String, i128, usize, Value)> = None;
    for (index, release) in releases.iter().enumerate() {
        let Some((version, timestamp)) = preview_release_version_and_timestamp(release, repo)
        else {
            continue;
        };
        let should_replace =
            best.as_ref()
                .map_or(true, |(best_version, best_timestamp, best_index, _)| {
                    let version_order = compare_semver_strings(best_version, &version);
                    version_order > 0
                        || (version_order == 0
                            && (timestamp > *best_timestamp
                                || (timestamp == *best_timestamp && index < *best_index)))
                });
        if should_replace {
            best = Some((version, timestamp, index, release.clone()));
        }
    }
    best.map(|(_, _, _, release)| release)
}

// ---------------------------------------------------------------------------
// Response types (serde shapes mirror the TypeScript JSON payloads)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdateStatus {
    Ok,
    NoPreview,
    PrivateOrNotFound,
    RateLimited,
    NetworkError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DateComparison {
    RemoteNewer,
    Same,
    LocalNewer,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubUpdateResponse {
    pub ok: bool,
    pub status: UpdateStatus,
    pub channel: String,
    pub is_prerelease: bool,
    pub latest_version: String,
    pub has_update: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_tag: Option<String>,
    pub release_title: String,
    pub release_notes: String,
    pub exe_download_url: String,
    pub apk_download_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exe_size_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub apk_size_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exe_asset_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub apk_asset_name: Option<String>,
    pub published_date: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commit_sha: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date_comparison: Option<DateComparison>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubDownloadedFile {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha: Option<String>,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubDownloadFilesResponse {
    pub ok: bool,
    pub latest_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_tag: Option<String>,
    pub exe_download_url: String,
    pub apk_download_url: String,
    pub downloaded_files: Vec<GitHubDownloadedFile>,
    pub fetched_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

pub struct GitHubUpdatesClient {
    env: GitHubUpdatesEnv,
    fetcher: Arc<dyn Fetcher>,
}

impl GitHubUpdatesClient {
    /// Build with an injected fetcher (used by tests and by future
    /// Axum/HTTP server wrappers that share one client).
    pub fn with_fetcher(env: GitHubUpdatesEnv, fetcher: Arc<dyn Fetcher>) -> Self {
        Self { env, fetcher }
    }

    /// Build from the process environment with the default HTTP fetcher.
    ///
    /// Requires the `http` feature (enables the native `reqwest` client).
    #[cfg(feature = "http")]
    pub async fn from_env() -> Self {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_millis(REQUEST_TIMEOUT_MS))
            .build()
            .expect("reqwest client");
        Self {
            env: GitHubUpdatesEnv::from_process_env(),
            fetcher: Arc::new(HttpFetcher { client }),
        }
    }

    fn headers(&self) -> HashMap<String, String> {
        let mut headers = HashMap::new();
        headers.insert("Accept".into(), "application/vnd.github.v3+json".into());
        headers.insert("User-Agent".into(), "BalaghatTracker-Updater".into());
        let token = self.env.token();
        if !token.is_empty() {
            let value = if token.to_lowercase().starts_with("bearer ") {
                token
            } else {
                format!("Bearer {token}")
            };
            headers.insert("Authorization".into(), value);
        }
        headers
    }

    async fn fetch_json(&self, url: &str) -> Result<FetchResult, ()> {
        let headers = self.headers();
        let res = self.fetcher.get(url, &headers).await;
        if res.is_transport_failure() {
            // Mirrors the throwing fetch() in the TS source -> network_error.
            return Err(());
        }
        Ok(res)
    }

    /// Mirrors `checkLatestFromGitHub`.
    pub async fn check_latest_from_github(&self, params: CheckParams) -> GitHubUpdateResponse {
        let fallback_version = current_version_param(&params);
        let channel = normalized_channel(params.channel.as_deref());
        match self.check_latest_inner(params).await {
            Ok(resp) => resp,
            Err(()) => GitHubUpdateResponse {
                ok: false,
                status: UpdateStatus::NetworkError,
                channel: channel.to_string(),
                is_prerelease: false,
                latest_version: fallback_version,
                has_update: false,
                release_tag: None,
                release_title: "تعذر الاتصال بخادم التحديثات حالياً".into(),
                release_notes: "تحقق من اتصال الإنترنت ثم أعد المحاولة.".into(),
                exe_download_url: default_download_url(channel, "exe"),
                apk_download_url: default_download_url(channel, "apk"),
                exe_size_bytes: None,
                apk_size_bytes: None,
                exe_asset_name: None,
                apk_asset_name: None,
                published_date: if channel == "preview" {
                    String::new()
                } else {
                    today()
                },
                published_at: None,
                commit_sha: None,
                date_comparison: None,
            },
        }
    }

    async fn check_latest_inner(&self, params: CheckParams) -> Result<GitHubUpdateResponse, ()> {
        let channel = normalized_channel(params.channel.as_deref());
        let is_preview = channel == "preview";
        let repo = normalize_github_repo_slug(
            self.env
                .github_repo
                .as_deref()
                .filter(|r| !r.trim().is_empty()),
        );
        let current_version = {
            let raw = params
                .current_version
                .clone()
                .unwrap_or_else(|| DEFAULT_CURRENT_VERSION.to_string());
            let stripped = raw.trim_start_matches(|c: char| !c.is_ascii_digit());
            if stripped.is_empty() {
                DEFAULT_CURRENT_VERSION.to_string()
            } else {
                stripped.to_string()
            }
        };

        // 1) GitHub releases. Preview candidates must match the TypeScript
        // completeness, trust, version, and publish-time checks; stable stays unchanged.
        let mut release_data: Option<Value> = None;
        let mut last_status: u16;
        if is_preview {
            let list_res = self
                .fetch_json(&format!(
                    "https://api.github.com/repos/{repo}/releases?per_page=30"
                ))
                .await?;
            last_status = list_res.status;
            if list_res.is_ok() {
                release_data = list_res
                    .data
                    .as_ref()
                    .and_then(|data| data.as_array())
                    .and_then(|releases| select_latest_complete_preview_release(releases, &repo));
            }
            if release_data.is_none() {
                let (status, title, notes) = if list_res.is_ok() {
                    (
                        UpdateStatus::NoPreview,
                        "لا يوجد إصدار معاينة منشور حالياً".to_string(),
                        "لم يتم العثور على إصدار معاينة منشور كامل بأصول EXE وAPK غير فارغة وروابط HTTPS موثوقة. لن يتم استخدام إصدار stable بديلاً.".to_string(),
                    )
                } else if matches!(last_status, 403 | 429) {
                    (
                        UpdateStatus::RateLimited,
                        "تعذر فحص إصدارات المعاينة بسبب حد الطلبات".to_string(),
                        "يرجى المحاولة مرة أخرى لاحقاً أو ضبط GITHUB_TOKEN.".to_string(),
                    )
                } else if last_status == 404 {
                    (
                        UpdateStatus::PrivateOrNotFound,
                        "مستودع إصدارات المعاينة خاص أو غير متاح".to_string(),
                        format!("تعذر الوصول إلى قائمة الإصدارات المنشورة في مستودع ({repo})."),
                    )
                } else {
                    (
                        UpdateStatus::NetworkError,
                        "تعذر الاتصال بقائمة إصدارات المعاينة".to_string(),
                        "تحقق من اتصال الإنترنت ثم أعد المحاولة.".to_string(),
                    )
                };
                return Ok(GitHubUpdateResponse {
                    ok: status == UpdateStatus::NoPreview,
                    status,
                    channel: channel.to_string(),
                    is_prerelease: false,
                    latest_version: current_version.clone(),
                    has_update: false,
                    release_tag: None,
                    release_title: title,
                    release_notes: notes,
                    exe_download_url: default_download_url(channel, "exe"),
                    apk_download_url: default_download_url(channel, "apk"),
                    exe_size_bytes: None,
                    apk_size_bytes: None,
                    exe_asset_name: None,
                    apk_asset_name: None,
                    published_date: String::new(),
                    published_at: None,
                    commit_sha: None,
                    date_comparison: None,
                });
            }
        } else {
            let latest_res = self
                .fetch_json(&format!(
                    "https://api.github.com/repos/{repo}/releases/latest"
                ))
                .await?;
            last_status = latest_res.status;

            if latest_res.is_ok() {
                if let Some(obj) = latest_res.data.as_ref().filter(|d| d.is_object()) {
                    release_data = Some(obj.clone());
                }
            } else if latest_res.status == 404 {
                let list_res = self
                    .fetch_json(&format!(
                        "https://api.github.com/repos/{repo}/releases?per_page=5"
                    ))
                    .await?;
                last_status = list_res.status;
                if list_res.is_ok() {
                    if let Some(arr) = list_res.data.as_ref().and_then(|d| d.as_array()) {
                        if !arr.is_empty() {
                            release_data = Some(arr[0].clone());
                        }
                    }
                }
            }
        }

        // 2) public/version.json & latest commit on the default branch
        let mut repo_version_json: Option<Value> = None;
        let mut latest_commit_sha = String::new();
        let mut latest_commit_date = String::new();
        let mut latest_commit_message = String::new();

        let mut contents_res = FetchResult::http(404, None);
        if !is_preview {
            contents_res = self
                .fetch_json(&format!(
                    "https://api.github.com/repos/{repo}/contents/public/version.json"
                ))
                .await?;
            if !contents_res.is_ok() && contents_res.status == 404 {
                contents_res = self
                    .fetch_json(&format!(
                        "https://api.github.com/repos/{repo}/contents/version.json"
                    ))
                    .await?;
            }
            if contents_res.is_ok() {
                if let Some(obj) = contents_res.data.as_ref().filter(|d| d.is_object()) {
                    repo_version_json = decoded_content_json(obj);
                }
            }

            // Fall back to the remote package.json when version.json has no version
            let has_version = repo_version_json
                .as_ref()
                .and_then(|v| v.get("version"))
                .is_some();
            if !has_version {
                let pkg_res = self
                    .fetch_json(&format!(
                        "https://api.github.com/repos/{repo}/contents/package.json"
                    ))
                    .await?;
                if pkg_res.is_ok() {
                    if let Some(obj) = pkg_res.data.as_ref().filter(|d| d.is_object()) {
                        if let Some(parsed) = decoded_content_json(obj) {
                            if parsed.get("version").is_some() {
                                let mut merged = repo_version_json
                                    .clone()
                                    .unwrap_or_else(|| Value::Object(serde_json::Map::new()));
                                if let (Some(m), Some(p)) =
                                    (merged.as_object_mut(), parsed.as_object())
                                {
                                    for (k, v) in p {
                                        m.insert(k.clone(), v.clone());
                                    }
                                    m.insert("version".into(), parsed["version"].clone());
                                }
                                repo_version_json = Some(merged);
                            }
                        }
                    }
                }
            }
        }

        if release_data.is_none()
            && last_status == 404
            && contents_res.status == 404
            && repo_version_json
                .as_ref()
                .and_then(|v| v.get("version"))
                .is_none()
        {
            let has_token = !self.env.token().is_empty();
            return Ok(GitHubUpdateResponse {
                ok: false,
                status: UpdateStatus::PrivateOrNotFound,
                channel: channel.to_string(),
                is_prerelease: false,
                latest_version: current_version.clone(),
                has_update: false,
                release_tag: None,
                release_title: "المستودع خاص أو غير متاح بدون رمز وصول".into(),
                release_notes: if has_token {
                    format!(
                        "تعذر العثور على إصدار أو ملف version.json في مستودع ({repo}). تأكد من رفع الملفات أو نشر Release."
                    )
                } else {
                    format!(
                        "المستودع ({repo}) خاص أو لا يحتوي على ملف version.json منشور. لفحص المستودع الخاص، أضف GITHUB_TOKEN في إعدادات الأسرار (Secrets) أو اربط مستودعاً عاماً في الإعدادات."
                    )
                },
                exe_download_url: "/api/download-exe".into(),
                apk_download_url: "/api/download-apk".into(),
                exe_size_bytes: None,
                apk_size_bytes: None,
                exe_asset_name: None,
                apk_asset_name: None,
                published_date: today(),
                published_at: None,
                commit_sha: None,
                date_comparison: None,
            });
        }

        if release_data.is_none()
            && repo_version_json
                .as_ref()
                .and_then(|v| v.get("version"))
                .is_none()
            && matches!(last_status, 403 | 429)
        {
            return Ok(GitHubUpdateResponse {
                ok: false,
                status: UpdateStatus::RateLimited,
                channel: channel.to_string(),
                is_prerelease: false,
                latest_version: current_version.clone(),
                has_update: false,
                release_tag: None,
                release_title: "تم تجاوز حد طلبات الفحص مؤقتاً".into(),
                release_notes:
                    "يرجى المحاولة مرة أخرى بعد قليل أو ضبط GITHUB_TOKEN لزيادة حد الطلبات.".into(),
                exe_download_url: "/api/download-exe".into(),
                apk_download_url: "/api/download-apk".into(),
                exe_size_bytes: None,
                apk_size_bytes: None,
                exe_asset_name: None,
                apk_asset_name: None,
                published_date: today(),
                published_at: None,
                commit_sha: None,
                date_comparison: None,
            });
        }

        let mut commits_res = self
            .fetch_json(&format!("https://api.github.com/repos/{repo}/commits/main"))
            .await?;
        if !commits_res.is_ok() && commits_res.status == 404 {
            commits_res = self
                .fetch_json(&format!(
                    "https://api.github.com/repos/{repo}/commits/master"
                ))
                .await?;
        }
        if commits_res.is_ok() {
            if let Some(obj) = commits_res.data.as_ref().filter(|d| d.is_object()) {
                latest_commit_sha = obj
                    .get("sha")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .chars()
                    .take(7)
                    .collect();
                latest_commit_date = obj
                    .pointer("/commit/committer/date")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let msg = obj
                    .get("commit")
                    .and_then(|c| c.get("message"))
                    .and_then(|m| m.as_str())
                    .unwrap_or("");
                latest_commit_message = msg.split('\n').next().unwrap_or("").to_string();
            }
        }

        // 3) Combine release metadata & remote version metadata
        let tag_str = release_data
            .as_ref()
            .and_then(|r| r.get("tag_name"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let rel_name = release_data
            .as_ref()
            .and_then(|r| r.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let rel_body = release_data
            .as_ref()
            .and_then(|r| r.get("body"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let rel_published_at = release_data
            .as_ref()
            .and_then(|r| r.get("published_at"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let is_prerelease = release_data
            .as_ref()
            .and_then(|release| release.get("prerelease"))
            .and_then(Value::as_bool)
            .unwrap_or(false);

        let version_from_tag = extract_semver_from_text(Some(&tag_str));
        let version_from_title = extract_semver_from_text(Some(&rel_name));
        let version_from_repo_json = extract_semver_from_text(
            repo_version_json
                .as_ref()
                .and_then(|v| v.get("version"))
                .and_then(|v| v.as_str()),
        );

        let candidates = [
            version_from_tag.as_str(),
            version_from_title.as_str(),
            version_from_repo_json.as_str(),
        ]
        .into_iter()
        .filter(|v| !v.is_empty())
        .collect::<Vec<_>>();

        let remote_highest_version = candidates.iter().fold(String::new(), |max, c| {
            if max.is_empty() {
                c.to_string()
            } else if compare_semver_strings(&max, c) > 0 {
                c.to_string()
            } else {
                max
            }
        });

        let published_date_source = if !rel_published_at.is_empty() {
            rel_published_at.clone()
        } else if let Some(pd) = repo_version_json
            .as_ref()
            .and_then(|v| v.get("publishedDate"))
            .and_then(|v| v.as_str())
        {
            pd.to_string()
        } else if !latest_commit_date.is_empty() {
            latest_commit_date.clone()
        } else {
            utc_rfc3339(SystemTime::now(), false)
        };
        let published_date: String = published_date_source.chars().take(10).collect();

        let local_date_str = params
            .local_published_date
            .as_deref()
            .unwrap_or("")
            .trim()
            .chars()
            .take(10)
            .collect::<String>();

        let date_comparison = if !local_date_str.is_empty() && !published_date.is_empty() {
            if published_date > local_date_str {
                Some(DateComparison::RemoteNewer)
            } else if published_date < local_date_str {
                Some(DateComparison::LocalNewer)
            } else {
                Some(DateComparison::Same)
            }
        } else {
            None
        };

        let has_newer_semver = !remote_highest_version.is_empty()
            && compare_semver_strings(&current_version, &remote_highest_version) > 0;
        let is_same_semver = !remote_highest_version.is_empty()
            && compare_semver_strings(&current_version, &remote_highest_version) == 0;

        let local_published_at = params.local_published_date.as_deref().unwrap_or("").trim();
        let local_preview_date = if local_published_at.contains('T') {
            local_published_at.to_string()
        } else {
            local_published_at.chars().take(10).collect()
        };
        let remote_preview_date = if local_published_at.contains('T') {
            rel_published_at.as_str()
        } else {
            published_date.as_str()
        };
        let has_newer_preview_build = is_preview
            && is_same_semver
            && !remote_preview_date.is_empty()
            && !local_preview_date.is_empty()
            && remote_preview_date > local_preview_date.as_str();
        let has_update = has_newer_semver || has_newer_preview_build;
        let reported_latest_version = if remote_highest_version.is_empty() {
            current_version.clone()
        } else {
            remote_highest_version.clone()
        };

        let mut exe_download_url = default_download_url(channel, "exe");
        let mut apk_download_url = default_download_url(channel, "apk");
        let mut exe_size_bytes: Option<u64> = None;
        let mut apk_size_bytes: Option<u64> = None;
        let mut exe_asset_name: Option<String> = None;
        let mut apk_asset_name: Option<String> = None;

        if let Some(assets) = release_data
            .as_ref()
            .and_then(|r| r.get("assets"))
            .and_then(|v| v.as_array())
        {
            let asset_name = |a: &Value| {
                a.get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_lowercase()
            };
            let setup_exe = assets.iter().find(|a| {
                let n = asset_name(a);
                n.contains("setup") && n.ends_with(".exe")
            });
            let any_exe = if is_preview {
                find_preview_asset(assets, "exe", true, &repo)
            } else {
                setup_exe.or_else(|| assets.iter().find(|a| asset_name(a).ends_with(".exe")))
            };
            let apk_asset = if is_preview {
                find_preview_asset(assets, "apk", false, &repo)
            } else {
                assets.iter().find(|a| asset_name(a).ends_with(".apk"))
            };

            if let Some(exe) = any_exe {
                if is_trusted_github_download_url(
                    exe.get("browser_download_url").and_then(|v| v.as_str()),
                    &repo,
                ) {
                    exe_download_url = exe
                        .get("browser_download_url")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    exe_asset_name = exe
                        .get("name")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    exe_size_bytes = exe
                        .get("size")
                        .and_then(|v| v.as_f64())
                        .filter(|f| f.is_finite() && *f > 0.0)
                        .map(|f| f as u64);
                }
            }
            if let Some(apk) = apk_asset {
                if is_trusted_github_download_url(
                    apk.get("browser_download_url").and_then(|v| v.as_str()),
                    &repo,
                ) {
                    apk_download_url = apk
                        .get("browser_download_url")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    apk_asset_name = apk
                        .get("name")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    apk_size_bytes = apk
                        .get("size")
                        .and_then(|v| v.as_f64())
                        .filter(|f| f.is_finite() && *f > 0.0)
                        .map(|f| f as u64);
                }
            }
        }

        let release_title;
        let release_notes;
        if has_update {
            release_title = repo_version_json
                .as_ref()
                .and_then(|v| v.get("releaseTitle"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| {
                    if !rel_name.is_empty() {
                        rel_name.clone()
                    } else {
                        format!("تحديث جديد متاح على GitHub (v{reported_latest_version})")
                    }
                });
            release_notes = repo_version_json
                .as_ref()
                .and_then(|v| v.get("releaseNotes"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .or_else(|| {
                    if !latest_commit_sha.is_empty() {
                        Some(format!(
                            "آخر تحديث ({latest_commit_sha}): {latest_commit_message}"
                        ))
                    } else {
                        None
                    }
                })
                .unwrap_or_else(|| {
                    if !rel_body.is_empty() {
                        rel_body.clone()
                    } else {
                        "يتوفر تحديث جديد جاهز للتحميل والتثبيت داخل البرنامج.".to_string()
                    }
                });
        } else if !remote_highest_version.is_empty()
            && compare_semver_strings(&current_version, &remote_highest_version) < 0
        {
            release_title = format!(
                "نسختك الحالية (v{current_version}) أحدث من مستودع GitHub (v{remote_highest_version})"
            );
            release_notes = format!(
                "الإصدار المتاح على GitHub حالياً هو v{remote_highest_version} بتاريخ {published_date}. نسختك الحالية (v{current_version}) لم تُرفع على GitHub بعد ولا يوجد تحديث أحدث."
            );
        } else if !remote_highest_version.is_empty() && is_same_semver {
            release_title = format!("البرنامج محدث ومطابق لمستودع GitHub (v{current_version})");
            release_notes = format!(
                "الإصدار وتاريخ النشر ({published_date}) متطابقان مع مستودع GitHub ولا يوجد إصدار أحدث."
            );
        } else {
            release_title = format!("أنت تستخدم الإصدار (v{current_version})");
            release_notes = "لم يتم العثور على إصدارات أحدث منشورة على GitHub.".to_string();
        }

        Ok(GitHubUpdateResponse {
            ok: true,
            status: UpdateStatus::Ok,
            channel: channel.to_string(),
            is_prerelease,
            latest_version: reported_latest_version,
            has_update,
            release_tag: if tag_str.is_empty() {
                None
            } else {
                Some(tag_str)
            },
            release_title,
            release_notes,
            exe_download_url,
            apk_download_url,
            exe_size_bytes,
            apk_size_bytes,
            exe_asset_name,
            apk_asset_name,
            published_date,
            published_at: if !rel_published_at.is_empty() {
                Some(rel_published_at)
            } else if !latest_commit_date.is_empty() {
                Some(latest_commit_date)
            } else {
                None
            },
            commit_sha: if latest_commit_sha.is_empty() {
                None
            } else {
                Some(latest_commit_sha)
            },
            date_comparison,
        })
    }

    /// Mirrors `downloadLatestGithubFiles`.
    pub async fn download_latest_github_files(
        &self,
        target_version: Option<String>,
    ) -> GitHubDownloadFilesResponse {
        let latest_meta = self
            .check_latest_from_github(CheckParams {
                current_version: target_version,
                local_published_date: None,
                channel: None,
            })
            .await;

        let repo = normalize_github_repo_slug(
            self.env
                .github_repo
                .as_deref()
                .filter(|r| !r.trim().is_empty()),
        );
        let files_to_fetch = ["public/version.json", "package.json", "index.html"];
        let mut downloaded_files: Vec<GitHubDownloadedFile> = Vec::new();

        for &file_path in &files_to_fetch {
            let url = format!("https://api.github.com/repos/{repo}/contents/{file_path}");
            if let Ok(res) = self.fetch_json(&url).await {
                if res.is_ok() {
                    if let Some(obj) = res.data.as_ref().filter(|d| d.is_object()) {
                        let size = match obj.get("content") {
                            Some(Value::String(c)) => {
                                let cleaned = c.replace('\n', "");
                                B64.decode(&cleaned).map(|b| b.len() as u64).unwrap_or(0)
                            }
                            _ => obj.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                        };
                        downloaded_files.push(GitHubDownloadedFile {
                            path: obj
                                .get("path")
                                .and_then(|v| v.as_str())
                                .unwrap_or(file_path)
                                .to_string(),
                            sha: obj
                                .get("sha")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                            size,
                        });
                    }
                }
            }
            // Continue with the remaining manifest files on errors.
        }

        let ok = latest_meta.ok || !downloaded_files.is_empty();
        GitHubDownloadFilesResponse {
            ok,
            latest_version: latest_meta.latest_version,
            release_tag: latest_meta.release_tag,
            exe_download_url: latest_meta.exe_download_url,
            apk_download_url: latest_meta.apk_download_url,
            downloaded_files,
            fetched_at: utc_rfc3339(SystemTime::now(), true),
            error: if !ok {
                Some(latest_meta.release_title.clone())
            } else {
                None
            },
        }
    }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

fn current_version_param(params: &CheckParams) -> String {
    let raw = params
        .current_version
        .clone()
        .unwrap_or_else(|| DEFAULT_CURRENT_VERSION.to_string());
    let stripped = raw.trim_start_matches(|c: char| !c.is_ascii_digit());
    if stripped.is_empty() {
        DEFAULT_CURRENT_VERSION.to_string()
    } else {
        stripped.to_string()
    }
}

fn normalized_channel(channel: Option<&str>) -> &'static str {
    if channel.is_some_and(|value| value.trim().eq_ignore_ascii_case("preview")) {
        "preview"
    } else {
        "stable"
    }
}

fn default_download_url(channel: &str, platform: &str) -> String {
    let path = match platform {
        "apk" => "/api/download-apk",
        _ => "/api/download-exe",
    };
    if channel == "preview" {
        format!("{path}?channel=preview-build")
    } else {
        path.to_string()
    }
}

fn today() -> String {
    civil_date_string(utc_timestamp_secs())
}

/// Whole-seconds since the Unix epoch (0 on a system clock before 1970).
fn utc_timestamp_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Current UTC "now" as an RFC-3339 string with the requested precision:
/// `"...Z"` for seconds or `"...123Z"` for milliseconds (pure std, no `chrono`).
fn utc_rfc3339(now: SystemTime, milliseconds: bool) -> String {
    let secs = now
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let (y, m, d) = civil_from_days(secs.div_euclid(86_400));
    let secs_of_day = secs.rem_euclid(86_400) as u32;
    let hh = (secs_of_day / 3600) as u32;
    let mm = ((secs_of_day % 3600) / 60) as u32;
    let ss = secs_of_day % 60;
    if milliseconds {
        let ms = now
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_millis())
            .unwrap_or(0);
        format!("{y:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}.{ms:03}Z")
    } else {
        format!("{y:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}Z")
    }
}

/// Current UTC date as "YYYY-MM-DD".
fn civil_date_string(secs: i64) -> String {
    let (y, m, d) = civil_from_days(secs.div_euclid(86_400));
    format!("{y:04}-{m:02}-{d:02}")
}

/// Convert a count of days since the civil epoch (1970-01-01) to a calendar
/// date. Howard Hinnant's `civil_from_days` algorithm (pure integer math).
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097).clamp(0, 146_096); // day of era
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365; // year of era
    let doy = doe - 365 * yoe + yoe / 4 - yoe / 100 + yoe / 400; // day of year
    let mp = (5 * doy + 2) / 153; // month proxy
    let (m, d) = if mp < 10 {
        ((mp + 3) as u32, (doy - (153 * mp + 2) / 5) as u32)
    } else {
        ((mp - 9) as u32, (doy - (153 * mp + 2) / 5 + 14) as u32)
    };
    let y = yoe as i64 + era * 400 - if m <= 2 { 1 } else { 0 } + 1969;
    (y, m, d)
}

/// Decode a GitHub `contents` payload (`content` is base64-encoded JSON text).
fn decoded_content_json(obj: &Value) -> Option<Value> {
    let encoded = obj.get("content")?.as_str()?;
    if encoded.trim().is_empty() {
        return None;
    }
    let cleaned = encoded.replace('\n', "");
    let bytes = B64.decode(&cleaned).ok()?;
    let text = String::from_utf8(bytes).ok()?;
    serde_json::from_str::<Value>(&text).ok()
}

/// The default HTTP fetcher built on `reqwest` (behind the `http` feature).
#[cfg(feature = "http")]
struct HttpFetcher {
    client: reqwest::Client,
}

#[cfg(feature = "http")]
#[async_trait]
impl Fetcher for HttpFetcher {
    async fn get(&self, url: &str, headers: &HashMap<String, String>) -> FetchResult {
        let mut req = self.client.get(url);
        for (k, v) in headers {
            req = req.header(k, v);
        }
        match req.send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let data = resp.json::<Value>().await.ok();
                FetchResult::http(status, data)
            }
            Err(_) => FetchResult::transport_failure(),
        }
    }
}
