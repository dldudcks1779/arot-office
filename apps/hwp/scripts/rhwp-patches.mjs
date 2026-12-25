/**
 * The source patches this app applies to rhwp when it builds it. Each one is
 * an exact-text replacement that fails loudly when the text is gone, so an
 * rhwp upgrade cannot drop one silently.
 *
 * sdk-scheme, studio-scheme
 *   rhwp's embed bridge accepts only http(s) origins, on both ends: the SDK
 *   (`@rhwp/editor`) refuses a studio URL on any other scheme, and the studio
 *   ignores a parent whose origin is not http(s). The packaged app serves every
 *   renderer from the privileged `genoffice-app` scheme, so both checks have to
 *   admit that one scheme as well.
 *
 * studio-password-flag
 *   The bridge's export calls write plain bytes even for a document that was
 *   opened with a password; only the studio's own Save, which embed mode
 *   removes, asks for the password again. The studio knows the document is
 *   protected but does not say so over the bridge, so its command context
 *   gains one field and the host can refuse to write such a document.
 *
 * studio-plugin-allow
 *   The studio loads plugins only from a list compiled into it, and in a
 *   production build that list holds its own HwpCtrl plugin alone. The AI
 *   panel edits the document through this app's plugin
 *   (studio-plugin/agent-plugin.mjs), so the list gains that one name.
 *
 * studio-nested-table-cut, studio-nested-table-command
 *   A table that sits in another table's cell is deleted alone, the outer one staying. The
 *   studio does that itself since v0.9.3 (upstream #9146); what is left here is the guard that
 *   kept Cut from its own copy and delete, and where the caret goes after a table in a header
 *   or a footer is deleted: the paragraph it stood in takes no caret here, the body does.
 *
 * studio-nested-table-dispatch, studio-nested-table-path-calls, studio-nested-table-keys,
 * studio-textbox-table-cell-block, studio-nested-table-move-drag
 *   The app's own table commands (the Hangul keys, sizes, a cell block's letters) name their
 *   table by the outer table's numbers (the caret's parentParaIndex/controlIndex/cellIndex, a
 *   cell block's or a selected table's sec/ppi/ci), so in a table inside a cell or a text box
 *   they changed the outer table. The dispatcher asks studio-plugin/hancom-keys.mjs
 *   (nestedTableCommand) before an enabled command runs. There the editing commands run with
 *   services whose bridge sends a flat table call named with those numbers to the path call
 *   for the inner table and whose edits are one snapshot on it. The studio's commands name the
 *   inner table by its path themselves (upstream #9146) and keep the same rules there: the
 *   last row or column stays, and a refusal is told. The bridge gains the two sizing calls the
 *   studio has no path call for. (The studio's list of document-changing bridge calls,
 *   core/mutation-method-registry.ts, is read only by its own tests, which the build does not
 *   compile; it is left as it is.) Split and attach are the studio's own; captions, formulas,
 *   transposing, order and wrap leave the document alone and say why. A table in a text box is
 *   a table to F5 too (the studio had the cell block for tables in cells only). A selected
 *   inner table is not dragged or moved by the arrow keys (the move takes the outer table's
 *   numbers); its size handles work.
 *
 * studio-hancom-shortcuts, studio-hancom-labels, studio-hancom-commands,
 * studio-hancom-equal-cells, studio-hancom-chords
 *   A Hangul tab takes Hancom Hangul's keys (decision 0060). The table of them and
 *   the commands rhwp lacks live in studio-plugin/hancom-keys.mjs; these patches
 *   only hook it in. The studio's shortcut table is adapted in place, its command
 *   registry shows the new keys next to the menu items, the new commands are
 *   registered (with the studio parts they build on) and put into the menus, its
 *   two stub "equal cell size" commands hand over to the app's own equalizer, and
 *   its key handler hands the Ctrl+N/K/Q/M/G sequences, the keys that depend on
 *   the caret (the easy table formulas, Ctrl+Enter/Ctrl+Backspace in a cell, a cell
 *   block's letters, Enter and F3, and the format keys that act on the whole block)
 *   and the table-object keys (P/T/L/C/Ctrl+E) to the module, on the IME path too.
 *
 * studio-split-window
 *   창 나누기 (decision 0228): the View menu splits the editor into two panes of one document.
 *   The studio's own view stays the edited one; studio-plugin/split-window.mjs adds a mirror pane
 *   beside it and trades places with it on a press. The patch only registers the commands, puts
 *   them into the View menu and opens the window function the app calls.
 *
 * studio-hancom-cell-props-block
 *   The studio's 표/셀 속성 writes its cell tab into the cell the caret is in, even when
 *   it was opened on a cell block. Hangul writes it into every selected cell. The
 *   dialog's apply hands what it wrote to studio-plugin/hancom-keys.mjs
 *   (hancomBlockCellProps), which writes what the user changed into the other cells
 *   of the block, in the same undo step.
 *
 * studio-hancom-row-drag
 *   Hangul's plain drag of a horizontal table border sizes the row above it and the table
 *   (help: 표 크기 조절); Alt+drag lets the row below give way. The studio did the latter on a
 *   plain drag and capped it by the row below's stored height, about 1 mm in any table. The
 *   drag end asks studio-plugin/hancom-keys.mjs (hancomRowDragUpdates) first, and the drag may
 *   go below the next line.
 *
 * studio-hancom-column-drag
 *   A vertical table border dragged with the mouse stopped only 0.7 mm from the next one, so a
 *   cell could get thinner than its own margins and its letters ran into the next cell. Hangul
 *   keeps the cell's left and right margins and 1 mm. The drag's bounds go through
 *   studio-plugin/hancom-keys.mjs (hancomColumnDragBounds), as the size keys' plans do.
 *
 * studio-typing-undo-step
 *   Undo took back typing in pieces: the studio joined a letter to the step before it only within
 *   300 ms of the step's first letter, so even one word came apart. A letter now joins the step
 *   when it comes within 600 ms of the last one.
 *
 * studio-steady-composition
 *   While a Hangul syllable is composed it is already in the document and drawn on the page, and
 *   the studio laid a box over it with the letter written again at 85% of the line's height,
 *   blinking twice a second: the letter kept shrinking and growing. The box now only inverts the
 *   letter on the page, without writing it again and without blinking.
 *
 * studio-hancom-block-format-dialogs
 *   On a cell block the studio's 글자 모양 (Alt+L) wanted a text selection and did
 *   nothing, and its 문단 모양 (Alt+T) formatted the caret's paragraph alone. Hangul
 *   formats every selected cell. Opened on a block, each dialog now applies through the
 *   editor's own block path (the format-char event, applyParaPropsAtCursor).
 *
 * studio-hancom-page-number
 *   The bridge gains the two engine calls of vendor/rhwp-core patch 0014, setting and
 *   reading a section's page number (Hangul's 쪽 번호 매기기).
 *
 * studio-quick-correct
 *   Hangul's 빠른 교정 turns a straight quote typed into the document into a curly one,
 *   opening after a blank (도구 → 빠른 교정 → 빠른 교정 내용 → 입력 자동 서식). The typed text
 *   goes through studio-plugin/hancom-keys.mjs (quickCorrectTyped) before the editor puts it
 *   in the document, so what is pasted, dropped or still composing is left alone.
 *
 * studio-ios-input-text, studio-ios-input-keys, studio-ios-input-caret
 *   Typing on iOS (iPhone and iPad page view) repeated text: Backspace was taken by the studio
 *   while the hidden div kept the character, composition events re-inserted the div's whole
 *   text and emptied it under the keyboard, and the mirror's start outlived caret moves. The
 *   studio's iOS fallback goes to studio-plugin/ios-input.mjs; every hook is a no-op where the
 *   studio did not decide it is on iOS (`_isIOS`), so PC and Android are unchanged. v0.9.3 has a
 *   fallback of its own that undo knows of; it still misses a caret the app moves without a
 *   click, so the app's stays the one in use and hands its text to the studio's undo record.
 *
 * studio-cell-block-format-undo
 *   Undoing a character or paragraph format given to a cell block dropped the block, so the
 *   next key went into the text. Hangul 2024 keeps the block there (and, like the studio,
 *   drops it on redo and on undoing a resize). Both formats now carry the block the way the
 *   studio's own block delete does.
 *
 * studio-format-copy-safety, studio-format-copy, studio-format-copy-state
 *   The studio's format copy takes the cell's field name and form-edit flag with
 *   the cell's look; copying a plain cell over a named cell in a cell block
 *   therefore removes the cell field. The safety patch drops those two keys.
 *   The other two patches hand the two format commands to the app's own module
 *   (studio-plugin/format-copy.mjs) — a Hancom-style dialog, one undo step for
 *   one apply, and a copied format that lasts until it is overwritten — and make
 *   the editor's "has copied format" answer come from that module.
 *
 * studio-single-cell-resize
 *   The bridge gains the one-cell resize call of vendor/rhwp-core patch 0016, which
 *   moves one cell's right or bottom boundary and its next cell's opposite boundary
 *   (Hangul's Shift+arrow). The engine keeps the resulting irregular grid as spans.
 *   It also gains setTableCellExtents of patch 0027, which places cells at given starts
 *   and ends along one axis: Hangul's H/W and Shift+↑/↓ (studio-plugin/table-sizes.mjs).
 *
 * studio-merged-row-below
 *   "Insert row below" in a merged cell takes the cell's last row, so the new row lands
 *   below the merge instead of growing it. A caret in a plain cell inside another merge
 *   keeps that cell's row, because Hangul grows the merge there.
 *
 * studio-cell-block-lines
 *   Deleting rows or columns with a cell block takes every one the block holds, not the
 *   caret's alone, and splitting a block into rows splits all its columns (issue #1036).
 *
 * studio-table-props-border-bg, studio-table-props-menu-label
 *   The studio's 표/셀 속성 dialog shows the table's border and fill tabs only with the
 *   table object selected, so from a cell (where the menu opens it) a table's own fill,
 *   such as a black one, could not be changed. Like Hangul, the dialog has them from a cell
 *   too, and the cell menu names it 표/셀 속성. The dialog used to send the border and fill
 *   it showed on every OK, and the engine gives those to the table and to every cell: an
 *   untouched OK wiped each cell's own lines and fill. It now sends only what changed
 *   (vendor/rhwp-core patch 0021 then keeps the rest of each cell's look).
 *
 * studio-memo-command, studio-memo-view-commands, studio-memo-markers,
 * studio-memo-pointer-menu, studio-memo-menu-items
 *   Insert > 메모 넣기 is the app's memo: with a document open outside form mode it sends
 *   `ieum:memo-insert` to the window the app listens on. The studio has a memo list, margin
 *   cards and right-click items of its own since v0.9.3. The app's panel is the one place
 *   memos are read and written (decision 0072), so those are left out: two editors of the same
 *   memos would pass by the app's locks and its approval of what the AI may delete.
 *
 * studio-memo-context-menu
 *   The right-click menus of body text and of a table cell gain the same 메모 command,
 *   so a selection can take a memo without going to the Insert menu. The menu keeps the
 *   selection, and the memo editor reads it when it opens.
 *
 * studio-easy-words-context-menu
 *   The same two right-click menus gain 쉬운 말로 풀기 next to 메모: it asks the AI panel to
 *   explain the selected text in plain words, in the app's language, and changes nothing in
 *   the document. The item is the command the app's plugin registers (EASY_WORDS_COMMAND),
 *   so its name is the label the app gives it, and it is off while nothing is selected.
 *   Before the plugin registers it the menus leave it out.
 *
 * studio-toc-index-context-menu
 *   Adds context-menu entries for TOC Refresh (`ext:ieum-toc-refresh`), Mark Index Entry
 *   (`ext:ieum-index-mark`), and Index Refresh (`ext:ieum-index-refresh`). The two refresh
 *   entries appear only when the caret sits inside a marked TOC or Index range (checked via
 *   the plugin's context probes), in both body and table-cell menus (for table-layout TOC/Index),
 *   while Mark Index Entry is available on body text. Before the plugin registers them,
 *   the menus leave all three out.
 *
 * studio-pc-fonts
 *   The studio lists the PC's fonts only after the 찾기 button of its options dialog,
 *   so its font lists held the base fonts and the document's own until then. At start-up
 *   it now asks the PC for its font list and detects anew when that differs from the
 *   kept one (studio-plugin/pc-fonts.mjs), then tells the font lists as the button does.
 *   It also hands that module what the studio knows of the PC's fonts, for the marks below.
 *
 * studio-font-file-reads
 *   The studio's detection reads the name, OS/2 and head tables of every installed font in
 *   one go through FontData.blob() inside the renderer. That exhausts open files on Linux
 *   (#488) and pulls gigabytes of 100MB+ CJK .ttc collections through renderer Blobs on
 *   macOS, crashing the renderer (#591). Inside the app, collectLocalFontRecords asks
 *   studio-plugin/pc-fonts.mjs (readHostFontNames) for per-face SFNT metadata read from disk
 *   by the main process (@genoffice/font-metrics), skipping FontData.blob() completely. When
 *   no host reader is present (standalone browser), fontFilesToRead keeps the Linux cap.
 *
 * studio-missing-font-marks
 *   A font that is not on the PC is drawn with another one, while the font menu and the
 *   font box showed its name as if it were there. The menu marks such an entry and the box
 *   underlines such a name, with a tooltip saying the file keeps the font's name
 *   (studio-plugin/pc-fonts.mjs, in the words the app gives).
 *
 * studio-equation-fonts, studio-equation-fonts-subst
 *   Hancom's equation fonts are written in private code points, which mean nothing in the
 *   font the substitution would put in their place while the PC's fonts are not known yet
 *   or the font is not there. The app's own layer (equation-fonts.mjs) installs on
 *   CanvasRenderingContext2D under the studio's substitution (wasm-bridge.ts) and lets
 *   equation glyph runs pass through substituteCssFontFamily untouched (font-substitution.ts).
 *
 * studio-hancom-object-drag, studio-hancom-object-drag-cancel
 *   The studio sized a picture or drawing object freely from every handle and had no keys
 *   while dragging one. Hangul keeps a picture's width to height on a corner handle, and a
 *   drawing object's with Shift; Shift while moving keeps the object on its row or column;
 *   Esc while dragging puts the object back (help: 개체 크기 조절, 개체 이동하기). The size
 *   drag asks studio-plugin/object-drag.mjs (dragKeepsRatio) whether to keep the ratio: a
 *   single object goes through the studio's own diagonal sizing for a turned picture, a
 *   multiple selection through ratioResizedBox. The move drag holds the pointer on one axis
 *   (axisLockedPoint), and the key handler hands Esc to cancelObjectDrag before anything else.
 *   Since v0.9.3 a move draws an outline and changes the document at the drop alone; its Esc is
 *   the studio's.
 *
 * studio-hancom-object-step
 *   With a picture or drawing object selected, studio-hancom-chords hands the key to
 *   hancomPictureObjectKey, which takes Hangul's object keys (arrows 0.2 mm, Shift+arrows 1 mm,
 *   Tab, Shift+PageUp/Down/Home/End, G/U/L/C, Ctrl+E, Ctrl+Insert, Shift+Delete). The studio
 *   moves objects by its 격자 설정 step (3 mm unless set); once the user sets that step it stays
 *   theirs, so the studio's setter marks that it was set.
 *
 * studio-hancom-object-mouse, studio-object-duplicate
 *   Hangul's Alt+click selects the object under the pointer even when another lies over it or
 *   it lies behind the text, and the next one down on each further click (help: 개체 선택). The
 *   studio's mousedown hands an Alt+click to hancomAltClickObject before its own picture
 *   handling, which would start dragging the selected object or open a text box for typing.
 *   A move drag that ends with Ctrl held goes to copyObjectDrag first: the object stays and
 *   a copy lands where the drag ended, through the engine call of vendor/rhwp-core patch 0054,
 *   which the bridge gains (studio-object-duplicate). A picture's Shift+corner crops it
 *   (cropDragBox, cropChange, in studio-hancom-object-drag; the engine keeps the crop in the
 *   resize undo since patch 0052).
 *
 * studio-behind-text-policy, studio-page-text-layout-bridge, studio-behind-text-hit
 *   @rhwp/core emits every BehindText body object on plane 1 with wrap='behindText', while
 *   master-page decorations carry no masterPage flag and can appear on plane 1 or plane 3.
 *   The studio's isMasterPageDecoration treated every plane-1 control as a master-page
 *   decoration, making its own behind-text pass dead code, and checked ht.charOffset > 0
 *   which also rejected clicks in blank line-end space and empty areas below text. Keep
 *   wrap='behindText' out of isMasterPageDecoration, expose getPageTextLayout on WasmBridge
 *   so only clicks on actual text runs prefer text editing, and verify potential master-page
 *   candidates (plane 3 or plane 1 behindText without noteRef/headerFooter/cellPath/cellIdx)
 *   with isResolvableBodyObject so real master-page controls stay unselectable without
 *   blocking note or table-cell objects.
 *
 * studio-table-over-object-hit
 *   findPictureAtClick never looks at tables, so an object under a table won every click on the
 *   table: a page-sized picture laid under a page's table left its cells unreachable (external
 *   report 2026-12-16). The patched function hands the pick to objectUnderTable
 *   (studio-plugin/hancom-keys.mjs) and gives the click to the table when a table is drawn
 *   over the picked body object at that point.
 *
 * studio-table-over-selected-object
 *   Once such a picture was selected, the studio's mousedown treated every click inside its box as
 *   the start of a move, so a click on the table over it dragged the picture and the selection
 *   never let go (external report 2026-12-16). The single and the multi selection's move checks
 *   ask tableOverSelectedObjects (studio-plugin/hancom-keys.mjs) first: a click on a table drawn
 *   over every selected body object drops the selection and goes on to the table.
 *
 * studio-multi-object-delete
 *   performDelete deleted only getSelectedPictureRef(), leaving every other Shift+clicked
 *   object behind. Delete all selected refs in descending document/control order inside the
 *   same snapshot operation so one Undo restores all of them together.
 *
 * studio-note-text, studio-note-typing, studio-submode-symbols
 *   While a footnote or endnote is open the studio keeps the body caret where it was and
 *   tracks the note's place apart. Its paste, copy and cut ignored that: a paste went into the
 *   body at the note's mark, and Ctrl+C and Ctrl+X in the note copied nothing. Its 문자표
 *   dialog put the symbol at the body caret too, and the note's keys let only undo, redo,
 *   go-to and select-all through, so Ctrl+F10 did nothing there (2026-11-17 feedback). The
 *   paste, copy and cut events ask studio-plugin/note-text.mjs first, the note's keys let
 *   문자표 through, and the dialog hands its character to the module when a note, a header
 *   or a footer is being edited. A click in a note leaves a selection anchor that nothing
 *   cleared, so text typed after it read as selected; typing, composing and the note's keys
 *   now ask the module first, which takes a real selection out (as typing over a selection
 *   does) and drops an empty one.
 *
 * studio-symbols-grid
 *   The 문자표 grid had a fixed height whose rows stretched to fill it, and its cells are
 *   square, so a block with few rows got wide columns: 화살표 보충-A (one row) showed two
 *   cells across the dialog and 숫자 형태 (four rows) scrolled sideways, while longer blocks
 *   fit (external report 2026-12-21). The grid's rows keep their own height, its 16 columns
 *   share the width, and a cell clips a glyph wider than itself, so every block shows the
 *   same cell size.
 *
 * studio-ruler-para-kinds, studio-ruler-para-marks
 *   The studio's horizontal ruler had one paragraph mark (▽, the first line, only right of
 *   the left margin) and two △ for the page margins, and named none of them. A hanging
 *   paragraph, whose later lines start under the words after its mark, could be neither seen
 *   nor set there. The ruler now draws Hancom Hangul's four paragraph marks (▽ first line
 *   start, △ other lines start, □ paragraph left margin, △ paragraph right margin), the page
 *   margins are dragged at the edges of the white band, and each one shows its name when the
 *   mouse rests on it (decision 0169). The marks, their hit test, the drop and the name box
 *   live in studio-plugin/ruler-marks.mjs; these patches only hook it in.
 *
 * studio-wheel-zoom
 *   The studio scales its zoom by the wheel's pixel delta, so how far one notch zoomed
 *   followed the OS scroll setting. Ctrl/⌘+wheel now goes through the app's shared
 *   classifier (packages/ui/src/wheel-zoom.ts), as in the other editors: five percentage
 *   points per notch onto the 5% grid, a trackpad pinch in the same steps.
 *
 * studio-hyperlink-open, studio-hyperlink-preview, studio-hyperlink-bookmark
 *   Clicking a web hyperlink in the document or the preview button in the hyperlink dialog
 *   calls `window.open('about:blank', '_blank')` and then writes the real URL into the popup
 *   window. In Electron `setWindowOpenHandler` routes the opened URL through `safeExternalUrl`
 *   to `shell.openExternal` and returns `{ action: 'deny' }` (so `window.open` always returns
 *   `null`, and `'about:blank'` is rejected). The user therefore got a "popup blocked" error
 *   and nothing opened. Open the validated URL directly with `window.open(url, '_blank',
 *   'noopener,noreferrer')` without expecting a window handle back; route `mailto:` the same
 *   way so it goes through `safeExternalUrl` + `shell.openExternal` instead of navigating the
 *   editor iframe. Internal document bookmark links (`#name` or `link.bookmark`) match
 *   exact raw names before percent-decoded fallback, move and scroll the caret to the target
 *   bookmark, and skip applying visited-link purple formatting so TOC lines stay clean.
 *
 * studio-mobile-keyboard-keeps-top, studio-mobile-keyboard-shows-caret
 *   On `host=ieum-mobile` the on-screen keyboard takes the lower part of the view. The studio
 *   keeps the middle of the view in place on every resize, so the page slid up by half the
 *   keyboard and a line tapped near the top went out of sight until the next key. A change of
 *   the height alone keeps the top in place instead, and a caret the keyboard came up over is
 *   scrolled into view. A change of the width (turning the phone) keeps the middle, as on a PC.
 *
 * studio-mobile-font-probe-cache, studio-mobile-typing-idle-flush, studio-mobile-embed-flush,
 * studio-mobile-canvas-font-subst-gen, studio-mobile-canvas-font-cache
 *   Mobile typing latency patches gated on `host=ieum-mobile` (PC behavior is unchanged):
 *   - studio-mobile-font-probe-cache: Android WebView has no Local Font Access API, so
 *     isFontPresenceProbeSupported() created a fresh <canvas> and 2D context on every font
 *     lookup. Memoize the probe per document reference on mobile.
 *   - studio-mobile-typing-idle-flush: raise DOCUMENT_PAGINATION_IDLE_FLUSH_DELAY_MS from
 *     120ms to 1200ms on mobile so normal touch-typing cadence does not trigger synchronous
 *     full-document pagination and full-viewport repaints between every keystroke.
 *   - studio-mobile-embed-flush: flush deferred pagination before embed export/read calls
 *     (exportHwp/Hwpx/Hml/Verify, getPageSvg, pageCount, getDocumentState, getSelectionContext,
 *     and layout/document-reading pluginInvoke methods) on mobile so saving or switching views
 *     within the 1200ms idle window never reads an unpaginated state.
 *   - studio-mobile-canvas-font-subst-gen, studio-mobile-canvas-font-cache: track document font
 *     substitution changes, cache substituted CSS font strings across frames on mobile (cleared
 *     when substitution generation, local-font stored state, or invalidateCanvasMetrics changes),
 *     and skip awaiting document.fonts.ready when document.fonts.status is already 'loaded'.
 *
 * studio-hangul-faces
 *   Answers the engine's question about the Hangul widths of fonts it has no widths for
 *   (engine patch 0095, studio-plugin/hangul-faces.mjs). The answer goes in before the
 *   per-letter replies, which publish both in one layout. The measured layout also stays on
 *   when only Hangul was measured: a page without digits or marks has no per-letter replies.
 */

import { CLIPBOARD_HTML_MODULE } from '../studio-plugin/clipboard-html.mjs'
import { AGENT_PLUGIN_ID, EASY_WORDS_COMMAND } from '../studio-plugin/agent-plugin.mjs'
import { HANCOM_KEYS_MODULE, studioCommandIds } from '../studio-plugin/hancom-keys.mjs'
import { HANGUL_FACES_MODULE } from '../studio-plugin/hangul-faces.mjs'
import { HEADER_FOOTER_CELLS_MODULE } from '../studio-plugin/header-footer-cells.mjs'
import { IOS_INPUT_MODULE } from '../studio-plugin/ios-input.mjs'
import { NOTE_TEXT_MODULE } from '../studio-plugin/note-text.mjs'
import { PC_FONTS_MODULE } from '../studio-plugin/pc-fonts.mjs'
import { RULER_MARKS_MODULE } from '../studio-plugin/ruler-marks.mjs'
import { SPLIT_WINDOW_MODULE } from '../studio-plugin/split-window.mjs'
import { TEXTBOX_EDIT_MODULE } from '../studio-plugin/textbox-edit.mjs'
import {
  INDEX_MARK_COMMAND,
  INDEX_REFRESH_COMMAND,
  INDEX_REFRESH_CONTEXT_COMMAND,
  TOC_REFRESH_COMMAND,
  TOC_REFRESH_CONTEXT_COMMAND,
} from '../studio-plugin/toc-dialogs.mjs'

/** Must equal RENDERER_SCHEME in packages/electron-utils/src/renderer-scheme.ts. */
export const APP_SCHEME = 'genoffice-app'

/** Scheme used by the Tauri 2 mobile WebView (iOS WKWebView and Android local assets). */
export const MOBILE_SCHEME = 'tauri'

/** Field the studio-password-flag patch adds to the studio's command context. */
export const PASSWORD_FLAG = 'passwordProtected'

/** Module specifier the studio-plugin-allow patch imports; build-studio.mjs aliases it. */
export const AGENT_PLUGIN_MODULE = '@ieum/agent-plugin'

/** Module specifier the studio-hancom-* patches import; build-studio.mjs aliases it. */
export { HANCOM_KEYS_MODULE }

/** Module specifier the studio-hangul-faces patch imports; build-studio.mjs aliases it. */
export { HANGUL_FACES_MODULE }

/** Module specifier the studio-header-footer-cell* patches import; build-studio.mjs aliases it. */
export { HEADER_FOOTER_CELLS_MODULE }

/** Module specifier the studio-format-copy patches import; build-studio.mjs aliases it. */
export const FORMAT_COPY_MODULE = '@ieum/format-copy'

/** Module specifier the studio-clipboard-objects patch imports; build-studio.mjs aliases it. */
export { CLIPBOARD_HTML_MODULE }

/** Module specifier the studio-pc-fonts patch imports; build-studio.mjs aliases it. */
export { PC_FONTS_MODULE }

/** Module specifier the studio-note-text patches import; build-studio.mjs aliases it. */
export { NOTE_TEXT_MODULE }

/** Module specifier the studio-textbox-edit-* patches import; build-studio.mjs aliases it. */
export { TEXTBOX_EDIT_MODULE }

/** Module specifier the studio-ruler-para-marks patch imports; build-studio.mjs aliases it. */
export { RULER_MARKS_MODULE }

/** Module specifier the studio-split-window patch imports; build-studio.mjs aliases it. */
export { SPLIT_WINDOW_MODULE }

/** Module specifier the studio-ios-input-* patches import; build-studio.mjs aliases it. */
export { IOS_INPUT_MODULE }

/** Module specifier the studio-wheel-zoom patch imports; build-studio.mjs aliases it. */
export const WHEEL_ZOOM_MODULE = '@ieum/wheel-zoom'

const PATCHES = {
  'sdk-scheme': {
    file: /[\\/]@rhwp[\\/]editor[\\/]transport\.js$/,
    find: "if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {",
    replace: `if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:' && targetUrl.protocol !== '${APP_SCHEME}:' && targetUrl.protocol !== '${MOBILE_SCHEME}:') {`,
  },
  'studio-scheme': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]embed[\\/]protocol\.ts$/,
    find: "return protocol === 'http:' || protocol === 'https:';",
    replace: `return protocol === 'http:' || protocol === 'https:' || protocol === '${APP_SCHEME}:' || protocol === '${MOBILE_SCHEME}:';`,
  },
  'studio-mobile-unload-guard': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    find: 'documentState.installBeforeUnload(window);',
    replace: [
      '// The mobile shell owns saving and discarding when it releases this iframe.',
      "if (window.parent === window || new URLSearchParams(window.location.search).get('host') !== 'ieum-mobile') {",
      '  documentState.installBeforeUnload(window);',
      '}',
    ].join('\n'),
  },
  'studio-mobile-section-selection': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    find: [
      '        rects = this.wasm.getSelectionRects(',
      '          start.sectionIndex,',
      '          start.paragraphIndex, start.charOffset,',
      '          end.paragraphIndex, end.charOffset,',
      '        );',
    ].join('\n'),
    replace: [
      '        const mobileMode = this.container.ownerDocument.documentElement.dataset.ieumMobileTextSelection;',
      "        if ((mobileMode === 'view' || mobileMode === 'edit') && start.sectionIndex < end.sectionIndex) {",
      '          rects = [];',
      '          for (let section = start.sectionIndex; section <= end.sectionIndex; section += 1) {',
      '            const first = section === start.sectionIndex;',
      '            const last = section === end.sectionIndex;',
      '            const endPara = last ? end.paragraphIndex : this.wasm.getParagraphCount(section) - 1;',
      '            if (endPara < 0) continue;',
      '            rects = rects.concat(this.wasm.getSelectionRects(',
      '              section, first ? start.paragraphIndex : 0, first ? start.charOffset : 0,',
      '              endPara, last ? end.charOffset : this.wasm.getParagraphLength(section, endPara),',
      '            ));',
      '          }',
      '        } else {',
      '          rects = this.wasm.getSelectionRects(',
      '            start.sectionIndex,',
      '            start.paragraphIndex, start.charOffset,',
      '            end.paragraphIndex, end.charOffset,',
      '          );',
      '        }',
    ].join('\n'),
  },
  'studio-mobile-font-probe-cache': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]local-fonts\.ts$/,
    find: [
      'export function isFontPresenceProbeSupported(): boolean {',
      '  try {',
      '    const documentLike = (globalThis as LocalFontGlobal).document;',
      "    const canvas = documentLike?.createElement?.('canvas') as {",
      "      getContext?: (contextId: '2d') => unknown;",
      '    } | null | undefined;',
      "    const context = canvas?.getContext?.('2d') as { measureText?: unknown } | null | undefined;",
      "    return typeof context?.measureText === 'function';",
      '  } catch {',
      '    return false;',
      '  }',
      '}',
    ].join('\n'),
    replace: [
      'let mobileFontProbeDocument: unknown = null;',
      'let mobileFontProbeSupported: boolean | null = null;',
      'function isMobileStudioHostForFontProbe(): boolean {',
      '  try {',
      "    return new URLSearchParams(globalThis.location?.search ?? '').get('host') === 'ieum-mobile';",
      '  } catch {',
      '    return false;',
      '  }',
      '}',
      'export function isFontPresenceProbeSupported(): boolean {',
      '  try {',
      '    const documentLike = (globalThis as LocalFontGlobal).document;',
      '    const useMobileCache = isMobileStudioHostForFontProbe();',
      '    if (useMobileCache && mobileFontProbeSupported !== null && mobileFontProbeDocument === documentLike) {',
      '      return mobileFontProbeSupported;',
      '    }',
      "    const canvas = documentLike?.createElement?.('canvas') as {",
      "      getContext?: (contextId: '2d') => unknown;",
      '    } | null | undefined;',
      "    const context = canvas?.getContext?.('2d') as { measureText?: unknown } | null | undefined;",
      "    const supported = typeof context?.measureText === 'function';",
      '    if (useMobileCache) {',
      '      mobileFontProbeDocument = documentLike;',
      '      mobileFontProbeSupported = supported;',
      '    }',
      '    return supported;',
      '  } catch {',
      '    return false;',
      '  }',
      '}',
    ].join('\n'),
  },
  'studio-mobile-keyboard-keeps-top': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]view[\\/]canvas-view\.ts$/,
    find: [
      '          scrollTop,',
      '        },',
      '        CENTER_ZOOM_ANCHOR,',
      '        nextViewport,',
      '      );',
      '      this.viewportManager.setScrollLeft(this.clampScrollLeft(nextScroll.scrollLeft));',
    ].join('\n'),
    replace: [
      '          scrollTop,',
      '        },',
      '        // Only the height changed on a phone: the keyboard or a bar took or gave back room at',
      '        // the bottom. The page stays where it is instead of sliding half of that up or down.',
      "        new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' &&",
      '        nextViewport.width === previousViewport.width',
      '          ? { x: 0.5, y: 0 }',
      '          : CENTER_ZOOM_ANCHOR,',
      '        nextViewport,',
      '      );',
      '      this.viewportManager.setScrollLeft(this.clampScrollLeft(nextScroll.scrollLeft));',
    ].join('\n'),
  },
  'studio-mobile-keyboard-shows-caret': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    find: '      window.setTimeout(() => this.updateViewportOverlayPositions(), 0);\n    });',
    replace: [
      '      window.setTimeout(() => {',
      '        this.updateViewportOverlayPositions();',
      "        if (new URLSearchParams(window.location.search).get('host') !== 'ieum-mobile') return;",
      '        // The keyboard may have come up over the line that was tapped. Not while another field',
      '        // (a dialog, the find box) has the focus, nor when the room grew back.',
      '        const height = this.container.clientHeight;',
      '        const lower = height < (this._ieumViewHeight ?? Infinity);',
      '        this._ieumViewHeight = height;',
      '        if (!lower || !this.active || document.activeElement !== this.textarea) return;',
      '        const rect = this.cursor.getRect();',
      '        if (rect) this.scrollCaretIntoView(rect);',
      '      }, 0);',
      '    });',
    ].join('\n'),
  },
  'studio-mobile-typing-idle-flush': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    find: [
      '    this.deferredPaginationFlushTimer = setTimeout(() => {',
      "      this.flushDeferredPaginationIfNeeded('idle-auto');",
      '    }, DOCUMENT_PAGINATION_IDLE_FLUSH_DELAY_MS);',
    ].join('\n'),
    replace: [
      '    let idleFlushDelayMs = DOCUMENT_PAGINATION_IDLE_FLUSH_DELAY_MS;',
      '    try {',
      "      if (new URLSearchParams(globalThis.location?.search ?? '').get('host') === 'ieum-mobile') {",
      '        idleFlushDelayMs = 1200;',
      '      }',
      '    } catch {',
      '      // Keep the default desktop delay when location.search is unavailable.',
      '    }',
      '    this.deferredPaginationFlushTimer = setTimeout(() => {',
      "      this.flushDeferredPaginationIfNeeded('idle-auto');",
      '    }, idleFlushDelayMs);',
    ].join('\n'),
  },
  'studio-mobile-embed-flush': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    edits: [
      {
        find: [
          '    async pageCount() {',
          '      await initPromise;',
          '      return wasm.pageCount;',
          '    },',
        ].join('\n'),
        replace: [
          '    async pageCount() {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-page-count');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-page-count');",
          '        }',
          '      }',
          '      return wasm.pageCount;',
          '    },',
        ].join('\n'),
      },
      {
        find: [
          '    async getPageSvg(page, profile) {',
          '      await initPromise;',
          "      // 인자 없는 기존 호출은 종전 경로 그대로(화면 렌더). 인쇄·PDF 호스트는 'print' 를 넘겨",
          '      // editor_only 노드(#3375/#4379)를 뺀 SVG 를 받는다.',
          '      return profile === undefined ? wasm.renderPageSvg(page) : wasm.renderPageSvgWithProfile(page, profile);',
          '    },',
          '    async exportHwp() {',
          '      await initPromise;',
          '      return wasm.exportHwp();',
          '    },',
          '    async exportHwpx() {',
          '      await initPromise;',
          '      return wasm.exportHwpx();',
          '    },',
          '    async exportHml() {',
          '      await initPromise;',
          '      return wasm.exportHml();',
          '    },',
          '    async getHmlSaveState() {',
          '      await initPromise;',
          '      return wasm.getHmlSaveState();',
          '    },',
          '    async exportHwpVerify() {',
          '      await initPromise;',
          '      return JSON.parse(wasm.exportHwpVerify());',
          '    },',
        ].join('\n'),
        replace: [
          '    async getPageSvg(page, profile) {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-page-svg');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-page-svg');",
          '        }',
          '      }',
          "      // 인자 없는 기존 호출은 종전 경로 그대로(화면 렌더). 인쇄·PDF 호스트는 'print' 를 넘겨",
          '      // editor_only 노드(#3375/#4379)를 뺀 SVG 를 받는다.',
          '      return profile === undefined ? wasm.renderPageSvg(page) : wasm.renderPageSvgWithProfile(page, profile);',
          '    },',
          '    async exportHwp() {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-export-hwp');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-export-hwp');",
          '        }',
          '      }',
          '      return wasm.exportHwp();',
          '    },',
          '    async exportHwpx() {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-export-hwpx');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-export-hwpx');",
          '        }',
          '      }',
          '      return wasm.exportHwpx();',
          '    },',
          '    async exportHml() {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-export-hml');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-export-hml');",
          '        }',
          '      }',
          '      return wasm.exportHml();',
          '    },',
          '    async getHmlSaveState() {',
          '      await initPromise;',
          '      return wasm.getHmlSaveState();',
          '    },',
          '    async exportHwpVerify() {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-export-hwp-verify');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-export-hwp-verify');",
          '        }',
          '      }',
          '      return JSON.parse(wasm.exportHwpVerify());',
          '    },',
        ].join('\n'),
      },
      {
        find: [
          '    async getDocumentState() {',
          '      await initPromise;',
          "      if (!documentAgent) throw new Error('Document agent is not initialized');",
          '      return documentAgent.getDocumentState();',
          '    },',
          '    async getSelectionContext() {',
          '      await initPromise;',
          "      if (!documentAgent) throw new Error('Document agent is not initialized');",
          '      return documentAgent.getSelectionContext();',
          '    },',
        ].join('\n'),
        replace: [
          '    async getDocumentState() {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-document-state');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-document-state');",
          '        }',
          '      }',
          "      if (!documentAgent) throw new Error('Document agent is not initialized');",
          '      return documentAgent.getDocumentState();',
          '    },',
          '    async getSelectionContext() {',
          '      await initPromise;',
          "      if (new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' && inputHandler) {",
          "        inputHandler.flushDeferredPaginationIfNeeded('embed-selection-context');",
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          "          throw new Error('Deferred pagination did not finish before embed-selection-context');",
          '        }',
          '      }',
          "      if (!documentAgent) throw new Error('Document agent is not initialized');",
          '      return documentAgent.getSelectionContext();',
          '    },',
        ].join('\n'),
      },
      {
        find: '    async pluginInvoke(id, method, args) { await initPromise; return plugins.invoke(id, method, args); },',
        replace: [
          '    async pluginInvoke(id, method, args) {',
          '      await initPromise;',
          '      if (',
          "        new URLSearchParams(window.location.search).get('host') === 'ieum-mobile' &&",
          '        inputHandler &&',
          "        id === 'ieum-agent' &&",
          "        method !== 'readMobileTableState' &&",
          '        /^(export|print|preview|page|documentProfile|read[A-Z]|list[A-Z]|search|find|check)/.test(method)',
          '      ) {',
          '        inputHandler.flushDeferredPaginationIfNeeded(`embed-plugin:${method}`);',
          '        if (inputHandler.hasDeferredPaginationPending()) {',
          '          throw new Error(`Deferred pagination did not finish before embed-plugin:${method}`);',
          '        }',
          '      }',
          '      return plugins.invoke(id, method, args);',
          '    },',
        ].join('\n'),
      },
    ],
  },
  'studio-mobile-canvas-font-subst-gen': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]font-substitution\.ts$/,
    edits: [
      {
        find: 'let documentFontSubstitutions = new Map<string, string[]>();',
        replace: [
          'let documentFontSubstitutions = new Map<string, string[]>();',
          'let documentFontSubstitutionsGeneration = 0;',
          'export function getDocumentFontSubstitutionsGeneration(): number {',
          '  return documentFontSubstitutionsGeneration;',
          '}',
        ].join('\n'),
      },
      {
        find: '  documentFontSubstitutions = next;',
        replace: [
          '  documentFontSubstitutions = next;',
          '  documentFontSubstitutionsGeneration += 1;',
        ].join('\n'),
      },
    ],
  },
  'studio-mobile-canvas-font-cache': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    edits: [
      {
        find: "import { substituteCssFontFamily } from './font-substitution';",
        replace:
          "import { getDocumentFontSubstitutionsGeneration, substituteCssFontFamily } from './font-substitution';",
      },
      {
        find: [
          'const canvasFontResolution = new CanvasFontResolutionScope(',
          '  font => scopedHostCanvasFont(font) ?? substituteCssFontFamily(font),',
          ');',
        ].join('\n'),
        replace: [
          'const mobileCanvasFontCache = new Map<string, string>();',
          'let mobileCanvasFontCacheSubstGen = -1;',
          'let mobileCanvasFontCacheLocalStored: boolean | null = null;',
          'function isMobileStudioHostForCanvasPerf(): boolean {',
          '  try {',
          "    return new URLSearchParams(globalThis.location?.search ?? '').get('host') === 'ieum-mobile';",
          '  } catch {',
          '    return false;',
          '  }',
          '}',
          'const canvasFontResolution = new CanvasFontResolutionScope(font => {',
          '  const hostFont = scopedHostCanvasFont(font);',
          '  if (hostFont !== null) return hostFont;',
          '  if (!isMobileStudioHostForCanvasPerf()) return substituteCssFontFamily(font);',
          '  const substGen = getDocumentFontSubstitutionsGeneration();',
          '  const localStored = getLocalFontState().stored;',
          '  if (substGen !== mobileCanvasFontCacheSubstGen || localStored !== mobileCanvasFontCacheLocalStored) {',
          '    mobileCanvasFontCache.clear();',
          '    mobileCanvasFontCacheSubstGen = substGen;',
          '    mobileCanvasFontCacheLocalStored = localStored;',
          '  }',
          '  const cached = mobileCanvasFontCache.get(font);',
          '  if (cached !== undefined) return cached;',
          '  const resolved = substituteCssFontFamily(font);',
          '  if (mobileCanvasFontCache.size >= 512) mobileCanvasFontCache.clear();',
          '  mobileCanvasFontCache.set(font, resolved);',
          '  return resolved;',
          '});',
        ].join('\n'),
      },
      {
        find: [
          '  invalidateCanvasMetrics(): void {',
          '    this.preparedWebCanvasFonts = undefined;',
          '    this.pageHostFontRequests = undefined;',
          '    this.canvasMetrics.invalidate();',
          '    this.canvasMetricDocument()?.selectCanvasMetrics(false);',
          '  }',
        ].join('\n'),
        replace: [
          '  invalidateCanvasMetrics(): void {',
          '    mobileCanvasFontCache.clear();',
          '    this.preparedWebCanvasFonts = undefined;',
          '    this.pageHostFontRequests = undefined;',
          '    this.canvasMetrics.invalidate();',
          '    this.canvasMetricDocument()?.selectCanvasMetrics(false);',
          '  }',
        ].join('\n'),
      },
      {
        find: [
          '    const changed = await this.canvasMetrics.prepare(metricDoc,',
          '      { document: this._documentGeneration, fonts: this.canvasFontGeneration }, backend,',
          '      current, () => document.fonts.ready, () => {',
        ].join('\n'),
        replace: [
          '    const fontsReady = () => {',
          "      if (isMobileStudioHostForCanvasPerf() && document.fonts?.status === 'loaded') {",
          '        return Promise.resolve();',
          '      }',
          '      return document.fonts.ready;',
          '    };',
          '    const changed = await this.canvasMetrics.prepare(metricDoc,',
          '      { document: this._documentGeneration, fonts: this.canvasFontGeneration }, backend,',
          '      current, fontsReady, () => {',
        ].join('\n'),
      },
    ],
  },
  'studio-password-flag': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    find: '    isDirty: documentState.isDirty(),',
    replace: `    isDirty: documentState.isDirty(),\n    ${PASSWORD_FLAG}: wasm.requiresPasswordForSave,`,
  },
  'studio-document-ready': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    find: '    hasDocument: hasDoc,',
    replace: [
      '    hasDocument: hasDoc,',
      '    documentReady: hasDoc && !documentOpenSession.pending && pendingInitialization === null,',
    ].join('\n'),
  },
  'studio-hangul-faces': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]canvas-metric-session\.ts$/,
    edits: [
      {
        find: "import { CanvasSupplementalMetricProvider } from './supplemental-text-metrics.ts';",
        replace: [
          `import { measureHangulFaces } from '${HANGUL_FACES_MODULE}';`,
          "import { resolveLocalFont } from './local-fonts.ts';",
          "import { CanvasSupplementalMetricProvider } from './supplemental-text-metrics.ts';",
        ].join('\n'),
      },
      {
        find: '  selectCanvasMetrics(enabled: boolean): boolean;',
        replace: [
          '  supplyCanvasHangulAdvances?(document: number, fonts: number, revision: number, json: string): void;',
          '  selectCanvasMetrics(enabled: boolean): boolean;',
        ].join('\n'),
      },
      {
        find: '        revision: number; requests: SupplementalMetricRequest[];',
        replace: [
          '        revision: number; requests: SupplementalMetricRequest[];',
          '        hangulFaces?: { id: number; family: string; font: string; text: string }[];',
          '        hangulPrepared?: boolean;',
        ].join('\n'),
      },
      {
        find: '      const registered = doc.registerCanvasMetricReplies(',
        replace: [
          '      let hangulPrepared = batch.hangulPrepared === true;',
          '      if (batch.hangulFaces?.length && doc.supplyCanvasHangulAdvances) {',
          '        const faces = measureHangulFaces(batch.hangulFaces, createContext,',
          '          family => resolveLocalFont(family) !== null);',
          '        doc.supplyCanvasHangulAdvances(generation.document, generation.fonts, batch.revision, JSON.stringify(faces));',
          '        hangulPrepared ||= faces.some(face => face.advances !== undefined);',
          '      }',
          '      const registered = doc.registerCanvasMetricReplies(',
        ].join('\n'),
      },
      {
        find: 'doc.selectCanvasMetrics(replies.length > 0);',
        replace: 'doc.selectCanvasMetrics(replies.length > 0 || hangulPrepared);',
      },
    ],
  },
  'studio-plugin-allow': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    find: "  if (import.meta.env.DEV && id === 'dev-probe') {",
    replace:
      "  if (id === 'ieum-agent') {\n" +
      `    return (await import('${AGENT_PLUGIN_MODULE}')).agentPlugin as StudioPlugin;\n` +
      '  }\n' +
      "  if (import.meta.env.DEV && id === 'dev-probe') {",
  },
  'studio-nested-table-cut': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    // the copy takes a table in a cell and so does the delete behind it; this guard, left in the
    // studio, kept Cut from reaching either
    find: [
      '    // 중첩 표 잘라내기는 지원하지 않는다. keydown 경로도 같은 선택 상태를 유지한다.',
      '    if (table?.cellPath && table.cellPath.length > 1) return;',
      '',
    ].join('\n'),
    replace: '',
  },
  'studio-nested-table-command': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]table\.ts$/,
    edits: [
      {
        find: "import { clampedCellAfterDelete } from '@/engine/table-cell-clamp';",
        replace: [
          "import { clampedCellAfterDelete } from '@/engine/table-cell-clamp';",
          `import { leadsThroughHeaderFooter } from '${HEADER_FOOTER_CELLS_MODULE}';`,
        ].join('\n'),
      },
      // the paragraph a header table stood in takes no caret of its own here: the body does
      {
        find: '              return positionInParentCell(ref.sec, ref.ppi, ref.cellPath!, pos.isTextBox);',
        replace: [
          '              if (leadsThroughHeaderFooter(wasm, ref)) return { sectionIndex: ref.sec, paragraphIndex: ref.ppi, charOffset: 0 };',
          '              return positionInParentCell(ref.sec, ref.ppi, ref.cellPath!, pos.isTextBox);',
        ].join('\n'),
      },
      {
        find: '            return positionInParentCell(pos.sectionIndex, pos.parentParaIndex!, pos.cellPath!, pos.isTextBox);',
        replace: [
          '            if (leadsThroughHeaderFooter(wasm, { sec: pos.sectionIndex, ppi: pos.parentParaIndex, cellPath: pos.cellPath })) {',
          '              return { sectionIndex: pos.sectionIndex, paragraphIndex: pos.parentParaIndex!, charOffset: 0 };',
          '            }',
          '            return positionInParentCell(pos.sectionIndex, pos.parentParaIndex!, pos.cellPath!, pos.isTextBox);',
        ].join('\n'),
      },
    ],
  },
  'studio-nested-table-dispatch': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]dispatcher\.ts$/,
    edits: [
      {
        find: "import type { CommandResult, CommandServices, EditorContext } from './types';",
        replace:
          "import type { CommandResult, CommandServices, EditorContext } from './types';\n" +
          `import { nestedTableCommand } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: [
          '    if (def.canExecute && !def.canExecute(ctx)) {',
          '      // canExecute 실패 — 비활성 상태',
          "      return { ok: false, reason: 'disabled' };",
          '    }',
          '',
          '    try {',
          '      def.execute(this.services, params);',
        ].join('\n'),
        replace: [
          '    if (def.canExecute && !def.canExecute(ctx)) {',
          '      // canExecute 실패 — 비활성 상태',
          "      return { ok: false, reason: 'disabled' };",
          '    }',
          '    // ieum: a table command on a table inside a cell or a text box runs on that table by',
          '    // its path (the outer numbers would change the outer table), or is refused with the reason',
          '    const nested = nestedTableCommand(commandId, this.services);',
          '    if (nested === false) {',
          "      return { ok: false, reason: 'disabled', message: 'nested-table' };",
          '    }',
          '',
          '    try {',
          '      def.execute(nested ?? this.services, params);',
        ].join('\n'),
      },
    ],
  },
  'studio-nested-table-path-calls': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    find: '  getTableDimensionsByPath(sec: number, parentPara: number, pathJson: string): TableDimensions {',
    replace: [
      "  // ieum: the app's own sizing calls for the table a cell path names, inside a cell or a text",
      '  // box (vendor/rhwp-core). The path ends at the table; the answers are the flat ones.',
      '  resizeTableCellByPath(',
      '    sec: number, parentPara: number, pathJson: string,',
      '    row: number, col: number, vertical: boolean, forward: boolean,',
      '  ): { ok: boolean; moved?: boolean; reason?: string } {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return JSON.parse(this.doc.resizeTableCellByPath(sec, parentPara, pathJson, row, col, vertical, forward));',
      '  }',
      '',
      '  setTableCellExtentsByPath(',
      '    sec: number, parentPara: number, pathJson: string, vertical: boolean,',
      '    extents: Array<{ cellIdx: number; start: number; end: number }>,',
      '  ): { ok: boolean; reason?: string } {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return JSON.parse(this.doc.setTableCellExtentsByPath(sec, parentPara, pathJson, vertical, JSON.stringify(extents)));',
      '  }',
      '',
      '  getTableDimensionsByPath(sec: number, parentPara: number, pathJson: string): TableDimensions {',
    ].join('\n'),
  },
  'studio-nested-table-keys': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    // F5 opens a cell block in a table in a text box too (the studio's Tab already goes there)
    find: [
      '    if (this.cursor.isInCell() && !this.cursor.isInTextBox()) {',
      '      if (this.cursor.isInCellSelectionMode()) {',
    ].join('\n'),
    replace: [
      '    if (this.cursor.isInCell() && (!this.cursor.isInTextBox() || this.cursor.nestingDepth() > 1)) {',
      '      if (this.cursor.isInCellSelectionMode()) {',
    ].join('\n'),
  },
  'studio-textbox-table-cell-block': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]cursor\.ts$/,
    find: [
      "  enterCellSelectionMode(reason: CellSelectionReason = 'manual'): boolean {",
      '    if (!this.isInCell() || this.isInTextBox()) return false;',
    ].join('\n'),
    replace: [
      "  enterCellSelectionMode(reason: CellSelectionReason = 'manual'): boolean {",
      '    // ieum: a table in a text box takes a cell block as any table; the text box itself does not',
      '    if (!this.isInCell() || (this.isInTextBox() && this.nestingDepth() < 2)) return false;',
    ].join('\n'),
  },
  'studio-nested-table-move-drag': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-mouse\.ts$/,
    find: [
      '          if (onLockedHandle ||',
      '              (px >= bbox.x && px <= bbox.x + bbox.width &&',
      '                py >= bbox.y && py <= bbox.y + bbox.height)) {',
    ].join('\n'),
    replace: [
      "          // ieum: a selected table inside a cell or a text box is not dragged; its ref's numbers",
      '          // are the outer table, which the move would take. The click places the caret instead.',
      '          if ((ref.cellPath?.length ?? 0) < 2 && (onLockedHandle ||',
      '              (px >= bbox.x && px <= bbox.x + bbox.width &&',
      '                py >= bbox.y && py <= bbox.y + bbox.height))) {',
    ].join('\n'),
  },
  'studio-hancom-shortcuts': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]shortcut-map\.ts$/,
    // the table's last entry; an import may sit anywhere at the top level of a module
    find: "  [{ key: 'p', ctrl: true, shift: true }, 'table:block-product'],\n];",
    replace:
      "  [{ key: 'p', ctrl: true, shift: true }, 'table:block-product'],\n];\n\n" +
      `import { adaptToHancom } from '${HANCOM_KEYS_MODULE}';\n` +
      'adaptToHancom(defaultShortcuts);',
  },
  'studio-hancom-labels': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]registry\.ts$/,
    edits: [
      {
        find: "import type { CommandDef } from './types';",
        replace:
          "import type { CommandDef } from './types';\n" +
          `import { withHancomLabel } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: '    this.commands.set(def.id, def);',
        replace: '    this.commands.set(def.id, withHancomLabel(def));',
      },
    ],
  },
  'studio-hancom-commands': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    edits: [
      {
        find: "import { initI18n, t } from '@/i18n/index.ts';",
        replace:
          "import { initI18n, t } from '@/i18n/index.ts';\n" +
          "import { getLocale } from '@/i18n/core.ts';\n" +
          "import { InsertTextCommand, InsertTabCommand } from '@/engine/command';\n" +
          "import { ModalDialog } from '@/ui/dialog';\n" +
          "import { FindDialog, navigateToSearchHit } from '@/ui/find-dialog';\n" +
          "import { CellBorderBgDialog } from '@/ui/cell-border-bg-dialog';\n" +
          "import { TableCellPropsDialog } from '@/ui/table-cell-props-dialog';\n" +
          "import { showToast } from '@/ui/toast';\n" +
          `import { hancomCommands, installHancomMainKeys, installHancomMenuItems, installHanjaKey, installStyleKeyHints } from '${HANCOM_KEYS_MODULE}';`,
      },
      // the new commands, with the studio parts they build on, and their menu items
      {
        find: 'registry.registerAll(toolCommands);',
        replace:
          'registry.registerAll(toolCommands);\n' +
          'registry.registerAll(hancomCommands(getLocale(), {\n' +
          '  InsertTextCommand, InsertTabCommand, ModalDialog, FindDialog, navigateToSearchHit,\n' +
          '  CellBorderBgDialog, TableCellPropsDialog, showToast,\n' +
          '}));\n' +
          'installHancomMenuItems(document, getLocale());\n' +
          "// Ctrl+1..0 beside the toolbar's style names while its list is in use\n" +
          'installStyleKeyHints(document);\n' +
          '// the keys the main process takes first and hands back for the table (decision 0060)\n' +
          'installHancomMainKeys(window, () => inputHandler, dispatcher);\n' +
          '// the Hanja key on a word already typed (the input method only converts while composing)\n' +
          'installHanjaKey(window, () => inputHandler, dispatcher);',
      },
    ],
  },
  // 창 나누기 (docs/plans/live-split.md): the View menu's split commands and the window function
  // the app calls when the shell splits this one document (studio-plugin/split-window.mjs). Both
  // finds are the first lines of the studio-hancom-commands replacements, which run first.
  'studio-split-window': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    edits: [
      {
        find: "import { initI18n, t } from '@/i18n/index.ts';",
        replace:
          "import { initI18n, t } from '@/i18n/index.ts';\n" +
          `import { installSplitWindowHost, installSplitWindowMenuItems, splitWindowCommands } from '${SPLIT_WINDOW_MODULE}';`,
      },
      {
        find: 'registry.registerAll(toolCommands);',
        replace:
          'registry.registerAll(toolCommands);\n' +
          'registry.registerAll(splitWindowCommands(getLocale()));\n' +
          'installSplitWindowMenuItems(document, getLocale());\n' +
          'installSplitWindowHost(window, dispatcher);',
      },
    ],
  },
  'studio-head-level': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]format\.ts$/,
    // 한 수준 증가/감소 read the level off a style named `개요 N`; the level is the
    // paragraph's own, and the document's styles and level mapping say where it moves
    // (changeHeadLevel in hancom-keys.mjs)
    edits: [
      {
        find: "import { StyleDialog } from '@/ui/style-dialog';",
        replace:
          "import { StyleDialog } from '@/ui/style-dialog';\n" +
          `import { changeHeadLevel } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: 'services.getInputHandler()?.changeOutlineLevel(-1);',
        replace: 'changeHeadLevel(services, -1);',
      },
      {
        find: 'services.getInputHandler()?.changeOutlineLevel(1);',
        replace: 'changeHeadLevel(services, 1);',
      },
    ],
  },
  'studio-style-keys': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]style-dialog\.ts$/,
    // the style dialog's list shows Ctrl+1..0 beside the styles those keys apply
    edits: [
      {
        find: "import { ModalDialog } from './dialog';",
        replace:
          "import { ModalDialog } from './dialog';\n" +
          `import { styleKeyLabel } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: ['      item.appendChild(typeIcon);', '      item.appendChild(name);'].join('\n'),
        replace: [
          '      item.appendChild(typeIcon);',
          '      item.appendChild(name);',
          '      const styleKey = styleKeyLabel(this.styles.indexOf(s));',
          '      if (styleKey) {',
          "        const key = document.createElement('span');",
          "        key.className = 'sd-style-key';",
          // the name's own colour, fainter: no colour of its own to keep in step with a skin
          "        key.style.cssText = 'flex-shrink:0;margin-left:8px;opacity:0.65;font-size:0.9em;font-weight:400;';",
          '        key.textContent = styleKey;',
          '        item.appendChild(key);',
          '      }',
        ].join('\n'),
      },
    ],
  },
  'studio-style-move': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]style-dialog\.ts$/,
    // Hangul's 한 줄 위로/아래로 beside add, edit and delete (moveStyleInList in hancom-keys.mjs)
    edits: [
      {
        find: "import { t } from '../i18n/index.ts';",
        replace:
          "import { t } from '../i18n/index.ts';\n" +
          `import { moveStyleInList, styleMoveLabels } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: '    iconBar.appendChild(btnDelete);',
        replace: [
          '    iconBar.appendChild(btnDelete);',
          '    const ieumMoveLabels = styleMoveLabels();',
          "    const btnMoveUp = this.createIconBtn('▲', ieumMoveLabels[0], () => this.ieumMoveStyle(-1));",
          "    const btnMoveDown = this.createIconBtn('▼', ieumMoveLabels[1], () => this.ieumMoveStyle(1));",
          "    btnMoveUp.dataset.ieumStyleMove = 'up';",
          "    btnMoveDown.dataset.ieumStyleMove = 'down';",
          "    btnMoveUp.style.marginLeft = '8px';",
          "    btnMoveUp.style.fontSize = btnMoveDown.style.fontSize = '11px';",
          '    iconBar.appendChild(btnMoveUp);',
          '    iconBar.appendChild(btnMoveDown);',
        ].join('\n'),
      },
      {
        find: '  private handleDelete(): void {',
        replace: [
          '  private ieumMoveStyle(step: number): void {',
          '    const moved = moveStyleInList(this.wasm, this.services, this.eventBus, this.selectedId, step);',
          '    if (moved === null) return;',
          '    this.selectedId = moved;',
          '    this.loadStyles();',
          '    this.updateInfo();',
          "    this.styleList.querySelector('.sd-selected')?.scrollIntoView({ block: 'nearest' });",
          '  }',
          '',
          '  private handleDelete(): void {',
        ].join('\n'),
      },
    ],
  },
  'studio-style-move-bridge': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    // the engine call of vendor/rhwp-core patch 0063, beside the bridge's other style calls
    find: '  deleteStyle(styleId: number): boolean {',
    replace: [
      '  /** Moves a style to another place in the style list; every reference moves with it. */',
      '  moveStyle(from: number, to: number): boolean {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    // eslint-disable-next-line @typescript-eslint/no-explicit-any',
      '    return (this.doc as any).moveStyle(from, to);',
      '  }',
      '',
      '  deleteStyle(styleId: number): boolean {',
    ].join('\n'),
  },
  'studio-para-level-kept': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]para-shape-dialog\.ts$/,
    // the level box lists seven levels; a paragraph at 8 to 10 showed an empty box, and OK
    // then wrote level 1 over it. The paragraph's own level gets an entry.
    find: '    this.paraLevelSelect.value = String(p.paraLevel ?? 0);',
    replace: [
      '    const ieumLevel = String(p.paraLevel ?? 0);',
      '    if (!Array.from(this.paraLevelSelect.options).some(o => o.value === ieumLevel)) {',
      "      const opt = document.createElement('option');",
      '      opt.value = ieumLevel;',
      "      opt.textContent = i18nText('dialog.paraShape.opt.text', { p1: (p.paraLevel ?? 0) + 1 });",
      '      this.paraLevelSelect.appendChild(opt);',
      '    }',
      '    this.paraLevelSelect.value = ieumLevel;',
    ].join('\n'),
  },
  'studio-hancom-page-number': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    // the engine calls of vendor/rhwp-core patch 0014, ahead of a neighbour the bridge has once
    find: '  applyStyle(sec: number, para: number, styleId: number): { ok: boolean } {',
    replace: [
      '  /** The section page number (Hangul: 쪽 번호 매기기); replaces the one the section has. */',
      '  setPageNumberPos(sec: number, format: number, position: number, dash: boolean): string {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return (this.doc as any).setPageNumberPos(sec, format, position, dash);',
      '  }',
      '',
      '  getPageNumberPos(sec: number): string {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return (this.doc as any).getPageNumberPos(sec);',
      '  }',
      '',
      '  applyStyle(sec: number, para: number, styleId: number): { ok: boolean } {',
    ].join('\n'),
  },
  'studio-quick-correct': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-text\.ts$/,
    edits: [
      {
        find: "import { showConfirm } from '@/ui/confirm-dialog';",
        replace:
          "import { showConfirm } from '@/ui/confirm-dialog';\n" +
          `import { quickCorrectTyped } from '${HANCOM_KEYS_MODULE}';`,
      },
      // the typed character, before the editor decides what to do with it
      {
        find: '  const value = normalizeTextNewlines(this.textarea.value);',
        replace:
          '  const value = normalizeTextNewlines(quickCorrectTyped(this, this.textarea.value, e?.inputType));',
      },
    ],
  },
  // Typing on iOS (studio-plugin/ios-input.mjs): the hidden div's text is mirrored into the
  // document as the only way in, composition events no longer re-insert the div's whole text or
  // empty it under the keyboard, and the mirror ends when the caret moves elsewhere.
  'studio-ios-input-text': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-text\.ts$/,
    edits: [
      {
        find: "import type { DocumentPosition } from '@/core/types';",
        replace: [
          "import type { DocumentPosition } from '@/core/types';",
          `import { iosMirrorEnds, iosOwnsComposition, iosTextInput } from '${IOS_INPUT_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          "  if (this._cellBlockLetterImeGuard?.consume('compositionstart')) {",
          '    clearCellBlockLetterImeFollowup.call(this);',
          '    return;',
          '  }',
        ].join('\n'),
        replace: [
          "  if (this._cellBlockLetterImeGuard?.consume('compositionstart')) {",
          '    clearCellBlockLetterImeFollowup.call(this);',
          '    return;',
          '  }',
          '  if (iosOwnsComposition(this)) return;',
        ].join('\n'),
      },
      {
        find: [
          '  this.compositionBodyLogical = false;',
          "  this.textarea.value = '';",
          '  this.caret.hideComposition();',
          '  this.updateCaret();',
        ].join('\n'),
        replace: [
          '  this.compositionBodyLogical = false;',
          "  if (!iosOwnsComposition(this)) this.textarea.value = '';",
          '  this.caret.hideComposition();',
          '  this.updateCaret();',
        ].join('\n'),
      },
      // where the studio ends its own fallback, the mirror ends with it: the typed text goes into
      // the history as one insert, and what the div held is forgotten
      {
        find: [
          'export function finishIOSInput(this: any): void {',
          '  const anchor = this._iosAnchor;',
          '  if (!anchor) return;',
        ].join('\n'),
        replace: [
          'export function finishIOSInput(this: any): void {',
          '  const anchor = this._iosAnchor;',
          '  if (!anchor) return;',
          '  iosMirrorEnds(this);',
        ].join('\n'),
      },
      {
        find: '  if (this._isIOS && !this.isComposing) {',
        replace: [
          '  if (this._isIOS && !this.isComposing) {',
          '    iosTextInput(this, text);',
          '    return;',
          '  }',
          '  // ieum: the fallback of the studio is not reached (ios-input.mjs takes the input above)',
          '  if (this._isIOS && !this.isComposing) {',
        ].join('\n'),
      },
    ],
  },
  // Backspace inside the text typed on iOS is the hidden div's own (studio-plugin/ios-input.mjs)
  'studio-ios-input-keys': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import { isBodyControl } from './picture-hit-policy';",
        replace: [
          "import { isBodyControl } from './picture-hit-policy';",
          `import { iosOwnsKey } from '${IOS_INPUT_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          'export function onKeyDown(this: any, e: KeyboardEvent): void {',
          '  if (!this.active) return;',
        ].join('\n'),
        replace: [
          'export function onKeyDown(this: any, e: KeyboardEvent): void {',
          '  if (!this.active) return;',
          '  if (iosOwnsKey(this, e)) return;',
        ].join('\n'),
      },
    ],
  },
  // The iOS typing mirror ends when the caret is drawn somewhere it did not put it
  'studio-ios-input-caret': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      {
        find: "import { isBodyControl } from './picture-hit-policy';",
        replace: [
          "import { isBodyControl } from './picture-hit-policy';",
          `import { iosCaretMoved, iosOwnsComposition } from '${IOS_INPUT_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '  private updateCaret(skipScroll: boolean = false): void {',
          '    const rect = this.cursor.getRect();',
        ].join('\n'),
        replace: [
          '  private updateCaret(skipScroll: boolean = false): void {',
          '    iosCaretMoved(this);',
          '    const rect = this.cursor.getRect();',
        ].join('\n'),
      },
      // the div is not emptied under the keyboard when WebKit reports a composition
      {
        find: [
          '    _text.finishIOSInput.call(this);',
          '    _text.onCompositionStart.call(this);',
        ].join('\n'),
        replace: [
          '    if (!iosOwnsComposition(this)) _text.finishIOSInput.call(this);',
          '    _text.onCompositionStart.call(this);',
        ].join('\n'),
      },
    ],
  },
  'studio-format-copy-safety': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    // a cell's own look is not its form field: copying a plain cell over a named one in
    // a cell block must not clear the named cell's field
    find: ["  'cellProtect',", "  'fieldName',", "  'editableInForm',", "  'borderFillId',"].join(
      '\n',
    ),
    replace: ["  'cellProtect',", "  'borderFillId',"].join('\n'),
  },
  'studio-format-copy': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]edit\.ts$/,
    edits: [
      {
        find: "import { canExecuteFormatPaste } from '../format-paste-availability';",
        replace: [
          "import { canExecuteFormatPaste } from '../format-paste-availability';",
          "import { ApplyCharFormatCommand, ApplyParaFormatCommand } from '@/engine/command';",
          "import { selectCellIndicesInRange, paraFormatTargetsForCellBlock, withCellPathTarget } from '@/engine/cell-block-format';",
          "import { getLocale } from '@/i18n/core.ts';",
          "import { ModalDialog } from '@/ui/dialog';",
          "import { showToast } from '@/ui/toast';",
          `import { ieumFormatCopy, ieumFormatPaste } from '${FORMAT_COPY_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          'let compareSessionStore: CompareSessionStore | null = null;',
          '',
          'export const editCommands: CommandDef[] = [',
        ].join('\n'),
        replace: [
          'let compareSessionStore: CompareSessionStore | null = null;',
          '',
          '/** The studio parts the app format-copy module builds on. */',
          'function formatCopyStudio() {',
          '  return {',
          '    ModalDialog,',
          '    showToast,',
          '    ApplyCharFormatCommand,',
          '    ApplyParaFormatCommand,',
          '    selectCellIndicesInRange,',
          '    paraFormatTargetsForCellBlock,',
          '    withCellPathTarget,',
          '    locale: getLocale(),',
          '  };',
          '}',
          '',
          'export const editCommands: CommandDef[] = [',
        ].join('\n'),
      },
      {
        find: [
          "    id: 'edit:format-copy',",
          "    label: t('command.edit.formatCopy.label'),",
          "    icon: 'icon-format-copy',",
          "    shortcutLabel: 'Alt+C',",
          '    canExecute: (ctx) => ctx.hasDocument,',
        ].join('\n'),
        replace: [
          "    id: 'edit:format-copy',",
          "    label: t('command.edit.formatCopy.label'),",
          "    icon: 'icon-format-copy',",
          "    shortcutLabel: 'Alt+C',",
          '    canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,',
        ].join('\n'),
      },
      {
        find: [
          '    execute(services) {',
          '      services.getInputHandler()?.performFormatCopy();',
          '    },',
        ].join('\n'),
        replace: [
          '    execute(services) {',
          '      ieumFormatCopy(services, formatCopyStudio());',
          '    },',
        ].join('\n'),
      },
      {
        find: [
          '    execute(services) {',
          '      services.getInputHandler()?.performFormatPaste();',
          '    },',
        ].join('\n'),
        replace: [
          '    execute(services) {',
          '      ieumFormatPaste(services, formatCopyStudio());',
          '    },',
        ].join('\n'),
      },
    ],
  },
  'studio-format-copy-state': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      {
        find: "import type { SelectedCellBlock } from './cell-block-format';",
        replace: [
          "import type { SelectedCellBlock } from './cell-block-format';",
          `import { ieumHasCopiedFormat } from '${FORMAT_COPY_MODULE}';`,
        ].join('\n'),
      },
      {
        find: '  hasCopiedFormat(): boolean { return this.formatCopyState !== null; }',
        replace: '  hasCopiedFormat(): boolean { return ieumHasCopiedFormat(this); }',
      },
    ],
  },
  'studio-single-cell-resize': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    // the engine call of vendor/rhwp-core patch 0016, ahead of a neighbour the bridge has once
    find: '  moveTableOffset(sec: number, parentPara: number, controlIdx: number, deltaH: number, deltaV: number): { ok: boolean; ppi: number; ci: number } {',
    replace: [
      '  /** One cell boundary (Hangul Shift+arrow): the target and its next cell move oppositely. */',
      '  resizeTableCell(',
      '    sec: number, parentPara: number, controlIdx: number,',
      '    row: number, col: number, vertical: boolean, forward: boolean,',
      '  ): { ok: boolean; moved?: boolean; reason?: string } {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return JSON.parse((this.doc as any).resizeTableCell(sec, parentPara, controlIdx, row, col, vertical, forward));',
      '  }',
      '',
      '  /** Cells placed at given starts and ends along one axis (vendor/rhwp-core patch 0027). */',
      '  setTableCellExtents(',
      '    sec: number, parentPara: number, controlIdx: number, vertical: boolean,',
      '    extents: Array<{ cellIdx: number; start: number; end: number }>,',
      '  ): { ok: boolean; reason?: string } {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return JSON.parse((this.doc as any).setTableCellExtents(sec, parentPara, controlIdx, vertical, JSON.stringify(extents)));',
      '  }',
      '',
      '  moveTableOffset(sec: number, parentPara: number, controlIdx: number, deltaH: number, deltaV: number): { ok: boolean; ppi: number; ci: number } {',
    ].join('\n'),
  },
  // Hangul puts a row below a merged cell after the merge's last row, not through its
  // first row. The engine's insertTableRow extends a merge it crosses; using the last
  // row makes the new row sit below it. A caret in a plain cell inside another merge
  // still uses that cell's row, as Hangul does.
  'studio-merged-row-below': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]table\.ts$/,
    edits: [
      {
        find: "import { t } from '../../i18n/index.ts';",
        replace:
          "import { t } from '../../i18n/index.ts';\n" +
          `import { insertRowBelow } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: [
          "          case 'row-below':",
          '            if (nested) wasm.insertTableRowByPath(pos.sectionIndex, pos.parentParaIndex!, pos.cellPath!, cellInfo.row, true);',
          '            else wasm.insertTableRow(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!, cellInfo.row, true);',
          '            break;',
        ].join('\n'),
        replace: [
          "          case 'row-below': {",
          '            const afterRow = cellInfo.row + Math.max(1, cellInfo.rowSpan || 1) - 1 + i;',
          '            const lastCol = cellInfo.col + Math.max(1, cellInfo.colSpan || 1) - 1;',
          '            if (nested) wasm.insertTableRowByPath(pos.sectionIndex, pos.parentParaIndex!, pos.cellPath!, afterRow, true);',
          '            else wasm.insertTableRow(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!, afterRow, true);',
          '            if (lastCol > cellInfo.col) {',
          '              if (nested) wasm.mergeTableCellsByPath(pos.sectionIndex, pos.parentParaIndex!, pos.cellPath!, afterRow + 1, cellInfo.col, afterRow + 1, lastCol);',
          '              else wasm.mergeTableCells(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!, afterRow + 1, cellInfo.col, afterRow + 1, lastCol);',
          '            }',
          '            break;',
          '          }',
        ].join('\n'),
      },
      {
        find: "      applyTableInsertRowColumn(services, 'row-below', 1);",
        replace: '      insertRowBelow(services);',
      },
    ],
  },
  // 줄/칸 지우기 and 셀 나누기 on a cell block (issue #1036). The delete commands read the caret
  // alone, so a block of several rows lost one; the split went through the engine's range call,
  // which splits only the rightmost column right when it makes rows.
  'studio-cell-block-lines': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]table\.ts$/,
    edits: [
      {
        find: "import { t } from '../../i18n/index.ts';",
        replace:
          "import { t } from '../../i18n/index.ts';\n" +
          `import { deleteCellBlockLines, splitCellBlock } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: [
          '  mode: TableDeleteRowColumnMode,',
          '): void {',
          '  const ctx = currentTableCellContext(services);',
          '  if (!ctx) return;',
          '  const { ih, pos, cellInfo } = ctx;',
        ].join('\n'),
        replace: [
          '  mode: TableDeleteRowColumnMode,',
          '): void {',
          '  const ctx = currentTableCellContext(services);',
          '  if (!ctx) return;',
          '  const { ih, pos, cellInfo } = ctx;',
          '  if (deleteCellBlockLines(services, mode)) {',
          '    restoreEditorFocus(ih);',
          '    return;',
          '  }',
        ].join('\n'),
      },
      {
        find: [
          '              if (isNestedPath(cellPath)) {',
          '                wasm.splitTableCellsInRangeByPath(',
          '                  sec, ppi, cellPath,',
          '                  range.startRow, range.startCol, range.endRow, range.endCol,',
          '                  nRows, mCols, equalHeight,',
          '                );',
          '              } else {',
          '                wasm.splitTableCellsInRange(',
          '                  sec, ppi, ci,',
          '                  range.startRow, range.startCol, range.endRow, range.endCol,',
          '                  nRows, mCols, equalHeight,',
          '                );',
          '              }',
        ].join('\n'),
        replace:
          '              splitCellBlock(wasm, { sec, ppi, ci }, range, nRows, mCols, equalHeight);',
      },
    ],
  },
  'studio-hancom-equal-cells': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]table\.ts$/,
    edits: [
      {
        find: "import { t } from '../../i18n/index.ts';",
        replace:
          "import { t } from '../../i18n/index.ts';\n" +
          "import { getLocale } from '@/i18n/core.ts';\n" +
          `import { equalizeTableCells } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        // the stub commands were disabled because a per-row/column boundary cannot be
        // stored; equalizing the rows/columns of the selection can, through deltas
        find: [
          '// HWP/HWPX cannot persist independent per-row or per-column geometry. Keep',
          '// commands that require that representation unavailable at command routing.',
          'const localTableGeometryCanPersist = () => false;',
          '',
        ].join('\n'),
        replace: '',
      },
      {
        find: [
          '  {',
          "    id: 'table:cell-height-equal',",
          "    label: t('command.table.cellHeightEqual.label'),",
          "    shortcutLabel: 'H',",
          '    canExecute: localTableGeometryCanPersist,',
          '    execute() {},',
          '  },',
          '  {',
          "    id: 'table:cell-width-equal',",
          "    label: t('command.table.cellWidthEqual.label'),",
          "    shortcutLabel: 'W',",
          '    canExecute: localTableGeometryCanPersist,',
          '    execute() {},',
          '  },',
        ].join('\n'),
        replace: [
          '  {',
          "    id: 'table:cell-height-equal',",
          "    label: t('command.table.cellHeightEqual.label'),",
          "    shortcutLabel: 'H',",
          '    canExecute: inTableOrCellSelection,',
          '    execute(services) {',
          "      equalizeTableCells(services, 'height', getLocale() === 'ko');",
          '    },',
          '  },',
          '  {',
          "    id: 'table:cell-width-equal',",
          "    label: t('command.table.cellWidthEqual.label'),",
          "    shortcutLabel: 'W',",
          '    canExecute: inTableOrCellSelection,',
          '    execute(services) {',
          "      equalizeTableCells(services, 'width', getLocale() === 'ko');",
          '    },',
          '  },',
        ].join('\n'),
      },
    ],
  },
  'studio-hancom-chords': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import { matchShortcut, defaultShortcuts } from '@/command/shortcut-map';",
        replace:
          "import { matchShortcut, defaultShortcuts } from '@/command/shortcut-map';\n" +
          `import { hancomCellBlockKey, hancomCellKey, hancomChordKey, hancomChordStart, hancomContextKey, hancomCtrlKey, hancomPictureObjectKey, hancomTableObjectKey } from '${HANCOM_KEYS_MODULE}';`,
      },
      // the second key, first of all (the studio's own Ctrl+K/M/G flags are never set again)
      {
        find: '  this._cellBlockLetterImeGuard?.reset();',
        replace:
          '  this._cellBlockLetterImeGuard?.reset();\n  if (hancomChordKey(this, e)) return;',
      },
      // a table-object key, and H/W in a cell block, before the studio closes the selection
      // on an unhandled letter and lets it into the document
      {
        find: '  if (this.connectorDrawingMode) {',
        replace:
          '  if (hancomTableObjectKey(this, e)) return;\n' +
          '  if (hancomPictureObjectKey(this, e)) return;\n' +
          '  if (hancomCellBlockKey(this, e, (ev: KeyboardEvent) => matchShortcut(ev, defaultShortcuts))) return;\n' +
          '  if (hancomCellKey(this, e)) return;\n' +
          '  if (this.connectorDrawingMode) {',
      },
      // the first key, or a key that depends on the caret, while the IME composes, where the
      // studio took Ctrl+M alone
      {
        find: [
          "    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyM') {",
          '      e.preventDefault();',
          '      this._pendingChordM = true;',
          '      return;',
          '    }',
        ].join('\n'),
        replace: '    if (hancomCtrlKey(this, e)) return;',
      },
      // a key that depends on the caret, ahead of the studio's shortcut table
      {
        find: ['    this.commandPalette?.open();', '    return;', '  }'].join('\n'),
        replace: [
          '    this.commandPalette?.open();',
          '    return;',
          '  }',
          '  if (hancomContextKey(this, e)) return;',
        ].join('\n'),
      },
      // the first key otherwise, ahead of the studio's Ctrl+K/M/G
      {
        find: "  if ((e.key === 'k' || e.key === 'K' || e.key === 'ㅏ') && !e.shiftKey && !e.altKey) {",
        replace:
          '  if (hancomChordStart(this, e)) return;\n' +
          "  if ((e.key === 'k' || e.key === 'K' || e.key === 'ㅏ') && !e.shiftKey && !e.altKey) {",
      },
    ],
  },
  // a copied block's pictures and tables reach another document (studio-plugin/clipboard-html.mjs),
  // and a picture or table copied in another editor is not taken for this one's own
  'studio-clipboard-objects': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import { tableObjectClipboardTarget } from './table-object-clipboard-target';",
        replace: [
          "import { tableObjectClipboardTarget } from './table-object-clipboard-target';",
          `import { ieumPasteHtmlInCell, ieumPictureHtml, ieumPictureIsRendering, ieumSelectionHtml } from '${CLIPBOARD_HTML_MODULE}';`,
        ].join('\n'),
      },
      {
        find: '          html = this.wasm.exportSelectionHtml(',
        replace: '          html = ieumSelectionHtml(this.wasm,',
      },
      // the engine's HTML paste into a cell drops the pictures; the app puts them in the cell
      {
        find: [
          '        result = wasm.pasteHtmlInCellByPath(',
          '          p.sectionIndex, p.parentParaIndex!, JSON.stringify(p.cellPath), p.charOffset, htmlForCore,',
          '        );',
        ].join('\n'),
        replace: [
          '        result = ieumPasteHtmlInCell(wasm, p, htmlForCore, (part: string) => wasm.pasteHtmlInCellByPath(',
          '          p.sectionIndex, p.parentParaIndex!, JSON.stringify(p.cellPath), p.charOffset, part,',
          '        ));',
        ].join('\n'),
      },
      {
        find: [
          '        result = wasm.pasteHtmlInCell(',
          '          p.sectionIndex, p.parentParaIndex, p.controlIndex!,',
          '          p.cellIndex!, p.cellParaIndex!, p.charOffset, htmlForCore,',
          '        );',
        ].join('\n'),
        replace: [
          '        result = ieumPasteHtmlInCell(wasm, p, htmlForCore, (part: string) => wasm.pasteHtmlInCell(',
          '          p.sectionIndex, p.parentParaIndex!, p.controlIndex!,',
          '          p.cellIndex!, p.cellParaIndex!, p.charOffset, part,',
          '        ));',
        ].join('\n'),
      },
      // the studio pastes its own engine clipboard when the plain text is the same "[그림]"/"[표]"
      // as its last copied object, for a browser that drops the HTML; HTML marked by another
      // editor (another tab) is that editor's copy
      {
        find: '    text === internalClipboardText;',
        replace: [
          '    text === internalClipboardText &&',
          '    readRhwpClipboardToken(html) === null;',
        ].join('\n'),
      },
      // a picture copied in another editor also lies on the clipboard as a picture file, at its
      // own pixel size; that editor's HTML has the size the picture had in its document. A
      // spreadsheet copy's picture is a rendering of its table, which pastes as a table
      {
        find: ['  const items = clipboardData?.items;', '  if (items) {'].join('\n'),
        replace: [
          '  const items = clipboardData?.items;',
          '  if (items && readRhwpClipboardToken(html) === null && !ieumPictureIsRendering(html, text)) {',
        ].join('\n'),
      },
      // a picture file from the clipboard went in with insertPicture, floating at the paper's top
      // left corner in the body and over the text in a cell; as HTML it goes in at the caret
      {
        find: '    // 스냅샷으로 삽입 (Undo 지원)\n',
        replace: [
          '    const ieumHtml = ieumPictureHtml(data, ext, wHwp, hHwp);',
          '    if (ieumHtml) {',
          "      pasteExternalHtml.call(this, ieumHtml, '', hasSelection);",
          '      return;',
          '    }',
          '    // 스냅샷으로 삽입 (Undo 지원)',
          '',
        ].join('\n'),
      },
      // a refused document model says "skipped" with undefined, which the history takes for the
      // caret's new place; null is the history's "nothing changed"
      {
        find: '        if (!parsed.ok) return undefined;',
        replace: '        if (!parsed.ok) return hasSelection ? this.cursor.getPosition() : null;',
      },
    ],
  },
  'studio-memo-command': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]insert\.ts$/,
    edits: [
      { find: "import { memoCommand, memoInsertCommand } from './memo';\n", replace: '' },
      {
        find: '  memoCommand,\n  memoInsertCommand,\n',
        replace: [
          '  {',
          "    id: 'insert:comment',",
          "    label: t('command.insert.comment.label'),",
          "    icon: 'icon-comment',",
          '    canExecute: (ctx) => ctx.hasDocument && !ctx.isFormMode,',
          '    execute() {',
          '      // the app listens on this window and opens its memo editor',
          "      globalThis.dispatchEvent(new CustomEvent('ieum:memo-insert'));",
          '    },',
          '  },',
          '',
        ].join('\n'),
      },
    ],
  },
  // the studio's own memo list, margin cards and print options are left out: the app's panel is
  // the one place memos are read and written (decision 0072)
  'studio-memo-view-commands': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]view\.ts$/,
    edits: [
      {
        find: ["import { memoCommand } from './memo';", ''].join('\n'),
        replace: '',
      },
      {
        find: [
          '  {',
          "    id: 'view:memo-visibility',",
          "    label: t('dialog.memo.visibility'),",
          "    icon: 'icon-comment',",
          '    canExecute: ctx => ctx.hasDocument,',
          "    execute: services => services.eventBus.emit('memo-view-toggle', 'visibility'),",
          '  },',
          '  {',
          "    id: 'view:memo-guides',",
          "    label: t('command.view.memoGuides.label'),",
          "    icon: 'icon-comment',",
          '    canExecute: ctx => ctx.hasDocument,',
          "    execute: services => services.eventBus.emit('memo-view-toggle', 'guides'),",
          '  },',
          '  {',
          '    ...memoCommand,',
          "    id: 'view:memo-list',",
          "    label: t('dialog.memo.viewList'),",
          '  },',
          '',
        ].join('\n'),
        replace: '',
      },
    ],
  },
  'studio-memo-markers': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    edits: [
      { find: "import { installMemoMarkers } from '@/ui/memo-markers';\n", replace: '' },
      {
        find: [
          '    installMemoMarkers(container, canvasView, wasm, eventBus,',
          "      (memoId, compose) => dispatcher.dispatch('insert:comment', { memoId, compose }));",
          '',
        ].join('\n'),
        replace: '',
      },
    ],
  },
  'studio-memo-pointer-menu': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-mouse\.ts$/,
    edits: [
      {
        find: ["import { hyperlinkTarget } from '@/core/hyperlink';", ''].join('\n'),
        replace: '',
      },
      {
        find: ["import type { MemoInfo } from '@/core/memo-editor';", ''].join('\n'),
        replace: '',
      },
      {
        find: [
          '  if (hit && this.canEditHyperlink() && !isProtectedCellHit(this, hit)) {',
          '    try {',
          '      const generation = this.wasm.documentGeneration;',
          '      const location = JSON.stringify(hyperlinkTarget(hit));',
          '      const selection = this.getSelection() as { start: DocumentPosition; end: DocumentPosition } | null;',
          '      const sameText = selection && JSON.stringify(hyperlinkTarget(selection.start)) === location',
          '        && JSON.stringify(hyperlinkTarget(selection.end)) === location;',
          '      const spansBodyParagraphs = selection && selection.start.parentParaIndex === undefined',
          '        && selection.end.parentParaIndex === undefined && hit.parentParaIndex === undefined',
          '        && selection.start.sectionIndex === hit.sectionIndex && selection.end.sectionIndex === hit.sectionIndex',
          '        && selection.start.paragraphIndex !== selection.end.paragraphIndex;',
          '      const inside = sameText && hit.charOffset >= selection.start.charOffset && hit.charOffset <= selection.end.charOffset',
          '        || spansBodyParagraphs && hit.paragraphIndex >= selection.start.paragraphIndex',
          '          && hit.paragraphIndex <= selection.end.paragraphIndex',
          '          && (hit.paragraphIndex !== selection.start.paragraphIndex || hit.charOffset >= selection.start.charOffset)',
          '          && (hit.paragraphIndex !== selection.end.paragraphIndex || hit.charOffset <= selection.end.charOffset);',
          '      const memo = (this.wasm.getMemos() as MemoInfo[]).find(candidate => {',
          '        if (candidate.parentId !== null || candidate.sectionIndex !== hit!.sectionIndex',
          '          || candidate.paraIndex !== (hit!.parentParaIndex ?? hit!.paragraphIndex)) return false;',
          '        const target = this.wasm.getMemoTarget(candidate, true);',
          '        if (!target || JSON.stringify(hyperlinkTarget(target.start)) !== location) return false;',
          '        return target.highlight.length',
          '          ? target.highlight.some((r: { pageIndex: number; x: number; y: number; width: number; height: number }) =>',
          '            r.pageIndex === pageIdx && pageX >= r.x && pageX <= r.x + r.width && pageY >= r.y && pageY <= r.y + r.height)',
          '          : target.start.charOffset === hit.charOffset;',
          '      });',
          "      items = [...items, { type: 'separator' },",
          "        { type: 'command', commandId: 'insert:comment', label: t('dialog.memo.insertHere'), params: {",
          "          compose: 'insert', generation, position: hit, selection: inside ? selection : null,",
          '        } }];',
          '      if (memo?.editable) {',
          '        items.push(',
          "          { type: 'command', commandId: 'insert:comment', label: t('dialog.memo.editHere'),",
          "            params: { memoId: memo.id, compose: 'update', generation } },",
          "          { type: 'command', commandId: 'insert:comment', label: t('dialog.memo.delete'),",
          "            params: { memoId: memo.id, compose: 'remove', generation } },",
          '        );',
          '      }',
          '    } catch { /* 주소를 확인할 수 없는 대상에는 메모 명령을 표시하지 않는다. */ }',
          '  }',
          '',
        ].join('\n'),
        replace: '',
      },
    ],
  },
  // Laying out a document while it is read is for the studio's own page: embedded, it opens
  // every document the ordinary way, so the choice would do nothing. The value stays as saved.
  'studio-viewport-layout-option': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]options-dialog\.ts$/,
    edits: [
      {
        find: '    panel.append(layoutLabel, saveSection);',
        replace: '    panel.append(saveSection);',
      },
    ],
  },
  'studio-memo-menu-items': {
    file: /[\\/]rhwp-studio[\\/]index\.html$/,
    edits: [
      {
        find: [
          '          <details class="md-sub md-memo-sub">',
          '            <summary>',
          '              <span class="md-label" data-i18n="menu.view.memo">메모</span><span class="md-arrow" aria-hidden="true">▶</span>',
          '            </summary>',
          '            <div class="md-sub-panel">',
          '              <button type="button" class="md-item" aria-pressed="false" data-cmd="view:memo-visibility"><span class="md-icon icon-comment"></span><span class="md-label" data-i18n="dialog.memo.visibility">메모 보이기/숨기기</span></button>',
          '              <button type="button" class="md-item" aria-pressed="true" data-cmd="view:memo-guides"><span class="md-icon icon-comment"></span><span class="md-label" data-i18n="command.view.memoGuides.label">메모 안내선 표시</span></button>',
          '              <button type="button" class="md-item" data-cmd="view:memo-list"><span class="md-icon icon-comment"></span><span class="md-label" data-i18n="dialog.memo.viewList">메모 내용 보기</span></button>',
          '            </div>',
          '          </details>',
          '',
        ].join('\n'),
        replace: '',
      },
      {
        find: [
          '          <div class="md-item disabled" data-cmd="insert:memo-here"><span class="md-icon icon-comment"></span><span class="md-label" data-i18n="command.insert.comment.label">메모 넣기</span></div>',
          '          <div class="md-item disabled" data-cmd="insert:comment"><span class="md-icon icon-comment"></span><span class="md-label" data-i18n="dialog.memo.viewList">메모 내용 보기</span></div>',
          '',
        ].join('\n'),
        replace: [
          '          <div class="md-item disabled" data-cmd="insert:comment"><span class="md-icon icon-comment"></span><span class="md-label" data-i18n="command.insert.comment.label">메모 넣기</span></div>',
          '',
        ].join('\n'),
      },
    ],
  },
  'studio-memo-context-menu': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      // the menu of body text (and of a header or footer)
      {
        find:
          "      { type: 'command', commandId: 'format:para-num-shape', label: t('menu.context.paraNumShape') },\n" +
          '    ];',
        replace:
          "      { type: 'command', commandId: 'format:para-num-shape', label: t('menu.context.paraNumShape') },\n" +
          "      { type: 'separator' },\n" +
          "      { type: 'command', commandId: 'insert:comment' },\n" +
          '    ];',
      },
      // the menu inside a table cell, after the cell's own commands
      {
        find:
          "      { type: 'command', commandId: 'table:formula' },\n" +
          "      { type: 'separator' },",
        replace:
          "      { type: 'command', commandId: 'table:formula' },\n" +
          "      { type: 'separator' },\n" +
          "      { type: 'command', commandId: 'insert:comment' },\n" +
          "      { type: 'separator' },",
      },
    ],
  },
  'studio-easy-words-context-menu': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      // the end of the menu of body text (and of a header or footer), after 메모
      {
        find: [
          '    ];',
          '  }',
          '',
          '  /** 특수 키 처리 (Backspace, Enter, 화살표, Ctrl+Z/Y) */',
        ].join('\n'),
        replace: [
          `      { type: 'command', commandId: '${EASY_WORDS_COMMAND}' },`,
          '    ];',
          '  }',
          '',
          '  /** 특수 키 처리 (Backspace, Enter, 화살표, Ctrl+Z/Y) */',
        ].join('\n'),
      },
      // the menu inside a table cell, after 메모 and before the table's own commands
      {
        find: [
          "      { type: 'separator' },",
          "      { type: 'command', commandId: 'table:split' },",
        ].join('\n'),
        replace: [
          `      { type: 'command', commandId: '${EASY_WORDS_COMMAND}' },`,
          "      { type: 'separator' },",
          "      { type: 'command', commandId: 'table:split' },",
        ].join('\n'),
      },
    ],
  },
  'studio-toc-index-context-menu': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      // body right-click menu: conditional TOC/Index refresh when caret is inside their range, plus Mark Index Entry
      {
        find: [
          '    ];',
          '  }',
          '',
          '  /** 특수 키 처리 (Backspace, Enter, 화살표, Ctrl+Z/Y) */',
        ].join('\n'),
        replace: [
          `      ...(this.dispatcher?.isEnabled('${TOC_REFRESH_CONTEXT_COMMAND}') ? [{ type: 'command', commandId: '${TOC_REFRESH_COMMAND}' } as ContextMenuItem] : []),`,
          `      { type: 'command', commandId: '${INDEX_MARK_COMMAND}' },`,
          `      ...(this.dispatcher?.isEnabled('${INDEX_REFRESH_CONTEXT_COMMAND}') ? [{ type: 'command', commandId: '${INDEX_REFRESH_COMMAND}' } as ContextMenuItem] : []),`,
          '    ];',
          '  }',
          '',
          '  /** 특수 키 처리 (Backspace, Enter, 화살표, Ctrl+Z/Y) */',
        ].join('\n'),
      },
      // table cell right-click menu: conditional TOC/Index refresh for table-layout TOC/Index blocks
      {
        find: [
          "      { type: 'separator' },",
          "      { type: 'command', commandId: 'table:split' },",
        ].join('\n'),
        replace: [
          `      ...(this.dispatcher?.isEnabled('${TOC_REFRESH_CONTEXT_COMMAND}') ? [{ type: 'command', commandId: '${TOC_REFRESH_COMMAND}' } as ContextMenuItem] : []),`,
          `      ...(this.dispatcher?.isEnabled('${INDEX_REFRESH_CONTEXT_COMMAND}') ? [{ type: 'command', commandId: '${INDEX_REFRESH_COMMAND}' } as ContextMenuItem] : []),`,
          "      { type: 'separator' },",
          "      { type: 'command', commandId: 'table:split' },",
        ].join('\n'),
      },
    ],
  },
  'studio-table-props-border-bg': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]table-cell-props-dialog\.ts$/,
    edits: [
      {
        find: "import { t as i18nText } from '../i18n/index.ts';",
        replace: [
          "import { t as i18nText } from '../i18n/index.ts';",
          '',
          '/**',
          " * ieum: the table's border and fill go to the engine only when the dialog changed them.",
          ' * The engine hands what it gets to the table and to every cell, so sending the values the',
          " * dialog merely showed would overwrite each cell's own lines and fill. The dialog shows a",
          ' * fill it cannot edit (gradient, picture) as none; HWP patternType is -1 for none and',
          ' * 0..5 for hatch patterns (rhwp v0.9.1 #8978).',
          ' */',
          'function ieumKeepUnchangedTableLook(next: Record<string, unknown>, now: TableProperties): void {',
          "  const sides = ['borderLeft', 'borderRight', 'borderTop', 'borderBottom'] as const;",
          "  const color = (value: unknown) => String(value ?? '').toLowerCase();",
          '  const pattern = (value: unknown) => {',
          '    const n = Number(value);',
          '    return Number.isFinite(n) && n >= 0 ? n : -1;',
          '  };',
          '  const sameLine = (a: any, b: any) =>',
          '    !!a && !!b && a.type === b.type && a.width === b.width && color(a.color) === color(b.color);',
          '  if (sides.every((side) => sameLine(next[side], (now as any)[side]))) {',
          '    for (const side of sides) delete next[side];',
          '  }',
          '  if (next.fillType === undefined) return;',
          "  const wasSolid = now.fillType === 'solid';",
          "  const unchanged = next.fillType === 'none'",
          '    ? !wasSolid',
          '    : wasSolid &&',
          '      color(next.fillColor) === color(now.fillColor) &&',
          '      pattern(next.patternType) === pattern(now.patternType) &&',
          '      (pattern(next.patternType) < 0 || color(next.patternColor) === color(now.patternColor));',
          '  if (unchanged) {',
          "    for (const key of ['fillType', 'fillColor', 'patternColor', 'patternType']) delete next[key];",
          "  } else if (next.fillType === 'solid' && pattern(next.patternType) < 0) {",
          '    next.patternType = -1;',
          '  }',
          '}',
        ].join('\n'),
      },
      // Hangul's 표/셀 속성 opened from a cell has the table's border and fill tabs too
      {
        find:
          '      // 표 선택 시에만 테두리·배경 탭 표시 (셀 선택 시 별도 "셀 테두리/배경" 대화상자 사용)\n' +
          "      ...(this.mode === 'table' ? [",
        replace:
          "      // ieum: from a cell too, like Hangul's 표/셀 속성 (the cells' own look stays in 셀 테두리/배경)\n" +
          '      ...(true ? [',
      },
      {
        find: "    if (this.mode === 'table' && this.borderTarget === 'table' && this.borderEdits) {",
        replace: "    if (this.borderTarget === 'table' && this.borderEdits) {",
      },
      {
        find: "    if (this.mode === 'table' && this.bgTarget === 'table' && this.bgColorRadio) {",
        replace: "    if (this.bgTarget === 'table' && this.bgColorRadio) {",
      },
      {
        find: '    const applyProps = () => {\n' + '      const { cellPath } = this.tableCtx;',
        replace:
          '    ieumKeepUnchangedTableLook(newTableProps, this.tableProps);\n' +
          '    const applyProps = () => {\n' +
          '      const { cellPath } = this.tableCtx;',
      },
    ],
  },
  'studio-hancom-cell-props-block': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]table-cell-props-dialog\.ts$/,
    edits: [
      {
        find: "import { t as i18nText } from '../i18n/index.ts';",
        replace:
          "import { t as i18nText } from '../i18n/index.ts';\n" +
          `import { hancomBlockCellProps, keepUntouchedLengths } from '${HANCOM_KEYS_MODULE}';`,
      },
      // the other cells of a block take the cell tab too, in the same undo step
      {
        find: [
          '      const { cellPath } = this.tableCtx;',
          '      if ((cellPath?.length ?? 0) > 1) {',
          '        this.wasm.setCellPropertiesByPath(',
        ].join('\n'),
        replace: [
          '      hancomBlockCellProps(this, newCellProps);',
          '      keepUntouchedLengths(newCellProps, this.cellProps);',
          '      keepUntouchedLengths(newTableProps, this.tableProps);',
          '      const { cellPath } = this.tableCtx;',
          '      if ((cellPath?.length ?? 0) > 1) {',
          '        this.wasm.setCellPropertiesByPath(',
        ].join('\n'),
      },
    ],
  },
  'studio-hancom-row-drag': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-table\.ts$/,
    edits: [
      {
        find: "import { showToast } from '@/ui/toast';",
        replace:
          "import { showToast } from '@/ui/toast';\n" +
          `import { hancomRowDragUpdates } from '${HANCOM_KEYS_MODULE}';`,
      },
      // a horizontal border may go past the next line: the table grows below it
      {
        find: '    max: next === undefined ? Infinity : next - minSizePx,',
        replace:
          "    max: next === undefined || edge.type === 'row' ? Infinity : next - minSizePx,",
      },
      {
        find: "  if (state.edge.type === 'col' && inCellSel && range) {",
        replace: [
          "  // ieum: Hangul's plain drag of a horizontal border sizes the row above and the table",
          '  const ieumRowDrag = hancomRowDragUpdates(this, state, deltaHwpUnit, e.altKey);',
          '  if (ieumRowDrag) {',
          '    updates = ieumRowDrag;',
          '    if (updates.length === 0) {',
          '      this.cleanupResizeDrag();',
          '      return;',
          '    }',
          "  } else if (state.edge.type === 'col' && inCellSel && range) {",
        ].join('\n'),
      },
    ],
  },
  'studio-hancom-column-drag': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-table\.ts$/,
    edits: [
      {
        find: "import { showToast } from '@/ui/toast';",
        replace:
          "import { showToast } from '@/ui/toast';\n" +
          `import { hancomColumnDragBounds } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        find: '  const resizeBounds = computeResizePositionBounds(this, edge, pageBboxes);',
        replace: [
          '  const resizeBounds = hancomColumnDragBounds(',
          '    this, edge, affectedCellIndices, borderOriginalPos,',
          '    computeResizePositionBounds(this, edge, pageBboxes),',
          '  );',
        ].join('\n'),
      },
    ],
  },
  'studio-typing-undo-step': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]command\.ts$/,
    edits: [
      {
        find: '    // 300ms 이내\n    if (other.timestamp - this.timestamp > 300) return null;',
        replace: [
          '    // ieum: within 600 ms of the last letter (the joined step carries its time)',
          '    if (other.timestamp - this.timestamp > 600) return null;',
        ].join('\n'),
      },
      {
        find: '      this.position, this.text + other.text, this.timestamp, this.charFormat,',
        replace: '      this.position, this.text + other.text, other.timestamp, this.charFormat,',
      },
    ],
  },
  'studio-steady-composition': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]caret-renderer\.ts$/,
    edits: [
      {
        find: "      'position:absolute;background:#000;color:#fff;pointer-events:none;z-index:10;display:none;' +",
        replace: [
          '      // ieum: a white box in difference mode turns the letter on the page white on black',
          "      'position:absolute;background:#fff;mix-blend-mode:difference;pointer-events:none;z-index:10;display:none;' +",
        ].join('\n'),
      },
      {
        find: '    this.compEl.textContent = text;',
        replace: "    this.compEl.textContent = ''; // ieum: the page already shows the letter",
      },
      {
        find: '    this.visible = true;\n    const target = this.isCompMode ? this.compEl : this.caretEl;\n',
        replace: [
          '    this.visible = true;',
          '    const target = this.isCompMode ? this.compEl : this.caretEl;',
          '    // ieum: the composition box stays steady, only the caret blinks',
          "    if (this.isCompMode) { target.style.opacity = '1'; return; }",
          '',
        ].join('\n'),
      },
    ],
  },
  'studio-hancom-block-format-dialogs': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]commands[\\/]format\.ts$/,
    edits: [
      // 글자 모양 on a cell block: the studio wanted a text selection and did nothing
      {
        find: '      const savedSel = ih.getSelection();\n      if (!savedSel) return;',
        replace: [
          '      const savedSel = ih.getSelection();',
          "      // ieum: on a cell block (F5) the dialog formats every selected cell, as Hangul's does",
          '      const ieumBlock = ih.isInCellSelectionMode();',
          '      if (!savedSel && !ieumBlock) return;',
        ].join('\n'),
      },
      {
        find: '        ih.applyCharPropsToRange(savedSel.start, savedSel.end, mods);',
        replace: [
          "        // the editor's own block path (format-char), one undo step for the block",
          "        if (ieumBlock) services.eventBus.emit('format-char', mods);",
          '        else if (savedSel) ih.applyCharPropsToRange(savedSel.start, savedSel.end, mods);',
        ].join('\n'),
      },
      // 문단 모양 on a cell block: the studio formatted the caret's paragraph alone
      {
        find: [
          '      dialog.onApply = (mods) => {',
          '        ih.applyParaPropsToRange(range.start, range.end, mods);',
          '      };',
        ].join('\n'),
        replace: [
          "      // ieum: on a cell block (F5) every selected cell's paragraphs, as Hangul's does",
          '      const ieumBlock = ih.isInCellSelectionMode();',
          '      dialog.onApply = (mods) => {',
          '        if (ieumBlock) ih.applyParaPropsAtCursor(mods);',
          '        else ih.applyParaPropsToRange(range.start, range.end, mods);',
          '      };',
        ].join('\n'),
      },
    ],
  },
  'studio-table-props-menu-label': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    // the cell menu opens the whole 표/셀 속성 dialog; Hangul names it so
    find: "      { type: 'command', commandId: 'table:cell-props', label: t('menu.context.cellProperties') },",
    replace:
      "      { type: 'command', commandId: 'table:cell-props', label: `${t('command.table.cellProps.label')}(P)...` },",
  },
  'studio-pc-fonts': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    edits: [
      {
        find: ['  resolveLocalFont,', "} from '@/core/local-fonts';"].join('\n'),
        replace: [
          '  resolveLocalFont,',
          "} from '@/core/local-fonts';",
          `import { installFontPresence, noteFontsApplying, refreshPcFonts } from '${PC_FONTS_MODULE}';`,
          // under a name of its own: rhwp v0.9.0's main.ts no longer imports it, and a later
          // one that does must not clash
          "import { getLocalFontRecords as ieumLocalFontRecords } from '@/core/local-fonts';",
        ].join('\n'),
      },
      {
        find: "import { loadWebFonts, resolveCanvasKitFontPlan } from '@/core/font-loader';",
        replace:
          "import { getDetectedOSFonts, loadWebFonts, resolveCanvasKitFontPlan } from '@/core/font-loader';",
      },
      {
        find: ['    setupEventListeners();', '    setupModalFocusRestore();'].join('\n'),
        replace: [
          '    setupEventListeners();',
          '    installFontPresence({',
          '      resolveLocalFont,',
          '      records: () => ieumLocalFontRecords({ includeRegistered: true }),',
          '      detected: getDetectedOSFonts,',
          '      state: getLocalFontState,',
          '    });',
          '    void refreshPcFonts({',
          '      queryLocalFonts: (globalThis as { queryLocalFonts?: () => Promise<{ family: string; fullName: string; postscriptName: string }[]> }).queryLocalFonts?.bind(globalThis),',
          '      loadStored: loadStoredLocalFonts,',
          '      records: () => ieumLocalFontRecords({ includeRegistered: true }),',
          '      detect: () => detectLocalFonts({ force: true }),',
          "      changed: () => eventBus.emit('local-fonts-changed', { source: 'pc-fonts' }),",
          '      document,',
          '    });',
          '    setupModalFocusRestore();',
        ].join('\n'),
      },
      // The studio works the document's fonts out again when told the PC's fonts changed,
      // without waiting: the work is handed over, so a print waits for the substitution the
      // screen then draws with (pc-fonts.mjs printFontsReady).
      {
        find: '    void wasm.prepareDeclaredFontEnvironment(canvasView.getRenderBackend()).then(changed => {',
        replace:
          '    noteFontsApplying(wasm.prepareDeclaredFontEnvironment(canvasView.getRenderBackend()).then(changed => {',
      },
      {
        find: "    }).catch(error => console.warn('[LocalFonts] View refresh failed:', error));",
        replace:
          "    }).catch(error => console.warn('[LocalFonts] View refresh failed:', error)));",
      },
    ],
  },
  'studio-font-file-reads': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]local-fonts\.ts$/,
    edits: [
      {
        find: "import { setRawCanvasFont } from './canvas-font-raw.ts';",
        replace: [
          "import { setRawCanvasFont } from './canvas-font-raw.ts';",
          `import { fontFilesToRead, readHostFontNames } from '${PC_FONTS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: ['  let nextIndex = 0;', '  const worker = async (): Promise<void> => {'].join('\n'),
        replace: [
          '  const hostNames = await readHostFontNames(fontDataList);',
          '  if (hostNames) {',
          '    for (let index = 0; index < fontDataList.length; index += 1) {',
          "      records[index] = makeLocalFontRecord(fontDataList[index], (hostNames[index] as SfntFontNames | null) ?? emptySfntFontNames(), 'local-font-access', aliasFor);",
          '    }',
          "    return normalizeLocalFontRecords(records, 'local-font-access', aliasFor);",
          '  }',
          '  let nextIndex = 0;',
          '  const readsFile = fontFilesToRead(fontDataList);',
          '  const worker = async (): Promise<void> => {',
        ].join('\n'),
      },
      {
        find: "      records[index] = makeLocalFontRecord(fontData, await readSfntFontNames(fontData), 'local-font-access', aliasFor);",
        replace:
          "      records[index] = makeLocalFontRecord(fontData, readsFile(index) ? await readSfntFontNames(fontData) : emptySfntFontNames(), 'local-font-access', aliasFor);",
      },
    ],
  },
  // Hancom's equation fonts are written in private code points, which mean nothing in the
  // font the substitution would put in their place while the PC's fonts are not known yet
  // or the font is not there. The app's own layer (equation-fonts.mjs) sits under the
  // substitution: it keeps the font when the PC has it and decodes the run when it has not.
  'studio-equation-fonts': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    find: "import { rememberRawCanvasFontDescriptor } from './canvas-font-raw';",
    replace: [
      "import { rememberRawCanvasFontDescriptor } from './canvas-font-raw';",
      `import { installEquationFonts } from '${PC_FONTS_MODULE}';`,
      '',
      '// before the substitution below wraps the canvas font: it must sit on top of this',
      'installEquationFonts();',
    ].join('\n'),
  },
  'studio-equation-fonts-subst': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]font-substitution\.ts$/,
    edits: [
      {
        find: "import { TEXT_SYMBOL_FONT_FAMILIES } from './text-symbol-font.ts';",
        replace: [
          "import { TEXT_SYMBOL_FONT_FAMILIES } from './text-symbol-font.ts';",
          `import { isEquationGlyphFont } from '${PC_FONTS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: ['  const primary = incoming[0];', '  if (!primary) return cssFont;'].join('\n'),
        replace: [
          '  const primary = incoming[0];',
          '  if (!primary) return cssFont;',
          '  if (isEquationGlyphFont(primary)) return cssFont;',
        ].join('\n'),
      },
    ],
  },
  'studio-missing-font-marks': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]toolbar\.ts$/,
    edits: [
      {
        find: "import { getLocalFonts } from '@/core/local-fonts';",
        replace: [
          "import { getLocalFonts } from '@/core/local-fonts';",
          `import { markFontOption, watchFontBox } from '${PC_FONTS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: "    this.fontName = container.querySelector('#font-name')!;",
        replace: [
          "    this.fontName = container.querySelector('#font-name')!;",
          '    watchFontBox(this.fontName);',
        ].join('\n'),
      },
      {
        find: '        button.title = entry.label;',
        replace: [
          '        button.title = entry.label;',
          '        markFontOption(button, entry.value);',
        ].join('\n'),
      },
    ],
  },
  'studio-wheel-zoom': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]view[\\/]viewport-manager\.ts$/,
    edits: [
      {
        find: "import { ZoomInputSettle, type ZoomInputSettleHost } from './zoom-input-settle.ts';",
        replace:
          "import { ZoomInputSettle, type ZoomInputSettleHost } from './zoom-input-settle.ts';\n" +
          `import { createZoomWheelClassifier, wheelZoomStep } from '${WHEEL_ZOOM_MODULE}';`,
      },
      {
        find: '  private onWheelBound: (e: WheelEvent) => void;',
        replace: [
          '  private onWheelBound: (e: WheelEvent) => void;',
          '  private readonly ieumZoomWheel = createZoomWheelClassifier();',
        ].join('\n'),
      },
      {
        find: '    const target = this.clampZoom(this.zoomTarget * Math.exp(-boundedDelta * WHEEL_ZOOM_SENSITIVITY));',
        replace: [
          '    const wheelIntent = this.ieumZoomWheel.feed(e, e.timeStamp);',
          '    if (wheelIntent === null) return;',
          '    const target = this.clampZoom(wheelZoomStep(',
          '      this.zoomTarget,',
          "      wheelIntent === 'zoom-in' ? 1 : -1,",
          '      MIN_DOCUMENT_ZOOM,',
          '      MAX_DOCUMENT_ZOOM,',
          '    ));',
        ].join('\n'),
      },
    ],
  },
  // Paste onto a cell block fills the selected cells (hancom-keys.mjs); the key handler
  // keeps the block for Ctrl+V, and the paste event asks the module before the studio
  // pastes at the caret. Menu "paste" comes through the same event.
  'studio-cell-block-paste': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import { matchShortcut, defaultShortcuts } from '@/command/shortcut-map';",
        replace:
          "import { matchShortcut, defaultShortcuts } from '@/command/shortcut-map';\n" +
          `import { hancomCopyCells, hancomPasteCells } from '${HANCOM_KEYS_MODULE}';`,
      },
      {
        // the menu's Copy reaches the block here; Ctrl+C never does, its text is already written
        find: [
          '  if (this.cursor.isInCellSelectionMode()) {',
          '    e.preventDefault();',
          '    const ctx = this.cursor.getCellTableContext();',
        ].join('\n'),
        replace: [
          '  if (hancomCopyCells(this, e)) return true;',
          '  if (this.cursor.isInCellSelectionMode()) {',
          '    e.preventDefault();',
          '    const ctx = this.cursor.getCellTableContext();',
        ].join('\n'),
      },
      {
        find: [
          '  if (this.isFormMode?.()) return;',
          '',
          '  // 개체/표 선택 모드 해제 후 붙여넣기 진행',
        ].join('\n'),
        replace: [
          '  if (this.isFormMode?.()) return;',
          '  if (hancomPasteCells(this, e)) return;',
          '',
          '  // 개체/표 선택 모드 해제 후 붙여넣기 진행',
        ].join('\n'),
      },
    ],
  },
  // Undoing a format given to a cell block brings the block back, as Hangul does
  'studio-cell-block-format-undo': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      {
        find: [
          '  private applyCharFormatToCellBlock(block: SelectedCellBlock, props: Partial<CharProperties>): void {',
          '    const propsJson = JSON.stringify(props);',
        ].join('\n'),
        replace: [
          '  private applyCharFormatToCellBlock(block: SelectedCellBlock, props: Partial<CharProperties>): void {',
          '    const ieumBlock = this.cursor.captureCellSelection();',
          '    const propsJson = JSON.stringify(props);',
        ].join('\n'),
      },
      {
        find: [
          '        return { ...cursorBefore };',
          '      },',
          '    });',
          '    // [#4151] 블록 적용 경로는',
        ].join('\n'),
        replace: [
          '        return { ...cursorBefore };',
          '      },',
          "      selectionBefore: ieumBlock ? { mode: 'cellBlock', state: ieumBlock } : null,",
          '    });',
          '    // [#4151] 블록 적용 경로는',
        ].join('\n'),
      },
      {
        find: [
          '    const cmd = new ApplyParaFormatCommand(targets, props as Partial<ParaProperties>, this.cursor.getPosition());',
          "    this.executeOperation({ kind: 'command', command: cmd });",
        ].join('\n'),
        replace: [
          '    const cmd: EditCommand = new ApplyParaFormatCommand(targets, props as Partial<ParaProperties>, this.cursor.getPosition());',
          '    const ieumBlock = this.cursor.captureCellSelection();',
          "    if (ieumBlock) cmd.selectionBefore = () => ({ mode: 'cellBlock', state: ieumBlock });",
          "    this.executeOperation({ kind: 'command', command: cmd });",
        ].join('\n'),
      },
    ],
  },
  // Hangul's corner handle keeps a picture's ratio, and any object's with Shift; Shift while
  // moving keeps the object on one axis (studio-plugin/object-drag.mjs)
  'studio-hancom-object-drag': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-picture\.ts$/,
    edits: [
      {
        find: "import { computeArrowResize, MIN_SIZE_HWP, type ArrowKey } from './picture-resize';",
        replace: [
          "import { computeArrowResize, MIN_SIZE_HWP, type ArrowKey } from './picture-resize';",
          `import { axisLockedPoint, cropChange, cropDragBox, dragKeepsRatio, ratioResizedBox } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      // one object: the studio's diagonal sizing of a turned picture, for every kept ratio
      {
        find: '  if (isRotatedImageCornerResize(state, angleDeg)) {',
        replace:
          '  if (isRotatedImageCornerResize(state, angleDeg) || dragKeepsRatio(state, e.shiftKey)) {',
      },
      // a picture's Shift+corner crops it: the frame follows the crop (cropDragBox), live and at
      // the end, and the crop amounts are written with the frame (cropChange)
      {
        find: [
          '  const newBbox = state.multiRefs',
          '    ? this.calcResizedBbox(e, zoom)',
          '    : calcResizedBboxRotated(state, e, zoom);',
        ].join('\n'),
        replace: [
          '  const newBbox = state.multiRefs',
          '    ? this.calcResizedBbox(e, zoom)',
          '    : (cropDragBox(this, state, e, zoom) ?? calcResizedBboxRotated(state, e, zoom));',
        ].join('\n'),
      },
      {
        find: '        vertOffset: beforeVertOffset + (newVertOffset - origVertOffset),\n      });',
        replace:
          '        vertOffset: beforeVertOffset + (newVertOffset - origVertOffset),\n        ...cropChange(state),\n      });',
      },
      {
        find: [
          '  // 단일 선택 리사이즈 (회전 반영: pivot 고정, 위치도 갱신)',
          '  const newBbox = calcResizedBboxRotated(state, e, zoom);',
        ].join('\n'),
        replace: [
          '  // 단일 선택 리사이즈 (회전 반영: pivot 고정, 위치도 갱신)',
          '  const newBbox = cropDragBox(this, state, e, zoom) ?? calcResizedBboxRotated(state, e, zoom);',
        ].join('\n'),
      },
      {
        find: '    if (Object.keys(updated).length > 0) {',
        replace:
          '    Object.assign(updated, cropChange(state));\n    if (Object.keys(updated).length > 0) {',
      },
      // several objects: their common box
      {
        find: '  return { x, y, width: w, height: h };',
        replace: [
          '  if (dragKeepsRatio(s, e.shiftKey)) return ratioResizedBox(s.bbox, dir, dx, dy);',
          '  return { x, y, width: w, height: h };',
        ].join('\n'),
      },
      {
        find: [
          '  const cx = e.clientX - cr.left;',
          '  const cy = e.clientY - cr.top;',
          '  // 이동량은 끌기를',
        ].join('\n'),
        replace: [
          '  let cx = e.clientX - cr.left;',
          '  let cy = e.clientY - cr.top;',
          '  if (e.shiftKey && this.pictureMoveState) {',
          '    const ieumFrom = this.pictureMoveState;',
          '    const ieumPoint = axisLockedPoint({',
          '      x: this.virtualScroll.getPageLeftResolved(ieumFrom.pageIndex, sc.clientWidth) + ieumFrom.startPageX * zoom,',
          '      y: this.virtualScroll.getPageOffset(ieumFrom.pageIndex) + ieumFrom.startPageY * zoom,',
          '    }, { x: cx, y: cy });',
          '    cx = ieumPoint.x;',
          '    cy = ieumPoint.y;',
          '  }',
          '  // 이동량은 끌기를',
        ].join('\n'),
      },
    ],
  },
  // a move step the user set in 격자 설정 is kept for objects; otherwise their arrows take
  // Hangul's steps (hancomPictureObjectKey)
  'studio-hancom-object-step': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    find: '  setGridStep(mm: number): void { this.gridStepMm = mm; }',
    replace:
      '  setGridStep(mm: number): void { this.gridStepMm = mm; (this as any).ieumGridStepSet = true; }',
  },
  // Hangul's Alt+click selects the object under the pointer, and the next one down on the
  // next click (hancomAltClickObject)
  'studio-hancom-object-mouse': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-mouse\.ts$/,
    edits: [
      {
        find: "import { shouldStartPersistentTableResize } from './table-resize-updates';",
        replace: [
          "import { shouldStartPersistentTableResize } from './table-resize-updates';",
          `import { copyObjectDrag, hancomAltClickObject } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '  // 그림/글상자 객체 선택 중 클릭 처리',
          '  if (this.cursor.isInPictureObjectSelection()) {',
        ].join('\n'),
        replace: [
          '  if (hancomAltClickObject(this, e)) return;',
          '  // 그림/글상자 객체 선택 중 클릭 처리',
          '  if (this.cursor.isInPictureObjectSelection()) {',
        ].join('\n'),
      },
      // Hangul's Ctrl+drag: the object stays and a copy lands where the drag ends
      {
        find: '  // 그림 이동 드래그 종료\n  if (this.isPictureMoveDragging) {',
        replace:
          '  // 그림 이동 드래그 종료\n  if (copyObjectDrag(this, _e)) return;\n  if (this.isPictureMoveDragging) {',
      },
    ],
  },
  // the engine call of vendor/rhwp-core patch 0054 (copyObjectDrag)
  'studio-object-duplicate': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    find: '  changeShapeZOrder(\n',
    replace: [
      '  /** A floating picture or shape copied into its own paragraph, moved by (dx, dy) HWPUNIT. */',
      '  duplicateFloatingControl(',
      '    sec: number,',
      '    para: number,',
      '    ci: number,',
      '    dx: number,',
      '    dy: number,',
      '  ): { ok: boolean; paraIdx?: number; controlIdx?: number } {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return JSON.parse((this.doc as any).duplicateFloatingControl(sec, para, ci, dx, dy));',
      '  }',
      '',
      '  changeShapeZOrder(\n',
    ].join('\n'),
  },
  // Esc while dragging an object puts it back, before any other use of the key
  'studio-hancom-object-drag-cancel': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import { scrollByPageStep, type PageScrollDirection } from '@/view/page-scroll';",
        replace: [
          "import { scrollByPageStep, type PageScrollDirection } from '@/view/page-scroll';",
          `import { cancelObjectDrag } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          'export function onKeyDown(this: any, e: KeyboardEvent): void {',
          '  if (!this.active) return;',
        ].join('\n'),
        replace: [
          'export function onKeyDown(this: any, e: KeyboardEvent): void {',
          '  if (!this.active) return;',
          "  if (e.key === 'Escape' && cancelObjectDrag(this)) {",
          '    e.preventDefault();',
          '    return;',
          '  }',
        ].join('\n'),
      },
    ],
  },
  // Paste, copy and cut in a footnote or endnote being edited, and 문자표 from its keys
  // (studio-plugin/note-text.mjs)
  'studio-note-text': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import * as _connector from './input-handler-connector';",
        replace: [
          "import * as _connector from './input-handler-connector';",
          `import { ieumNoteCopy, ieumNoteCut, ieumNoteKey, ieumNotePaste } from '${NOTE_TEXT_MODULE}';`,
        ].join('\n'),
      },
      // the note's keys let 문자표 (Ctrl+F10, Alt+F10) through as they do undo and redo
      {
        find: "  'edit:select-all',\n]);",
        replace: "  'edit:select-all',\n  'insert:symbols',\n]);",
      },
      // Backspace and Delete take the note's selection out, Enter replaces it, a move leaves it
      {
        find: [
          '  if (this.cursor.isInFootnote()) {',
          '    if (dispatchSubmodeGlobalShortcut.call(this, e)) return;',
        ].join('\n'),
        replace: [
          '  if (this.cursor.isInFootnote()) {',
          '    if (dispatchSubmodeGlobalShortcut.call(this, e)) return;',
          '    if (ieumNoteKey(this, e)) return;',
        ].join('\n'),
      },
      {
        find: [
          'export function onCopy(this: any, e: ClipboardEvent): boolean {',
          '  if (!this.active) return false;',
        ].join('\n'),
        replace: [
          'export function onCopy(this: any, e: ClipboardEvent): boolean {',
          '  if (!this.active) return false;',
          '  if (ieumNoteCopy(this, e)) return true;',
        ].join('\n'),
      },
      {
        find: [
          'export function onCut(this: any, e: ClipboardEvent): void {',
          '  if (!this.active) return;',
        ].join('\n'),
        replace: [
          'export function onCut(this: any, e: ClipboardEvent): void {',
          '  if (!this.active) return;',
          '  if (ieumNoteCut(this, e)) return;',
        ].join('\n'),
      },
      {
        find: '  // HF는 이번 이슈에서 rich clipboard round-trip을 만들지 않는다.',
        replace: [
          '  if (ieumNotePaste(this, e)) return;',
          '  // HF는 이번 이슈에서 rich clipboard round-trip을 만들지 않는다.',
        ].join('\n'),
      },
    ],
  },
  // typing or composing in a note replaces its selection, and drops the anchor a click left
  'studio-note-typing': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-text\.ts$/,
    edits: [
      {
        find: "import { normalizeTextNewlines } from '../core/text-newlines';",
        replace: [
          "import { normalizeTextNewlines } from '../core/text-newlines';",
          `import { ieumNoteBeforeEdit } from '${NOTE_TEXT_MODULE}';`,
        ].join('\n'),
      },
      {
        find: '  // 선택 영역이 있으면 삭제 후 조합 시작',
        replace: ['  ieumNoteBeforeEdit(this);', '  // 선택 영역이 있으면 삭제 후 조합 시작'].join(
          '\n',
        ),
      },
      {
        find: ['  // 각주 편집 모드', '  if (this.cursor.isInFootnote()) {', '    try {'].join(
          '\n',
        ),
        replace: [
          '  // 각주 편집 모드',
          '  if (this.cursor.isInFootnote()) {',
          '    ieumNoteBeforeEdit(this);',
          '    try {',
        ].join('\n'),
      },
    ],
  },
  // 문자표 into the note, header or footer being edited instead of at the body caret
  'studio-submode-symbols': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]symbols-dialog\.ts$/,
    edits: [
      {
        find: "import { InsertTextCommand } from '@/engine/command';",
        replace: [
          "import { InsertTextCommand } from '@/engine/command';",
          `import { ieumInsertAtSubmodeCaret } from '${NOTE_TEXT_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '    const pos = ih.getCursorPosition();',
          '    ih.executeOperation({',
          "      kind: 'command',",
          '      command: new InsertTextCommand(pos, this.selectedChar),',
          '    });',
        ].join('\n'),
        replace: [
          '    if (!ieumInsertAtSubmodeCaret(ih, this.selectedChar)) {',
          '      const pos = ih.getCursorPosition();',
          '      ih.executeOperation({',
          "        kind: 'command',",
          '        command: new InsertTextCommand(pos, this.selectedChar),',
          '      });',
          '    }',
        ].join('\n'),
      },
    ],
  },
  // 문자표 grid: one cell size for every block. The grid box has a fixed height and its
  // rows stretched to fill it, and a square cell turns a taller row into a wider column:
  // a block of one row (화살표 보충-A, 16 characters) drew two cells across the dialog,
  // four rows (숫자 형태) scrolled sideways. Rows keep their own height, the 16 columns
  // share the width, and a wide glyph stays inside its cell. styles/symbols-dialog.css reaches
  // the bundle through style.css's @import, which the CSS step inlines without passing the file
  // to a plugin, so the rules go at the end of style.css (after every @import) and name the
  // dialog to outweigh the upstream ones.
  'studio-symbols-grid': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]style\.css$/,
    edits: [
      {
        // the sheet these rules correct is still the one the studio loads
        find: "@import './styles/symbols-dialog.css';",
        replace: "@import './styles/symbols-dialog.css';",
      },
      {
        find: [':root.rhwp-busy,', ':root.rhwp-busy * { cursor: wait !important; }'].join('\n'),
        replace: [
          ':root.rhwp-busy,',
          ':root.rhwp-busy * { cursor: wait !important; }',
          '',
          '/* 문자표: one cell size for every block (IeumOffice, studio-symbols-grid) */',
          '.sym-dialog .sym-char-grid {',
          '  grid-template-columns: repeat(16, minmax(0, 1fr));',
          '  align-content: start;',
          '  overflow-x: hidden;',
          '}',
          '.sym-dialog .sym-char-grid .sym-cell {',
          '  min-width: 0;',
          '  overflow: hidden;',
          '}',
        ].join('\n'),
      },
    ],
  },
  'studio-hyperlink-open': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-hyperlink\.ts$/,
    find: [
      '      web: uri => {',
      '        const url = new URL(uri);',
      "        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;",
      '        if (openDesktopWebLink(window, url.href)) return true;',
      "        const opened = window.open('about:blank', '_blank');",
      "        if (!opened) { showToast({ message: '팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.' }); return false; }",
      '        opened.opener = null; opened.location.replace(url.href); return true;',
      '      },',
      '      mail: uri => { window.location.assign(uri); return true; },',
    ].join('\n'),
    replace: [
      '      web: uri => {',
      '        const url = new URL(uri);',
      "        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;",
      "        window.open(url.href, '_blank', 'noopener,noreferrer');",
      '        return true;',
      '      },',
      "      mail: uri => { window.open(uri, '_blank', 'noopener,noreferrer'); return true; },",
    ].join('\n'),
  },
  'studio-hyperlink-bookmark': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-hyperlink\.ts$/,
    find: [
      '    const destination = linkDestination(self.wasm, current.link);',
      '    if (!destination) return;',
    ].join('\n'),
    replace: [
      '    const destination = linkDestination(self.wasm, current.link);',
      '    if (!destination) return;',
      "    if (destination.kind === 'documentAnchor') {",
      '      const rawName = current.link.bookmark ?? destination.uri.slice(1);',
      '      let decodedName = rawName;',
      '      try { decodedName = decodeURIComponent(rawName); } catch { /* keep raw */ }',
      '      const bookmarks = self.wasm.getBookmarks();',
      '      const bookmark =',
      '        bookmarks.find((item: any) => item.name === rawName)',
      '        ?? bookmarks.find((item: any) => item.name === decodedName);',
      '      if (!bookmark || !self.moveCursorTo({ sectionIndex: bookmark.sec, paragraphIndex: bookmark.para, charOffset: bookmark.charPos })) {',
      "        showToast({ message: '연결된 문서 책갈피를 찾거나 이동할 수 없습니다.' });",
      '      } else {',
      '        self.updateCaret?.();',
      '      }',
      '      return;',
      '    }',
    ].join('\n'),
  },
  'studio-hyperlink-preview': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]ui[\\/]hyperlink-dialog\.ts$/,
    find: [
      '        const url = webHyperlinkUrl(this.uriInput.value);',
      "        if (!url) throw new Error('http:// 또는 https://로 시작하는 웹 주소를 입력해 주세요.');",
      '        if (!openDesktopWebLink(window, url)) {',
      "          const opened = window.open('about:blank', '_blank');",
      "          if (!opened) throw new Error('팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.');",
      '          opened.opener = null;',
      '          opened.location.replace(url);',
      '        }',
      "        this.error.textContent = '';",
    ].join('\n'),
    replace: [
      '        const url = webHyperlinkUrl(this.uriInput.value);',
      "        if (!url) throw new Error('http:// 또는 https://로 시작하는 웹 주소를 입력해 주세요.');",
      "        window.open(url, '_blank', 'noopener,noreferrer');",
      "        this.error.textContent = '';",
    ].join('\n'),
  },
  'studio-textbox-edit-mouse': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-mouse\.ts$/,
    edits: [
      {
        find: "import { shouldStartPersistentTableResize } from './table-resize-updates';",
        replace: [
          "import { shouldStartPersistentTableResize } from './table-resize-updates';",
          `import { enterTextBoxOnDblClick, isTableCellPosition, preparePendingTextBoxEnter, selectTextBoxOnBorderClick, shapeHasTextBox } from '${TEXTBOX_EDIT_MODULE}';`,
        ].join('\n'),
      },
      // Record a pending text box entry on mousedown inside a selected floating shape/group;
      // if mouseup happens without dragging, finishPictureMoveDrag enters editing at the click.
      {
        find: [
          '                    totalDeltaH: 0, totalDeltaV: 0,',
          '                    pageIndex: pi,',
          '                  };',
        ].join('\n'),
        replace: [
          '                    totalDeltaH: 0, totalDeltaV: 0,',
          '                    pageIndex: pi,',
          '                    pendingEnterTextBoxHit: preparePendingTextBoxEnter(this, ref, pi, px, py),',
          '                  };',
        ].join('\n'),
      },
      // Support border clicks for both body and in-cell text boxes, with tolerance scaled for thin boxes.
      {
        find: [
          '    if (hit.isTextBox && hit.parentParaIndex !== undefined && hit.controlIndex !== undefined) {',
          '      if (this.isShapeBorderClickByRef(pageX, pageY, hit.sectionIndex, hit.parentParaIndex, hit.controlIndex)) {',
          '        this.cursor.clearSelection();',
          '        this.exitPictureObjectSelectionIfNeeded();',
          '        this.cursor.enterPictureObjectSelectionDirect(',
          "          hit.sectionIndex, hit.parentParaIndex, hit.controlIndex, 'shape',",
          '          undefined, undefined, undefined, undefined, undefined, undefined, undefined, pageIdx,',
          '        );',
          '        this.active = true;',
          '        this.caret.hide();',
          '        this.selectionRenderer.clear();',
          '        this.renderPictureObjectSelection();',
          "        this.eventBus.emit('picture-object-selection-changed', true);",
          '        this.textarea.focus();',
          '        return;',
          '      }',
          '    }',
        ].join('\n'),
        replace: [
          '    if (selectTextBoxOnBorderClick(this, pageIdx, pageX, pageY, hit)) {',
          '      return;',
          '    }',
        ].join('\n'),
      },
      // Keep interior clicks on shapes with a text box from falling into object selection.
      {
        find: [
          '        // 이미지/방정식/OLE → 객체 선택 (z-order 미지원)',
          '        this.cursor.clearSelection();',
          '        this.exitPictureObjectSelectionIfNeeded();',
          '        this.cursor.enterPictureObjectSelectionDirect(',
          '          picHit.sec, picHit.ppi, picHit.ci, picHit.type,',
          '          picHit.cellIdx, picHit.cellParaIdx, (picHit as any).headerFooter,',
          '          (picHit as any).outerTableControlIdx,',
          '          (picHit as any).cellPath,',
          '          (picHit as any).noteRef,',
          '          (picHit as any).missing,',
          '          (picHit as any).pageIndex,',
          '        );',
          '        this.active = true;',
          '        this.caret.hide();',
          '        this.selectionRenderer.clear();',
          '        this.renderPictureObjectSelection();',
          "        this.eventBus.emit('picture-object-selection-changed', true);",
          '        this.textarea.focus();',
          '        return;',
        ].join('\n'),
        replace: [
          "        if (picHit.type !== 'shape' || !shapeHasTextBox(this.wasm, picHit)) {",
          '          // 이미지/방정식/OLE → 객체 선택 (z-order 미지원)',
          '          this.cursor.clearSelection();',
          '          this.exitPictureObjectSelectionIfNeeded();',
          '          this.cursor.enterPictureObjectSelectionDirect(',
          '            picHit.sec, picHit.ppi, picHit.ci, picHit.type,',
          '            picHit.cellIdx, picHit.cellParaIdx, (picHit as any).headerFooter,',
          '            (picHit as any).outerTableControlIdx,',
          '            (picHit as any).cellPath,',
          '            (picHit as any).noteRef,',
          '            (picHit as any).missing,',
          '            (picHit as any).pageIndex,',
          '          );',
          '          this.active = true;',
          '          this.caret.hide();',
          '          this.selectionRenderer.clear();',
          '          this.renderPictureObjectSelection();',
          "          this.eventBus.emit('picture-object-selection-changed', true);",
          '          this.textarea.focus();',
          '          return;',
          '        }',
        ].join('\n'),
      },
      // Double-click enters editing for shapes, groups, and in-cell text boxes.
      {
        find: [
          '    // 글상자 객체 → 텍스트 편집 진입',
          "    if (ref && ref.type === 'shape') {",
        ].join('\n'),
        replace: [
          '    if (enterTextBoxOnDblClick(this, ref, e)) {',
          '      return;',
          '    }',
          "    if (ref && ref.type === 'shape') {",
        ].join('\n'),
      },
      // Distinguish [Shape, Table] (table menu) from [Table, Shape] (text box menu).
      {
        find: '  const inTable = hit?.parentParaIndex !== undefined && !hit.isTextBox;',
        replace: '  const inTable = isTableCellPosition(this.wasm, hit);',
      },
      // A selected group moves with a drag from anywhere in it; a click on its text box edits
      // (the pending entry above), so the studio's own test for the text is left out here.
      {
        find: [
          "                const editGroupText = ref.type === 'group'",
          '                  && isGroupTextHit(this, ref, this.wasm.hitTest(pi, px, py), px, py);',
          '                if (!props.treatAsChar && !editGroupText) {',
        ].join('\n'),
        replace: '                if (!props.treatAsChar) {',
      },
    ],
  },
  'studio-textbox-edit-picture': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-picture\.ts$/,
    edits: [
      {
        find: "import { showToast } from '@/ui/toast';",
        replace: [
          "import { showToast } from '@/ui/toast';",
          `import { finishPendingTextBoxEnter } from '${TEXTBOX_EDIT_MODULE}';`,
        ].join('\n'),
      },
      // a press that ended where it began: enter the text box it was on
      {
        find: '  if (totalDeltaH === 0 && totalDeltaV === 0) return;',
        replace: [
          '  if (totalDeltaH === 0 && totalDeltaV === 0) {',
          '    finishPendingTextBoxEnter(this, state);',
          '    return;',
          '  }',
        ].join('\n'),
      },
    ],
  },
  'studio-textbox-edit-keyboard': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import { matchShortcut, defaultShortcuts } from '@/command/shortcut-map';",
        replace: [
          "import { matchShortcut, defaultShortcuts } from '@/command/shortcut-map';",
          `import { enterTextBoxOnEnterKey, isTableCellPosition } from '${TEXTBOX_EDIT_MODULE}';`,
        ].join('\n'),
      },
      // Enter on a selected shape/group enters text editing only when a text box exists,
      // and preserves cellPath for shapes inside table cells.
      {
        find: [
          '    // Enter → 글상자 내부 텍스트 편집 진입',
          "    if (e.key === 'Enter') {",
          '      const ref = this.cursor.getSelectedPictureRef();',
          "      if (ref && ref.type === 'shape') {",
          '        e.preventDefault();',
          '        this.cursor.exitPictureObjectSelection();',
          '        this.pictureObjectRenderer?.clear();',
          "        this.eventBus.emit('picture-object-selection-changed', false);",
          '        this.enterTextboxEditing(ref.sec, ref.ppi, ref.ci);',
          '        return;',
          '      }',
          '    }',
        ].join('\n'),
        replace: [
          "    if (e.key === 'Enter') {",
          '      const ref = this.cursor.getSelectedPictureRef();',
          "      if (ref && (ref.type === 'shape' || ref.type === 'group')) {",
          '        e.preventDefault();',
          '        enterTextBoxOnEnterKey(this, ref);',
          '        return;',
          '      }',
          '    }',
        ].join('\n'),
      },
      // Tab inside a text box (including a text box inside a table cell) inserts a tab
      // instead of navigating outer table cells; [Shape, Table] keeps table Tab navigation.
      {
        find: [
          '      if (this.isFormMode?.()) {',
          '        this.moveToAdjacentFormField?.(e.shiftKey ? -1 : 1);',
          '        return;',
          '      }',
        ].join('\n'),
        replace: [
          '      if (this.isFormMode?.()) {',
          '        this.moveToAdjacentFormField?.(e.shiftKey ? -1 : 1);',
          '        return;',
          '      }',
          '      if (this.cursor.isInTextBox() && !isTableCellPosition(this.wasm, this.cursor.getPosition())) {',
          '        if (e.shiftKey) {',
          '          this.applyHangingIndentAtCursor();',
          '        } else {',
          "          this.executeOperation({ kind: 'command', command: new InsertTabCommand(this.cursor.getPosition()) });",
          '        }',
          '        break;',
          '      }',
        ].join('\n'),
      },
    ],
  },
  'studio-textbox-edit-handler': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      {
        find: "import type { SelectedCellBlock } from './cell-block-format';",
        replace: [
          "import type { SelectedCellBlock } from './cell-block-format';",
          `import { isPointNearBoxBorder as isPointNearThinBoxBorder } from '${TEXTBOX_EDIT_MODULE}';`,
        ].join('\n'),
      },
      // Scale border tolerance down for thin single-line text boxes.
      {
        find: [
          '      const bbox = this.wasm.getShapeBBox(sec, ppi, ci);',
          '      const tolerance = 5;',
          '      const nearLeft = Math.abs(pageX - bbox.x) <= tolerance;',
          '      const nearRight = Math.abs(pageX - (bbox.x + bbox.width)) <= tolerance;',
          '      const nearTop = Math.abs(pageY - bbox.y) <= tolerance;',
          '      const nearBottom = Math.abs(pageY - (bbox.y + bbox.height)) <= tolerance;',
          '      const inVertRange = pageY >= bbox.y - tolerance && pageY <= bbox.y + bbox.height + tolerance;',
          '      const inHorzRange = pageX >= bbox.x - tolerance && pageX <= bbox.x + bbox.width + tolerance;',
          '      return (nearLeft && inVertRange) || (nearRight && inVertRange) ||',
          '             (nearTop && inHorzRange) || (nearBottom && inHorzRange);',
        ].join('\n'),
        replace: [
          '      const bbox = this.wasm.getShapeBBox(sec, ppi, ci);',
          '      return isPointNearThinBoxBorder(pageX, pageY, bbox);',
        ].join('\n'),
      },
    ],
  },
  'studio-textbox-edit-cursor': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]cursor\.ts$/,
    edits: [
      {
        find: "import type { CellSelectionPhase, CellSelectionPoint } from './cell-selection-phase';",
        replace: [
          "import type { CellSelectionPhase, CellSelectionPoint } from './cell-selection-phase';",
          `import { isTableCellPosition, moveHorizontalInTextBox } from '${TEXTBOX_EDIT_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '    // 표 셀 내부는 기존 로직 유지 (Tab 셀 이동과 연동)',
          '    if (this.isInCell() && !this.isInTextBox()) {',
          '      this.moveHorizontalInCell(delta);',
          '      return;',
          '    }',
        ].join('\n'),
        replace: [
          '    if (isTableCellPosition(this.wasm, this.position)) {',
          '      this.moveHorizontalInCell(delta);',
          '      return;',
          '    }',
          '    if (moveHorizontalInTextBox(this, delta)) {',
          '      return;',
          '    }',
        ].join('\n'),
      },
      {
        find: [
          '    if (this.isInCell() && !this.isInTextBox()) {',
          '      // [#2914] 본문 분기와 동일한 한컴 표준 — 문단 중간(Ctrl+↑)이면 먼저 현재 문단 시작에서 멈춘다.',
        ].join('\n'),
        replace: [
          '    if (this.isInCell()) {',
          '      // [#2914] 본문 분기와 동일한 한컴 표준 — 문단 중간(Ctrl+↑)이면 먼저 현재 문단 시작에서 멈춘다.',
        ].join('\n'),
      },
      {
        find: [
          '    if (this.isInCell() && !this.isInTextBox()) {',
          '      this.moveToWordBoundaryInCell(direction);',
          '      return;',
          '    }',
        ].join('\n'),
        replace: [
          '    if (this.isInCell()) {',
          '      this.moveToWordBoundaryInCell(direction);',
          '      return;',
          '    }',
        ].join('\n'),
      },
      {
        find: '    const { sectionIndex: sec, parentParaIndex: ppi, controlIndex: ci, cellIndex: cei, cellPath } = this.position;',
        replace: [
          '    if (!isTableCellPosition(this.wasm, this.position)) return false;',
          '    const { sectionIndex: sec, parentParaIndex: ppi, controlIndex: ci, cellIndex: cei, cellPath } = this.position;',
        ].join('\n'),
      },
    ],
  },
  // The ruler's paragraph marks as Hancom Hangul has them, each named on hover
  // (studio-plugin/ruler-marks.mjs, decision 0169).
  'studio-ruler-para-kinds': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]view[\\/]ruler-pin-geometry\.ts$/,
    find: "export type HPinKind = 'paraIndent' | 'pageMarginLeft' | 'pageMarginRight';",
    replace:
      "export type HPinKind = 'paraIndent' | 'pageMarginLeft' | 'pageMarginRight'\n" +
      "  | 'paraFirst' | 'paraRest' | 'paraLeft' | 'paraRight';",
  },
  'studio-ruler-para-marks': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]view[\\/]ruler\.ts$/,
    edits: [
      {
        find: "import { isRulerLabelInsidePage } from './ruler-label-geometry.ts';",
        replace: [
          "import { isRulerLabelInsidePage } from './ruler-label-geometry.ts';",
          "import { getLocale } from '@/i18n/core';",
          'import {',
          '  createRulerTip,',
          '  dragParaMark,',
          '  drawParaMarks,',
          '  hitRulerMark,',
          '  isParaMark,',
          '  paraMarkProps,',
          '  paraMarkRange,',
          '  paraMarkXs,',
          '  paraState,',
          '  rulerMarkLabel,',
          `} from '${RULER_MARKS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: ['  /** 문단 정보가 유효한지 여부 */', '  private hasParaInfo = false;'].join('\n'),
        replace: [
          '  /** 현재 커서 문단의 오른쪽 여백 (px, zoom=1 기준) */',
          '  private paraMarginRightPx = 0;',
          '  /** 마커에 마우스를 올리면 뜨는 이름 */',
          '  private rulerTip = createRulerTip();',
          '  private onHLeaveBound = (): void => this.rulerTip.hide();',
          '  /** 문단 정보가 유효한지 여부 */',
          '  private hasParaInfo = false;',
        ].join('\n'),
      },
      {
        find: [
          '    const ml = props.marginLeftPx ?? props.marginLeft ?? 0;',
          '    const ind = props.indentPx ?? props.indent ?? 0;',
          '    if (this.hasParaInfo && ml === this.paraMarginLeftPx && ind === this.paraIndentPx) return;',
          '    this.paraMarginLeftPx = ml;',
          '    this.paraIndentPx = ind;',
          '    this.hasParaInfo = true;',
          '    this.scheduleUpdate();',
          '  }',
        ].join('\n'),
        replace: [
          '    const ml = props.marginLeftPx ?? props.marginLeft ?? 0;',
          '    const ind = props.indentPx ?? props.indent ?? 0;',
          '    const mr = props.marginRightPx ?? props.marginRight ?? 0;',
          '    if (',
          '      this.hasParaInfo && ml === this.paraMarginLeftPx && ind === this.paraIndentPx',
          '      && mr === this.paraMarginRightPx',
          '    ) return;',
          '    this.paraMarginLeftPx = ml;',
          '    this.paraIndentPx = ind;',
          '    this.paraMarginRightPx = mr;',
          '    this.hasParaInfo = true;',
          '    this.scheduleUpdate();',
          '  }',
          '',
          '  /** 커서 문단의 여백과 들여쓰기 (px, zoom=1) */',
          '  private paraValues(): { marginLeftPx: number; indentPx: number; marginRightPx: number } {',
          '    return {',
          '      marginLeftPx: this.paraMarginLeftPx,',
          '      indentPx: this.paraIndentPx,',
          '      marginRightPx: this.paraMarginRightPx,',
          '    };',
          '  }',
          '',
          '  /** 문단이 놓인 영역의 화면 좌표, 드래그를 시작한 x와 함께 */',
          '  private paraArea(startX?: number): { refLeft: number; refRight: number; zoom: number; startX?: number } {',
          '    return {',
          '      refLeft: this.hRefLeft,',
          '      refRight: this.hRefRight,',
          '      zoom: this.viewportManager.getZoom(),',
          '      startX,',
          '    };',
          '  }',
        ].join('\n'),
      },
      {
        find: "    this.hCanvas.addEventListener('pointermove', this.onHPinHoverBound);",
        replace: [
          "    this.hCanvas.addEventListener('pointermove', this.onHPinHoverBound);",
          "    this.hCanvas.addEventListener('pointerleave', this.onHLeaveBound);",
        ].join('\n'),
      },
      {
        find: [
          '    const hit = this.hPins.find(',
          '      (p) => Math.abs(p.x - x) <= PIN_HIT_RADIUS && Math.abs(p.y - y) <= PIN_HIT_RADIUS,',
          '    );',
          '    if (!hit) return;',
          '    this.hDrag = { kind: hit.kind, pageIdx: this.hPageIdx, x, startX: x };',
        ].join('\n'),
        replace: [
          '    const hit = hitRulerMark(this.hPins, x, y, RULER_SIZE);',
          '    if (!hit) return;',
          '    this.rulerTip.hide();',
          '    this.hDrag = { kind: hit.kind, pageIdx: this.hPageIdx, x, startX: x };',
        ].join('\n'),
      },
      {
        find: [
          '    // ▽ 첫 줄은 문단이 놓인 영역 안 — 왼쪽은 문단 여백(첫 줄은 그 왼쪽으로 못 간다),',
          '    // 오른쪽은 영역 끝에서 본문 최소 폭만큼 앞.',
          '    return {',
          '      min: this.hRefLeft + this.paraMarginLeftPx * this.viewportManager.getZoom(),',
          '      max: this.hRefRight - minBody,',
          '    };',
        ].join('\n'),
        replace: [
          '    // 문단 마커는 문단이 놓인 영역 안에서, 줄 끝과 본문 최소 폭만큼 떨어진 곳까지.',
          '    return paraMarkRange(kind, this.paraValues(), this.paraArea(this.hDrag?.startX), minBody);',
        ].join('\n'),
      },
      {
        find: [
          '    this.hCanvas.style.cursor =',
          '      this.hPins.some((p) => Math.abs(p.x - x) <= PIN_HIT_RADIUS && Math.abs(p.y - y) <= PIN_HIT_RADIUS)',
          "        ? 'ew-resize' : 'default';",
        ].join('\n'),
        replace: [
          '    const hit = hitRulerMark(this.hPins, x, y, RULER_SIZE);',
          "    this.hCanvas.style.cursor = hit ? 'ew-resize' : 'default';",
          '    if (hit) this.rulerTip.show(rulerMarkLabel(hit.kind, getLocale()), rect.left + hit.x, rect.bottom);',
          '    else this.rulerTip.hide();',
        ].join('\n'),
      },
      {
        find: [
          '  private commitHDrag(drag: { kind: HPinKind; pageIdx: number; x: number }): void {',
          '    this.onCommitPin?.(',
        ].join('\n'),
        replace: [
          '  private commitHDrag(drag: { kind: HPinKind; pageIdx: number; x: number; startX: number }): void {',
          '    if (isParaMark(drag.kind)) {',
          '      const area = this.paraArea(drag.startX);',
          '      this.onCommitPin?.({',
          "        kind: 'paraProps',",
          '        props: paraMarkProps(drag.kind, dragParaMark(drag.kind, drag.x, this.paraValues(), area)),',
          '      });',
          '      return;',
          '    }',
          '    this.onCommitPin?.(',
        ].join('\n'),
      },
      {
        find: "      || (this.hDrag?.kind === 'paraIndent' && this.hDrag.pageIdx === pageIdx);",
        replace: '      || (isParaMark(this.hDrag?.kind) && this.hDrag?.pageIdx === pageIdx);',
      },
      {
        find: [
          '    this.drawTriangleUp(ctx, pageLeftPinX, canvasH, MARKER_SIZE);',
          '    this.drawTriangleUp(ctx, pageRightPinX, canvasH, MARKER_SIZE);',
        ].join('\n'),
        replace: '    // 쪽 여백은 흰 띠의 가장자리를 끌어 바꾼다. △는 한글처럼 문단 마커가 쓴다.',
      },
      {
        find: [
          '      let firstX = paraIndentPinX(refLeft, this.paraMarginLeftPx, this.paraIndentPx, zoom);',
          "      if (this.hDrag?.kind === 'paraIndent') firstX = this.hDrag.x;",
          '',
          '      this.hRefLeft = refLeft;',
          '      this.hRefRight = refRight;',
          "      this.hPins.push({ kind: 'paraIndent', x: firstX, y: 0 });",
          '      this.drawTriangleDown(ctx, firstX, 0, MARKER_SIZE);',
        ].join('\n'),
        replace: [
          '      this.hRefLeft = refLeft;',
          '      this.hRefRight = refRight;',
          '      const drag = this.hDrag;',
          '      const area = this.paraArea(drag?.startX);',
          '      const marks = paraMarkXs(',
          '        drag && isParaMark(drag.kind)',
          '          ? dragParaMark(drag.kind, drag.x, this.paraValues(), area)',
          '          : paraState(this.paraValues()),',
          '        area,',
          '      );',
          '      for (const [kind, markX] of Object.entries(marks)) {',
          '        this.hPins.push({ kind: kind as HPinKind, x: markX, y: 0 });',
          '      }',
          '      drawParaMarks(ctx, marks, canvasH);',
        ].join('\n'),
      },
      {
        find: "    this.hCanvas.removeEventListener('pointermove', this.onHPinHoverBound);",
        replace: [
          "    this.hCanvas.removeEventListener('pointermove', this.onHPinHoverBound);",
          "    this.hCanvas.removeEventListener('pointerleave', this.onHLeaveBound);",
          '    this.rulerTip.dispose();',
        ].join('\n'),
      },
    ],
  },
  // Macro recorder hooks: active only while a macro recording session is running;
  // idle calls return immediately with zero document or UI side effects.
  'studio-macro-record-command': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]command[\\/]dispatcher\.ts$/,
    edits: [
      {
        find: "import type { EventBus } from '@/core/event-bus';",
        replace: [
          "import type { EventBus } from '@/core/event-bus';",
          `import { recordStudioCommand } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '    const ctx = this.services.getContext();',
          '    if (isBlockedInFormMode(commandId, ctx)) {',
        ].join('\n'),
        replace: [
          '    const ctx = this.services.getContext();',
          '    let macroInBody = true;',
          '    try {',
          '      const macroCur = (this.services.getInputHandler?.() as any)?.cursor;',
          '      if (macroCur) {',
          '        macroInBody = !macroCur.isInCell?.() && !macroCur.isInHeaderFooter?.() && !macroCur.isInFootnote?.() && !macroCur.isInTextBox?.();',
          '      }',
          '    } catch {',
          '      // ignore read errors when document state is unavailable',
          '    }',
          '    if (isBlockedInFormMode(commandId, ctx)) {',
        ].join('\n'),
      },
      {
        find: [
          '      // 커맨드 실행 후 UI 상태 갱신 알림',
          "      this.eventBus.emit('command-state-changed');",
          '      return { ok: true };',
        ].join('\n'),
        replace: [
          '      let macroCharState: Record<string, boolean> | undefined;',
          "      if (commandId === 'format:bold' || commandId === 'format:italic' || commandId === 'format:underline' || commandId === 'format:strikethrough') {",
          '        try {',
          '          const ih = this.services.getInputHandler?.() as any;',
          '          const base = ih?.getCharProperties?.() ?? ih?.getCharPropertiesAtCursor?.();',
          '          const pending = ih?.getPendingCharShape?.();',
          '          if (base || pending) {',
          '            const merged = { ...(base ?? {}), ...(pending ?? {}) };',
          '            macroCharState = {',
          "              ...(typeof merged.bold === 'boolean' ? { bold: merged.bold } : {}),",
          "              ...(typeof merged.italic === 'boolean' ? { italic: merged.italic } : {}),",
          "              ...(typeof merged.underline === 'boolean' ? { underline: merged.underline } : {}),",
          "              ...(typeof merged.strikethrough === 'boolean' ? { strikethrough: merged.strikethrough } : {}),",
          '            };',
          '          }',
          '        } catch {',
          '          // ignore read errors when document state is unavailable',
          '        }',
          '      }',
          '      recordStudioCommand(commandId, params, def.label, macroCharState, { inBody: macroInBody });',
          '      // 커맨드 실행 후 UI 상태 갱신 알림',
          "      this.eventBus.emit('command-state-changed');",
          '      return { ok: true };',
        ].join('\n'),
      },
    ],
  },
  'studio-macro-record-text': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-text\.ts$/,
    edits: [
      {
        find: "import type { NavigationKeyInput } from './navigation-keymap';",
        replace: [
          "import type { NavigationKeyInput } from './navigation-keymap';",
          `import { recordStudioText } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: "        this.executeOperation({ kind: 'record', command: new InsertTextInHeaderFooterCommand(target, this.cursor.hfParaIdx, anchor.charOffset, composed, areaStart) });",
        replace: [
          "        this.executeOperation({ kind: 'record', command: new InsertTextInHeaderFooterCommand(target, this.cursor.hfParaIdx, anchor.charOffset, composed, areaStart) });",
          '        recordStudioText(composed, { inBody: false });',
        ].join('\n'),
      },
      {
        find: "        this.executeOperation({ kind: 'record', command: new InsertTextInFootnoteCommand(target, this.cursor.fnInnerParaIdx, anchor.charOffset, composed, areaStart) });",
        replace: [
          "        this.executeOperation({ kind: 'record', command: new InsertTextInFootnoteCommand(target, this.cursor.fnInnerParaIdx, anchor.charOffset, composed, areaStart) });",
          '        recordStudioText(composed, { inBody: false });',
        ].join('\n'),
      },
      {
        find: [
          '        this.executeOperation({',
          "          kind: 'record',",
          '          command: new InsertTextCommand(',
          '            anchor, insertedText, undefined, this.getPendingCharShape?.(),',
          '            covered, fragmentId === null ? [] : [fragmentId], bodyLogical,',
          '          ),',
          '        });',
        ].join('\n'),
        replace: [
          '        this.executeOperation({',
          "          kind: 'record',",
          '          command: new InsertTextCommand(',
          '            anchor, insertedText, undefined, this.getPendingCharShape?.(),',
          '            covered, fragmentId === null ? [] : [fragmentId], bodyLogical,',
          '          ),',
          '        });',
          '        recordStudioText(insertedText, { inBody: !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
        ].join('\n'),
      },
      {
        find: "      this.executeOperation({ kind: 'record', command: new InsertTextInHeaderFooterCommand(target, paraIdx, charOffset, text, insertedAt) });",
        replace: [
          "      this.executeOperation({ kind: 'record', command: new InsertTextInHeaderFooterCommand(target, paraIdx, charOffset, text, insertedAt) });",
          '      recordStudioText(text, { inBody: false });',
        ].join('\n'),
      },
      {
        find: "      this.executeOperation({ kind: 'record', command: new InsertTextInFootnoteCommand(target, innerParaIdx, charOffset, text, insertedAt) });",
        replace: [
          "      this.executeOperation({ kind: 'record', command: new InsertTextInFootnoteCommand(target, innerParaIdx, charOffset, text, insertedAt) });",
          '      recordStudioText(text, { inBody: false });',
        ].join('\n'),
      },
      {
        find: [
          '  this.executeOperation({',
          "    kind: 'command',",
          '    command: new InsertTextCommand(insertPos, text, undefined, this.getPendingCharShape?.(), replaced),',
          '  });',
        ].join('\n'),
        replace: [
          '  this.executeOperation({',
          "    kind: 'command',",
          '    command: new InsertTextCommand(insertPos, text, undefined, this.getPendingCharShape?.(), replaced),',
          '  });',
          '  recordStudioText(text, { inBody: !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
        ].join('\n'),
      },
    ],
  },
  'studio-macro-record-key': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: "import { emitHeaderFooterModeChanged } from './header-footer-mode';",
        replace: [
          "import { emitHeaderFooterModeChanged } from './header-footer-mode';",
          `import { hasAdjacentProtectedObject, isMacroRecordingActive, macroShortcutKey, recordStudioKey } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: '  // ─── 1. 코드 단축키 2번째 키 처리 (Ctrl+K → ? / Ctrl+M → ?) ───',
        replace: [
          '  if (macroShortcutKey(e)) return;',
          '  // ─── 1. 코드 단축키 2번째 키 처리 (Ctrl+K → ? / Ctrl+M → ?) ───',
        ].join('\n'),
      },
      {
        find: [
          '    executeNavigationAction.call(this, action, e.shiftKey);',
          '    return true;',
        ].join('\n'),
        replace: [
          '    const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '    executeNavigationAction.call(this, action, e.shiftKey);',
          '    recordStudioKey(e, { navigationAction: action, inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '    return true;',
        ].join('\n'),
      },
      {
        find: [
          "  if (e.key === 'Escape') {",
          '    e.preventDefault();',
          '    const inCell = this.cursor.isInCell();',
        ].join('\n'),
        replace: [
          "  if (e.key === 'Escape') {",
          '    e.preventDefault();',
          '    recordStudioKey(e, { inBody: !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '    const inCell = this.cursor.isInCell();',
        ].join('\n'),
      },
      {
        find: [
          "    case 'Backspace':",
          "    case 'Delete': {",
          '      e.preventDefault();',
          '      if (this.isFormMode?.() && e.altKey) return;',
          '      if (this.cursor.hasSelection()) {',
          '        this.deleteSelection();',
          '      } else if (e.altKey) {',
          '        // Alt/Option+Backspace/Delete: 단어 삭제 (macOS standard)',
          '        this.cursor.setAnchor();',
          "        this.cursor.moveToWordBoundary(e.key === 'Backspace' ? -1 : 1);",
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          "      } else if (e.key === 'Backspace') {",
          '        this.handleBackspace(pos, inCell);',
          '      } else {',
          '        this.handleDelete(pos, inCell);',
          '      }',
          '      break;',
        ].join('\n'),
        replace: [
          "    case 'Backspace':",
          "    case 'Delete': {",
          '      e.preventDefault();',
          '      if (this.isFormMode?.() && e.altKey) return;',
          '      const macroHadSelection = this.cursor.hasSelection();',
          '      const macroInBody = !inCell && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      const macroAdjacentObject = isMacroRecordingActive() && macroInBody && !macroHadSelection && !e.altKey',
          '        ? hasAdjacentProtectedObject(this.wasm, pos, e.key)',
          '        : false;',
          '      if (macroHadSelection) {',
          '        this.deleteSelection();',
          '      } else if (e.altKey) {',
          '        // Alt/Option+Backspace/Delete: 단어 삭제 (macOS standard)',
          '        this.cursor.setAnchor();',
          "        this.cursor.moveToWordBoundary(e.key === 'Backspace' ? -1 : 1);",
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          "      } else if (e.key === 'Backspace') {",
          '        this.handleBackspace(pos, inCell);',
          '      } else {',
          '        this.handleDelete(pos, inCell);',
          '      }',
          '      recordStudioKey(e, { hadSelection: macroHadSelection, inBody: macroInBody, adjacentObject: macroAdjacentObject });',
          '      break;',
        ].join('\n'),
      },
      {
        find: [
          "        this.executeOperation({ kind: 'command', command: new SplitParagraphCommand(this.cursor.getPosition(), this.getPendingCharShape()) });",
          '      }',
          '      break;',
        ].join('\n'),
        replace: [
          "        this.executeOperation({ kind: 'command', command: new SplitParagraphCommand(this.cursor.getPosition(), this.getPendingCharShape()) });",
          '      }',
          '      recordStudioKey(e, { inBody: !inCell && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '      break;',
        ].join('\n'),
      },
      {
        find: [
          '      if (moveH !== null) this.cursor.moveHorizontal(moveH);',
          '      if (moveV !== null) this.cursor.moveVertical(moveV);',
        ].join('\n'),
        replace: [
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (moveH !== null) this.cursor.moveHorizontal(moveH);',
          '      if (moveV !== null) this.cursor.moveVertical(moveV);',
          '      recordStudioKey(e, { inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
        ].join('\n'),
      },
      {
        find: [
          "    case 'Home': {",
          '      e.preventDefault();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToLineStart();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToLineStart();',
          '      }',
          '      this.markCurrentFieldStartOutside?.();',
          '      this.updateCaret();',
          '      if (e.shiftKey) this.updateSelection();',
          '      break;',
          '    }',
        ].join('\n'),
        replace: [
          "    case 'Home': {",
          '      e.preventDefault();',
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToLineStart();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToLineStart();',
          '      }',
          '      this.markCurrentFieldStartOutside?.();',
          '      this.updateCaret();',
          '      if (e.shiftKey) this.updateSelection();',
          '      recordStudioKey(e, { inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '      break;',
          '    }',
        ].join('\n'),
      },
      {
        find: [
          "    case 'End': {",
          '      e.preventDefault();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToLineEnd();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToLineEnd();',
          '      }',
          '      this.markCurrentFieldEndOutside?.();',
          '      this.updateCaret();',
          '      if (e.shiftKey) this.updateSelection();',
          '      break;',
          '    }',
        ].join('\n'),
        replace: [
          "    case 'End': {",
          '      e.preventDefault();',
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToLineEnd();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToLineEnd();',
          '      }',
          '      this.markCurrentFieldEndOutside?.();',
          '      this.updateCaret();',
          '      if (e.shiftKey) this.updateSelection();',
          '      recordStudioKey(e, { inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '      break;',
          '    }',
        ].join('\n'),
      },
      {
        find: [
          '      if (e.shiftKey) {',
          '        this.applyHangingIndentAtCursor();',
          '        break;',
          '      }',
          '      // 탭 문자 삽입 (본문·글상자 공통)',
          "      this.executeOperation({ kind: 'command', command: new InsertTabCommand(this.cursor.getPosition()) });",
          '      break;',
        ].join('\n'),
        replace: [
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.shiftKey) {',
          '        this.applyHangingIndentAtCursor();',
          '        recordStudioKey(e, { inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '        break;',
          '      }',
          '      // 탭 문자 삽입 (본문·글상자 공통)',
          "      this.executeOperation({ kind: 'command', command: new InsertTabCommand(this.cursor.getPosition()) });",
          '      recordStudioKey(e, { inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '      break;',
        ].join('\n'),
      },
      {
        find: [
          "    case 'backspace': {",
          '      e.preventDefault();',
          '      if (this.isFormMode?.()) return;',
          '      if (this.cursor.hasSelection()) {',
          '        this.deleteSelection();',
          '      } else if (e.metaKey && !e.ctrlKey) {',
          '        // Cmd+Backspace (macOS): 줄 시작까지 삭제',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToLineStart();',
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          '      } else {',
          '        // Ctrl+Backspace (Win/Linux): 이전 단어 경계까지 삭제',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToWordBoundary(-1);',
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          '      }',
          '      break;',
        ].join('\n'),
        replace: [
          "    case 'backspace': {",
          '      e.preventDefault();',
          '      if (this.isFormMode?.()) return;',
          '      const macroHadSelection = this.cursor.hasSelection();',
          '      const macroInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (macroHadSelection) {',
          '        this.deleteSelection();',
          '      } else if (e.metaKey && !e.ctrlKey) {',
          '        // Cmd+Backspace (macOS): 줄 시작까지 삭제',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToLineStart();',
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          '      } else {',
          '        // Ctrl+Backspace (Win/Linux): 이전 단어 경계까지 삭제',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToWordBoundary(-1);',
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          '      }',
          '      recordStudioKey(e, { hadSelection: macroHadSelection, inBody: macroInBody });',
          '      break;',
        ].join('\n'),
      },
      {
        find: [
          "    case 'delete': {",
          '      if (!e.ctrlKey) break;',
          '      e.preventDefault();',
          '      if (this.isFormMode?.()) return;',
          '      if (this.cursor.hasSelection()) {',
          '        this.deleteSelection();',
          '      } else {',
          '        // Ctrl+Delete (Win/Linux): 다음 단어 경계까지 삭제',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToWordBoundary(1);',
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          '      }',
          '      break;',
        ].join('\n'),
        replace: [
          "    case 'delete': {",
          '      if (!e.ctrlKey) break;',
          '      e.preventDefault();',
          '      if (this.isFormMode?.()) return;',
          '      const macroHadSelection = this.cursor.hasSelection();',
          '      const macroInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (macroHadSelection) {',
          '        this.deleteSelection();',
          '      } else {',
          '        // Ctrl+Delete (Win/Linux): 다음 단어 경계까지 삭제',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToWordBoundary(1);',
          '        if (this.cursor.hasSelection()) this.deleteSelection();',
          '      }',
          '      recordStudioKey(e, { hadSelection: macroHadSelection, inBody: macroInBody });',
          '      break;',
        ].join('\n'),
      },
      {
        find: [
          "    case 'home': {",
          '      e.preventDefault();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToDocumentStart();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToDocumentStart();',
          '      }',
          '      this.updateCaret();',
          '      snapViewToDocumentEdge.call(this, -1);',
          '      break;',
          '    }',
        ].join('\n'),
        replace: [
          "    case 'home': {",
          '      e.preventDefault();',
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToDocumentStart();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToDocumentStart();',
          '      }',
          '      this.updateCaret();',
          '      snapViewToDocumentEdge.call(this, -1);',
          '      recordStudioKey(e, { inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '      break;',
          '    }',
        ].join('\n'),
      },
      {
        find: [
          "    case 'end': {",
          '      e.preventDefault();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToDocumentEnd();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToDocumentEnd();',
          '      }',
          '      this.updateCaret();',
          '      snapViewToDocumentEdge.call(this, 1);',
          '      break;',
          '    }',
        ].join('\n'),
        replace: [
          "    case 'end': {",
          '      e.preventDefault();',
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
          '        this.cursor.moveToDocumentEnd();',
          '      } else {',
          '        this.cursor.clearSelection();',
          '        this.cursor.moveToDocumentEnd();',
          '      }',
          '      this.updateCaret();',
          '      snapViewToDocumentEdge.call(this, 1);',
          '      recordStudioKey(e, { inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });',
          '      break;',
          '    }',
        ].join('\n'),
      },
      {
        find: [
          "    case 'arrowleft': {",
          '      e.preventDefault();',
          '      if (e.shiftKey) this.cursor.setAnchor();',
          '      else this.cursor.clearSelection();',
          '      this.cursor.moveToLineStart();',
          '      this.updateCaret();',
          '      break;',
          '    }',
          "    case 'arrowright': {",
          '      e.preventDefault();',
          '      if (e.shiftKey) this.cursor.setAnchor();',
          '      else this.cursor.clearSelection();',
          '      this.cursor.moveToLineEnd();',
          '      this.updateCaret();',
          '      break;',
          '    }',
        ].join('\n'),
        replace: [
          "    case 'arrowleft': {",
          '      e.preventDefault();',
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.shiftKey) this.cursor.setAnchor();',
          '      else this.cursor.clearSelection();',
          '      this.cursor.moveToLineStart();',
          '      this.updateCaret();',
          "      recordStudioKey(e, { navigationAction: 'lineStart', inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });",
          '      break;',
          '    }',
          "    case 'arrowright': {",
          '      e.preventDefault();',
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.shiftKey) this.cursor.setAnchor();',
          '      else this.cursor.clearSelection();',
          '      this.cursor.moveToLineEnd();',
          '      this.updateCaret();',
          "      recordStudioKey(e, { navigationAction: 'lineEnd', inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });",
          '      break;',
          '    }',
        ].join('\n'),
      },
      {
        find: [
          '      if (e.metaKey && !e.ctrlKey) {',
          '        this.cursor.moveToDocumentStart();',
          '      } else {',
          '        this.cursor.moveToParagraphBoundary(-1);',
          '      }',
          '      this.updateCaret();',
          '      break;',
        ].join('\n'),
        replace: [
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.metaKey && !e.ctrlKey) {',
          '        this.cursor.moveToDocumentStart();',
          '      } else {',
          '        this.cursor.moveToParagraphBoundary(-1);',
          '      }',
          '      this.updateCaret();',
          "      recordStudioKey(e, { navigationAction: e.metaKey && !e.ctrlKey ? 'docStart' : 'paragraphBackward', inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });",
          '      break;',
        ].join('\n'),
      },
      {
        find: [
          '      if (e.metaKey && !e.ctrlKey) {',
          '        this.cursor.moveToDocumentEnd();',
          '      } else {',
          '        this.cursor.moveToParagraphBoundary(1);',
          '      }',
          '      this.updateCaret();',
          '      break;',
        ].join('\n'),
        replace: [
          '      const macroWasInBody = !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox();',
          '      if (e.metaKey && !e.ctrlKey) {',
          '        this.cursor.moveToDocumentEnd();',
          '      } else {',
          '        this.cursor.moveToParagraphBoundary(1);',
          '      }',
          '      this.updateCaret();',
          "      recordStudioKey(e, { navigationAction: e.metaKey && !e.ctrlKey ? 'docEnd' : 'paragraphForward', inBody: macroWasInBody && !this.cursor.isInCell() && !this.cursor.isInHeaderFooter() && !this.cursor.isInFootnote() && !this.cursor.isInTextBox() });",
          '      break;',
        ].join('\n'),
      },
    ],
  },
  'studio-macro-record-mouse': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-mouse\.ts$/,
    edits: [
      {
        find: "import { clearHyperlinkHover, hyperlinkAtPointer, hoverHyperlink, rememberHyperlinkClick, followHyperlinkClick } from './input-handler-hyperlink';",
        replace: [
          "import { clearHyperlinkHover, hyperlinkAtPointer, hoverHyperlink, rememberHyperlinkClick, followHyperlinkClick } from './input-handler-hyperlink';",
          `import { recordStudioMouseClick } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '  if (localX >= this.container.clientWidth || localY >= this.container.clientHeight) {',
          '    return;',
          '  }',
        ].join('\n'),
        replace: [
          '  if (localX >= this.container.clientWidth || localY >= this.container.clientHeight) {',
          '    return;',
          '  }',
          '  if (e.button === 0) recordStudioMouseClick();',
        ].join('\n'),
      },
    ],
  },
  'studio-macro-error-toast': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]main\.ts$/,
    find: [
      '        if (payload.documentSessionId !== inputHandler?.getCommandErrorState()?.documentSessionId) return;',
      "        showToast({ message: payload.recovery === 'succeeded'",
    ].join('\n'),
    replace: [
      '        if (payload.documentSessionId !== inputHandler?.getCommandErrorState()?.documentSessionId) return;',
      `        if ((payload.operation === 'plugin:${AGENT_PLUGIN_ID}:macro' || payload.operation === 'plugin:ieumoffice-agent:macro') && payload.recovery === 'succeeded') return;`,
      "        showToast({ message: payload.recovery === 'succeeded'",
    ].join('\n'),
  },
  'studio-plugin-tx-noop': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]plugin[\\/]host\.ts$/,
    find: [
      '    let deferred = false;',
      '    let ran = false;',
      '    let result!: T;',
      '',
      '    const tx: Tx = {',
      '      doc: () => this.requireDocument(),',
      '      deferPagination: () => {',
      '        if (deferred) return;',
      '        deferred = true;',
      '        this.deps.wasm.beginDeferredPagination();',
      '      },',
      '    };',
      '',
      '    this.ledger.activeTx += 1;',
      '    try {',
      '      ih.executeOperation({',
      "        kind: 'snapshot',",
      '        operationType: `plugin:${this.pluginId}:${label}`,',
      '        operation: () => {',
      '          result = fn(tx);',
      '          ran = true;',
      '          // 조판은 커밋 직전에 한 번만 turn — 호출당 재조판을 없애는 자리다.',
      '          if (deferred) this.deps.wasm.flushDeferredPagination();',
      '          return ih.getCursorPosition();',
      '        },',
      '      });',
    ].join('\n'),
    replace: [
      '    let deferred = false;',
      '    let noOp = false;',
      '    let ran = false;',
      '    let result!: T;',
      '',
      '    const tx: Tx & { markNoOp: () => void } = {',
      '      doc: () => this.requireDocument(),',
      '      deferPagination: () => {',
      '        if (deferred) return;',
      '        deferred = true;',
      '        this.deps.wasm.beginDeferredPagination();',
      '      },',
      '      markNoOp: () => {',
      '        noOp = true;',
      '      },',
      '    };',
      '',
      '    this.ledger.activeTx += 1;',
      '    try {',
      '      ih.executeOperation({',
      "        kind: 'snapshot',",
      '        operationType: `plugin:${this.pluginId}:${label}`,',
      '        operation: () => {',
      '          result = fn(tx);',
      '          ran = true;',
      '          // 조판은 커밋 직전에 한 번만 turn — 호출당 재조판을 없애는 자리다.',
      '          if (deferred) {',
      '            if (noOp) this.deps.wasm.cancelDeferredPagination();',
      '            else this.deps.wasm.flushDeferredPagination();',
      '          }',
      '          return noOp ? null : ih.getCursorPosition();',
      '        },',
      '      });',
    ].join('\n'),
  },
  // A press on a table in a header or footer gets the address the engine can edit it by, and a
  // press on empty paper never lands in such a table (studio-plugin/header-footer-cells.mjs).
  // The engine answers with the table's place inside the header as if it were the body's, so the
  // first typed letter failed there and the studio locked the whole document.
  'studio-header-footer-cell-hit': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    edits: [
      {
        find: "import { RecoveryCipher } from '../recovery/recovery-crypto';",
        replace: [
          "import { RecoveryCipher } from '../recovery/recovery-crypto';",
          `import { bodyOrHeaderFooterHit } from '${HEADER_FOOTER_CELLS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: '    return this.screenQueryCache.hitTest(this.doc, pageNum, x, y);',
        replace:
          '    return bodyOrHeaderFooterHit(this.doc, pageNum, x, y, this.screenQueryCache.hitTest(this.doc, pageNum, x, y));',
      },
    ],
  },
  // While the header is being edited, and on a double click: a press on its table edits the cell.
  'studio-header-footer-cell-press': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-mouse\.ts$/,
    edits: [
      {
        find: "import { emitHeaderFooterModeChanged } from './header-footer-mode';",
        replace: [
          "import { emitHeaderFooterModeChanged } from './header-footer-mode';",
          `import { pressesHeaderFooterCell } from '${HEADER_FOOTER_CELLS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: '      if (!hfHit.hit) {\n        // 본문 영역 클릭 → 편집 모드 탈출 (스크롤 없이',
        replace:
          '      if (!hfHit.hit || pressesHeaderFooterCell(this.wasm, pageIdx, pageX, pageY, hfHit)) {\n        // 본문 영역 클릭 → 편집 모드 탈출 (스크롤 없이',
      },
      {
        find: '          if (hfHit.hit) {\n            e.preventDefault();',
        replace:
          '          if (hfHit.hit && !pressesHeaderFooterCell(this.wasm, pageIdx, pageX, pageY, hfHit)) {\n            e.preventDefault();',
      },
    ],
  },
  // Backspace and Delete in such a cell: the link reader does not follow a header or footer.
  'studio-header-footer-cell-delete': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]command\.ts$/,
    edits: [
      {
        find: "import { hyperlinkTarget } from '../core/hyperlink';",
        replace: [
          "import { hyperlinkTarget } from '../core/hyperlink';",
          `import { linksForDeletion } from '${HEADER_FOOTER_CELLS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: '      const context = wasm.getHyperlinkContext(target);',
        replace: '      const context = linksForDeletion(wasm, target, this.position, this.count);',
      },
    ],
  },
  // Leaving such a table (Esc, or deleting it) goes to the body paragraph that holds the header:
  // the step outside the table is the header control, which is no cell a caret can stand in.
  'studio-header-footer-table-leave': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]cursor\.ts$/,
    edits: [
      {
        find: "import type { WasmBridge } from '@/core/wasm-bridge';",
        replace: [
          "import type { WasmBridge } from '@/core/wasm-bridge';",
          `import { leadsThroughHeaderFooter } from '${HEADER_FOOTER_CELLS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '    if (cellPath && cellPath.length > 1) {',
          '      this.position = positionInParentCell(sec, ppi, cellPath, this.position.isTextBox);',
        ].join('\n'),
        replace: [
          '    if (cellPath?.length === 2 && leadsThroughHeaderFooter(this.wasm, { sec, ppi, cellPath })) {',
          '      this.position = { sectionIndex: sec, paragraphIndex: ppi, charOffset: 0 };',
          '    } else if (cellPath && cellPath.length > 1) {',
          '      this.position = positionInParentCell(sec, ppi, cellPath, this.position.isTextBox);',
        ].join('\n'),
      },
    ],
  },
  // Shift+arrow inside a table cell promotes to cell-block selection on adjacent cells
  // and clamps inside the cell on outer table boundaries instead of dropping selection.
  'studio-hancom-cell-shift-arrow': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-keyboard\.ts$/,
    edits: [
      {
        find: 'import {\n  detectPlatformKind,',
        replace: `import { hancomCellShiftArrow } from '${HANCOM_KEYS_MODULE}';\nimport {\n  detectPlatformKind,`,
      },
      {
        find: [
          'function executeNavigationAction(this: any, action: NavigationAction, shiftKey: boolean): void {',
          '  if (shiftKey) this.cursor.setAnchor();',
        ].join('\n'),
        replace: [
          'function executeNavigationAction(this: any, action: NavigationAction, shiftKey: boolean): void {',
          '  const beforeCellShiftPos = shiftKey ? this.cursor.getPosition() : null;',
          '  if (shiftKey) this.cursor.setAnchor();',
        ].join('\n'),
      },
      {
        find: [
          "    case 'paragraphForward':",
          '      this.cursor.moveToParagraphBoundary(1);',
          '      break;',
          '  }',
          '',
          '  this.updateCaret();',
          '  if (shiftKey) this.updateSelection();',
          '}',
        ].join('\n'),
        replace: [
          "    case 'paragraphForward':",
          '      this.cursor.moveToParagraphBoundary(1);',
          '      break;',
          '  }',
          '',
          '  if (',
          '    shiftKey &&',
          '    beforeCellShiftPos &&',
          '    hancomCellShiftArrow(',
          '      this,',
          '      beforeCellShiftPos,',
          "      action === 'wordForward' ? 1 : action === 'wordBackward' ? -1 : null,",
          "      action === 'paragraphForward' ? 1 : action === 'paragraphBackward' ? -1 : null,",
          '    )',
          '  ) {',
          '    return;',
          '  }',
          '  this.updateCaret();',
          '  if (shiftKey) this.updateSelection();',
          '}',
        ].join('\n'),
      },
      {
        find: [
          '      } else { // ArrowDown',
          '        if (vertical) moveH = 1; else moveV = 1;',
          '      }',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
        ].join('\n'),
        replace: [
          '      } else { // ArrowDown',
          '        if (vertical) moveH = 1; else moveV = 1;',
          '      }',
          '      const beforeCellShiftPos = e.shiftKey ? this.cursor.getPosition() : null;',
          '      if (e.shiftKey) {',
          '        this.cursor.setAnchor();',
        ].join('\n'),
      },
      {
        find: [
          '      this.updateCaret();',
          '      if (e.shiftKey) this.updateSelection();',
          '      break;',
          '    }',
          "    case 'Home': {",
        ].join('\n'),
        replace: [
          '      if (e.shiftKey && beforeCellShiftPos && hancomCellShiftArrow(this, beforeCellShiftPos, moveH, moveV)) {',
          '        break;',
          '      }',
          '      this.updateCaret();',
          '      if (e.shiftKey) this.updateSelection();',
          '      break;',
          '    }',
          "    case 'Home': {",
        ].join('\n'),
      },
    ],
  },
  // Body BehindText objects are emitted on plane 1 with wrap='behindText'; do not drop them as
  // master-page decorations here (master-page controls are filtered by body lookup in
  // studio-behind-text-hit).
  'studio-behind-text-policy': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]picture-hit-policy\.ts$/,
    find: [
      'export function isMasterPageDecoration(control: {',
      '  plane?: number;',
      '  headerFooter?: unknown;',
      '}): boolean {',
      '  return control.plane === 1 && !control.headerFooter;',
      '}',
    ].join('\n'),
    replace: [
      'export function isMasterPageDecoration(control: {',
      '  plane?: number;',
      '  wrap?: string;',
      '  headerFooter?: unknown;',
      '}): boolean {',
      "  return control.plane === 1 && control.wrap !== 'behindText' && !control.headerFooter;",
      '}',
    ].join('\n'),
  },
  // Expose the engine's existing getPageTextLayout(pageNum) on WasmBridge so behind-text clicks
  // distinguish visible text runs from blank line-end or below-text areas.
  'studio-page-text-layout-bridge': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]core[\\/]wasm-bridge\.ts$/,
    find: [
      "  getPageControlLayout(pageNum: number): { controls: import('./types').ControlLayoutItem[] } {",
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return this.screenQueryCache.controls(this.doc, pageNum);',
      '  }',
    ].join('\n'),
    replace: [
      "  getPageControlLayout(pageNum: number): { controls: import('./types').ControlLayoutItem[] } {",
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return this.screenQueryCache.controls(this.doc, pageNum);',
      '  }',
      '',
      '  getPageTextLayout(pageNum: number): { runs: Array<{ text?: string; displayText?: string; x: number; y: number; w: number; h: number }> } {',
      "    if (!this.doc) throw new Error('문서가 로드되지 않았습니다');",
      '    return JSON.parse(this.doc.getPageTextLayout(pageNum));',
      '  }',
    ].join('\n'),
  },
  // Guard every hit candidate in findPictureAtClick against unresolvable master-page controls
  // (plane 3 foreground or plane 1 behindText), and prefer text over behind-text objects only
  // when the click actually lands on a visible text run.
  'studio-behind-text-hit': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-picture\.ts$/,
    edits: [
      {
        find: [
          'import {',
          '  exactSelectedControlLayoutPages,',
          '  isMasterPageDecoration,',
          '  isNestedCellDescendantOfControl,',
          '  isSupportedPictureControl,',
          '  isLineControlHit,',
          '  lineControlReference,',
          "} from './picture-hit-policy';",
        ].join('\n'),
        replace: [
          'import {',
          '  exactSelectedControlLayoutPages,',
          '  isMasterPageDecoration,',
          '  isNestedCellDescendantOfControl,',
          '  isSupportedPictureControl,',
          '  isLineControlHit,',
          '  lineControlReference,',
          "} from './picture-hit-policy';",
          `import { isResolvableBodyObject, pointHitsVisibleText } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          "        ctrl.wrap !== 'behindText' && !isMasterPageDecoration(ctrl) &&",
          '        isLineControlHit(ctrl, pageX, pageY))',
        ].join('\n'),
        replace: [
          "        ctrl.wrap !== 'behindText' && !isMasterPageDecoration(ctrl) &&",
          '        isLineControlHit(ctrl, pageX, pageY) &&',
          '        isResolvableBodyObject(this, ctrl))',
        ].join('\n'),
      },
      {
        find: [
          '        const inBox = pageX >= ctrl.x && pageX <= ctrl.x + ctrl.w &&',
          '          pageY >= ctrl.y && pageY <= ctrl.y + ctrl.h;',
          '        if (!inBox) continue;',
          "        if (ctrl.type === 'shape') hitShapes.push(ctrl);",
        ].join('\n'),
        replace: [
          '        const inBox = pageX >= ctrl.x && pageX <= ctrl.x + ctrl.w &&',
          '          pageY >= ctrl.y && pageY <= ctrl.y + ctrl.h;',
          '        if (!inBox || !isResolvableBodyObject(this, ctrl)) continue;',
          "        if (ctrl.type === 'shape') hitShapes.push(ctrl);",
        ].join('\n'),
      },
      {
        find: [
          '      if (hit && (topHit === null || isAboveControl(ctrl, topHit))) {',
          '        topHit = ctrl;',
          '      }',
        ].join('\n'),
        replace: [
          '      if (hit && isResolvableBodyObject(this, ctrl) && (topHit === null || isAboveControl(ctrl, topHit))) {',
          '        topHit = ctrl;',
          '      }',
        ].join('\n'),
      },
      {
        find: [
          '    if (behindCtrls.length > 0) {',
          '      let textHit = false;',
          '      try {',
          '        const ht = this.wasm.hitTest(pageIdx, pageX, pageY);',
          '        // ht 가 유효하고 charOffset 이 텍스트 영역 안 (charOffset > 0 또는 paragraphIndex 가',
          '        // 그림이 attach 된 빈 문단이 아님) 이면 텍스트 hit 으로 간주.',
          '        // 보수적: ht 가 null/undefined 가 아니면 텍스트 영역으로 간주.',
          "        if (ht && typeof ht.charOffset === 'number' && ht.charOffset > 0) {",
          '          textHit = true;',
          '        }',
          '      } catch { /* hitTest 실패 시 그림 hit 허용 */ }',
          '',
          '      if (!textHit) {',
          '        for (const ctrl of behindCtrls) {',
          '          if (pageX >= ctrl.x && pageX <= ctrl.x + ctrl.w &&',
          '              pageY >= ctrl.y && pageY <= ctrl.y + ctrl.h) {',
          '            return { sec: ctrl.secIdx, ppi: ctrl.paraIdx, ci: ctrl.controlIdx, type: ctrl.type, cellIdx: ctrl.cellIdx, cellParaIdx: ctrl.cellParaIdx, outerTableControlIdx: ctrl.outerTableControlIdx, cellPath: ctrl.cellPath, noteRef: ctrl.noteRef, headerFooter: ctrl.headerFooter, missing: ctrl.missing, pageIndex: pageIdx };',
          '          }',
          '        }',
          '      }',
          '    }',
        ].join('\n'),
        replace: [
          '    if (behindCtrls.length > 0) {',
          '      let textHit = false;',
          '      try {',
          "        if (typeof this.wasm.getPageTextLayout === 'function') {",
          '          textHit = pointHitsVisibleText(this.wasm.getPageTextLayout(pageIdx), pageX, pageY);',
          '        } else {',
          '          const ht = this.wasm.hitTest(pageIdx, pageX, pageY);',
          "          if (ht && typeof ht.charOffset === 'number' && ht.charOffset > 0) {",
          '            textHit = true;',
          '          }',
          '        }',
          '      } catch { /* allow behind-text hit when text layout lookup fails */ }',
          '',
          '      if (!textHit) {',
          '        let topBehind: any = null;',
          '        for (const ctrl of behindCtrls) {',
          "          const hit = ctrl.type === 'line'",
          '            ? isLineControlHit(ctrl, pageX, pageY)',
          '            : (pageX >= ctrl.x && pageX <= ctrl.x + ctrl.w &&',
          '               pageY >= ctrl.y && pageY <= ctrl.y + ctrl.h);',
          '          if (hit && isResolvableBodyObject(this, ctrl) &&',
          '              (topBehind === null || isAboveControl(ctrl, topBehind))) {',
          '            topBehind = ctrl;',
          '          }',
          '        }',
          '        if (topBehind) {',
          '          return controlToRef(topBehind, pageIdx);',
          '        }',
          '      }',
          '    }',
        ].join('\n'),
      },
    ],
  },
  // A click the studio gives to an object a table is drawn over goes to the table instead
  // (objectUnderTable): its click test never looks at tables.
  'studio-table-over-object-hit': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-picture\.ts$/,
    edits: [
      {
        find: "import { clearObjectEditingPage, summarizeObjectSelection } from './object-selection-page';",
        replace: [
          "import { clearObjectEditingPage, summarizeObjectSelection } from './object-selection-page';",
          `import { objectUnderTable } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          'export function findPictureAtClick(this: any,',
          '  pageIdx: number, pageX: number, pageY: number,',
          '): PictureObjectRef | null {',
        ].join('\n'),
        replace: [
          'export function findPictureAtClick(this: any,',
          '  pageIdx: number, pageX: number, pageY: number,',
          '): PictureObjectRef | null {',
          '  const picked = findPictureAtClickIgnoringTables.call(this, pageIdx, pageX, pageY);',
          '  if (!picked) return picked;',
          '  try {',
          '    if (objectUnderTable(this.wasm.getPageControlLayout(pageIdx).controls, picked, pageX, pageY)) return null;',
          '  } catch { /* keep the pick when the layout cannot be read */ }',
          '  return picked;',
          '}',
          '',
          'function findPictureAtClickIgnoringTables(this: any,',
          '  pageIdx: number, pageX: number, pageY: number,',
          '): PictureObjectRef | null {',
        ].join('\n'),
      },
    ],
  },
  // A click inside the selected objects' box that lands on a table drawn over them does not move
  // them: the selection lets go and the click goes to the table (tableOverSelectedObjects).
  'studio-table-over-selected-object': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler-mouse\.ts$/,
    edits: [
      {
        find: "import { shouldStartPersistentTableResize } from './table-resize-updates';",
        replace: [
          "import { shouldStartPersistentTableResize } from './table-resize-updates';",
          `import { tableOverSelectedObjects } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '          if (minX < Infinity && pi === bboxPage &&',
          '              px >= minX && px <= maxX && py >= minY && py <= maxY) {',
        ].join('\n'),
        replace: [
          '          if (minX < Infinity && pi === bboxPage &&',
          '              px >= minX && px <= maxX && py >= minY && py <= maxY &&',
          '              !tableOverSelectedObjects(this, pi, refs, px, py)) {',
        ].join('\n'),
      },
      {
        find: [
          '            if (!e.shiftKey && pi === picBbox.pageIndex &&',
          '                px >= picBbox.x && px <= picBbox.x + picBbox.w &&',
          '                py >= picBbox.y && py <= picBbox.y + picBbox.h) {',
        ].join('\n'),
        replace: [
          '            if (!e.shiftKey && pi === picBbox.pageIndex &&',
          '                px >= picBbox.x && px <= picBbox.x + picBbox.w &&',
          '                py >= picBbox.y && py <= picBbox.y + picBbox.h &&',
          '                !tableOverSelectedObjects(this, pi, [ref], px, py)) {',
        ].join('\n'),
      },
    ],
  },
  // Delete every Shift+clicked object in one snapshot undo step, ordered descending so
  // removing a control never shifts the control index of a later ref in the same container.
  'studio-multi-object-delete': {
    file: /[\\/]rhwp-studio[\\/]src[\\/]engine[\\/]input-handler\.ts$/,
    edits: [
      {
        find: "import * as _picture from './input-handler-picture';",
        replace: [
          "import * as _picture from './input-handler-picture';",
          `import { sortObjectsForDelete } from '${HANCOM_KEYS_MODULE}';`,
        ].join('\n'),
      },
      {
        find: [
          '    if (this.cursor.isInPictureObjectSelection()) {',
          '      const ref = this.cursor.getSelectedPictureRef();',
          '      if (ref) {',
          '        this.cursor.moveOutOfSelectedPicture();',
          '        this.pictureObjectRenderer?.clear();',
          "        this.eventBus.emit('picture-object-selection-changed', false);",
          "        this.executeOperation({ kind: 'snapshot', operationType: 'deleteObject', operation: (wasm: WasmBridge) => {",
          '          this.deleteObjectControl(ref);',
          '          return this.cursor.getPosition();',
          '        }});',
          '      }',
          '      return;',
          '    }',
        ].join('\n'),
        replace: [
          '    if (this.cursor.isInPictureObjectSelection()) {',
          '      const refs = this.cursor.getSelectedPictureRefs();',
          '      const ref = this.cursor.getSelectedPictureRef();',
          '      const targets = sortObjectsForDelete(refs.length > 0 ? refs : ref ? [ref] : []);',
          '      if (targets.length > 0) {',
          '        this.cursor.moveOutOfSelectedPicture();',
          '        this.pictureObjectRenderer?.clear();',
          "        this.eventBus.emit('picture-object-selection-changed', false);",
          "        this.executeOperation({ kind: 'snapshot', operationType: 'deleteObject', operation: () => {",
          '          for (const target of targets) {',
          '            this.deleteObjectControl(target);',
          '          }',
          '          return this.cursor.getPosition();',
          '        }});',
          '      }',
          '      return;',
          '    }',
        ].join('\n'),
      },
    ],
  },
}

/** The patches the studio build applies, in order; the SDK's own is applied by the renderer builds. */
export const STUDIO_PATCHES = /** @type {const} */ ([
  'studio-scheme',
  'studio-mobile-unload-guard',
  'studio-mobile-section-selection',
  'studio-mobile-font-probe-cache',
  'studio-mobile-keyboard-keeps-top',
  'studio-mobile-keyboard-shows-caret',
  'studio-mobile-typing-idle-flush',
  'studio-mobile-embed-flush',
  'studio-mobile-canvas-font-subst-gen',
  'studio-mobile-canvas-font-cache',
  'studio-password-flag',
  'studio-document-ready',
  'studio-hangul-faces',
  'studio-plugin-allow',
  'studio-nested-table-cut',
  'studio-nested-table-command',
  'studio-nested-table-dispatch',
  'studio-nested-table-path-calls',
  'studio-nested-table-keys',
  'studio-textbox-table-cell-block',
  'studio-nested-table-move-drag',
  'studio-hancom-shortcuts',
  'studio-hancom-labels',
  'studio-hancom-commands',
  'studio-split-window',
  'studio-hancom-equal-cells',
  'studio-hancom-chords',
  'studio-hancom-page-number',
  'studio-head-level',
  'studio-style-keys',
  'studio-style-move',
  'studio-style-move-bridge',
  'studio-para-level-kept',
  'studio-quick-correct',
  'studio-ios-input-text',
  'studio-ios-input-keys',
  'studio-ios-input-caret',
  'studio-format-copy-safety',
  'studio-format-copy',
  'studio-format-copy-state',
  'studio-single-cell-resize',
  'studio-merged-row-below',
  'studio-cell-block-lines',
  'studio-clipboard-objects',
  'studio-table-props-border-bg',
  'studio-hancom-cell-props-block',
  'studio-hancom-block-format-dialogs',
  'studio-hancom-row-drag',
  'studio-hancom-column-drag',
  'studio-typing-undo-step',
  'studio-steady-composition',
  'studio-table-props-menu-label',
  'studio-memo-command',
  'studio-memo-view-commands',
  'studio-memo-markers',
  'studio-memo-pointer-menu',
  'studio-memo-menu-items',
  'studio-viewport-layout-option',
  'studio-memo-context-menu',
  'studio-easy-words-context-menu',
  'studio-toc-index-context-menu',
  'studio-cell-block-paste',
  'studio-cell-block-format-undo',
  'studio-note-text',
  'studio-note-typing',
  'studio-submode-symbols',
  'studio-symbols-grid',
  'studio-pc-fonts',
  'studio-font-file-reads',
  'studio-missing-font-marks',
  'studio-equation-fonts',
  'studio-equation-fonts-subst',
  'studio-hancom-object-drag',
  'studio-hancom-object-drag-cancel',
  'studio-hancom-object-step',
  'studio-hancom-object-mouse',
  'studio-object-duplicate',
  'studio-behind-text-policy',
  'studio-page-text-layout-bridge',
  'studio-behind-text-hit',
  'studio-table-over-object-hit',
  'studio-table-over-selected-object',
  'studio-multi-object-delete',
  'studio-wheel-zoom',
  'studio-hyperlink-open',
  'studio-hyperlink-bookmark',
  'studio-hyperlink-preview',
  'studio-textbox-edit-mouse',
  'studio-textbox-edit-picture',
  'studio-textbox-edit-keyboard',
  'studio-textbox-edit-handler',
  'studio-textbox-edit-cursor',
  'studio-ruler-para-kinds',
  'studio-ruler-para-marks',
  'studio-macro-record-command',
  'studio-macro-record-text',
  'studio-macro-record-key',
  'studio-macro-record-mouse',
  'studio-macro-error-toast',
  'studio-plugin-tx-noop',
  'studio-hancom-cell-shift-arrow',
  'studio-header-footer-cell-hit',
  'studio-header-footer-cell-press',
  'studio-header-footer-cell-delete',
  'studio-header-footer-table-leave',
])

/** Whether a patch is written against this file. */
export function patchTargets(name, file) {
  const patch = PATCHES[name]
  if (!patch) throw new Error(`rhwp patch: unknown patch "${name}"`)
  return patch.file.test(file)
}

/**
 * @param {keyof typeof PATCHES} name
 * @param {string} code
 * @returns {string}
 */
/**
 * What the app's plugin uses of the studio beyond the plugin host: the editor's caret, to
 * show a change, to read the selection and to select a word, and the pages' places and the
 * zoom, to mark its changes on the pages. The host hands out none of it; the plugin reaches
 * it through a command it registers, which the studio calls with its own services. These
 * are names inside the studio, not a contract, so the build looks for them in the source
 * it fetched: a release that renames one fails the build instead of turning those things
 * off without a word.
 */
export const pluginHooks = [
  {
    file: 'src/engine/cursor.ts',
    needles: [
      'hasSelection(): boolean',
      'getSelectionOrdered()',
      'clearSelection(): void',
      'moveTo(pos: DocumentPosition): void',
      'setAnchor(): void',
      'getPosition(): DocumentPosition',
      'getRect(): CursorRect | null',
      'updateRect(strict = false): void',
      'isInCellSelectionMode(): boolean',
      'getSelectedCellRange()',
      'getCellTableContext()',
      'getCellSelectionFocus(): CellSelectionPoint | null',
      'getExcludedCells()',
      'isInPictureObjectSelection(): boolean',
      // word and paragraph selection in a header, footer or footnote being edited
      'isInHeaderFooter(): boolean',
      "get headerFooterMode(): 'none' | 'header' | 'footer'",
      'get hfSectionIdx(): number',
      'get hfApplyTo(): number',
      'get hfParaIdx(): number',
      'get hfCharOffset(): number',
      'get hfPreviewPage(): number',
      'selectHeaderFooterRange(',
      'getHeaderFooterSelectionOrdered()',
      'isInFootnote(): boolean',
      'get fnSectionIdx(): number',
      'get fnParaIdx(): number',
      'get fnControlIdx(): number',
      'get fnInnerParaIdx(): number',
      'get fnCharOffset(): number',
      'setFnCursorPosition(fnParaIdx: number, charOffset: number): void',
      'setFnAnchor(): void',
      'getFootnoteSelectionOrdered()',
    ],
  },
  {
    file: 'src/core/wasm-bridge.ts',
    needles: [
      'getHeaderFooterParaInfo(sec: number, isHeader: boolean, applyTo: number, hfParaIdx: number): string',
      'getFootnoteInfo(sec: number, para: number, controlIdx: number)',
      'get pageCount(): number',
    ],
  },
  {
    file: 'src/engine/input-handler.ts',
    needles: [
      'private cursor: CursorState',
      'updateCaret(',
      'flushDeferredPaginationIfNeeded(',
      'private virtualScroll: VirtualScroll',
      'private emitCursorFormatState(): void',
    ],
  },
  {
    file: 'src/command/types.ts',
    needles: [
      'getInputHandler: () => InputHandler | null',
      'getViewportManager: () => ViewportManager | null',
      'execute: (services: CommandServices, params?: Record<string, unknown>) => void',
    ],
  },
  // the toolbar's style list the plugin refills after styles change: options valued by
  // style number, shown by number at the caret, applied by number when picked; the caret's
  // state is sent again after a refill
  {
    file: 'src/ui/toolbar.ts',
    needles: [
      "querySelector('#style-name')",
      'opt.value = String(style.id)',
      'this.styleName.value = String(info.id)',
      'const styleId = parseInt(this.styleName.value)',
    ],
  },
  // where the marks of the plugin's changes go: the pages' places and the zoom
  {
    file: 'src/view/virtual-scroll.ts',
    needles: [
      'getPageOffset(pageIdx: number): number',
      'getPageLeftResolved(pageIdx: number, containerWidth: number): number',
    ],
  },
  { file: 'src/view/viewport-manager.ts', needles: ['getZoom(): number'] },
  { file: 'index.html', needles: ['<div id="scroll-content"></div>'] },
  { file: 'src/automation/types.ts', needles: ['registerCommand(def: ExtCommandDef): void'] },
]

/**
 * What studio-plugin/hancom-keys.mjs uses of the studio, on the same terms as pluginHooks: the
 * caret and the key handler its commands drive, and the shortcut entries it takes out.
 */
export const hancomHooks = [
  {
    file: 'src/engine/cursor.ts',
    needles: [
      'moveToLineStart(): void',
      'moveToLineEnd(): void',
      'moveHorizontal(delta: number): void',
      'getSelection(): { anchor: DocumentPosition; focus: DocumentPosition } | null',
      'getSelectedTableRef(): { sec: number; ppi: number; ci: number; cellPath?: CellPathEntry[] } | null',
      'isInHeaderFooter(): boolean',
      'isInFootnote(): boolean',
      'isInTextBox(): boolean',
      'nestingDepth(): number',
      'isInPictureObjectSelection(): boolean',
      'isInTableObjectSelection(): boolean',
      'getPosition(): DocumentPosition',
      'isInCellSelectionMode(): boolean',
      'getCellTableContext()',
      'getSelectedCellRange(): CellBlockRange | null',
      'enterCellSelectionMode(',
      'advanceCellSelectionPhase(',
      'expandCellSelection(deltaRow: number, deltaCol: number): void',
      'getCellSelectionPhase(',
      'getCellSelectionFocus(',
      'setCellSelectionAnchor(',
      'setCellSelectionFocus(',
      'exitCellSelectionMode(',
      'moveToCellByIndex(',
      'moveTo(pos: DocumentPosition): void',
      'clearSelection(): void',
      'isProtectedCellSelectionMode(): boolean',
      'getExcludedCells(): Set<string>',
      'hasSelection(): boolean',
      'captureCellSelection(): CellBlockSelectionState | null',
    ],
  },
  {
    file: 'src/engine/input-handler.ts',
    needles: [
      'private dispatcher: CommandDispatcher | null',
      'private _cellBlockLetterImeGuard = new CellBlockLetterImeGuard()',
      'private wasm: WasmBridge',
      'private caret: CaretRenderer',
      'private deleteSelection(',
      'applyStyle(styleId: number): void',
      // 한 수준 증가/감소 on the caret's or the selection's paragraphs (changeHeadLevel)
      'private getParaFormatTargetsAtCursor(): ParaFormatTarget[]',
      // the caret a style move leaves where it was (moveStyleInList)
      'getPosition(): { sectionIndex: number; paragraphIndex: number; charOffset: number }',
      'executeOperation(desc: OperationDescriptor): void',
      'updateCellSelection(',
      'private selectionRenderer',
      'private cellSelectionRenderer: CellSelectionRenderer | null',
      'private updateCaret(skipScroll',
      'clearSelectedCellBlock(',
      'isFormMode(): boolean',
      'hasCopiedFormat(): boolean { return this.formatCopyState !== null; }',
      'getCharProperties(): CharProperties',
      "getParaProperties(detail?: 'spacing'): ParaProperties",
      'getCursorPosition(): DocumentPosition',
      'focus(): void',
      "eventBus.on('format-char'",
      // the typed character, for 빠른 교정 (quickCorrectTyped in hancom-keys.mjs)
      'private getTextAt(pos: DocumentPosition, count: number): string',
      // a cell block's cells (표/셀 속성 on a block) and whether it holds more than one
      'private getSelectedCellBlock(): SelectedCellBlock | null',
      'hasMultiCellSelection(): boolean',
      // Ctrl+Shift+Tab in a cell: the studio's Shift+Tab hanging indent
      'applyHangingIndentAtCursor(): boolean',
      // Hangul's Ctrl+PageUp/PageDown: the studio's Ctrl+Home/End (documentEdgeKey)
      'private handleCtrlKey(e: KeyboardEvent): void',
      // Esc while dragging an object (cancelObjectDrag in object-drag.mjs)
      'private isPictureResizeDragging = false;',
      'private pictureResizeState: {',
      'private isPictureMoveDragging = false;',
      'private pictureMoveState: {',
      'private dragRafId = 0;',
      'private cleanupPictureResizeDrag(): void {',
      'private renderPictureObjectSelection(): void {',
      'private setObjectProperties(ref:',
      'private container: HTMLElement,',
      'private eventBus: EventBus,',
      // a selected picture or drawing object's Hancom keys (hancomPictureObjectKey)
      'private gridStepMm = 3;',
      'private moveSelectedPicture(key:',
      'private resizeSelectedPicture(key:',
      'private findPictureBbox(',
      'private getObjectProperties(ref:',
      'private exitPictureObjectSelectionIfNeeded(): void',
      // Alt+click (hancomAltClickObject)
      'private virtualScroll: VirtualScroll,',
      'private viewportManager: ViewportManager,',
      // Ctrl+drop copies the object and selects the copy (copyObjectDrag)
      'selectPictureObject(sec: number, ppi: number, ci: number,',
    ],
  },
  {
    file: 'src/engine/cursor.ts',
    needles: [
      'enterPictureObjectSelectionDirect(',
      'getSelectedPictureRef(): PictureSelectionRef | null',
      'getSelectedPictureRefs(): PictureSelectionRef[]',
    ],
  },
  {
    file: 'src/engine/input-handler-keyboard.ts',
    needles: [
      'export function handleCtrlKey(this: any, e: KeyboardEvent): void',
      'this.cursor.moveToDocumentStart();',
      'this.cursor.moveToDocumentEnd();',
    ],
  },
  {
    file: 'src/command/dispatcher.ts',
    needles: [
      'dispatch(commandId: string',
      'dispatchWithResult(commandId: string',
      'isEnabled(commandId: string): boolean',
    ],
  },
  { file: 'src/command/contextual-shortcut.ts', needles: ['arm('] },
  {
    file: 'src/core/wasm-bridge.ts',
    needles: [
      'getStyleList(): Array<{ id: number',
      'evaluateTableFormula(sec: number, parentPara: number, controlIdx: number,',
      'getCellParagraphCount(sec: number, parentPara: number, controlIdx: number, cellIdx: number)',
      'getCellParagraphLength(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, atCaret = false): number {',
      'getTextInCell(sec: number, parentPara: number, controlIdx: number,',
      'getParagraphCount(sec: number): number {',
      'getParagraphLength(sec: number, para: number, atCaret = false): number {',
      'setTableProperties(sec: number, parentPara: number, controlIdx: number, props: Partial<TableProperties>)',
      'changeShapeZOrder(',
      'getCellInfo(sec: number, parentPara: number, controlIdx: number, cellIdx: number): CellInfo',
      'getTableDimensions(sec: number, parentPara: number, controlIdx: number): TableDimensions',
      'insertTextInCell(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, charOffset: number, text: string, atCaret = false): string {',
      'splitParagraphInCell(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, charOffset: number',
      'deleteRangeInCell(sec: number, parentPara: number, controlIdx: number, cellIdx: number, startCellPara: number',
      'getTableCellBboxes(sec: number,',
      'searchText(query: string, fromSec: number, fromPara: number, fromChar: number, forward: boolean',
      'getCharPropertiesAt(sec: number, para: number, charOffset: number)',
      'getCellCharPropertiesAtByPath(sec: number, parentPara: number, pathJson: string, charOffset: number)',
      'getCellCharPropertiesAt(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, charOffset: number)',
      "getParaPropertiesAt(sec: number, para: number, detail?: 'spacing')",
      "getCellParaPropertiesAt(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, detail?: 'spacing')",
      'applyCharFormat(sec: number, para: number, startOffset: number, endOffset: number, propsJson: string)',
      'applyCharFormatInCellByPath(sec: number, parentPara: number, pathJson: string, startOffset: number, endOffset: number, propsJson: string)',
      'applyParaFormat(sec: number, para: number, propsJson: string)',
      'applyParaFormatInCell(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, propsJson: string)',
      'setCharShapeId(sec: number, para: number, startOffset: number, endOffset: number, charShapeId: number)',
      'setCharShapeIdInCellByPath(sec: number, parentPara: number, pathJson: string, startOffset: number, endOffset: number, charShapeId: number)',
      'getCharShapeRuns(sec: number, para: number, start: number, end: number)',
      'setCharShapeRuns(sec: number, para: number, start: number, end: number, runs: CharShapeRun[])',
      'getCharShapeRunsInCellByPath(sec: number, para: number, path: string, start: number, end: number)',
      'setCharShapeRunsInCellByPath(sec: number, para: number, path: string, start: number, end: number, runs: CharShapeRun[])',
      'getCellOwnProperties(sec: number, parentPara: number, controlIdx: number, cellIdx: number): CellProperties',
      'getCellPropertiesByPath(sec: number, parentPara: number, pathJson: string, cellIdx: number): CellProperties',
      'setCellProperties(',
      'getStyleAt(sec: number, para: number)',
      'getCellStyleAt(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number)',
      'applyStyle(sec: number, para: number, styleId: number): { ok: boolean }',
      'applyCellStyle(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, styleId: number)',
      // the styles' own levels and a nested cell's paragraph (changeHeadLevel)
      'getStyleDetail(styleId: number)',
      "getCellParaPropertiesAtByPath(sec: number, parentPara: number, pathJson: string, detail?: 'spacing')",
      'applyParaFormatInCellByPath(sec: number, parentPara: number, pathJson: string, propsJson: string)',
      'findOrCreateFontIdForLang(lang: number, name: string): number',
      'getCellParagraphCountByPath(sec: number, parentPara: number, pathJson: string)',
      'getCellParagraphLengthByPath(sec: number, parentPara: number, pathJson: string, atCaret = false)',
      'getTableDimensionsByPath(sec: number, parentPara: number, pathJson: string)',
      'getCellInfoByPath(sec: number, parentPara: number, pathJson: string)',
      // a table inside a cell or a text box (innerTableBridge): the path calls upstream already has
      'getTableCellBboxesByPath(sec: number, parentPara: number, pathJson: string): CellBbox[]',
      'resizeTableCellsByPath(',
      'runInBatch<T>(fn: () => T): T',
      // the cell copy's table HTML and the 셀 붙이기 dialog's new rows and columns
      "exportControlHtml(sec: number, para: number, ci: number, cellPathJson = ''): string",
      'getCellProperties(sec: number, parentPara: number, controlIdx: number, cellIdx: number): CellProperties',
      'insertTableRow(sec: number, parentPara: number, controlIdx: number, rowIdx: number, below: boolean)',
      'insertTableColumn(sec: number, parentPara: number, controlIdx: number, colIdx: number, right: boolean)',
      'mergeTableCells(sec: number, parentPara: number, controlIdx: number, startRow: number',
      // 문서 정보 reads the document through these (studio-plugin/document-info.mjs)
      'getSectionCount(): number {',
      'getTextRange(sec: number, para: number, charOffset: number, count: number): string {',
      'getTextInCellByPath(sec: number, parentPara: number, pathJson: string, charOffset: number, count: number, atCaret = false): string {',
      'getControlTextPositions(sec: number, para: number): number[] {',
      'getTableDimensions(sec: number, parentPara: number, controlIdx: number): TableDimensions {',
      'getTextBoxControlIndex(sec: number, para: number): number {',
      'getLineInfo(sec: number, para: number, charOffset: number): LineInfo {',
      'getLineInfoInCell(sec: number, parentPara: number, controlIdx: number, cellIdx: number, cellParaIdx: number, charOffset: number): LineInfo {',
      'getControlImageMime(sec: number, para: number, ci: number,',
      'getDocumentInfo(): DocumentInfo {',
    ],
  },
  // the studio parts the studio-hancom-commands patch hands to the new commands
  {
    file: 'src/ui/dialog.ts',
    needles: [
      'export abstract class ModalDialog',
      'protected abstract createBody(): HTMLElement;',
      'protected abstract onConfirm(): void | boolean;',
    ],
  },
  {
    file: 'src/ui/find-dialog.ts',
    needles: [
      "static lastQuery = '';",
      'static lastCaseSensitive = false;',
      'export function navigateToSearchHit(',
    ],
  },
  {
    file: 'src/engine/command.ts',
    needles: [
      'export class InsertTextCommand',
      // the Hanja conversion replaces a word with the studio's overwrite typing (5th argument)
      "    private replacedText = '',",
      'export class ApplyCharFormatCommand',
      'export class ApplyParaFormatCommand',
    ],
  },
  // the drag state hancomRowDragUpdates reads at the end of a border drag
  {
    file: 'src/engine/input-handler-table.ts',
    needles: [
      'tableRef: { ...this.cachedTableRef },',
      '    affectedCellIndices,',
      "const rawNewPos = state.edge.type === 'row' ? pageY : pageX;",
      'const deltaHwpUnit = Math.round(deltaPagePx * 75);',
    ],
  },
  // a cell block's L/C/B/F open the studio's own border/background dialog on its tab
  {
    file: 'src/ui/cell-border-bg-dialog.ts',
    needles: ['export class CellBorderBgDialog', 'private switchTab(idx: number)'],
  },
  // the table-object L/C keys open 표/셀 속성 on its border/background tab, and a block's
  // 표/셀 속성 reads what the dialog showed and where (hancomBlockCellProps)
  {
    file: 'src/ui/table-cell-props-dialog.ts',
    needles: [
      'export class TableCellPropsDialog',
      'private tabs: HTMLButtonElement[] = [];',
      'private switchTab(idx: number)',
      'btn.dataset.tab = def.id;',
      'private cellProps!: CellProperties;',
      'private tableCtx: { sec: number; ppi: number; ci: number; cellPath?: CellPathEntry[] };',
      'private cellIdx: number;',
      "private mode: 'table' | 'cell';",
      'private services: CommandServices | undefined;',
    ],
  },
  // the studio parts the studio-format-copy patches hand to the app's module
  {
    file: 'src/command/commands/edit.ts',
    needles: [
      "id: 'edit:format-copy'",
      'services.getInputHandler()?.performFormatCopy();',
      'services.getInputHandler()?.performFormatPaste();',
    ],
  },
  {
    file: 'src/engine/cell-block-format.ts',
    needles: [
      'export function selectCellIndicesInRange(',
      'export function paraFormatTargetsForCellBlock(',
      'export function withCellPathTarget(',
    ],
  },
  { file: 'src/ui/toast.ts', needles: ['export function showToast(options: ToastOptions): void'] },
  { file: 'src/i18n/core.ts', needles: ['export function getLocale(): Locale'] },
  // what installHancomMainKeys and installHanjaKey are handed where the commands are registered
  {
    file: 'src/main.ts',
    needles: [
      'let inputHandler: InputHandler | null = null;',
      'const dispatcher = new CommandDispatcher(',
    ],
  },
  {
    // the entries adaptToHancom takes out (REMOVED_SHORTCUTS), as the studio writes them
    file: 'src/command/shortcut-map.ts',
    needles: [
      "[{ key: 'y', ctrl: true }, 'edit:redo']",
      "[{ key: 'h', alt: true, shift: true }, 'format:align-right']",
      "[{ key: 'ㅗ', alt: true, shift: true }, 'format:align-right']",
      "[{ key: 'c', alt: true, shift: true }, 'format:align-center']",
      "[{ key: 'ㅊ', alt: true, shift: true }, 'format:align-center']",
      "[{ key: 'd', alt: true, shift: true }, 'format:align-distribute']",
      "[{ key: 'ㅇ', alt: true, shift: true }, 'format:align-distribute']",
      "[{ key: '0', ctrl: true }, 'view:zoom-100']",
    ],
  },
]

/**
 * What studio-plugin/note-text.mjs uses of the studio, on the same terms as pluginHooks: the
 * note's caret and selection, the engine's note calls, and the snapshot step that brings the
 * caret back into the note on undo.
 */
export const noteTextHooks = [
  {
    file: 'src/engine/cursor.ts',
    needles: [
      'isInFootnote(): boolean',
      'isInHeaderFooter(): boolean',
      'get fnSectionIdx(): number',
      'get fnParaIdx(): number',
      'get fnControlIdx(): number',
      'get fnInnerParaIdx(): number',
      'get fnCharOffset(): number',
      'get fnFootnoteIndex(): number',
      'get fnPageNum(): number',
      'getFootnoteSelectionOrdered(): {',
      'clearSelection(): void',
      'getPosition(): DocumentPosition',
    ],
  },
  {
    file: 'src/core/wasm-bridge.ts',
    needles: [
      'getFootnoteInfo(sec: number, para: number, controlIdx: number)',
      'insertTextInFootnote(sec: number, para: number, controlIdx: number, fnParaIdx: number, charOffset: number, text: string)',
      'deleteTextInFootnote(sec: number, para: number, controlIdx: number, fnParaIdx: number, charOffset: number, count: number)',
      'splitParagraphInFootnote(sec: number, para: number, controlIdx: number, fnParaIdx: number, charOffset: number',
      'mergeParagraphInFootnote(sec: number, para: number, controlIdx: number, fnParaIdx: number)',
    ],
  },
  {
    file: 'src/engine/input-handler.ts',
    needles: [
      'executeOperation(desc: OperationDescriptor): void',
      'private replaceHeaderFooterSelection(',
      'isFormMode(): boolean',
      "if (ctx?.mode === 'footnote') {",
    ],
  },
]

/**
 * The studio commands the Hangul keys run that the studio's command sources no longer name;
 * `sources` is the text of every file in src/command/commands.
 */
export function missingHancomCommands(sources) {
  // a numbered command may be made from a template, as `view:zoom-${pct}` is
  const named = (id) =>
    sources.includes(`'${id}'`) ||
    (/-\d+$/.test(id) && sources.includes('`' + id.replace(/\d+$/, '${')))
  return studioCommandIds().filter((id) => !named(id))
}

/** What studio-plugin/textbox-edit.mjs uses of the studio, on the same terms as pluginHooks. */
export const textboxEditHooks = [
  {
    file: 'src/engine/cursor.ts',
    needles: [
      'exitPictureObjectSelection(): void',
      'moveToHit(pos: DocumentPosition): void',
      'resetPreferredX(): void',
    ],
  },
  {
    file: 'src/core/wasm-bridge.ts',
    needles: [
      'hitTest(pageNum: number, x: number, y: number): HitTestResult',
      'getShapeBBox(sec: number, parentPara: number, controlIdx: number)',
      'getCursorRectByPathNear(',
    ],
  },
  {
    file: 'src/engine/input-handler.ts',
    needles: [
      'private pagePointFromClientPoint(',
      'private hitTestFromEvent(',
      'private pictureObjectRenderer',
      'private selectionRenderer',
      'private textarea',
    ],
  },
]

/** The hooks a studio source tree lacks; `read` gives the text of one of its files, or null. */
export function missingPluginHooks(read) {
  const missing = []
  for (const { file, needles } of [
    ...pluginHooks,
    ...hancomHooks,
    ...noteTextHooks,
    ...textboxEditHooks,
  ]) {
    const text = read(file)
    for (const needle of needles) {
      if (text === null || !text.includes(needle)) missing.push(`${file}: ${needle}`)
    }
  }
  return missing
}

export function applyPatch(name, code) {
  const patch = PATCHES[name]
  if (!patch) throw new Error(`rhwp patch: unknown patch "${name}"`)
  // a checkout on Windows may carry CRLF; the patches are written with LF
  const eol = code.includes('\r\n') ? '\r\n' : '\n'
  // a patch is one replacement, or (edits) several in the same file, each found exactly once
  let next = code
  for (const edit of patch.edits ?? [patch]) {
    const find = edit.find.replaceAll('\n', eol)
    const first = next.indexOf(find)
    if (first === -1 || next.indexOf(find, first + 1) !== -1) {
      throw new Error(
        `rhwp patch ${name}: expected exactly one occurrence of the text to replace; ` +
          'the upstream source changed, review apps/hwp/scripts/rhwp-patches.mjs',
      )
    }
    const replace = edit.replace.replaceAll('\n', eol)
    next = next.replace(find, () => replace)
  }
  return next
}

/**
 * Vite plugin applying the named patches during a production build. Dev
 * servers load the renderer over http://localhost, where the unpatched SDK
 * check already passes; the studio is always a production build.
 *
 * @param {...keyof typeof PATCHES} names
 * @returns {import('vite').Plugin}
 */
export function rhwpPatches(...names) {
  const applied = new Set()
  return {
    name: `rhwp-patches:${names.join('+')}`,
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]
      let next = code
      for (const name of names) {
        if (!PATCHES[name].file.test(file)) continue
        next = applyPatch(name, next)
        applied.add(name)
      }
      return next === code ? null : { code: next, map: null }
    },
    buildEnd() {
      const missing = names.filter((name) => !applied.has(name))
      if (missing.length > 0) {
        this.error(`rhwp patches never applied: ${missing.join(', ')} (file not loaded)`)
      }
    },
  }
}
