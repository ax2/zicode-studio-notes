use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookDescriptor {
    pub id: String,
    #[serde(default)]
    pub workspace_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub note_count: usize,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSource {
    pub url: String,
    pub captured_at: String,
    pub content_hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_revision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub site_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub notebook_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<NoteSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    pub version: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDocument {
    #[serde(flatten)]
    pub summary: NoteSummary,
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub previous_notebook_ids: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashEntry {
    pub notebook_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notebook_title: Option<String>,
    pub note: NoteSummary,
    #[serde(default)]
    pub trash_token: String,
    pub deleted_at: String,
    #[serde(default)]
    pub deletion_time_known: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaggedNote {
    pub id: String,
    pub notebook_id: String,
    pub title: String,
    pub tags: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesSnapshot {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub repair_notebook_ids: Vec<String>,
    pub notebooks: Vec<NotebookDescriptor>,
    #[serde(default)]
    pub notebook_order: Option<Vec<String>>,
    pub notes: Vec<NoteSummary>,
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tagged_notes: Option<Vec<TaggedNote>>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteKnowledgeLink {
    pub from_notebook_id: String,
    pub from_note_id: String,
    pub from_title: String,
    pub to_notebook_id: String,
    pub to_note_id: String,
    pub to_title: String,
    pub kind: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarNotePair {
    pub left_notebook_id: String,
    pub left_note_id: String,
    pub left_title: String,
    pub right_notebook_id: String,
    pub right_note_id: String,
    pub right_title: String,
    pub score: f64,
    pub shared_tags: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteKnowledgeConflict {
    pub left_notebook_id: String,
    pub left_note_id: String,
    pub left_title: String,
    pub right_notebook_id: String,
    pub right_note_id: String,
    pub right_title: String,
    pub reason: String,
    pub source_url: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesKnowledgeSnapshot {
    #[serde(default)]
    pub incomplete: bool,
    pub links: Vec<NoteKnowledgeLink>,
    pub similar: Vec<SimilarNotePair>,
    pub conflicts: Vec<NoteKnowledgeConflict>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteChange {
    pub cursor: String,
    pub operation: String,
    pub notebook_id: String,
    pub note_id: String,
    pub version: Option<String>,
    pub changed_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesChangeSnapshot {
    pub changes: Vec<NoteChange>,
    pub next_cursor: Option<String>,
    pub reset_required: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentDescriptor {
    pub id: String,
    pub note_id: String,
    pub file_name: String,
    pub mime_type: String,
    pub size: usize,
    pub public_path: String,
    pub markdown: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultExportAttachment {
    pub note_id: String,
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultExport {
    pub schema_version: u32,
    pub exported_at: String,
    pub notebook: NotebookDescriptor,
    pub notes: Vec<NoteDocument>,
    #[serde(default)]
    pub trashed_notes: Vec<TrashNoteExport>,
    pub attachments: Vec<VaultExportAttachment>,
}

/// A workspace-level archival bundle produced by `export_all_notebooks` and
/// accepted by `import_all_export` for one-shot restores.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultExportBundle {
    pub schema_version: u32,
    #[serde(default)]
    pub notebooks: Vec<VaultExport>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashNoteExport {
    pub note: NoteDocument,
    pub deleted_at: String,
    #[serde(default)]
    pub deletion_time_known: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultRebuildReport {
    pub notebook_id: String,
    pub valid_notes: usize,
    pub invalid_files: Vec<VaultInvalidFile>,
    pub orphan_attachment_directories: Vec<String>,
    pub rebuilt_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesMigrationReport {
    pub claimed_workspace_id: String,
    pub moved_notebooks: usize,
    pub skipped: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AstroPublishReport {
    pub notebook_id: String,
    pub note_count: usize,
    pub output_directory: String,
    pub built_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultInvalidFile {
    pub file_name: String,
    pub error: String,
}
