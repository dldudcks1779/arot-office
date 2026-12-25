import type { zh } from './zh'

export const en = {
  homeHelpSection: 'Help',
  homeHelpClose: 'Close',
  homeHelpReplay: 'Show the welcome guide again',
  homeHelpReplayFailed: "Couldn't turn the welcome guide back on. Try again in a moment.",
  homeHelpFeedback: 'Send feedback',
  homeHelpPrivacy: 'Privacy policy',
  homeHelpWhatsNew: "What's new in this version",

  homeHelpOpenTitle: 'Opening documents',
  homeHelpOpenBody1:
    'Tap "Open file" on the Recent tab to pick a document on this device or in another storage app.',
  homeHelpOpenBody2:
    'Link a folder you use often, and its documents show up right away on the Folders tab.',
  homeHelpOpenBody3:
    'Documents you open stay on the Recent tab. Star one to find it under Favorites as well.',
  homeHelpOpenBody4: 'A document opens for reading first. When you want to change it, tap [Edit].',

  homeHelpEditTitle: 'Editing and saving',
  homeHelpEditBody1: 'In reading mode, tap [Edit] at the top to start making changes.',
  homeHelpEditBody2:
    'Tap the text to bring up the keyboard. The bar above it has formatting such as bold and lists.',
  homeHelpEditBody3:
    'When you are done, tap [Done]. The original file is saved and you are back in reading mode.',
  homeHelpEditBody4: 'If the original file can\'t be written, use "Save As" to make a new file.',

  homeHelpRecoveryTitle: 'Saving and recovery copies',
  homeHelpRecoveryBody1:
    'While you edit, the app keeps a recovery copy on its own. There is nothing to tap.',
  homeHelpRecoveryBody2: 'The original file is written when you tap [Done].',
  homeHelpRecoveryBody3:
    'If the app closes before you save, a notice about the recovery copy appears at the top of the Recent tab next time. Restore it from there.',
  homeHelpRecoveryBody4:
    'You can see how much space recovery copies take, and clear them, in Settings > Storage and backups.',

  homeHelpShareTitle: 'Sharing and receiving',
  homeHelpShareBody1:
    'While viewing a document, tap [Share] to send the original as it is. To share or save it as a PDF, tap [More] > [Export as PDF].',
  homeHelpShareBody2:
    'In a list on the home screen, choose [⋯] > Share to send the original file. Long-press to pick several files and send them together.',
  homeHelpShareBody3:
    'A file sent from another app opens read-only. To change it, tap [Edit a copy]. The original stays as it was.',

  homeHelpFlowTitle: 'Reading view for HWP',
  homeHelpFlowBody1:
    'HWP documents open in page view as they would print. To reflow text to fit your screen width, tap [Reading view] in the view tools.',
  homeHelpFlowBody2: 'To return to the printed page layout, tap [Page view] in the view tools.',
  homeHelpFlowBody3:
    'Reading view only changes how the document is shown. Its pages and the saved file stay the same.',

  homeHelpAiTitle: 'Turning AI on and off',
  homeHelpAiBody1: 'AI is off at first. While it is off, no AI buttons appear.',
  homeHelpAiBody2:
    "To use it, turn AI on in Settings, then add an API key or choose a free connection under AI Connections. You don't need an account for this app.",
  homeHelpAiBody3:
    'Content goes to the AI service you chose only when you ask the AI for something. Turn AI off again and every AI button disappears. In Word, PPT, EPUB books and mind maps, the AI reads and answers but cannot change the document yet.',

  homeHelpInkTitle: 'Handwriting on PDFs',
  homeHelpInkBody1:
    'Tap [Edit] on a PDF and the handwriting bar appears. On a tablet or any window 600px wide or wider it is one row at the top; on a phone it is the bottom bar. Tools that do not fit in the phone bar are behind [More tools].',
  homeHelpInkBody2:
    'There are two pens: [Fountain pen] and [Ballpoint]. The fountain pen gets thicker the harder you press; the ballpoint always writes at the same width. The bar has four pen slots, each holding a pen type, color and width. Tap the chosen slot again to open its window; what you change there stays in that slot.',
  homeHelpInkBody3:
    "[Hand highlighter] draws a see-through line by hand, wherever you like. Tap it again to choose its color and width; your choice stays on this device. [Text highlighter] colors the document's text.",
  homeHelpInkBody4:
    'Tap [Eraser] again to choose how and what it erases. [Whole strokes] (the default) removes every stroke it touches; [Parts] removes only where it touches. Choose [Everything], [Pens only] or [Highlighters only].',
  homeHelpInkBody5:
    "The eraser never removes notes, text boxes, signatures, links, form fields or the page's own content. It also skips highlights that have a note; tap those to remove them. If your pen has a side button, it works as the eraser while you hold the button.",
  homeHelpInkBody6:
    'Draw around handwriting with [Lasso] to select it. Drag the selection to move it, and use its handles to resize or rotate it. Its menu changes the color and width, and has Copy, Cut, Paste and Delete.',
  homeHelpInkBody7:
    "With [Text box] on, tap an empty spot to add an annotation text box. Drag a box to move it and tap it to edit it. Tapping the document's own text edits that text in place. A text box takes Korean, basic Latin letters and digits; other characters are refused when you finish typing.",
  homeHelpInkBody8:
    '[Zoom writing] on the bar opens a large writing strip for a box on the page; tap it again to close it. What you write there goes into the box at a smaller size, and [Next spot] moves on to where you continue.',
  homeHelpInkBody9:
    '[Shapes] draws the shape you used last (a rectangle at first); tap it again to choose a rectangle, circle, line or arrow. In the [Pen menu], turn on [Shape snap] and a shape you draw is straightened when you pause at the end. Turn on [Undo with finger taps] to undo with a two-finger tap and redo with a three-finger tap.',
  homeHelpInkBody10:
    'You can write in reading mode too: put the pen on a page and it writes with your last pen or highlighter. Fingers still scroll and zoom. A short pen press on a link opens it, and on a form field starts filling it in; a long press selects text. Documents signed with a certificate are not written on directly; tap [Edit] first.',
  homeHelpInkBody11:
    '[⋯] > [Organize pages] > [Add margin] makes room to write on the right or at the bottom of a page, in three steps ([Narrow], [Medium], [Wide]), on [This page] or [All pages]. [Remove margin] asks first if something is written in the margin.',
  homeHelpInkBody12:
    '[Organize pages] > [Insert note page after] adds a page of the same size after the current one, on [Blank], [Lined] or [Grid] paper. The new page shows up and takes writing right away.',
  homeHelpInkBody13:
    'Handwriting is saved to the file when you tap [Done]. Handwriting from other apps can be edited too, but after a color or width change or a partial erase it is redrawn and may look slightly different.',
  homeHelpInkBody14:
    'To move around by small pictures of the pages, tap [Page thumbnails]. In a window 840px wide or wider it is a button at the top, and the pictures stay open beside the document while you read and write. On a narrower screen it is in [⋯]. Handwriting you have not saved yet shows in the pictures too.',

  homeHelpFeedbackTitle: 'Send feedback',
  homeHelpFeedbackBody:
    'The survey opens in your browser. The details below are copied to the clipboard so you can paste them into the survey. The app sends nothing itself, and document contents are never included.',
  homeHelpFeedbackDetails: 'Version {version}\nOS {os}\nUI language {language}',
  homeHelpFeedbackOpen: 'Open survey',
  homeHelpFeedbackCancel: 'Cancel',
  homeHelpFeedbackCopyFailed:
    "Couldn't copy to the clipboard. Long-press the text below to copy it, then paste it into the survey.",
  homeHelpFeedbackOpenFailed: "Couldn't open the browser.",

  homeHelpWhatsNewVersion: 'Version {version}',
  homeHelpWhatsNewEmpty: 'There are no notes for this version.',
  homeHelpNew010First: 'The first version of the GenOffice mobile app.',
  homeHelpNew010Edit: 'Open and edit HWP, PDF, Markdown, HTML and spreadsheet documents.',
  homeHelpNew010Read: 'Read EPUB books and PPT presentations.',
  homeHelpNew010PdfTools:
    'PDF tools: organize pages, convert, reduce size and add security, remove annotations.',
  homeHelpNew010Ai: 'An AI helper, off at first, that works with an API key or a free connection.',
  homeHelpNew010Mobile:
    'Sharing and receiving files, reading view for HWP, a welcome guide, storage management, and keeping the screen on while you read.',
  homeHelpNew108Voice:
    'New: voice notes. Record a meeting or a conversation and read who said what. The writing down happens on your device; the speech models (about 500 MB) are downloaded once.',
  homeHelpNew108PdfInk:
    'PDF: fountain pen, ballpoint, highlighters, eraser and lasso are now in one bar. You can write zoomed in, add a margin and insert note pages.',
  homeHelpNew108Scan:
    'Document scan: unfinished scans are kept so you can go on later. After scanning you can still re-crop, reorder and choose a look for the pages.',
  homeHelpNew108PdfPages:
    'PDF: [Page thumbnails] shows small pictures of the pages, so you can move around by sight.',
  homeHelpNew108SheetValues:
    'Excel: after an edit, the formulas that use the edited cell could be saved with their old results. This is fixed. In large workbooks the screen may show the old results until you save.',
  homeHelpNew108Redact:
    'PDF: the text of a note under a permanently redacted area could stay inside the file. This is fixed. If you redacted an area with a note, please redact that file again from the original.',
  homeHelpNew108Hwp:
    'HWP: text in a header or footer no longer overlaps when there is a text box or a line in it.',
  homeHelpNew108HwpSplit:
    'HWP: when you split several selected table cells at once, only some of them were split. This is fixed.',
  homeHelpNew108Book:
    'Book scan: take a photo of an open book and the app splits it into two pages, flattens curved pages and removes fingers.',
  homeHelpNew107IosExcel: 'iPhone and iPad: Excel files did not open. This is fixed.',
  homeHelpNew107Redact:
    'PDF: redacting several places on one page at once could leave the erased text inside the file. This is fixed. Please redact such files again from the original.',
  homeHelpNew106Ai:
    'The AI panel shows its steps and reply right away, and you can go through each changed place. Chats stay on this device with each document.',
  homeHelpNew106Settings: 'Settings now has a short first screen with the rest grouped behind it.',
  homeHelpNew106Hwp:
    'Hangul: one undo takes back text typed in a row, and typing no longer removes the space below a paragraph.',
  homeHelpNew106PdfSigned: 'PDF: you are asked before a signed PDF is overwritten.',
  homeHelpNew105SolarFree:
    'Solar Free: a free AI with up to 100 conversations a day, no sign-in or API key. Turn AI on, then start it under AI in Settings or in a document’s AI panel.',
  homeHelpNew105Word:
    'Word: changes you have not saved yet now show on the pages after you leave editing.',
  homeHelpNew105Epub:
    'EPUB: page numbers and arrows are clear on a dark page, and the word you searched for is highlighted.',
  homeHelpNew105Landscape:
    'With the phone on its side, the line you are typing stays visible above the keyboard.',
  homeHelpNew105Recovery:
    'A recovery copy no longer lingers for a document you saved or whose changes you undid.',
  homeHelpNew105ScreenReader:
    'Screen readers read the names of the switches in Settings and the text of the welcome guide.',
  homeHelpNew105SharedText: 'Text shared from another app opens as a new Markdown document.',
  homeHelpNew105FontSize:
    'A larger system font size no longer changes the pages and lines of a Word document. The text of the app still grows.',
} as const satisfies Record<keyof typeof zh, string>
