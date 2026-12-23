use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupRule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub target_path: String,
    pub recursive: bool,
    pub extensions: Vec<String>,
    pub min_age_days: Option<u32>,
    pub min_size_bytes: Option<u64>,
    pub use_trash: bool,
    pub skip_locked: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupMatchItem {
    pub path: String,
    pub size_bytes: u64,
    pub modified_epoch_secs: i64,
    pub extension: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupDryRunResult {
    pub rule_id: String,
    pub rule_name: String,
    pub dry_run_token: String,
    pub scanned_files: u64,
    pub matched_files: u64,
    pub total_reclaimable_bytes: u64,
    pub skipped_entries: u64,
    pub truncated: bool,
    pub matches: Vec<CleanupMatchItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupFailureItem {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupExecutionResult {
    pub rule_id: String,
    pub rule_name: String,
    pub deleted_count: u64,
    pub reclaimed_bytes: u64,
    pub used_trash: bool,
    pub skipped_locked_count: u64,
    pub failed_items: Vec<CleanupFailureItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupPreset {
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub target_path: String,
    pub exists: bool,
    pub recursive: bool,
    pub extensions: Vec<String>,
    pub min_age_days: Option<u32>,
    pub min_size_bytes: Option<u64>,
    pub skip_locked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevArtifactEntry {
    pub path: String,
    pub kind: String,
    pub project_name: String,
    pub size_bytes: u64,
    pub file_count: u64,
    pub modified_epoch_secs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevArtifactsScanResult {
    pub root_path: String,
    pub scanned_dirs: u64,
    pub total_bytes: u64,
    pub entries: Vec<DevArtifactEntry>,
}
