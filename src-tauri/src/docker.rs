//! Read-only Docker disk inspection. Pruning only ever happens via an
//! explicit, user-confirmed command.

use serde::Serialize;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DockerDfItem {
    pub kind: String,
    pub total_count: u64,
    pub active: u64,
    pub size_bytes: u64,
    pub reclaimable_bytes: u64,
    pub reclaimable_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct DockerUsage {
    pub available: bool,
    pub items: Vec<DockerDfItem>,
    pub total_reclaimable_bytes: u64,
    pub error: Option<String>,
}

/// Parses Docker's human sizes: `"1.2GB (45%)"`, `"450MB"`, `"0B"`,
/// `"12.5kB"`, and binary variants (`"3.1GiB"`). Docker uses SI units.
pub fn parse_docker_size(s: &str) -> Option<u64> {
    let s = s.split('(').next()?.trim();
    if s.is_empty() {
        return None;
    }
    let split = s
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(s.len());
    let (num, unit) = s.split_at(split);
    let value: f64 = num.parse().ok()?;
    if !value.is_finite() || value < 0.0 {
        return None;
    }
    let mult: f64 = match unit.trim().to_ascii_lowercase().as_str() {
        "" | "b" => 1.0,
        "kb" | "k" => 1e3,
        "mb" | "m" => 1e6,
        "gb" | "g" => 1e9,
        "tb" | "t" => 1e12,
        "pb" | "p" => 1e15,
        "kib" => 1024.0,
        "mib" => 1024.0 * 1024.0,
        "gib" => 1024.0 * 1024.0 * 1024.0,
        "tib" => 1024.0f64.powi(4),
        _ => return None,
    };
    Some((value * mult).round() as u64)
}

/// Extracts `45.0` from `"1.2GB (45%)"`.
pub fn parse_percent(s: &str) -> Option<f64> {
    let start = s.find('(')?;
    let end = s[start..].find('%')? + start;
    s[start + 1..end].trim().parse().ok()
}

fn json_u64(v: &serde_json::Value) -> u64 {
    match v {
        serde_json::Value::Number(n) => n.as_u64().unwrap_or(0),
        serde_json::Value::String(s) => s.trim().parse().unwrap_or(0),
        _ => 0,
    }
}

fn json_str(v: &serde_json::Value) -> &str {
    v.as_str().unwrap_or("")
}

/// Parses `docker system df --format "{{json .}}"` output (NDJSON: one JSON
/// object per line). Blank lines are ignored; malformed lines are errors.
pub fn parse_df_ndjson(out: &str) -> Result<Vec<DockerDfItem>, String> {
    let mut items = Vec::new();
    for (i, line) in out.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let v: serde_json::Value = serde_json::from_str(line)
            .map_err(|e| format!("line {}: invalid JSON from docker: {e}", i + 1))?;
        let reclaim_raw = json_str(&v["Reclaimable"]);
        items.push(DockerDfItem {
            kind: json_str(&v["Type"]).to_string(),
            total_count: json_u64(&v["TotalCount"]),
            active: json_u64(&v["Active"]),
            size_bytes: parse_docker_size(json_str(&v["Size"])).unwrap_or(0),
            reclaimable_bytes: parse_docker_size(reclaim_raw).unwrap_or(0),
            reclaimable_percent: parse_percent(reclaim_raw),
        });
    }
    Ok(items)
}

async fn run_docker(args: &[&str], timeout: Duration) -> Result<String, String> {
    let fut = tokio::process::Command::new("docker")
        .args(args)
        .kill_on_drop(true)
        .output();
    let out = tokio::time::timeout(timeout, fut)
        .await
        .map_err(|_| "docker did not respond in time".to_string())?
        .map_err(|e| format!("docker CLI not available: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "docker daemon is not running".into()
        } else {
            err
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub async fn get_docker_disk_usage() -> DockerUsage {
    match run_docker(&["system", "df", "--format", "{{json .}}"], Duration::from_secs(20)).await {
        Ok(out) => match parse_df_ndjson(&out) {
            Ok(items) => DockerUsage {
                available: true,
                total_reclaimable_bytes: items.iter().map(|i| i.reclaimable_bytes).sum(),
                items,
                error: None,
            },
            Err(e) => DockerUsage {
                error: Some(e),
                ..Default::default()
            },
        },
        Err(e) => DockerUsage {
            error: Some(e),
            ..Default::default()
        },
    }
}

/// Runs `docker system prune -f`. Only called after explicit confirmation in
/// the UI; `-f` merely suppresses the CLI's own TTY prompt. Volumes are kept.
pub async fn docker_prune() -> Result<String, String> {
    run_docker(&["system", "prune", "-f"], Duration::from_secs(600)).await
}
