---
name: school-documents
description: 'Write the documents of a school office in a Hangul document: a draft for approval or an official letter (기안문·공문), a plan (계획서), a letter to parents (가정통신문), a result report, minutes, a business-trip report (출장 복명서), a reply to a request, a press release, a training plan or a notice. Asks for the facts each kind needs, leaves what is unknown as ○○, writes dates, times and sums as the official rules want, adds up budget tables, makes attachment forms in the same file, and checks before answering.'
metadata:
  ieum-editors: hwp
---

# Writing a school office document

For the documents a school (or a kindergarten, an education office, an academy) writes and sends: drafts for approval, official letters, plans, letters to parents, reports, minutes and the like. A test paper has its own skill (`hwp-exam-paper`), and so does a worksheet or a formative quiz (`hwp-worksheet`). A report in the format of the Ministry of the Interior and Safety guideline is `administration-report-draft`.

The rules below come from the public rules on official documents: the Regulation on Administrative Work Operation and Innovation (행정업무의 운영 및 혁신에 관한 규정) and its Enforcement Rule, the ministry's manual on administrative work (행정업무운영 편람), and article 15 of the Personal Information Protection Act for consent forms. When a school or an education office has rules of its own and the user gives them, theirs come first.

The tool names below are those of the Hangul editor's AI panel.

## 1. Never make up a fact

Dates, times, places, names, numbers of people, sums, document numbers, phone numbers and addresses come only from the user or the attached material. A value you do not have is written `○○` (`2026. ○○. ○○.(○)`, `금○○원`, `○○○ 교사`) and listed in your reply with what belongs there. Do not guess a weekday either: work it out from the date, or leave it `(○)`.

Never put a real student's name, resident number, phone number or address into a sample, a form or a filled-in example; write `○○○`.

## 2. Ask for what the kind needs

Settle the kind first. Then take the facts below from the request and the attachments, and ask only for the missing ones that change the document, in one `ask_questions` card of two to four questions with ready answers to pick (for example 예산: 있음 / 없음). Everything else becomes `○○`. A question you did not ask is listed in your reply, not left out silently.

| Kind | Facts it needs | Parts, in order |
| --- | --- | --- |
| 기안문·공문 (draft, official letter) | who receives it (내부결재 or the receiving school or office), the matter, the document it answers or follows (number and date), what is asked or reported, the deadline, attachments | 두문 (the school's name) → 수신 → (경유) → 제목 → `1. 관련: …` (always the first item) → `2.` the matter → items → 붙임 → `끝.` → 결문 (the sender and the sign-off lines, section 7) |
| 계획서 (plan) | name of the event, purpose, date and time, place, who takes part and how many, who runs it, the main activities, whether there is a budget (then items, quantities, unit prices, budget line and how it is spent) | 제목 → 목적 → 방침 → 세부 계획 (일시·장소·대상·내용, a timetable as a table) → 예산 (a table) → 기대 효과 → 행정 사항 → 붙임 |
| 가정통신문 (letter to parents) | what is announced, which grades, date and place, cost and how it is paid, whether a reply is needed and by when, whom to ask | the head (section 7) → 제목 → a short greeting → the matter in one sentence → details (일시·장소·대상·준비물·비용) → what parents do and by when → 문의 → date → `○○학교장` → reply slip under a cut line, when a reply is needed |
| 결과 보고서 (result report) | the plan it reports on, what was done, figures (people, sessions, satisfaction), money spent against the plan, what went wrong | 제목 → 개요 (일시·장소·대상·인원) → 추진 내용 → 성과 (figures in a table) → 문제점 및 개선 방안 → 예산 집행 (계획 대비) → 붙임 |
| 회의록 (minutes) | name of the meeting, date and time, place, who attended (and how many of how many), the items, what was decided, who does what by when | 회의명 → 일시·장소·참석자 (a table) → 안건 → 논의 내용 → 결정 사항 → 향후 일정 (담당·기한) → signatures of the writer and a checker |
| 출장 복명서 (business-trip report) | who travelled, dates, where, the purpose, what was done or heard, what follows for the school | 제목 → 출장자·기간·출장지·목적 (a table) → 주요 내용 → 결과 및 건의 사항 → 붙임 (materials received) |
| 협조 요청 회신 (reply to a request) | the request it answers (sender, number, date), the answer to each item asked | 수신 → 제목 → `1. 관련: …` → `2.` the answer, one item for each item of the request → 붙임 → `끝.` |
| 보도자료 (press release) | what happened or will happen, when, where, who, why it matters, a sentence from the head of the school if given, the contact person | 제목 and a sub-title → a lead paragraph that answers who, when, where, what and why → body → a quotation → photo captions → 담당자·연락처. No `끝.` |
| 연수 계획 (training plan) | name, purpose, dates and hours, who attends, the speaker or lecturer, the programme, how completion is recognised, the budget | 제목 → 목적 → 개요 → 운영 내용 (a timetable) → 이수 기준 → 예산 → 행정 사항 |
| 안내문·공고 (notice) | what, for whom, when, where, how to apply, by when, whom to ask | 제목 → the matter → details → how to apply → 문의 → date → issuer |

Leave out a part the material has nothing for; never pad one. An internal plan or report is written in short items (개조식, lines ending in a noun or `~함`); a letter to parents, a notice and a press release in full polite sentences (서술식). Keep one register per document.

## 3. Write dates, times, sums and items as the rules want

- **Items.** The levels are `1.` → `가.` → `1)` → `가)` → `(1)` → `(가)` → `①` → `㉮`. The first level starts at the edge of the text with no space; each level below starts two half-width spaces further in than the one above, typed in front of its mark (`1.`, `  가.`, `    1)`, `      가)`); one space stands between a mark and its words. Those typed spaces are the whole indent: a style given to the items has no left margin (margin_left 0), or the level moves in twice. A line that runs over starts again under the first letter of the item's words, not under its mark, as Shift+Tab does in Hangul: give the items' styles `indent` "mark" (the hanging indent measured from the mark); never push the second line with spaces. A single item at a level takes no mark: one sentence under `3.` is written on the line of `3.` or as a plain line under it, never as a lone `  가.`. A plan may use the report marks of the editor's instructions (□ → ○ → - → ·) instead; keep one scheme per document.
- **The ground (관련) is item 1.** A draft names what it acts on first, always. A document is named by its number with its date in brackets and then its title in 「」: `1. 관련: ○○중학교-1234(2026. 3. 5.)「2026학년도 교육과정 운영 계획」`. The title is never left out: a bare number tells the reader nothing. A law is named with its article: `「초·중등교육법」 제23조`. `관련 근거:` or `근거:` may stand for `관련:`, and the ground may also be a sentence (`1. ○○중학교-1234(2026. 3. 5.)「…」과 관련한 내용입니다.`). Two or more grounds go in date order, oldest first: on separate lines `  가.`, `  나.` under `1. 관련 근거`, or after `1. 관련 근거:` on one line separated by commas when they are short. The matter of the draft is `2.` and the items after it. Write a ground only from the user's material: when the user gave none, item 1 still stands as `1. 관련: ○○중학교-○○○○(2026. ○○. ○○.)「○○」`, and your reply says what usually goes there (the school's yearly plan or curriculum plan, or the education office's letter the draft follows) — never invent a title or a number.
- **Leading into the items.** `아래와 같이` when the items or the table follow right under the sentence; `다음과 같이` when what it points to goes on somewhere else (on the next page, in an attachment); `붙임과 같이` when the sentence leads straight to the attachment with nothing in between.
- **The sentences.** A draft for internal approval states what the school means to do and stops there: `2. 2026학년도 한글날 행사를 아래와 같이 운영하고자 합니다.` It does not ask for the approval (`결재하여 주시기 바랍니다` is not written): the approval line of the draft does that. A letter that goes out asks the receiver for what it needs: `…제출하여 주시기 바랍니다.`, `…협조하여 주시기 바랍니다.` The humbling `-오-` of old letters is not used: `알려 드리니`, not `드리오니`; `하니`, not `하오니`. An item ends in `-다` as a rule; a draft for internal approval may end its items in a noun form (`~함`, `~것`). Two clauses of equal weight are two items; a clause that depends on another stays in its sentence. Korean first, a foreign term in brackets after it (`연구 개발(R&D)`, `업무 협약(MOU)`); `등` only where something is left out (`청주, 충주 등 3개 지역`), never to end a full list. The names of offices and bodies are written without spaces (`○○교육지원청`, `교육부장관`).
- **The title.** One matter per draft: a plan and the notice of its results are two drafts. The title covers everything the draft says, names the school or office instead of `우리 기관`, and stays short.
- **Dates.** `2026. 3. 2.` with a full stop after the year, the month and the day and a space after each stop; a day of the week in brackets right after it: `2026. 3. 2.(월)`. Inside one year, later dates may leave the year out: `3. 6.(금)`.
- **Times.** The 24-hour clock with a colon and no spaces around it: `14:00`, never `오후 2시`; an hour under ten takes its zero: `09:00`, `08:30`, never `9:00`. A span is joined with `~` and no spaces: `14:00~16:00`, `2026. 3. 2.(월)~3. 6.(금)`; `~` and `까지` are not used together.
- **Sums.** The figure with a comma every three digits, and in a letter or a draft the sum in words in brackets after it: `금113,560원(금일십일만삼천오백육십원)`. Inside a table write the figure only and name the unit in the header (`금액(원)`, `금액(천원)`).
- **Attachments (붙임).** After the last line of the body, `붙임` and two half-width spaces, then the name and the number of copies: `붙임  참가 신청서 1부.  끝.` Several attachments are numbered, one per line under the first: `붙임  1. 운영 계획서 1부.` and `2. 참가 신청서 1부.  끝.` Each attachment has its own line: never `이력서, 자기소개서 각1부.` One sent separately says so after its count: `1부. (별도 보냄)`. An attachment inside an attachment is `덧붙임`.
- **The end mark.** `끝.` follows the last character of the body (or of the attachment list) after two half-width spaces. When that line already reaches the right edge, `끝.` goes on the next line after two spaces from the left edge (`  끝.`). When the body ends with a table or a form, `  끝.` goes on the line under it, two spaces from the left edge; when the entries end before the table's last row, write `이하 빈칸` in the first empty row and `  끝.` under the table. A letter to parents, a notice and a press release take no `끝.`: a letter ends with the date and the sender, minutes with the signatures.
- **Plain words.** 금일 → 오늘, 익일 → 다음 날, 상기 → 위의, 제반 → 여러, 우천 시 → 비가 오면, 시행코자 → 시행하고자, ~에 의거하여 → ~에 따라.

## 4. Budget tables

A budget is a table, never a sentence: columns 구분 (or 예산 과목), 산출 근거, 수량, 단가(원), 금액(원), and 비고 only when some row has something to note there (an empty 비고 column is left out). A planned budget (the sums set aside) puts its 합계 row first, right under the head; a table that adds up sums found or spent (a result, an account) puts it last. A 소계 row stands under each group when there are groups. Write each amount as quantity × unit price and add up the subtotals and the total yourself, digit by digit, before you write them; a figure the user gave that does not add up is kept as given and named in your reply. Every figure comes from the user; an unknown unit price is `○○` and so are the amounts that depend on it.

## 5. Attachment forms in the same file

When the user wants a form attached (an application, a consent form, a reply slip, a list of participants), make it at the back of the same file:

1. `insert_break` with kind "page" after the end mark.
2. A heading line `[붙임 1] 참가 신청서`, with the same number and name as the attachment list.
3. One or two lines saying who fills it in and by when.
4. The form as a table made with `insert_table`: a header cell for every item to fill in and an empty cell beside or under it. Leave the cells to fill empty; write no sample answer into them.
5. Under the table, the date line `2026.   .   .` and a signature line such as `신청인  ○○○ (서명)` or `보호자  ○○○ (인)`, on a tab stop at the right (tabs of `format_paragraph`).

A consent form for personal information names four things, as article 15(2) of the Personal Information Protection Act requires: what is collected, what for, how long it is kept, and that the person may refuse and what follows if they do. Then the boxes `□ 동의함  □ 동의하지 않음`.

A form the user did not ask for is not added; an attachment the user sends as a separate file is only listed.

## 6. When the school's form is open

When the document already holds a form (its own title, tables with labels, a 결재 box), build nothing anew. Read it with `read_document`, `read_table` and `read_formatting`, put the text into its places with `replace_text` and `fill_cells`, and add paragraphs after its lines with `insert_paragraphs` so that they take their look. Leave the form's head, its 결재 box and its tables' look as they are.

## 7. Build a new one in this order

1. All the text with `insert_paragraphs`, in as few calls as possible, one line per paragraph, with each level's spaces and mark typed at the start of its line (section 3); for a draft, the 두문 and 결문 lines too.
2. The tables (`insert_table`), each with a caption line above it when it holds data (`<표 1> 세부 추진 일정`), after the text.
3. The look in one `style_paragraphs` call, as the editor's instructions on the look of a document describe for this kind: an official letter has no title box and no colour; a plan or a report may have a title box (`insert_title_box`); a letter to parents has a centred title and the date and sender centred at the end. A reply slip goes under a cut line.
4. The head and the foot the kind has (below): a draft's are lines of text, written with the rest in step 1 and given their look here (`format_paragraph`); a letter to parents' head is a table (`insert_table`).
5. `read_page_layout`, and `set_page_number` when the document runs over one page: at the foot, centred, plain figures (dashes false), for a letter or a draft as for a plan.

### The head and the foot of a draft and of a letter to parents

A draft or an official letter written in a Hangul file has the three parts of the form in the ministry's manual (행정업무운영 편람): the head (두문), the body and the foot (결문). A school that drafts in its electronic approval system (K-에듀파인) gets the head and the foot from that system and needs the body only: when the user says so, write the body alone.

- **두문.** The name of the school or office on the first line, centred, bold, about 16 pt (`○○중학교`). Under it, at the left edge, the lines `수신  내부결재` (or the receiver, e.g. `수신  ○○교육지원청교육장(○○과장)`), `(경유)` — always there, with the relaying office after it only when there is one — and `제목  …`, two half-width spaces after `수신` and `제목`, and a thin rule under the 제목 line across the text (a bottom border of that paragraph with `format_paragraph`, with space_after 3 and no gap_mm: a gap there pushes the line down into the next line). The body starts under the rule with a little room: give the first line of the body (`1. 관련: …`) space_before 6 with `format_paragraph`, or the rule touches its words.
- **결문**, after `끝.`, as lines of text — not a table:
  - the sender (발신명의) centred, bold, about 16 pt, a few empty lines under the body: `○○중학교장` for a letter that goes out; a draft for internal approval (내부결재) has none;
  - a grey rule across the text above the sign-off line: a top border on that line's paragraph (`format_paragraph` with find its first words, border sides "top", line "solid", width 1.5, color "#BFBFBF", gap_mm 2.5 so that the line stands clear of the words; space_before does not do that, a top line keeps to the words whatever the space above them. The empty lines above it hold the line, so keep at least one there). An empty paragraph cannot be found to be formatted, so the rule goes on the line itself;
  - when the head of a department signs for the head of the school (전결) and the user says so, a line on the right: `전결 2026. ○○. ○○.`;
  - the sign-off line: each signer's position and name side by side, in the order they sign, the drafter first and the one who decides last, several spaces between them: `교사 ○○○      교무부장 ○○○      교감 ○○○      교장 ○○○`. Write the positions the user gave; one you do not know is `○○`; the names are `○○○` unless the user gave them. A colleague of another department who agrees (협조) goes on the next line after `협조자`: `협조자  ○○부장 ○○○`; with none, the line reads `협조자` alone;
  - then the lines `시행  ○○중학교-○○○○(2026. ○○. ○○.)        접수  (    )`, `우 ○○○○○  ○○  /  ○○` (the postcode, the road-name address and the school's web address, with no labels: `우 06647  서울특별시 서초구 ○○로 12  /  www.○○.○○`) and `전화번호(○○)  전송 번호(○○)  /  ○○@○○  /  공개`, in 9 to 10 pt. The e-mail is the office address the school gave its staff.
  - a letter to many receivers says `수신  수신자 참조` in the head and lists them on a line `수신자  ○○교육지원청교육장(○○과장), …` at the left under the sender in the foot. Each value the user did not give is `○○`; the 공개 구분 is `공개` unless the user says `부분공개` or `비공개`.
- **The head of a letter to parents.** First a table across the page (`insert_table`, look "grid") of one row: the school's name and `가정통신문` large and bold on the left (about 22 pt), and on the right in small type (9 pt) the lines `제 ○○ 호`, `발행일 2026. ○○. ○○.`, `담당 ○○부`, `☎ ○○`. A school motto or education goal goes in only when the user gives it. The letter ends with the date centred (`2026. ○. ○.`) and `○○학교장` centred and bold under it; the seal (직인) is printed by the school, so leave it out.

## 8. Check before you answer (required)

Read the document once with `read_document` (and `read_table` for each table) and go through this list. Fix what fails, then answer.

- Every part the kind needs is there, in order; nothing is padded. A draft or a letter has its 두문 (with the `(경유)` line) and 결문 (unless the user drafts in K-에듀파인 and wants the body only), and a letter to parents its head table, date and sender.
- A draft's 결문 is lines of text (sender, grey rule, sign-off line, 협조자, 시행·접수, 우·주소, 전화·전송·공개), not a table; item 1 is `1. 관련: …`, written as title (number, date), with `○○` where the user gave no ground, and the matter starts at `2.`.
- Each item level is indented by the spaces typed in front of its mark alone (no left margin in its style), and a long item's second line starts under the first letter of its words.
- Every date, time, place, name and sum is in the user's material or is `○○`.
- Each day of the week is the right one for its date; each date exists.
- Times are on the 24-hour clock with a colon, an hour under ten with its zero (`09:00`); spans use `~` with no spaces.
- Item 1 names each ground by number (date) and 「title」, oldest first; no `-오-` (`하오니`, `드리오니`) anywhere; `아래와 같이` before items right under it.
- A budget table has 비고 only when some row notes something, and its 합계 row first for a planned budget, last for sums spent.
- Each sum has its commas, and in the body its words in brackets agree with the figure.
- In each budget table, quantity × unit price is the amount in every row, and each subtotal and the total add up.
- The attachment list and the `[붙임 n]` pages at the back match in number, order and name.
- The end mark is where this kind wants it, two half-width spaces after the last character, or absent where this kind has none.
- The item levels follow one scheme with no skipped level, and no level holds a single marked item (a lone `가.`).
- A draft for internal approval does not say `결재하여 주시기 바랍니다`.
- No real person's personal information appears in a form or an example.

In your reply say in a few lines what you wrote and its parts, which `○○` places are left and what belongs in each, which questions you did not ask and what you assumed instead, and that the 문서 점검 panel's 공문 문체·표기 rules can check the dates, sums, budget tables and attachments again after the user edits.
