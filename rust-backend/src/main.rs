use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use std::sync::Arc;
use wfm_github_updates::{CheckParams, GitHubUpdatesClient};

#[derive(Clone)]
struct AppState {
    client: Arc<GitHubUpdatesClient>,
}

#[derive(Deserialize)]
struct UpdatesQuery {
    currentVersion: Option<String>,
    channel: Option<String>,
}

async fn github_updates_handler(
    State(state): State<AppState>,
    query: Query<UpdatesQuery>,
) -> Json<serde_json::Value> {
    let params = CheckParams {
        current_version: query.currentVersion.clone(),
        local_published_date: None,
        channel: query.channel.clone(),
    };
    let res = state.client.check_latest_from_github(params).await;
    Json(serde_json::to_value(res).unwrap())
}

#[derive(Deserialize)]
struct DownloadFilesQuery {
    targetVersion: Option<String>,
}

async fn github_download_files_handler(
    State(state): State<AppState>,
    query: Query<DownloadFilesQuery>,
) -> Json<serde_json::Value> {
    let res = state
        .client
        .download_latest_github_files(query.targetVersion.clone())
        .await;
    Json(serde_json::to_value(res).unwrap())
}

#[tokio::main]
async fn main() {
    let client = Arc::new(GitHubUpdatesClient::from_env().await);
    let state = AppState { client };

    let app = Router::new()
        .route("/api/github-updates", get(github_updates_handler))
        .route(
            "/api/github-download-files",
            get(github_download_files_handler),
        )
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3001").await.unwrap();
    println!("Rust Backend listening on http://0.0.0.0:3001");
    axum::serve(listener, app).await.unwrap();
}
