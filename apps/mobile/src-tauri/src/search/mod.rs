pub mod extract_hwp;
pub mod extract_ooxml;
pub mod extract_text;
pub mod extract_xls;
pub mod index;
pub mod matcher;
pub mod service;
pub mod types;

#[cfg(test)]
mod tests;

pub use service::DocSearchService;
pub use types::{
    DOC_SEARCH_EVENT_NAME, DocSearchEvent, DocumentJumpTarget, HighlightRange, KeywordPreset,
    PendingPdfExtract, SearchDocResult, SearchIndexStats, SearchOptions, SearchPageResponse,
    SearchPhase, SearchProgress, SearchQueryMode, SearchScope, SearchSentenceHit, SkipReason,
    SkippedDoc, StartSearchRequest, StartSearchResponse, SubmitPdfPagesPayload,
};
