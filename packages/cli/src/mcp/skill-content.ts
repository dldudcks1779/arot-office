export const MCP_SKILL_FILES = Object.freeze({
  'ieumoffice-hwpx/SKILL.md': `---
name: ieumoffice-hwpx
description: Edit an existing HWPX document with the ieumoffice MCP tools. Read the document and make targeted changes while keeping its formatting, tables, images, form fields, and notes.
---

# Edit an existing HWPX document

1. Read the user-provided file with \`hwp_read\`. If the response is clipped, use \`next_offset\` to read far enough to identify the intended text and its surroundings.
2. Read \`ieumoffice://guide/hwp\` or use the \`guide\` tool for \`hwp\`. Choose the smallest set of operations that makes the requested change. Preserve formatting, tables, pictures, form fields, and notes unless the user explicitly asks to change them.
3. Preview the batch with \`hwp_apply\` and \`dry_run: true\`. When an anchor matches more than once, read the reported locations and specify the intended \`occurrence\` only when the context identifies it. Ask the user if it remains ambiguous.
4. Apply the checked operations with \`hwp_apply\`. Keep the .hwpx format. If the document is open or the output would overwrite an existing file, choose a new output path or ask the user before using \`force\`.
5. Reread the result with \`hwp_read\` and confirm the intended change. Use \`output_url\` for an HTTP result, or the output path when the server uses local paths.

After an atomic failure, correct the batch and retry it only after confirming no file was written. For \`status: "partial"\`, reread the actual result and replan failed and skipped operations. Keep operations that already succeeded out of the retry.
`,
  'ieumoffice-pptx/SKILL.md': `---
name: ieumoffice-pptx
description: Create and review a PPTX presentation with the ieumoffice MCP tools. Use a single build for short, concrete decks and a staged outline and page workflow for longer or design-sensitive presentations.
---

# Create and review a PPTX presentation

Use \`create_pptx\` for a short deck with concrete content. For a longer or design-sensitive presentation, use the staged tools.

1. Read \`ieumoffice://guide/slides/design\` and \`ieumoffice://guide/slides/spec\`, or request \`slides design\` and \`slides spec\` with \`guide\`. Choose the style before writing the outline.
2. Call \`deck_start\` with a style sheet and an outline. Correct any outline errors before writing pages.
3. Call \`deck_page\` once for each page, in outline order. Match the outline entry and fix its audit, outline, and palette findings before moving on.
4. Call \`deck_build\` after all pages pass their checks.

For the 2026-07-28 HTTP connection, give \`deck_start\` a work name and use its returned \`detail.deck\` as \`dir\` for each later staged call. Keep the work number private. A client that meets the server's authentication requirements and knows the number can continue the work. On stdio and older HTTP connections, use the deck folder as \`dir\`.

For either build route, inspect the rendered pages with \`slides_render\` and check layout findings with \`slides_audit\`. Use the returned \`output_url\` for HTTP results, or the output path when the server uses local paths. For a staged deck, repair only the affected page with \`deck_replace\`, then review the result again.

To edit an existing deck, use \`slides_read\`, consult the slide operations guide, and preview targeted changes with \`slides_apply\` and \`dry_run: true\`. If an atomic attempt failed and no file was written, correct the batch and retry it. For \`status: "partial"\`, reread the actual result and replan failed and skipped operations. Keep operations that already succeeded out of the retry. Ask before using \`force\` to overwrite a protected file.
`,
})
