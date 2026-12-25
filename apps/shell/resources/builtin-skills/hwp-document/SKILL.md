---
name: hwp-document
description: 'Write a new Hangul (.hwp / .hwpx) document from a request, notes or source material: settle what kind of document it is and who reads it, lay out its parts, write it in the register Korean documents use, build it with the editor tools in the right order, then check the result. Use for reports, plans, notices, official letters, minutes and proposals written from scratch.'
metadata:
  ieum-editors: hwp
---

# Writing a Hangul document

For a document written **from scratch** (or a large new part of one). Filling in a form that is already there needs no skill: read the table and fill it. When the user asks for the Ministry of the Interior and Safety report format (행안부 형식), use `administration-report-draft` instead; for a test paper use `hwp-exam-paper`, for a worksheet or a formative quiz `hwp-worksheet`, and for a document a school office sends or files (기안문, 가정통신문, 계획서, 결과 보고서, 출장 복명서 …) `school-documents`.

The tool names below are those of the Hangul editor's AI panel. In another window, do the same steps with the tools that window gives you.

## 1. Settle four things first

Take them from the request and the attachments. Ask only for what is missing and matters, all in one `ask_questions` card (never as a question in your reply text); otherwise choose a sensible default and say in your reply what you assumed.

| Decide | Why it matters |
| --- | --- |
| Kind of document | Fixes the parts and their order (section 2) |
| Reader | Inside the organisation → terse items (개조식). Outside it (residents, customers, members) → full polite sentences (서술식) |
| Length | One page is the default for a notice or a report to a superior. Go longer only when the material needs it |
| Material | The facts, dates, names and figures to use. Nothing else may appear as a fact |

## 2. Lay out the parts

| Kind | Parts, in order |
| --- | --- |
| 보고서 (report) | 제목 → 개요(목적·배경) → 현황 및 문제점 → 추진 내용 또는 분석 → 향후 계획 → 붙임 |
| 계획서 (plan) | 제목 → 목적 → 방침 → 세부 추진 계획(일정·담당은 표) → 소요 예산(표) → 기대 효과 → 행정 사항 |
| 안내문 (notice) | 제목 → 인사 한 문단 → 안내 사항(일시·장소·대상·준비물) → 유의 사항 → 문의처 → 날짜 → 발신 명의 |
| 공문 (official letter) | 수신 → (경유) → 제목 → `1. 관련: …` → `2.` 본문 → `붙임  1. ○○ 1부.  끝.` |
| 회의록 (minutes) | 회의명 → 일시·장소·참석자(표) → 안건 → 논의 내용 → 결정 사항 → 향후 일정(담당·기한은 표) |
| 제안서 (proposal) | 제목 → 제안 배경 → 제안 내용 → 추진 방법·일정 → 소요 예산 → 기대 효과 |

Leave out a part the material has nothing for; never pad one. A document in another language keeps the same tools and follows that language's own conventions (numbered headings, full sentences).

## 3. Write in the document register

- **Title:** a short noun phrase naming the matter, with no sentence ending: `2026년 상반기 직원 연수 운영 계획`, `○○ 사업 추진 결과 보고`.
- **One sentence style per document.** 개조식 ends lines in nouns or `~함`, `~임`, `~예정`; 서술식 ends in `~합니다`, `~바랍니다`. Do not mix them at the same level.
- **Level marks are typed as text, one scheme for the whole document:** `□ → ○ → - → ·`, or `1. → 가. → 1) → 가) → (1) → (가) → ①`. Never skip a level, never use two marks at one depth. Do not indent with spaces: each level takes its indent from its paragraph style (section 4).
- **Where each line starts.** The top level starts at the edge of the text with no space before its mark; each level below starts one Hangul character (two half-width spaces, 2타) further in than the one above; one space stands between a mark and its words. A line that runs on starts its second line under the first letter of its words, not under the mark (내어쓰기), as the official rules (행정업무운영 편람) want. On Hangul's ruler that is the 첫 줄 시작 위치 at the mark and the 나머지 줄 시작 위치 under the words. In the tools it is margin_left for the depth (0, then the text size in points more for each level) and `indent "mark"`, which measures the mark and its space.
- **One line says one thing.** Three or more parallel items that each have two or more attributes (who, when, how much) become a table, not a long line.
- **Dates and figures:** `2026. 11. 11.(수)`, `14:00~16:00`, `1,200천원`, with the unit named. Every figure comes from the material; a value you do not have is written `○○` and listed in your reply.
- **Emphasis is rare:** bold for the title and the part headings only, unless the user asks for more.

## 4. Build it in this order

1. **All the text.** Put the title and every part into the document with `insert_paragraphs` (where "end" on an empty document), in as few calls as possible: one call takes up to 100 paragraphs and each paragraph is one line. Leave out empty lines between parts: the space above a heading comes from its style in step 4.
2. **Columns, when the document has them** (a newsletter): `set_columns`, after the text and before the tables. Most documents have one column and skip this step.
3. **Tables after the text.** For each data table (rows of items), write a caption line above the place (`<표 1> 세부 추진 일정`), then `insert_table` with that line as the anchor, where "after" and a header row, in the look the document has (a grid, or open at the sides, with the header row in the accent colour). Keep to six columns or fewer on a portrait page, name units in the header row, and keep each cell to a short phrase. Then call `check_layout`; if a cell overflows, shorten its text. The answer of each table call already names the cells it left cut off and the number the new table has.
4. **The look, in a few calls, for the text you wrote in this request.** A run of default text is not a finished document: give it the look that kind of document has, as the editor's own instructions on the look of a document describe. One `style_paragraphs` call makes a paragraph style for each level (part heading, item, sub-item, note; a heading style keeps its line with the text after it, and so does the style of the caption lines above tables), each with margin_left for its depth and `indent "mark"` (section 3), and applies each by the mark or the number its lines start with, and the title by its text. Then `insert_title_box` for the title of a report or a plan; a notice takes a centred title, and an official letter takes neither a box nor colour. Then `read_page_layout`, and `set_page_number` when the document runs over one page. Its page map names a caption or heading left alone at the foot of a page and says what to do for that line: one without keep_with_next gets a style of its own that has it (`style_paragraphs`, applied with `find` to that line only), one kept apart from its text by an empty line drawn on its own page starts anew with `insert_break`, and one that keeps with what follows it is printed with it and is left as it is (an empty line that falls to the next page goes with it). Never change a style that other paragraphs use to move one line. The same answer names marked lines whose second line does not start under their words, and lines set in with typed spaces: fix them as it says. Do not format paragraph by paragraph, and leave alone text that was in the document before this request.
5. **Extras only when the user wants them:** for a document of about five pages or more, offer a table of contents in your reply and add it with `insert_toc` only on a yes; use `insert_note` for a source the text cites when the user asked for sources; write a header or a footer with `set_header_footer` only when asked. Change the page setup only when the user asks.

## 5. What the tools make, and what they cannot

Make these with the tools instead of imitating them: a title box, tables with their border lines and shading, a box or a line of a paragraph (a border in `format_paragraph` or in a style: a box round a summary, a line under a heading), an approval box (결재란: a small table at the right, made with `insert_table`, `merge_cells` and `format_cells`), page numbers, a header or footer of one line, columns, a page or column break (`insert_break`), a line between columns (`set_columns` with line), a line round the page of a certificate (`set_page_border`), a leader of dots up to a page number or a time (tab stops), and formulas (`insert_equations`). Never fake one: no 1×1 table typed as a box by hand, no line drawn with repeated `─` characters, no page number typed at the bottom, no dots typed up to a number.

The tools cannot put a table or a picture into a header or footer, draw shapes or text boxes, or move or replace a picture that is already in the document. Say that the user adds these in the editor.

## 6. Check before you answer (required)

Read the document once with `read_document` and go through this list. Fix what fails, then answer.

- Every planned part is there, in order, and none appears twice.
- Level marks follow one scheme with no skipped level; lines at the same depth have the same style.
- One sentence style throughout.
- No markdown left in the text (`#`, `**`, table pipes), and no spaces typed as an indent.
- `read_page_layout` names no marked line whose second line starts under its mark and no line set in with typed spaces.
- Every date, name and figure is in the user's material; each `○○` is listed in your reply.
- Each data table has a caption line above it and a header row (an approval box, a reply slip and a title box have neither), and `check_layout` reports no overflow.

In your reply say in a few lines what you wrote (the parts and roughly how many pages), which look you gave it and which fonts stood in for ones this PC lacks, what you assumed, which `○○` places are left and what belongs in each, and what the user still has to add by hand, if anything.
