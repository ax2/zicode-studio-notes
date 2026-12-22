use super::{
    relocation, validate_opaque_id, NoteDocument, NoteSource, NoteSummary, NotesError,
    MAX_NOTE_BYTES,
};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;

pub(super) fn serialize_note(document: &NoteDocument) -> Result<Vec<u8>, NotesError> {
    let mut output = String::from("---\n");
    output.push_str(&format!(
        "id: {}\ntitle: {}\ncreatedAt: {}\nupdatedAt: {}\ntags: {}\n",
        yaml_string(&document.summary.id),
        yaml_string(&document.summary.title),
        yaml_string(&document.summary.created_at),
        yaml_string(&document.summary.updated_at),
        serde_json::to_string(&document.summary.tags)
            .map_err(|_| NotesError::new("serialization_failed", "Cannot encode note tags"))?,
    ));
    let previous = relocation::previous_notebooks(document.previous_notebook_ids.clone())?;
    if !previous.is_empty() {
        output.push_str(&format!(
            "previousNotebookIds: {}\n",
            serde_json::to_string(&previous).map_err(|_| NotesError::new(
                "serialization_failed",
                "Cannot encode note move history"
            ))?
        ));
    }
    if let Some(icon) = &document.summary.icon {
        output.push_str(&format!("icon: {}\n", yaml_string(icon)));
    }
    if let Some(source) = &document.summary.source {
        output.push_str("source:\n");
        output.push_str(&format!("  url: {}\n", yaml_string(&source.url)));
        output.push_str(&format!(
            "  capturedAt: {}\n",
            yaml_string(&source.captured_at)
        ));
        output.push_str(&format!(
            "  contentHash: {}\n",
            yaml_string(&source.content_hash)
        ));
        if let Some(revision) = &source.document_revision {
            output.push_str(&format!("  documentRevision: {}\n", yaml_string(revision)));
        }
        if let Some(author) = &source.author {
            output.push_str(&format!("  author: {}\n", yaml_string(author)));
        }
        if let Some(published_at) = &source.published_at {
            output.push_str(&format!("  publishedAt: {}\n", yaml_string(published_at)));
        }
        if let Some(site_name) = &source.site_name {
            output.push_str(&format!("  siteName: {}\n", yaml_string(site_name)));
        }
        if let Some(image) = &source.image {
            output.push_str(&format!("  image: {}\n", yaml_string(image)));
        }
    }
    output.push_str("---\n\n");
    output.push_str(&document.content);
    // The reader removes one formatting newline; always append it separately
    // so a newline belonging to the user's content is never consumed.
    output.push('\n');
    if output.len() > MAX_NOTE_BYTES {
        return Err(NotesError::new(
            "payload_too_large",
            "Note exceeds the 1 MiB limit",
        ));
    }
    Ok(output.into_bytes())
}

pub(super) fn read_note_file(path: &Path, notebook_id: &str) -> Result<NoteDocument, NotesError> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|_| NotesError::new("note_not_found", "Note does not exist"))?;
    if !metadata.is_file()
        || metadata.file_type().is_symlink()
        || metadata.len() > MAX_NOTE_BYTES as u64
    {
        return Err(NotesError::new(
            "note_corrupt",
            "Note is not a valid Markdown file",
        ));
    }
    let bytes = fs::read(path)
        .map_err(|_| NotesError::new("storage_unavailable", "Cannot read the note"))?;
    let text = String::from_utf8(bytes.clone())
        .map_err(|_| NotesError::new("note_corrupt", "Note is not UTF-8 Markdown"))?;
    let (frontmatter, content) = split_frontmatter(&text)?;
    let id = required_frontmatter_string(frontmatter, "id")?;
    let file_id = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if id != file_id || validate_opaque_id(&id).is_err() {
        return Err(NotesError::new(
            "note_corrupt",
            "Note identity does not match its filename",
        ));
    }
    let tags = frontmatter_line(frontmatter, "tags")
        .and_then(|value| serde_json::from_str::<Vec<String>>(value).ok())
        .unwrap_or_default();
    let source = if frontmatter.lines().any(|line| line.trim() == "source:") {
        let url = required_frontmatter_string(frontmatter, "url")?;
        Some(NoteSource {
            url,
            captured_at: required_frontmatter_string(frontmatter, "capturedAt")?,
            content_hash: required_frontmatter_string(frontmatter, "contentHash")?,
            document_revision: optional_frontmatter_string(frontmatter, "documentRevision"),
            author: optional_frontmatter_string(frontmatter, "author"),
            published_at: optional_frontmatter_string(frontmatter, "publishedAt"),
            site_name: optional_frontmatter_string(frontmatter, "siteName"),
            image: optional_frontmatter_string(frontmatter, "image"),
        })
    } else {
        None
    };
    Ok(NoteDocument {
        summary: NoteSummary {
            id,
            notebook_id: notebook_id.to_string(),
            title: required_frontmatter_string(frontmatter, "title")?,
            icon: optional_frontmatter_string(frontmatter, "icon"),
            created_at: required_frontmatter_string(frontmatter, "createdAt")?,
            updated_at: required_frontmatter_string(frontmatter, "updatedAt")?,
            tags,
            source,
            snippet: None,
            version: version_for(&bytes),
        },
        content: content.to_string(),
        previous_notebook_ids: relocation::read_history(frontmatter)?,
    })
}

pub(super) fn split_frontmatter(text: &str) -> Result<(&str, &str), NotesError> {
    let normalized = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = normalized
        .strip_prefix("---\n")
        .ok_or_else(|| NotesError::new("note_corrupt", "Markdown frontmatter is missing"))?;
    let end = rest
        .find("\n---\n")
        .ok_or_else(|| NotesError::new("note_corrupt", "Markdown frontmatter is incomplete"))?;
    let content = rest[end + 5..]
        .strip_prefix('\n')
        .unwrap_or(&rest[end + 5..]);
    Ok((&rest[..end], content.strip_suffix('\n').unwrap_or(content)))
}

pub(super) fn required_frontmatter_string(
    frontmatter: &str,
    key: &str,
) -> Result<String, NotesError> {
    optional_frontmatter_string(frontmatter, key)
        .ok_or_else(|| NotesError::new("note_corrupt", format!("Frontmatter is missing {key}")))
}

pub(super) fn optional_frontmatter_string(frontmatter: &str, key: &str) -> Option<String> {
    let value = frontmatter_line(frontmatter, key)?;
    serde_json::from_str::<String>(value).ok()
}

pub(super) fn frontmatter_line<'a>(frontmatter: &'a str, key: &str) -> Option<&'a str> {
    frontmatter.lines().find_map(|line| {
        let line = line.trim();
        let value = line.strip_prefix(key)?.strip_prefix(':')?;
        Some(value.trim())
    })
}

fn yaml_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".into())
}

pub(super) fn version_for(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    format!(
        "sha256:{}",
        digest
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    )
}
