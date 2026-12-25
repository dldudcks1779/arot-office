/**
 * Tools that only read the document, the attachments, the web or the app's own guides, told by
 * their names across the editors (read_document, list_tables, find_text, inspect_page_fit, …).
 *
 * The list says yes only to names it knows. A tool it does not know may do something each time
 * it is called with the same input: an edit, a tool of a server the person connected
 * (`mcp__browser__next_page`), or a status that is asked for until it moves on (pdf_status).
 */
const READING =
  /^(read|list|find|inspect|lookup|search|audit|get|trace)_|^(check_layout|check_form_guard|check_pages|web_search|image_search|use_skill|open_tools|load_guide|aggregate_range|analyze_picture|analyze_media)$/

/** Whether calling the tool again with the same input can only give what it gave before. */
export function isReadingTool(name: string): boolean {
  return READING.test(name)
}
