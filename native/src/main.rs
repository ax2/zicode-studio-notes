//! Development-only host. It owns one sandbox database and never accepts paths.
#![allow(dead_code)] // The desktop uses additional fields and import helpers.
mod models;
mod note_file;
#[path = "move_history.rs"]
mod relocation;
mod validation;
use models::*;
use note_file::frontmatter_line;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::io::{self, BufRead};
use validation::*;
const MAX_NOTE_BYTES: usize = 1024 * 1024;
const MAX_TITLE_CHARS: usize = 200;

#[derive(Debug)]
pub struct NotesError {
    code: &'static str,
    message: String,
}
impl NotesError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Command {
    Read {},
    Commit { revision: u64, state: Value },
}

fn check_note(value: &Value) -> Result<(), NotesError> {
    let doc: NoteDocument = serde_json::from_value(value.clone())
        .map_err(|_| NotesError::new("invalid_parameters", "Invalid note"))?;
    validate_opaque_id(&doc.summary.id)?;
    validate_opaque_id(&doc.summary.notebook_id)?;
    validate_title(&doc.summary.title)?;
    validate_icon(doc.summary.icon.clone())?;
    normalize_tags(doc.summary.tags.clone())?;
    validate_content(&doc.content)?;
    if let Some(source) = &doc.summary.source {
        validate_source(source)?;
    }
    note_file::serialize_note(&doc)?;
    Ok(())
}

fn check_books(books: &Value) -> Result<(), &'static str> {
    for book in books.as_array().ok_or("invalid_parameters")? {
        validate_opaque_id(book["id"].as_str().unwrap_or_default()).map_err(|e| e.code)?;
        validate_title(book["title"].as_str().unwrap_or_default()).map_err(|e| e.code)?;
        if !book["parentId"].is_null() {
            validate_opaque_id(book["parentId"].as_str().unwrap_or_default())
                .map_err(|e| e.code)?;
        }
    }
    Ok(())
}

fn operate(db: &Connection, command: Command) -> Result<Value, &'static str> {
    match command {
        Command::Read {} => {
            let (revision, data): (u64, String) = db
                .query_row("SELECT revision, data FROM sandbox WHERE id=1", [], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })
                .map_err(|_| "storage_unavailable")?;
            let state: Value = serde_json::from_str(&data).map_err(|_| "note_corrupt")?;
            Ok(json!({"revision":revision,"state":state}))
        }
        Command::Commit { revision, state } => {
            check_books(&state["books"])?;
            if let Some(deleted) = state.get("deletedBooks") {
                check_books(deleted)?;
            }
            for note in state["notes"].as_array().ok_or("invalid_parameters")? {
                check_note(note).map_err(|e| e.code)?;
            }
            for entry in state["trash"].as_array().ok_or("invalid_parameters")? {
                check_note(&entry["note"]).map_err(|e| e.code)?;
            }
            let changed = db
                .execute(
                    "UPDATE sandbox SET revision=revision+1,data=?1 WHERE id=1 AND revision=?2",
                    params![state.to_string(), revision],
                )
                .map_err(|_| "storage_unavailable")?;
            if changed != 1 {
                return Err("version_conflict");
            }
            Ok(json!({"revision":revision+1}))
        }
    }
}

fn main() -> Result<(), String> {
    let directory = std::env::var_os("STUDIO_NOTES_DEV_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| ".cache/dev-notes".into());
    std::fs::create_dir_all(&directory).map_err(|_| "storage_unavailable")?;
    let db = Connection::open(directory.join("studio-notes-dev.sqlite3"))
        .map_err(|_| "storage_unavailable")?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS sandbox(id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL);
        INSERT OR IGNORE INTO sandbox VALUES(1,0,'null');").map_err(|_|"storage_unavailable")?;
    for line in io::stdin().lock().lines() {
        let input = line.map_err(|_| "dev_io")?;
        let reply = serde_json::from_str(&input)
            .map_err(|_| "invalid_parameters")
            .and_then(|command| operate(&db, command));
        println!(
            "{}",
            match reply {
                Ok(data) => json!({"data":data}),
                Err(error) => json!({"error":error}),
            }
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn markdown_round_trip_preserves_unicode_trailing_newlines_and_move_history() {
        let id = uuid::Uuid::new_v4().to_string();
        let old = uuid::Uuid::new_v4().to_string();
        let book = uuid::Uuid::new_v4().to_string();
        let doc: NoteDocument = serde_json::from_value(json!({
            "id":id,"notebookId":book,"title":"独立备忘","version":"1","tags":["示例"],
            "createdAt":"2026-01-01","updatedAt":"2026-01-01","content":"# 一\n\n段落\n\n",
            "previousNotebookIds":[old,old]
        }))
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(format!("{id}.md"));
        let bytes = note_file::serialize_note(&doc).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        let read = note_file::read_note_file(&path, &book).unwrap();
        assert_eq!(read.content, doc.content);
        assert_eq!(read.previous_notebook_ids, vec![old]);
        assert_eq!(read.summary.version, note_file::version_for(&bytes));
        assert_eq!(read.summary.title, doc.summary.title);
    }
}
