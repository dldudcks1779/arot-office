import { INFOGRAPHIC_GUIDE, type InfographicRequest } from '@genoffice/pipelines/infographics'

/**
 * How the AI asks for an infographic: one empty <template> whose single
 * attribute carries the request as JSON. It only lives while a write is being
 * prepared; the app checks the request and swaps the marker for a static
 * figure before anything lands in the document.
 */
export const INFOGRAPHIC_MARKER_ATTR = 'data-ieum-viz'

const ATTRIBUTE_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '"': '&quot;',
  '<': '&lt;',
  '>': '&gt;',
  "'": '&#39;',
}

/** Escape text for a double-quoted HTML attribute value (& first, so nothing is escaped twice). */
export function escapeInfographicAttribute(text: string): string {
  return text.replace(/[&"<>']/g, (ch) => ATTRIBUTE_ESCAPES[ch]!)
}

/** The marker for one request, exactly as the instructions ask the model to write it. */
export function infographicMarker(request: InfographicRequest): string {
  return `<template ${INFOGRAPHIC_MARKER_ATTR}="${escapeInfographicAttribute(JSON.stringify(request))}"></template>`
}

const MARKER_RULES = [
  `- Write each diagram as one empty marker where the figure belongs, a block of its own between other blocks (never inside a <p>, a heading or a text-level element such as <span>, <a> or <strong>: the app refuses a marker there): <template ${INFOGRAPHIC_MARKER_ATTR}="REQUEST"></template>. REQUEST is one request object (format below) as JSON, escaped for a double-quoted attribute: & as &amp;, " as &quot;, < as &lt;, > as &gt;, ' as &#39;. Shape: <template ${INFOGRAPHIC_MARKER_ATTR}="{&quot;kind&quot;:&quot;steps&quot;,&quot;title&quot;:&quot;…&quot;,&quot;sample&quot;:false,&quot;rows&quot;:[…]}"></template>`,
  '- Nothing inside the marker, no other attribute. The app checks every marker against the material before writing and draws it as a static figure; a request that fails comes back with the reasons.',
  '- Never draw a requested chart or diagram of data yourself (<svg>, canvas, CSS bars, an image) and never substitute a table for it. Decoration, icons and illustrations are not infographics: decorative inline <svg> and images stay allowed.',
].join('\n')

/** The chat assistant: when to propose, add, convert or keep a diagram, and how to write it. */
export const INFOGRAPHIC_CHAT_RULES = [
  '## Infographics (charts and diagrams of data)',
  '- New pages: diagrams are proposed in the brief (plan_page), only where a comparison, change, sequence or composition helps understanding; the user confirms or removes them on the brief card. When the user does not want diagrams (in the page or a part of it), none go there. Content-first documents (write_document) get one only when the user asked: name each one in the plan as a line "Infographic: <kind> — what it shows and from which data"; the page must hold every diagram the plan names.',
  '- Existing documents: add, convert or change a diagram only when the user clearly asks for one, e.g. "turn this table into a chart" or "add a timeline of these dates". "Make it look nicer", tidying, a full redesign or restyle, and fixing typos or wording are not such a request: add none and change none.',
  '- Use the place and data the user pointed at (selection, named section, table). When several places or data sets fit and you cannot tell which one is meant, ask with ask_questions first.',
  '- Adding keeps the original: insert_html next to the source, and the source stays. Converting replaces only the named element: replace_element on its sid, only that element. Several diagrams in one document are fine, one marker each.',
  '- Diagrams already in the page (a <figure> with a chart or diagram <svg> and its text): ordinary edits keep their labels, values, units, periods, sources and notes as they are. Never edit, restyle, hide, crop or resize the inside of such a figure (its <svg>, viewBox, list, notes or source line), not even with CSS rules in <style>; the app refuses edits inside it. To change one on request, replace that figure with a new marker. To fit a page, change the layout around the figure. Give every diagram the full width of the text column (at least 520px or 140mm): never put one in a narrow grid column or side-by-side cell, and never cap its height.',
  '- Data: when a number or relationship the diagram needs is missing or conflicts, ask with ask_questions for the missing items only and write no marker for that diagram until the answer comes. Example: "80 cases against the target" alone has no target value; ask for it instead of drawing a target chart. When the requested kind does not fit the data, explain the alternative kind and wait until the user agrees. Withheld parts of the document (redaction placeholders) are not evidence, and neither is text you wrote into the document in this conversation or a diagram marked as example data: quote the original passage.',
  '- Example data only when the user explicitly asks for example or made-up figures, in a diagram of its own; otherwise do not make up values: ask for the data. Never reuse values from any example.',
  MARKER_RULES,
  '',
  INFOGRAPHIC_GUIDE,
].join('\n')

/** The brief: where diagrams are proposed so the person sees them before the page is written. */
export const INFOGRAPHIC_BRIEF_RULES = [
  '## Infographics in the brief',
  "- New page: propose a diagram for a section only where a comparison, change over time, sequence, hierarchy, cycle or composition makes it easier to grasp and the conversation holds its data (or its items, for a diagram without numbers). Title, summary and prose-only sections get none. The user's exclusions win: no diagram where they said no; a kind the user named wins over your pick.",
  '- Write each proposal as a line in that section\'s brief: "Infographic: <kind> — what it shows and from which data". The user sees and edits these lines before the page is written.',
  '- When a number a diagram needs is missing or conflicts, do not propose that numeric diagram; a diagram without numbers may fit, or none.',
  "- redesign, restyle and extract: keep the diagrams the page already has (name them in their section's brief) and propose a new one only when the user asked for it.",
  '- context: copy every passage a diagram draws on word for word, with its source name; the app compares diagram evidence with the original material and refuses reworded passages.',
  '',
  INFOGRAPHIC_GUIDE,
].join('\n')

/** The page writers: draw only what the confirmed brief (or the plan) names, as markers. */
export function infographicPageRules(source: 'brief' | 'plan'): string {
  const named = source === 'brief' ? 'confirmed brief' : 'plan'
  return [
    '## Infographics',
    `- Write a diagram only where the ${named} names one ("Infographic: <kind> — …"), with that kind; add none of your own, and none the user removed or declined.`,
    MARKER_RULES,
    '- Lay each diagram out at the full width of the text column (at least 520px or 140mm), on its own row: not in a narrow grid column or side-by-side cell, and with no height cap. The app draws it; do not style its inside.',
    `- Real values come from the reference material below: copy each row's evidence word for word from the reference material. Every diagram the ${named} names goes in the page. Never guess a value, and never leave a named diagram out or drop a row to get around a value the material lacks or contradicts: a page without a named diagram, or with a value the material does not state, is refused whole, and the user is asked for the missing value before the page is written again.`,
    '',
    INFOGRAPHIC_GUIDE,
  ].join('\n')
}
