//! Common validation and normalization for note writes, imports and sync.
#[cfg(test)]
mod tests;

use super::{NoteSource, NotesError, MAX_NOTE_BYTES, MAX_TITLE_CHARS};
use std::{collections::BTreeSet, path::Path};
use uuid::Uuid;

const MAX_ICON_CHARS: usize = 8;
const MAX_TAGS: usize = 20;
const MAX_TAG_CHARS: usize = 64;

pub(super) fn validate_opaque_id(value: &str) -> Result<String, NotesError> {
    Uuid::parse_str(value)
        .map(|id| id.to_string())
        .map_err(|_| NotesError::new("invalid_parameters", "Invalid Notes resource ID"))
}

pub(super) fn validate_title(value: &str) -> Result<String, NotesError> {
    let title = value.trim();
    if title.is_empty() || title.chars().count() > MAX_TITLE_CHARS {
        return Err(NotesError::new(
            "invalid_parameters",
            "Title must contain 1 to 200 characters",
        ));
    }
    Ok(title.to_string())
}

pub(super) fn validate_icon(value: Option<String>) -> Result<Option<String>, NotesError> {
    let Some(icon) = value else {
        return Ok(None);
    };
    let icon = icon.trim();
    if icon.is_empty() {
        return Ok(None);
    }
    if icon.chars().count() > MAX_ICON_CHARS || icon.chars().any(char::is_control) {
        return Err(NotesError::new(
            "invalid_parameters",
            "Icon must contain 1 to 8 visible characters",
        ));
    }
    Ok(Some(icon.to_string()))
}

pub(super) fn title_from_file_name(file_name: &str) -> String {
    let title = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("Imported note");
    title.chars().take(MAX_TITLE_CHARS).collect()
}

pub(super) fn validate_content(value: &str) -> Result<(), NotesError> {
    if value.len() > MAX_NOTE_BYTES {
        return Err(NotesError::new(
            "payload_too_large",
            "Note exceeds the 1 MiB limit",
        ));
    }
    Ok(())
}

pub(super) fn validate_source(source: &NoteSource) -> Result<(), NotesError> {
    let url = reqwest::Url::parse(&source.url)
        .map_err(|_| NotesError::new("invalid_parameters", "Note source URL is invalid"))?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || source.url.chars().count() > 4096
    {
        return Err(NotesError::new(
            "invalid_parameters",
            "Note source must be an HTTP(S) URL without credentials",
        ));
    }
    if source.document_revision.as_ref().is_some_and(|value| {
        value.is_empty() || value.len() > 160 || value.chars().any(char::is_control)
    }) || source.captured_at.chars().count() > 100
        || source.content_hash.chars().count() > 100
        || source
            .author
            .as_ref()
            .is_some_and(|value| value.chars().count() > 500)
        || source
            .published_at
            .as_ref()
            .is_some_and(|value| value.chars().count() > 100)
    {
        return Err(NotesError::new(
            "invalid_parameters",
            "Note source metadata exceeds its limits",
        ));
    }
    Ok(())
}

pub(super) fn normalize_tags(tags: Vec<String>) -> Result<Vec<String>, NotesError> {
    if tags.len() > MAX_TAGS {
        return Err(NotesError::new(
            "invalid_parameters",
            "A note can have at most 20 tags",
        ));
    }
    let mut normalized = BTreeSet::new();
    for tag in tags {
        let tag = tag.trim();
        if tag.is_empty() || tag.chars().count() > MAX_TAG_CHARS {
            return Err(NotesError::new(
                "invalid_parameters",
                "Tags must contain 1 to 64 characters",
            ));
        }
        normalized.insert(tag.to_string());
    }
    Ok(normalized.into_iter().collect())
}

pub(super) fn normalize_newlines(value: &str) -> String {
    value.replace("\r\n", "\n").replace('\r', "\n")
}
