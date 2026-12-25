# drawio-design: Drawing Editorial Diagrams in the Diagram Editor

In this window you cannot run Python scripts (`scripts/*.py`) or write files directly. Work on the open diagram using `read_diagram` and `apply_diagram_ops` (which runs `insert_mermaid`, `add_shape`, `add_edge`, `update`, `delete`, `add_page`, `rename_page`, `delete_page`). You can read any reference file in this skill folder with `read_skill_file` (for example `references/semantic-patterns.md`, `references/layout-budget.md`, `references/style-guide.md`, or `references/type-architecture.md`).

---

## 1. Philosophy (Delete Before Adding)

- **The highest-quality move is usually deletion.** Every shape represents one distinct idea; two things that always travel together are one shape.
- Every connector carries information. If the relationship is obvious from position, drop the line.
- **One editorial accent, not a rainbow.** Reserve `accent` for 1–2 focal nodes per diagram. Everything else stays neutral (`paper`, `ink`, `muted`, `soft`).
- **Target density: 4/10.** Keep each page to at most **9 primary nodes** and **12 arrows**. Past that budget, split into an overview page and detail pages with `add_page`.
- Do not draw when prose or a table is clearer. Use only facts and names from the user's material; state any assumptions briefly.

---

## 2. Choose Semantic Pattern, Then Visual Type

When behavior, state, enforcement, or risk carries the meaning, read `references/semantic-patterns.md` with `read_skill_file` first. Then choose the visual type:

| Question / Story | Visual type | How to draw here | Reference (`read_skill_file`) |
| --- | --- | --- | --- |
| Decision logic with branches | Flowchart | `insert_mermaid` (`flowchart TD`) | `references/type-flowchart.md` |
| Time-ordered messages between actors | Sequence | `insert_mermaid` (`sequenceDiagram`) | `references/type-sequence.md` |
| States, transitions, guards | State machine | `insert_mermaid` (`stateDiagram-v2`) | `references/type-state.md` |
| Entities, fields, relationships | ER / data model | `insert_mermaid` (`erDiagram`) | `references/type-er.md` |
| Classes, operations, relations | UML class | `insert_mermaid` (`classDiagram`) | `references/type-uml-class.md` |
| Tasks and phases on a timeline | Gantt | `insert_mermaid` (`gantt`) | `references/type-gantt.md` |
| Components + connections, zones, swimlanes, deployment, layered stacks | Architecture / Swimlane / Deployment / Layers | `add_shape` + `add_edge` | `references/type-architecture.md`, `references/type-swimlane.md`, `references/type-deployment.md`, `references/type-layers.md` |
| Hierarchy, org chart, numbered steps, timeline, quadrant, pyramid, loop, journey, service blueprint, fishbone, kanban, dependency graph, data flow, medallion, charts | Any of the 52 types | `add_shape` + `add_edge` (or `insert_mermaid` if it fits) | `references/type-<name>.md` |

Check `references/layout-budget.md` for per-type limits (max lifelines, lanes, entities, layers, columns, cards). One page answers one question.

---

## 3. Mermaid That Converts Cleanly

```
flowchart TD
  start([Request received]) --> check{"Complete?"}
  check -->|Yes| review["Review (2 days)"]
  check -->|No| back[Return to sender]
  back --> start
  review --> done([Approved])
```

- Use plain ASCII ids without spaces (`check`, `step2`). Never use `end` as an id.
- Quote labels containing punctuation or non-ASCII characters: `a["비용 (천원)"]`, `b["A/B test"]`.
- One statement per line; keep labels short (4 words or fewer, ~12 characters in Korean) and single-line.
- Leave out `style`, `classDef`, and theme directives. Apply editorial colours afterward with `update` only if needed.
- A Mermaid drawing comes in as one group holding its shapes and edges; double-clicking it opens the source for editing. If the converter refuses the text, simplify labels/subgraphs and send the call again.

---

## 4. Hand-Placed Editorial Layout (4px Grid & Shapes)

When using `add_shape` and `add_edge`, apply the `drawio-design` layout grammar:

- **4px grid:** Keep `x`, `y`, `width`, and `height` divisible by 4.
  - Default shape (`120 × 60`): `x = 40 + 200 × column`, `y = 40 + 120 × row` (gap: 80 horizontal, 60 vertical — clean and readable).
  - Wider shapes for longer labels (`140`, `160`, `180`, `200`, `240` wide): keep consistent width for shapes of the same kind, and widen columns by `width + 80` (`x = 40 + (width + 80) × column`).
  - Allowed gaps: `20`, `24`, `32`, `40`, `48`, `60`, `80`.
- **One meaning per shape, consistent everywhere:** `rounded` start or end, `rectangle` step or component, `rhombus` decision, `parallelogram` input or output, `hexagon` preparation or process step, `cylinder` data store, `document` document, `cloud` outside system, `actor` person, `note` remark, `text` free label.
- **`shape` and `style` do not merge in `add_shape`:** passing `style` replaces the look of `shape`. Create the shape with `shape` alone, then call `update` with `style` (which merges key-value pairs; `key=;` removes a key).
- **Zones and containers:** add the zone first as a large `rectangle` with an `id`, then place members inside with `parent` set to that id and coordinates relative to the zone's top-left corner (at least 40 inside the edges). Update the zone with `verticalAlign=top;dashed=1;fillColor=none;strokeColor=#bfc0c0;rounded=1;shadow=0;`.
- **Give explicit ids** (`api`, `db`, `auth`) and send shapes before edges in the same `apply_diagram_ops` call (one call = one undo step, all or nothing).

---

## 5. Default Editorial Palette & Connector Rules

Always style with the **light** editorial skin from `references/style-guide.md` (the editor's dark mode automatically adjusts display colors while saved files and exports stay crisp and theme-independent):

| Role / Node treatment | fillColor | strokeColor | Extra style (`update`) |
| --- | --- | --- | --- |
| Default / paper background | `#f5f5f5` | `#2d3142` | `fontColor=#2d3142;shadow=0;` |
| **Focal** (1–2 nodes max) | `#bf4520` | `#bf4520` | `fillOpacity=8;fontColor=#2d3142;strokeWidth=1.5;shadow=0;` |
| Backend / primary component | `#ffffff` | `#2d3142` | `fontColor=#2d3142;shadow=0;` |
| Store / database | `#ececec` | `#4f5d75` | `fontColor=#2d3142;shadow=0;` |
| External system | `#f5f5f5` | `#5a6580` | `fontColor=#2d3142;shadow=0;` |
| Optional / passive | `#f5f5f5` | `#bfc0c0` | `dashed=1;dashPattern=4 3;fontColor=#4f5d75;shadow=0;` |
| Security / boundary | `#bf4520` | `#bf4520` | `fillOpacity=5;dashed=1;dashPattern=4 4;fontColor=#2d3142;shadow=0;` |
| Headline edge (accent) | — | `#bf4520` | `strokeWidth=1.5;edgeStyle=orthogonalEdgeStyle;rounded=1;` |
| External / HTTP edge (link) | — | `#2e5aa8` | `edgeStyle=orthogonalEdgeStyle;rounded=1;` |
| Default edge (muted) | — | `#4f5d75` | `edgeStyle=orthogonalEdgeStyle;rounded=1;` |

**Anti-patterns to avoid:** shadows (`shadow=1`), large corner radii (>10px), rainbow fills, accent on more than 2 nodes, vertical or rotated arrow labels, and identical box weight for every node. Keep edge labels short (≤14 chars) with `labelBackgroundColor=#f5f5f5;`. When multiple edges share a box side, fan their attach points in `update` (`exitX`/`exitY`/`entryX`/`entryY` at `k/(N+1)`). Note: `add_edge` cannot set explicit bend waypoints; order nodes along one clean flow direction so orthogonal lines do not cross boxes.

If more than one node treatment is used, add a compact legend strip along the bottom using small `rectangle` / `text` shapes.

---

## 6. Editing an Existing Diagram

Preserve existing positions, sizes, colours, and wording. Match the existing diagram's style and grid when adding nodes; place new nodes into free space. Do not re-layout the whole page unless asked.

---

## 7. Check before you answer (required)

Call `read_diagram` and check the returned table before replying. Fix what fails, then answer:

- **Budget & clarity:** ≤9 primary nodes and ≤12 arrows on one page (unless the type reference allows more); split into overview + detail with `add_page` if crowded.
- **No overlaps & grid:** sibling boxes do not intersect, stay at least 40 apart (20–48 minimum on tight grids), and top-level coordinates/sizes sit on multiples of 4.
- **No loose shapes:** every shape except notes, legends, titles, zones, and the 0×0 Mermaid group has at least one edge.
- **Decisions answered:** every decision has two or more outgoing edges, each labeled.
- **One direction:** targets sit below (or to the right of) their sources; loops stay aside.
- **Signal & restraint:** at most 1–2 focal `accent` elements, no shadows, consistent shape and size for the same kind, short labels with no clipping, and a bottom legend when treatments differ.
- **Grounded names:** every name matches the user's material; nothing invented.

Reply in one or two sentences stating what the diagram shows, what you assumed, and — after a Mermaid drawing — that double-clicking it opens its source for editing.
