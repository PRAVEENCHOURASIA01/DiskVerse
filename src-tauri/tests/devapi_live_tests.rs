//! Exercises the real server on 127.0.0.1:7420 over TCP (hyper parsing,
//! graceful shutdown). Skips if the port is already taken on this machine.
use diskverse_lib::devapi::DevApi;
use diskverse_lib::state::AppCore;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

async fn raw(req: String) -> String {
    let mut s = tokio::net::TcpStream::connect("127.0.0.1:7420").await.unwrap();
    s.write_all(req.as_bytes()).await.unwrap();
    let mut out = Vec::new();
    s.read_to_end(&mut out).await.unwrap();
    String::from_utf8_lossy(&out).to_string()
}

#[tokio::test]
async fn live_server_enforces_guards_and_stops() {
    let api = DevApi::default();
    if let Err(e) = api.start(Arc::new(AppCore::default())).await {
        eprintln!("skipping live test, port busy: {e}");
        return;
    }
    let token = api.status().token;
    assert!(api.status().running);

    let ok = raw(format!(
        "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:7420\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
    ))
    .await;
    assert!(ok.starts_with("HTTP/1.1 200"), "{ok}");
    assert!(!ok.to_ascii_lowercase().contains("access-control-"));

    let rebind = raw(format!(
        "GET /api/health HTTP/1.1\r\nHost: attacker.example:7420\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
    ))
    .await;
    assert!(rebind.starts_with("HTTP/1.1 421"), "{rebind}");

    let origin = raw(format!(
        "GET /api/health HTTP/1.1\r\nHost: localhost:7420\r\nOrigin: http://localhost:7420\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
    ))
    .await;
    assert!(origin.starts_with("HTTP/1.1 403"), "{origin}");

    let noauth = raw("GET /api/health HTTP/1.1\r\nHost: localhost:7420\r\nConnection: close\r\n\r\n".into()).await;
    assert!(noauth.starts_with("HTTP/1.1 401"), "{noauth}");

    api.stop();
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    assert!(!api.status().running);
    assert!(tokio::net::TcpStream::connect("127.0.0.1:7420").await.is_err(), "server must be down after stop");
}
