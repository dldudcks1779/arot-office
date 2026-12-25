use crate::storage::MobileDocFormat;
use serde::{Deserialize, Serialize};

pub const DOC_SEARCH_EVENT_NAME: &str = "mobile:doc-search-event";

/// All 14 document formats that mobile can open and search (Q3).
pub const SEARCHABLE_EXTENSIONS: &[&str] = &[
    "hwp", "hwpx", "md", "markdown", "txt", "pdf", "html", "htm", "xlsx", "xlsm", "xls", "csv",
    "epub", "pptx", "docx", "xmind",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SearchScope {
    Folder {
        #[serde(rename = "folderId")]
        folder_id: String,
        #[serde(rename = "subPath", default)]
        sub_path: Vec<String>,
        #[serde(default)]
        label: Option<String>,
    },
    AllFolders,
    DeviceDocs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SearchQueryMode {
    #[default]
    Or,
    And,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOptions {
    #[serde(default)]
    pub mode: SearchQueryMode,
    #[serde(default)]
    pub whole_word: bool,
    #[serde(default)]
    pub ignore_whitespace: bool,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub formats: Option<Vec<MobileDocFormat>>,
    #[serde(default)]
    pub exclude_terms: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartSearchRequest {
    pub scope: SearchScope,
    pub terms: Vec<String>,
    #[serde(default)]
    pub raw_query: Option<String>,
    #[serde(default)]
    pub options: SearchOptions,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartSearchResponse {
    pub job_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DocumentJumpTarget {
    Pdf {
        page: u32,
        query: String,
        #[serde(rename = "charStart", skip_serializing_if = "Option::is_none")]
        char_start: Option<usize>,
        #[serde(rename = "charEnd", skip_serializing_if = "Option::is_none")]
        char_end: Option<usize>,
    },
    Hwp {
        section: usize,
        para: usize,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        path: Vec<usize>,
        query: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        offset: Option<usize>,
        #[serde(skip_serializing_if = "Option::is_none")]
        length: Option<usize>,
        #[serde(rename = "sectionOccurrence", skip_serializing_if = "Option::is_none")]
        section_occurrence: Option<usize>,
        #[serde(skip_serializing_if = "Option::is_none")]
        occurrence: Option<usize>,
    },
    Docx {
        #[serde(rename = "blockIndex")]
        block_index: usize,
        query: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        occurrence: Option<usize>,
    },
    Sheet {
        #[serde(rename = "sheetIndex")]
        sheet_index: usize,
        #[serde(rename = "sheetName")]
        sheet_name: String,
        row: usize,
        col: usize,
        query: String,
    },
    Pptx {
        #[serde(rename = "slideIndex")]
        slide_index: usize,
        #[serde(rename = "inNotes")]
        in_notes: bool,
        query: String,
    },
    Text {
        #[serde(rename = "lineNumber")]
        line_number: usize,
        #[serde(rename = "charOffset")]
        char_offset: usize,
        #[serde(rename = "charLength")]
        char_length: usize,
        query: String,
    },
    Html {
        #[serde(rename = "blockIndex")]
        block_index: usize,
        query: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        occurrence: Option<usize>,
    },
    Epub {
        #[serde(rename = "spineIndex")]
        spine_index: usize,
        #[serde(rename = "charOffset")]
        char_offset: usize,
        #[serde(rename = "charLength")]
        char_length: usize,
        query: String,
    },
    Xmind {
        #[serde(rename = "sheetIndex")]
        sheet_index: usize,
        #[serde(rename = "topicId", skip_serializing_if = "Option::is_none")]
        topic_id: Option<String>,
        query: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HighlightRange {
    pub start: usize,
    pub end: usize,
    pub term_index: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchSentenceHit {
    pub hit_id: String,
    pub doc_id: String,
    pub sentence: String,
    pub highlights: Vec<HighlightRange>,
    pub location_label: String,
    pub location: DocumentJumpTarget,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchDocResult {
    pub doc_id: String,
    pub name: String,
    pub relative_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_name: Option<String>,
    pub format: MobileDocFormat,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_at: Option<i64>,
    pub hit_count: usize,
    pub hits: Vec<SearchSentenceHit>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SkipReason {
    ScannedPdf,
    Encrypted,
    Distribution,
    CloudOnly,
    TooLarge,
    Corrupt,
    Unsupported,
    ReadError,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedDoc {
    pub doc_id: String,
    pub name: String,
    pub relative_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<MobileDocFormat>,
    pub reason: SkipReason,
    pub can_open: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SearchPhase {
    Walking,
    Searching,
    Done,
    Cancelled,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchProgress {
    pub job_id: String,
    pub phase: SearchPhase,
    pub total_files: usize,
    pub scanned_files: usize,
    pub matched_docs: usize,
    pub total_hits: usize,
    pub skipped_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_file: Option<String>,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingPdfExtract {
    pub job_id: String,
    pub doc_id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DocSearchEvent {
    Progress {
        progress: SearchProgress,
    },
    DocResult {
        #[serde(rename = "jobId")]
        job_id: String,
        doc: SearchDocResult,
    },
    Skipped {
        #[serde(rename = "jobId")]
        job_id: String,
        skipped: SkippedDoc,
    },
    PdfNeeded {
        #[serde(rename = "jobId")]
        job_id: String,
        pdf: PendingPdfExtract,
    },
    Finished {
        progress: SearchProgress,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPageResponse {
    pub job_id: String,
    pub doc_id: String,
    pub total_hits: usize,
    pub offset: usize,
    pub hits: Vec<SearchSentenceHit>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfExtractedPagePayload {
    pub page: u32,
    pub text: String,
    pub has_text_layer: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PdfExtractStatus {
    Ok,
    Scanned,
    Encrypted,
    Corrupt,
    ReadError,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitPdfPagesPayload {
    pub job_id: String,
    pub doc_id: String,
    pub status: PdfExtractStatus,
    #[serde(default)]
    pub pages: Vec<PdfExtractedPagePayload>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeywordPreset {
    pub id: String,
    pub name: String,
    pub terms: Vec<String>,
    #[serde(default)]
    pub mode: SearchQueryMode,
    #[serde(default)]
    pub ignore_whitespace: bool,
    #[serde(default)]
    pub whole_word: bool,
    #[serde(default)]
    pub created_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchIndexStats {
    pub bytes: u64,
    pub doc_count: usize,
}

/// One extracted structural text unit paired with its document jump coordinates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtractedBlock {
    pub text: String,
    pub locator: BlockLocator,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum BlockLocator {
    Pdf {
        page: u32,
    },
    Hwp {
        section: usize,
        para: usize,
        path: Vec<usize>,
        #[serde(default)]
        in_nested: bool,
    },
    Docx {
        block_index: usize,
    },
    Sheet {
        sheet_index: usize,
        sheet_name: String,
        row: usize,
        col: usize,
    },
    Pptx {
        slide_index: usize,
        in_notes: bool,
    },
    Text {
        line_number: usize,
        char_offset: usize,
    },
    Html {
        block_index: usize,
    },
    Epub {
        spine_index: usize,
        char_offset: usize,
    },
    Xmind {
        sheet_index: usize,
        topic_id: Option<String>,
    },
}

#[derive(Debug, Clone)]
pub enum ExtractOutcome {
    Ok(Vec<ExtractedBlock>),
    Skipped(SkipReason),
}

pub fn col_to_a1(col: usize) -> String {
    let mut n = col + 1;
    let mut chars = Vec::new();
    while n > 0 {
        n -= 1;
        chars.push((b'A' + (n % 26) as u8) as char);
        n /= 26;
    }
    chars.into_iter().rev().collect()
}
