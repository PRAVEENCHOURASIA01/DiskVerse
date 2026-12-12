mod common;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use diskverse_lib::devapi::{check_headers, generate_token, router};
use diskverse_lib::state::AppCore;
use http_body_util::BodyExt;
use std::sync::Arc;
use tower::ServiceExt;

const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn req(uri: &str, host: Option<&str>, auth: Option<&str>, origin: Option<&str>) -> Request<Body> {
    let mut b = Request::builder().uri(uri);
    if let Some(h) = host {
        b = b.header("host", h);
    }
    if let Some(a) = auth {
        b = b.header("authorization", a);
    }
    if let Some(o) = origin {
        b = b.header("origin", o);
    }
    b.body(Body::empty()).unwrap()
}

async fn call(core: Arc<AppCore>, r: Request<Body>) -> (StatusCode, serde_json::Value, bool) {
    let res = router(core, TOKEN).oneshot(r).await.unwrap();
    let status = res.status();
    let has_cors = res.headers().keys().any(|k| k.as_str().starts_with("access-control-"));
    let body = res.into_body().collect().await.unwrap().to_bytes();
    let json = serde_json::from_slice(&body).unwrap_or(serde_json::Value::Null);
    (status, json, has_cors)
}

fn bearer() -> String {
    format!("Bearer {TOKEN}")
}

#[test]
fn token_is_32_random_bytes_hex() {
    let a = generate_token();
    let b = generate_token();
    assert_eq!(a.len(), 64);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    assert_ne!(a, b);
}

#[tokio::test]
async fn valid_request_succeeds_without_cors_headers() {
    let core = Arc::new(AppCore::default());
    for host in ["127.0.0.1:7420", "localhost:7420"] {
        let (s, j, cors) = call(core.clone(), req("/api/health", Some(host), Some(&bearer()), None)).await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(j["status"], "ok");
        assert!(!cors);
    }
}

#[tokio::test]
async fn missing_or_wrong_bearer_is_rejected() {
    let core = Arc::new(AppCore::default());
    for auth in [None, Some("Bearer nope"), Some(TOKEN), Some("Basic Zm9vOmJhcg=="), Some("Bearer ")] {
        let (s, _, _) = call(core.clone(), req("/api/health", Some("127.0.0.1:7420"), auth, None)).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "{auth:?}");
    }
}

#[tokio::test]
async fn any_origin_header_is_rejected_even_with_valid_token() {
    let core = Arc::new(AppCore::default());
    for origin in ["https://evil.example", "http://127.0.0.1:7420", "null"] {
        let (s, _, cors) = call(core.clone(), req("/api/health", Some("127.0.0.1:7420"), Some(&bearer()), Some(origin))).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{origin}");
        assert!(!cors);
    }
}

#[tokio::test]
async fn foreign_host_is_rejected_dns_rebinding() {
    let core = Arc::new(AppCore::default());
    for host in [Some("evil.example:7420"), Some("127.0.0.1"), Some("localhost:80"), Some("127.0.0.1:7421"), None] {
        let (s, _, _) = call(core.clone(), req("/api/health", host, Some(&bearer()), None)).await;
        assert_eq!(s, StatusCode::MISDIRECTED_REQUEST, "{host:?}");
    }
}

#[tokio::test]
async fn unknown_routes_are_guarded_too() {
    let core = Arc::new(AppCore::default());
    let (s, _, _) = call(core.clone(), req("/api/does-not-exist", Some("127.0.0.1:7420"), None, None)).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, _, _) = call(core, req("/api/does-not-exist", Some("127.0.0.1:7420"), Some(&bearer()), None)).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn data_endpoints_work_after_scan() {
    let core = Arc::new(AppCore::default());
    let (s, _, _) = call(core.clone(), req("/api/node/0", Some("127.0.0.1:7420"), Some(&bearer()), None)).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "no scan yet");

    let t = tempfile::tempdir().unwrap();
    common::write_bytes(&t.path().join("galaxy/star.bin"), 2 * 1024 * 1024);
    *core.arena.write().unwrap() = Some(common::scan(t.path()));

    let h = Some("localhost:7420");
    let (s, j, _) = call(core.clone(), req("/api/node/0", h, Some(&bearer()), None)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(j["children"][0]["name"], "galaxy");

    let (s, j, _) = call(core.clone(), req("/api/search?q=star", h, Some(&bearer()), None)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(j[0]["name"], "star.bin");

    let (s, _, _) = call(core.clone(), req("/api/search", h, Some(&bearer()), None)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let (s, j, _) = call(core.clone(), req("/api/cleanup", h, Some(&bearer()), None)).await;
    assert_eq!(s, StatusCode::OK);
    assert!(j.is_array());

    let (s, j, _) = call(core, req("/api/drives", h, Some(&bearer()), None)).await;
    assert_eq!(s, StatusCode::OK);
    assert!(j.is_array());
}

#[test]
fn header_check_order_origin_then_host_then_auth() {
    let mut h = axum::http::HeaderMap::new();
    h.insert("origin", "https://x".parse().unwrap());
    assert_eq!(check_headers(&h, TOKEN).unwrap_err().0, StatusCode::FORBIDDEN);
}

#[test]
fn dev_api_flag_parsing() {
    assert!(diskverse_lib::dev_api_flag(["diskverse".into(), "--dev-api".into()]));
    assert!(!diskverse_lib::dev_api_flag(["diskverse".into(), "--dev-api=1".into()]));
}
