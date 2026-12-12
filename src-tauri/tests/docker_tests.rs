use diskverse_lib::docker::{parse_df_ndjson, parse_docker_size, parse_percent};

#[test]
fn parses_human_sizes_with_percentages() {
    assert_eq!(parse_docker_size("1.2GB (45%)"), Some(1_200_000_000));
    assert_eq!(parse_percent("1.2GB (45%)"), Some(45.0));
    assert_eq!(parse_docker_size("450MB"), Some(450_000_000));
    assert_eq!(parse_docker_size("0B"), Some(0));
    assert_eq!(parse_docker_size("0B (0%)"), Some(0));
    assert_eq!(parse_docker_size("12.5kB"), Some(12_500));
    assert_eq!(parse_docker_size("2TB"), Some(2_000_000_000_000));
    assert_eq!(parse_docker_size("1GiB"), Some(1_073_741_824));
    assert_eq!(parse_docker_size(" 3.75 GB "), Some(3_750_000_000));
    assert_eq!(parse_percent("450MB"), None);
}

#[test]
fn rejects_garbage_sizes() {
    for s in ["", "GB", "abc", "1.2XB", "-5MB", "1.2.3GB"] {
        assert_eq!(parse_docker_size(s), None, "{s:?}");
    }
}

#[test]
fn parses_ndjson_one_object_per_line() {
    let out = r#"{"Active":"2","Reclaimable":"1.2GB (45%)","Size":"2.667GB","TotalCount":"5","Type":"Images"}
{"Active":"1","Reclaimable":"0B (0%)","Size":"12.3kB","TotalCount":"1","Type":"Containers"}

{"Active":"0","Reclaimable":"450MB","Size":"450MB","TotalCount":3,"Type":"Build Cache"}
"#;
    let items = parse_df_ndjson(out).unwrap();
    assert_eq!(items.len(), 3);
    assert_eq!(items[0].kind, "Images");
    assert_eq!(items[0].total_count, 5);
    assert_eq!(items[0].active, 2);
    assert_eq!(items[0].size_bytes, 2_667_000_000);
    assert_eq!(items[0].reclaimable_bytes, 1_200_000_000);
    assert_eq!(items[0].reclaimable_percent, Some(45.0));
    assert_eq!(items[2].total_count, 3, "numeric TotalCount also accepted");
    assert_eq!(items[2].reclaimable_bytes, 450_000_000);
}

#[test]
fn malformed_ndjson_is_an_error_not_a_panic() {
    assert!(parse_df_ndjson("{not json}\n").is_err());
    assert!(parse_df_ndjson("").unwrap().is_empty());
}
