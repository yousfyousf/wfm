use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use serde_json::json;
use wfm_github_updates::{
    CheckParams, FetchResult, GitHubUpdatesClient, GitHubUpdatesEnv, MockFetcher, UpdateStatus,
    extract_semver_from_text, normalize_github_repo_slug,
};

fn env(repo: Option<&str>, token: Option<&str>) -> GitHubUpdatesEnv {
    GitHubUpdatesEnv {
        github_token: token.map(|s| s.to_string()),
        gh_token: None,
        github_repo: repo.map(|s| s.to_string()),
    }
}

fn b64json(v: serde_json::Value) -> String {
    B64.encode(v.to_string())
}

/// Drive a future to completion with a no-op waker. The mock fetcher is
/// fully synchronous (it never actually suspends), so one single-threaded
/// poll loop is sufficient and no async runtime (tokio) is required — this
/// keeps the test binary pure-Rust so it links with rust-lld on machines
/// without a full native C toolchain.
fn block_on<T>(future: impl Future<Output = T>) -> T {
    fn raw_waker() -> std::task::RawWaker {
        std::task::RawWaker::new(
            std::ptr::null(),
            &std::task::RawWakerVTable::new(|_| raw_waker(), |_| {}, |_| {}, |_| {}),
        )
    }
    let waker = unsafe { std::task::Waker::from_raw(raw_waker()) };
    let mut ctx = std::task::Context::from_waker(&waker);
    let mut future = Box::pin(future);
    loop {
        match future.as_mut().poll(&mut ctx) {
            std::task::Poll::Ready(v) => return v,
            std::task::Poll::Pending => panic!("future unexpectedly suspended"),
        }
    }
}

fn client_of(
    e: GitHubUpdatesEnv,
    captured: Option<Arc<Mutex<String>>>,
    responder: impl Fn(&str, &HashMap<String, String>) -> FetchResult + Send + Sync + 'static,
) -> GitHubUpdatesClient {
    let fetcher = if let Some(captured) = captured {
        let r: Arc<dyn Fn(&str, &HashMap<String, String>) -> FetchResult + Send + Sync> =
            Arc::new(responder);
        MockFetcher::new(move |url: &str, h: &HashMap<String, String>| {
            if let Some(a) = h.get("Authorization") {
                *captured.lock().unwrap() = a.clone();
            }
            (r)(url, h)
        })
    } else {
        MockFetcher::new(responder)
    };
    GitHubUpdatesClient::with_fetcher(e, Arc::new(fetcher))
}

// ---------------------------------------------------------------------------
// 1 + 2: pure helpers
// ---------------------------------------------------------------------------

#[test]
fn normalize_repo_slug() {
    assert_eq!(normalize_github_repo_slug(Some("yousfyousf/wfm")), "yousfyousf/wfm");
    assert_eq!(
        normalize_github_repo_slug(Some("https://github.com/yousfyousf/wfm.git")),
        "yousfyousf/wfm"
    );
    assert_eq!(normalize_github_repo_slug(Some("")), "yousfyousf/wfm");
}

#[test]
fn extract_semver() {
    assert_eq!(extract_semver_from_text(Some("v1.2.4")), "1.2.4");
    assert_eq!(
        extract_semver_from_text(Some("أحدث نسخة 1.3.0 — بناء رقم 18")),
        "1.3.0"
    );
    assert_eq!(extract_semver_from_text(Some("latest-build")), "");
}

// ---------------------------------------------------------------------------
// 3: private_or_not_found when the repository 404s across endpoints
// ---------------------------------------------------------------------------

#[test]
fn reports_private_or_not_found() {
    let client = client_of(env(None, None), None, |_url, _h| {
        FetchResult::http(404, Some(json!({})))
    });
    let res = block_on(client.check_latest_from_github(CheckParams {
        current_version: Some("1.2.0".into()),
        local_published_date: None,
    }));
    assert!(!res.ok);
    assert_eq!(res.status, UpdateStatus::PrivateOrNotFound);
    assert!(!res.has_update);
    assert_eq!(res.exe_download_url, "/api/download-exe");
    assert_eq!(res.apk_download_url, "/api/download-apk");
}

// ---------------------------------------------------------------------------
// 4: sends GITHUB_TOKEN and detects a newer release + assets
// ---------------------------------------------------------------------------

#[test]
fn sends_token_and_detects_newer_release() {
    let captured = Arc::new(Mutex::new(String::new()));
    let client = client_of(
        env(Some("yousfyousf/wfm"), Some("ghp_test123")),
        Some(captured.clone()),
        |url, _h| {
            if url.ends_with("/releases/latest") {
                FetchResult::http(
                    200,
                    Some(json!({
                        "tag_name": "latest-build",
                        "name": "أحدث نسخة 1.3.0 — بناء رقم 25",
                        "published_at": "2026-12-01T10:00:00Z",
                        "html_url": "https://github.com/yousfyousf/wfm/releases/tag/latest-build",
                        "assets": [
                          { "name": "BalaghatTracker-Setup-x64.exe",
                            "browser_download_url": "https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe" },
                          { "name": "BalaghatTracker-Android.apk",
                            "browser_download_url": "https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk" }
                        ]
                    })),
                )
            } else if url.ends_with("/commits/main") {
                FetchResult::http(
                    200,
                    Some(json!({
                        "sha": "abc1234567",
                        "commit": { "message": "تحديث المزايا", "committer": { "date": "2026-12-01T10:00:00Z" } }
                    })),
                )
            } else {
                FetchResult::http(404, Some(json!({})))
            }
        },
    );
    let res = block_on(client.check_latest_from_github(CheckParams {
        current_version: Some("1.2.0".into()),
        local_published_date: None,
    }));
    assert_eq!(*captured.lock().unwrap(), "Bearer ghp_test123");
    assert!(res.ok);
    assert_eq!(res.status, UpdateStatus::Ok);
    assert_eq!(res.latest_version, "1.3.0");
    assert!(res.has_update);
    assert_eq!(res.commit_sha.as_deref(), Some("abc1234"));
    assert!(res.exe_download_url.ends_with("BalaghatTracker-Setup-x64.exe"));
    assert!(res.apk_download_url.ends_with("BalaghatTracker-Android.apk"));

    // An older 1.1.0 remote release must NOT trigger update when current is 1.2.0
    let older = client_of(env(Some("yousfyousf/wfm"), None), None, |url, _h| {
        if url.ends_with("/releases/latest") {
            FetchResult::http(
                200,
                Some(json!({
                    "tag_name": "latest-build",
                    "name": "الإصدار 1.1.0",
                    "published_at": "2026-12-01T09:00:00Z"
                })),
            )
        } else {
            FetchResult::http(404, Some(json!({})))
        }
    });
    let older_res = block_on(older.check_latest_from_github(CheckParams {
        current_version: Some("1.2.0".into()),
        local_published_date: None,
    }));
    assert!(older_res.ok);
    assert!(!older_res.has_update);
    assert_eq!(older_res.latest_version, "1.1.0");
}

// ---------------------------------------------------------------------------
// 5: downloadLatestGithubFiles fetches release metadata + repo files
// ---------------------------------------------------------------------------

#[test]
fn download_files_cleanly() {
    let client = client_of(env(Some("yousfyousf/wfm"), None), None, |url, _h| {
        if url.ends_with("/releases/latest") {
            FetchResult::http(
                200,
                Some(json!({
                    "tag_name": "v1.4.0",
                    "name": "الإصدار 1.4.0",
                    "published_at": "2026-12-02T12:00:00Z"
                })),
            )
        } else if url.contains("/contents/public/version.json") {
            FetchResult::http(
                200,
                Some(json!({
                    "path": "public/version.json", "sha": "sha-ver",
                    "content": b64json(json!({"version":"1.4.0"}))
                })),
            )
        } else if url.contains("/contents/package.json") {
            FetchResult::http(
                200,
                Some(json!({
                    "path": "package.json", "sha": "sha-pkg",
                    "content": b64json(json!({"version":"1.4.0"}))
                })),
            )
        } else if url.contains("/contents/index.html") {
            FetchResult::http(
                200,
                Some(json!({
                    "path": "index.html", "sha": "sha-html",
                    "content": b64json(json!({"version":"1.4.0"}))
                })),
            )
        } else {
            FetchResult::http(404, Some(json!({})))
        }
    });
    let res = block_on(client.download_latest_github_files(Some(
        "1.3.0".into(),
    )));
    assert!(res.ok);
    assert_eq!(res.latest_version, "1.4.0");
    assert_eq!(res.downloaded_files.len(), 3);
    assert_eq!(
        res.downloaded_files
            .iter()
            .map(|f| f.path.as_str())
            .collect::<Vec<_>>(),
        vec!["public/version.json", "package.json", "index.html"]
    );
}

// ---------------------------------------------------------------------------
// 6: pins the repo and rejects untrusted external download URLs
// ---------------------------------------------------------------------------

#[test]
fn rejects_untrusted_download_urls() {
    let client = client_of(env(Some("yousfyousf/wfm"), None), None, |_url, _h| {
        FetchResult::http(
            200,
            Some(json!({
                "tag_name": "v1.5.0",
                "name": "إصدار جديد",
                "assets": [
                  { "name": "BalaghatTracker-Setup-x64.exe",
                    "browser_download_url": "https://evil.example.org/payload.exe" },
                  { "name": "BalaghatTracker-Android.apk",
                    "browser_download_url": "https://github.com/yousfyousf/wfm/releases/download/v1.5.0/app.apk" }
                ]
            })),
        )
    });
    let res = block_on(client.check_latest_from_github(CheckParams {
        current_version: Some("1.2.5".into()),
        local_published_date: None,
    }));
    assert!(res.ok);
    assert_eq!(res.latest_version, "1.5.0");
    assert_eq!(res.exe_download_url, "/api/download-exe");
    assert_eq!(
        res.apk_download_url,
        "https://github.com/yousfyousf/wfm/releases/download/v1.5.0/app.apk"
    );
}

// ---------------------------------------------------------------------------
// 7: strictly match semver; avoid false update when latest-build is newer
// ---------------------------------------------------------------------------

#[test]
fn strict_semver_no_false_update() {

    let same = client_of(env(Some("yousfyousf/wfm"), None), None, |url, _h| {
        if url.ends_with("/releases/latest") {
            FetchResult::http(
                200,
                Some(json!({
                    "tag_name": "latest-build",
                    "name": "الإصدار 1.2.7",
                    "published_at": "2026-12-03T18:00:00Z"
                })),
            )
        } else if url.contains("/contents/public/version.json") {
            FetchResult::http(
                200,
                Some(json!({
                    "content": b64json(json!({"version":"1.2.7","publishedDate":"2026-12-03"}))
                })),
            )
        } else {
            FetchResult::http(404, Some(json!({})))
        }
    });
    let same_res = block_on(same.check_latest_from_github(CheckParams {
        current_version: Some("1.2.7".into()),
        local_published_date: Some("2026-12-02".into()),
    }));
    assert!(same_res.ok);
    assert_eq!(same_res.latest_version, "1.2.7");
    assert!(!same_res.has_update);

    let ahead = client_of(env(Some("yousfyousf/wfm"), None), None, |url, _h| {
        if url.contains("/contents/public/version.json") {
            FetchResult::http(
                200,
                Some(json!({
                    "content": b64json(json!({"version":"1.2.6","publishedDate":"2026-12-02"}))
                })),
            )
        } else {
            FetchResult::http(404, Some(json!({})))
        }
    });
    let ahead_res = block_on(ahead.check_latest_from_github(CheckParams {
        current_version: Some("1.2.7".into()),
        local_published_date: None,
    }));
    assert!(ahead_res.ok);
    assert_eq!(ahead_res.latest_version, "1.2.6");
    assert!(!ahead_res.has_update);

    let newer = client_of(env(Some("yousfyousf/wfm"), None), None, |url, _h| {
        if url.contains("/contents/public/version.json") {
            FetchResult::http(
                200,
                Some(json!({
                    "content": b64json(json!({"version":"1.2.8","publishedDate":"2026-12-04"}))
                })),
            )
        } else {
            FetchResult::http(404, Some(json!({})))
        }
    });
    let newer_res = block_on(newer.check_latest_from_github(CheckParams {
        current_version: Some("1.2.7".into()),
        local_published_date: None,
    }));
    assert!(newer_res.ok);
    assert_eq!(newer_res.latest_version, "1.2.8");
    assert!(newer_res.has_update);
}
