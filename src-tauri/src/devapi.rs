//! Opt-in, hardened local REST API (off by default).
//!
//! * binds 127.0.0.1:7420 only,
//! * every request needs `Authorization: Bearer <per-session token>`,
//! * any request carrying an `Origin` header is rejected (no CORS, so a web
//!   page can never talk to it),
//! * `Host` must be exactly `127.0.0.1:7420` or `localhost:7420` (DNS
//!   rebinding defence).

use crate::access;
use crate::state::AppCore;
use axum::extract::{Path, Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::{Arc, Mutex};
use tokio::sync::oneshot;

pub const DEV_API_PORT: u16 = 7420;
pub const ALLOWED_HOSTS: [&str; 2] = ["127.0.0.1:7420", "localhost:7420"];

/// 32 cryptographically random bytes, hex encoded (64 chars).
pub fn generate_token() -> String {
    let mut buf = [0u8; 32];
    getrandom::fill(&mut buf).expect("OS RNG unavailable");
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[derive(Clone)]
pub struct ApiState {
    pub core: Arc<AppCore>,
    pub token: Arc<str>,
}

fn reject(status: StatusCode, msg: &str) -> Response {
    (status, Json(json!({ "error": msg }))).into_response()
}

/// Pure header check, shared by the middleware and tests.
pub fn check_headers(headers: &HeaderMap, token: &str) -> Result<(), (StatusCode, &'static str)> {
    if headers.contains_key(header::ORIGIN) {
        return Err((StatusCode::FORBIDDEN, "requests with an Origin header are not allowed"));
    }
    let host = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .unwrap_or("");
    if !ALLOWED_HOSTS.iter().any(|a| a.eq_ignore_ascii_case(host)) {
        return Err((StatusCode::MISDIRECTED_REQUEST, "invalid Host header"));
    }
    let presented = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "))
        .unwrap_or("");
    if presented.is_empty() || !constant_time_eq(presented.as_bytes(), token.as_bytes()) {
        return Err((StatusCode::UNAUTHORIZED, "missing or invalid bearer token"));
    }
    Ok(())
}

async fn guard(State(st): State<ApiState>, req: Request, next: Next) -> Response {
    match check_headers(req.headers(), &st.token) {
        Ok(()) => next.run(req).await,
        Err((code, msg)) => reject(code, msg),
    }
}

async fn health(State(st): State<ApiState>) -> Json<serde_json::Value> {
    Json(json!({
        "status": "ok",
        "app": "DiskVerse",
        "version": env!("CARGO_PKG_VERSION"),
        "scan": st.core.summary(),
    }))
}

async fn drives() -> Json<Vec<access::DriveInfo>> {
    Json(tokio::task::spawn_blocking(access::list_drives).await.unwrap_or_default())
}

async fn node(State(st): State<ApiState>, Path(id): Path<u32>) -> Response {
    match st.core.node_view(id) {
        Ok(v) => Json(v).into_response(),
        Err(e) => reject(StatusCode::NOT_FOUND, &e),
    }
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(default)]
    q: String,
}

async fn search(State(st): State<ApiState>, Query(q): Query<SearchQuery>) -> Response {
    if q.q.trim().is_empty() {
        return reject(StatusCode::BAD_REQUEST, "query parameter `q` is required");
    }
    match st.core.search(&q.q) {
        Ok(v) => Json(v).into_response(),
        Err(e) => reject(StatusCode::CONFLICT, &e),
    }
}

async fn cleanup(State(st): State<ApiState>) -> Response {
    let core = st.core.clone();
    match tokio::task::spawn_blocking(move || core.cleanup_candidates()).await {
        Ok(Ok(v)) => Json(v).into_response(),
        Ok(Err(e)) => reject(StatusCode::CONFLICT, &e),
        Err(_) => reject(StatusCode::INTERNAL_SERVER_ERROR, "internal error"),
    }
}

async fn not_found() -> Response {
    reject(StatusCode::NOT_FOUND, "not found")
}

/// Read-only router. The guard wraps every route, including the fallback.
pub fn router(core: Arc<AppCore>, token: &str) -> Router {
    let st = ApiState {
        core,
        token: Arc::from(token),
    };
    Router::new()
        .route("/api/health", get(health))
        .route("/api/drives", get(drives))
        .route("/api/node/{id}", get(node))
        .route("/api/search", get(search))
        .route("/api/cleanup", get(cleanup))
        .fallback(not_found)
        .layer(middleware::from_fn_with_state(st.clone(), guard))
        .with_state(st)
}

#[derive(Debug, Clone, Serialize)]
pub struct DevApiStatus {
    pub running: bool,
    pub base_url: String,
    pub token: String,
    pub error: Option<String>,
}

/// Owns the per-session token and the server lifecycle.
pub struct DevApi {
    token: String,
    shutdown: Mutex<Option<oneshot::Sender<()>>>,
    last_error: Mutex<Option<String>>,
}

impl Default for DevApi {
    fn default() -> Self {
        DevApi {
            token: generate_token(),
            shutdown: Mutex::new(None),
            last_error: Mutex::new(None),
        }
    }
}

impl DevApi {
    pub fn status(&self) -> DevApiStatus {
        DevApiStatus {
            running: self.shutdown.lock().map(|g| g.is_some()).unwrap_or(false),
            base_url: format!("http://127.0.0.1:{DEV_API_PORT}"),
            token: self.token.clone(),
            error: self.last_error.lock().ok().and_then(|g| g.clone()),
        }
    }

    pub async fn start(&self, core: Arc<AppCore>) -> Result<(), String> {
        if self.shutdown.lock().map_err(|_| "poisoned")?.is_some() {
            return Ok(());
        }
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", DEV_API_PORT))
            .await
            .map_err(|e| {
                let msg = format!("could not bind 127.0.0.1:{DEV_API_PORT}: {e}");
                *self.last_error.lock().unwrap() = Some(msg.clone());
                msg
            })?;
        let (tx, rx) = oneshot::channel::<()>();
        let app = router(core, &self.token);
        tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async {
                    let _ = rx.await;
                })
                .await;
        });
        *self.shutdown.lock().map_err(|_| "poisoned")? = Some(tx);
        *self.last_error.lock().map_err(|_| "poisoned")? = None;
        Ok(())
    }

    pub fn stop(&self) {
        if let Ok(mut g) = self.shutdown.lock() {
            if let Some(tx) = g.take() {
                let _ = tx.send(());
            }
        }
    }
}
