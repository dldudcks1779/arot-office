//! Commands for the conversations kept with their documents (see `crate::ai::chats`).

use crate::ai::chats::MobileAiChatStore;
use crate::commands::ai::AiOkResult;
use crate::error::MobileResult;
use std::sync::Arc;
use tauri::State;

type Store<'a> = State<'a, Arc<MobileAiChatStore>>;

const OK: AiOkResult = AiOkResult { ok: true };

#[tauri::command(async)]
pub fn mobile_ai_chat_read(state: Store<'_>, doc_key: String) -> MobileResult<Option<String>> {
    state.read(&doc_key)
}

/// `chat`: null deletes the document's conversation.
#[tauri::command(async)]
pub fn mobile_ai_chat_write(
    state: Store<'_>,
    doc_key: String,
    chat: Option<String>,
) -> MobileResult<AiOkResult> {
    match chat {
        Some(chat) => state.write(&doc_key, &chat)?,
        None => state.remove(&doc_key)?,
    }
    Ok(OK)
}

#[tauri::command(async)]
pub fn mobile_ai_chats_count(state: Store<'_>) -> usize {
    state.count()
}

#[tauri::command(async)]
pub fn mobile_ai_chats_clear(state: Store<'_>) -> MobileResult<AiOkResult> {
    state.clear()?;
    Ok(OK)
}
