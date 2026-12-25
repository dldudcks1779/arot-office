//! Command for reporting an AI answer (see `crate::ai::report`).

use crate::ai::report::{MobileAiReport, send_report};
use crate::error::MobileResult;

#[tauri::command]
pub async fn mobile_ai_report_send(
    reason: String,
    app_version: String,
    os: String,
    model: String,
    answer: Option<String>,
) -> MobileResult<()> {
    send_report(&MobileAiReport {
        reason,
        app_version,
        os,
        model,
        answer,
    })
    .await
}
