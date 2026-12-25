//! Reports of an AI answer (Google Play's AI-Generated Content policy asks for
//! in-app reporting). Sent only when the person presses [Send] in the report
//! sheet, which shows everything listed here first:
//!
//! - the reason (one of [`REPORT_REASONS`]), the app version, the OS name and
//!   version, and the AI provider and model;
//! - the AI answer, only when the person ticked the box for it.
//!
//! Never sent: the document, what the person typed, keys, or any id. The only
//! destination is the fixed survey below, over https, without redirects.

use crate::ai::http::build_safe_http_client;
use crate::error::{MobileError, MobileErrorCode, MobileResult};
use serde::Deserialize;

const REPORT_URL: &str = "https://docs.google.com/forms/d/e/1FAIpQLSfN1pfiCjj00KAZWQeiPop7cmJ2ajXGissnkd9_jH7RoDCobw/formResponse";
const FIELD_REASON: &str = "entry.1607474106";
const FIELD_APP: &str = "entry.117486228";
const FIELD_OS: &str = "entry.123006835";
const FIELD_MODEL: &str = "entry.863514961";
const FIELD_ANSWER: &str = "entry.1330520578";

pub const REPORT_REASONS: &[&str] = &["offensive", "harmful", "sexual", "other"];
const MAX_SHORT_CHARS: usize = 120;
const MAX_ANSWER_CHARS: usize = 4000;
const TIMEOUT_SECS: u64 = 20;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAiReport {
    pub reason: String,
    pub app_version: String,
    pub os: String,
    pub model: String,
    /// Present only when the person chose to attach the answer.
    pub answer: Option<String>,
}

fn clip(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

/// The form fields of a report, in order; refuses a reason outside the list.
pub fn report_fields(report: &MobileAiReport) -> MobileResult<Vec<(&'static str, String)>> {
    if !REPORT_REASONS.contains(&report.reason.as_str()) {
        return Err(MobileError::new(
            MobileErrorCode::InvalidArgument,
            "mobile.ai.reportReason",
        ));
    }
    let mut fields = vec![
        (FIELD_REASON, report.reason.clone()),
        (FIELD_APP, clip(&report.app_version, MAX_SHORT_CHARS)),
        (FIELD_OS, clip(&report.os, MAX_SHORT_CHARS)),
        (FIELD_MODEL, clip(&report.model, MAX_SHORT_CHARS)),
    ];
    if let Some(answer) = report.answer.as_deref() {
        let text = clip(answer, MAX_ANSWER_CHARS);
        if !text.is_empty() {
            fields.push((FIELD_ANSWER, text));
        }
    }
    Ok(fields)
}

pub async fn send_report(report: &MobileAiReport) -> MobileResult<()> {
    let fields = report_fields(report)?;
    // Failures carry a machine code only: an error text could quote the answer.
    let failed = || MobileError::new(MobileErrorCode::InternalError, "mobile.ai.reportFailed");
    let response = build_safe_http_client(TIMEOUT_SECS)?
        .post(REPORT_URL)
        .form(&fields)
        .send()
        .await
        .map_err(|_| failed())?;
    if response.status() == reqwest::StatusCode::OK {
        Ok(())
    } else {
        Err(failed())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report() -> MobileAiReport {
        MobileAiReport {
            reason: "offensive".into(),
            app_version: "0.1.0".into(),
            os: "Android 16".into(),
            model: "openrouter / some:free".into(),
            answer: None,
        }
    }

    #[test]
    fn the_answer_is_left_out_unless_attached() {
        let fields = report_fields(&report()).unwrap();
        assert_eq!(fields.len(), 4);
        assert!(fields.iter().all(|(name, _)| *name != FIELD_ANSWER));
        let attached = MobileAiReport {
            answer: Some("  an answer ".into()),
            ..report()
        };
        let fields = report_fields(&attached).unwrap();
        assert_eq!(fields[4], (FIELD_ANSWER, "an answer".to_string()));
    }

    #[test]
    fn long_text_is_cut_and_unknown_reasons_are_refused() {
        let long = MobileAiReport {
            model: "m".repeat(500),
            answer: Some("가".repeat(9000)),
            ..report()
        };
        let fields = report_fields(&long).unwrap();
        assert_eq!(fields[3].1.chars().count(), MAX_SHORT_CHARS);
        assert_eq!(fields[4].1.chars().count(), MAX_ANSWER_CHARS);
        let bad = MobileAiReport {
            reason: "free text".into(),
            ..report()
        };
        assert_eq!(
            report_fields(&bad).unwrap_err().message_key,
            "mobile.ai.reportReason"
        );
    }

    #[test]
    fn the_destination_is_one_https_form() {
        assert!(REPORT_URL.starts_with("https://docs.google.com/forms/d/e/"));
        assert!(REPORT_URL.ends_with("/formResponse"));
        for field in [FIELD_REASON, FIELD_APP, FIELD_OS, FIELD_MODEL, FIELD_ANSWER] {
            assert!(field.starts_with("entry."), "{field}");
        }
    }
}
