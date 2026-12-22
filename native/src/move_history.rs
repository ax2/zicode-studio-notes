use super::{frontmatter_line, validate_opaque_id, NotesError};
use std::collections::BTreeSet;

pub(super) fn previous_notebooks(ids: Vec<String>) -> Result<Vec<String>, NotesError> {
    let mut seen = BTreeSet::new();
    let mut normalized = Vec::new();
    for id in ids {
        let id = validate_opaque_id(&id)?;
        if seen.insert(id.clone()) {
            normalized.push(id);
        }
    }
    Ok(normalized)
}

pub(super) fn read_history(frontmatter: &str) -> Result<Vec<String>, NotesError> {
    let Some(value) = frontmatter_line(frontmatter, "previousNotebookIds") else {
        return Ok(Vec::new());
    };
    let ids = serde_json::from_str(value)
        .map_err(|_| NotesError::new("note_corrupt", "Note move history is damaged"))?;
    previous_notebooks(ids).map_err(|_| {
        NotesError::new(
            "note_corrupt",
            "Note move history contains an invalid identity",
        )
    })
}
