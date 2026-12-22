use super::*;

#[test]
fn limits_apply_to_characters_and_to_utf8_bytes() {
    assert!(validate_title(&"文".repeat(200)).is_ok());
    assert!(validate_title(&"文".repeat(201)).is_err());
    assert!(validate_content(&"🎨".repeat(MAX_NOTE_BYTES / 4 + 1)).is_err());
    assert!(normalize_tags(vec!["tag".to_owned(); 21]).is_err());
}

#[test]
fn rejects_invalid_ids_and_tags() {
    assert!(validate_opaque_id("../data").is_err());
    assert!(normalize_tags(vec![" ".into()]).is_err());
    assert_eq!(
        normalize_tags(vec!["一".into(), " 一 ".into()]).unwrap(),
        vec!["一"]
    );
}
