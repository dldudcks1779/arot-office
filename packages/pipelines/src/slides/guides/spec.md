# Deck spec for `ieumoffice create --type pptx --spec`

The designed-deck path (`ieumoffice guide slides design`) keeps one page per file:

```
deck/pages/01.json   { "title": "The 40% squeeze", "type": "cover", "layout": "cover_typography_hero", "background": "#0E1A2B", "elements": [ ... ] }
deck/pages/02.json   { "title": "Where the margin went", "type": "content", "layout": "three_column_cards", "background": "#FFFFFF", "elements": [ ... ] }
```

`title`, `type` and `layout` echo the page's outline entry; the builder ignores them, the checks compare them. `ieumoffice slides check deck/pages/01.json` builds and audits one file, then checks it against `outline.json` and `style.md` (looked up beside the file and one folder up, or `--outline <file>`): file `NN.json` is outline entry `pages[N-1]`; an echoed field that disagrees or placeholder copy exits 1, a missing title or a planned photo without an image is a warning, and colors the style sheet does not name are listed in `detail.style.offPalette`. `ieumoffice create --type pptx --spec deck/pages [--outline deck/outline.json] --out deck.pptx` takes every `*.json` in the folder in name order (`01`, `02`, … `10`), one slide each, runs the same checks on every file and refuses to build when the page count differs from the outline or a page disagrees with its entry. `ieumoffice slides replace deck.pptx --slide n --spec deck/pages/NN.json` rebuilds slide n from its file after checking it against entry n.

`--spec` also accepts one file holding the whole deck, `{ "pages": [ {...}, {...} ] }`, a bare array of pages, or a single page object. Up to 60 pages. Every page becomes one 16:9 slide; the canvas is **1280 × 720 px**, origin top-left, all `x` `y` `w` `h` integers in px. Elements paint in array order (first = bottom). Colors are `#RRGGBB` or `#RRGGBBAA` (`AA` alpha, `00` transparent).

## Outline

`deck/outline.json` is the plan the pages are written from; `ieumoffice slides check` validates it:

```json
{
  "topic": "Regional logistics review 2024",
  "core_hook": "Margins fell 40% while volume grew",
  "pages": [
    {
      "title": "The 40% squeeze",
      "type": "cover",
      "layout": "cover_typography_hero",
      "brief": "Main title, subtitle with the period, presenter line; dark background from the style sheet.",
      "image_queries": []
    },
    {
      "title": "Where the margin went",
      "type": "content",
      "layout": "three_column_cards",
      "brief": "Three cards: fuel +31%, wages +18%, spot rates -22% (2024 vs 2022), one source line each.",
      "image_queries": ["container port cranes at dawn"]
    }
  ]
}
```

`type` is `cover`, `content`, `data` or `closing`; `layout` is one of that type's variants from the design guide's layout library. `image_queries` holds an English scene query per photo slot or a ready `http(s)` URL; `[]` for a page without photos. Errors from the check: unknown type or layout, missing title, brief, core hook or image_queries entries, placeholder copy (`XX%`, `lorem`, `TBD`), a content or data layout repeated on consecutive pages. Warnings: a thin brief, a non-English query, fewer than three layout variants across the body pages, a first page that is not a cover, a last page that is not a closing page.

## Element types

**Shape**

```json
{
  "type": "shape",
  "shape": "roundRect",
  "x": 80,
  "y": 120,
  "w": 360,
  "h": 200,
  "fill": "#1F3A5F",
  "stroke": { "color": "#FFFFFF", "widthPt": 1 },
  "valign": "middle",
  "paragraphs": [
    { "align": "center", "runs": [{ "text": "Label", "sizePt": 14, "color": "#FFFFFF" }] }
  ]
}
```

`shape` is one of `rect`, `roundRect`, `ellipse`, `triangle`, `rightArrow`, `leftArrow`, `upArrow`, `downArrow`, `chevron`, `diamond`, `parallelogram`, `trapezoid`, `hexagon`, `pentagon`, `pie`, `donut`, `star5`, `heart`, `cloud`, `line`, `lineArrow`. `line` and `lineArrow` draw the diagonal of their box from top-left to bottom-right and need a `stroke`; add `"flipV": true` to draw it from bottom-left to top-right instead, or `"flipH": true` to mirror it horizontally; a horizontal rule is a box with `h: 1`. The two flags mirror any shape — a `rightArrow` with `"flipH": true` points left. A shape needs a `fill` or a `stroke` (or both). `paragraphs` is optional label text, vertically centered unless `valign` says otherwise.

**Text**

```json
{
  "type": "text",
  "x": 80,
  "y": 60,
  "w": 800,
  "h": 90,
  "valign": "top",
  "paragraphs": [
    {
      "align": "left",
      "lineSpacingPct": 110,
      "spaceAfterPt": 6,
      "bullet": false,
      "runs": [
        {
          "text": "Headline",
          "sizePt": 36,
          "bold": true,
          "color": "#0E1A2B",
          "font": "Helvetica Neue"
        }
      ]
    }
  ]
}
```

Run fields: `text` (required), `sizePt` (6 to 400), `bold`, `italic`, `color`, `font`, `letterSpacingPt` (tracking, -20 to 40; tighten big titles slightly, open up small capital labels). Paragraph fields: `runs` (required), `align` (`left` `center` `right` `justify`), `lineSpacingPct` (60 to 300), `spaceBeforePt` and `spaceAfterPt` (0 to 96), `bullet` (true = a • bullet with a hanging indent). A paragraph may mix runs of different size, weight and color (a big number run beside a small unit run). Text boxes have zero inner padding and wrap at their width; the builder measures every plain text box and grows it downwards when the content is taller (it never shrinks a box).

**Image**

```json
{ "type": "image", "url": "./assets/hero.jpg", "x": 660, "y": 80, "w": 540, "h": 560 }
```

`url` is a local file path (absolute, or relative to the current directory and then to the spec file's folder), a `data:` URL, or an `http(s)` URL that ieumoffice downloads. The image is center-cropped to fill its box (object-fit: cover), so give the box roughly the picture's aspect ratio: a box that keeps less than half of the picture (a portrait product shot in a flat strip) lands but is reported as a warning. Up to 8 images per page. An image that cannot be read is dropped and listed in `detail.imageFailures`.

**Table**

```json
{
  "type": "table",
  "x": 72,
  "y": 184,
  "w": 1136,
  "h": 220,
  "colWidths": [420, 358, 358],
  "rowHeights": [60, 80, 80],
  "font": "Pretendard",
  "sizePt": 20,
  "color": "#1A1A1A",
  "padX": 20,
  "header": { "fill": "#1B3A5C", "color": "#FFFFFF", "bold": true },
  "bandFill": "#F3F4F6",
  "rule": { "color": "#6B728040", "widthPt": 0.75, "where": "bottom" },
  "rows": [
    ["Item", "Before", "After"],
    ["Visitors", "210", { "text": "268", "bold": true, "color": "#1B3A5C" }],
    ["Loans", "145", "190"]
  ]
}
```

Becomes a native PowerPoint table. `rows` (required) holds up to 20 rows of up to 12 cells. A cell is a string, or an object with `text` (or full `paragraphs`) and its own run fields, `align`, `fill` and `valign`. `font`, `sizePt`, `color`, `bold`, `align`, `lineSpacingPct` and `valign` (`middle` by default) on the table are the defaults for every cell. `header` marks and styles the first row, `bandFill` tints every second body row, and `rule` draws a line under every row (`"where": "all"`, the default) or only under the last (`"bottom"`). `colWidths` and `rowHeights` are scaled to `w` and `h`; leave `w` or `h` out to use their sums, or the lists out for equal tracks. `padX` is the left and right cell padding in px (0 to 80, 12 by default). A row grows when its text needs more height. There are no merged cells. Up to 4 tables per page.

## Editable effects

Each effect is optional. Keep the page within the canvas after rotation, and use effects that the chosen design calls for.

- `background` and shape `fill` accept a hex color, a linear gradient, or a path gradient. Linear example: `{"kind":"linear","angleDeg":45,"stops":[{"offset":0,"color":"#11223380"},{"offset":1,"color":"#445566"}]}`. Use 2–32 stops in ascending offset order between 0 and 1. Angles are clockwise degrees from -360 to 360.
- Path gradient: `{"kind":"path","path":"circle","stops":[...]}`. The path is `circle`, `rect`, or `shape`. Optional `focus` holds `left`, `top`, `right`, and `bottom` insets from 0 to 1. Omit it for a centered focus.
- Shape `fill` also accepts `{"kind":"pattern","preset":"weave","foreground":"#112233","background":"#FFFFFF"}`. Presets are `divot`, `ltHorz`, `narHorz`, `smConfetti`, `weave`, and `ltUpDiag`.
- `stroke` keeps `color` and `widthPt`. Its optional `gradient` is a linear gradient that takes precedence over the solid color. Optional `dash` is `solid`, `sysDot`, `sysDash`, `dash`, `dashDot`, `lgDash`, `lgDashDot`, or `lgDashDotDot`.
- The optional shape `rotationDeg` uses clockwise degrees from -360 to 360. For an editable freeform path, add `geometry: {"width":100,"height":100,"commands":[{"op":"M","points":[0,0]},{"op":"L","points":[100,100]}]}`. The width and height define a positive local coordinate space. Start with `M`. Use up to 128 commands with 2 points for `M` or `L`, 6 for `C`, 4 for `Q`, and none for `Z`. Each number must lie within the corresponding width or height.
- Optional shape `effects` can contain `outerShadow: {"color":"#00000080","blurPx":8,"distancePx":12,"angleDeg":45}` and `glow: {"color":"#34567880","radiusPx":6}`. Lengths are 0–128 px, and the shadow angle is -360 to 360 degrees.
- Optional run `gradient` overrides its solid `color` with a linear gradient. Fill, stroke, gradient-stop, outer-shadow, and glow colors accept `#RRGGBBAA`. Keep a plain run color in `#RRGGBB`.

Invalid optional effects are omitted with a validation warning. If an invalid optional fill was the only paint on a shape with readable text, the shape and its text still land. All effect colors, including the two pattern colors and gradient stops, are counted in the palette by RGB.

## Validation

Elements missing numeric geometry, lying fully outside the canvas, or of an unknown type are dropped with a warning; boxes that stick out are clamped to the canvas, except a shape without text, which may bleed past the edge (the slide clips it; up to four canvas widths across). Text elements without any text and shapes without fill or stroke are dropped. Two text boxes on one page with identical or near-identical text (a subtitle restating the chart caption) are kept but warned about, as is an image box that crops away more than half of its picture. A page with no surviving element fails; the deck fails only when no page survives. Everything dropped or warned about is reported in `detail.issues` per page. Up to 48 elements per page.

## After building

Elements get durable ids (`e_*`) and slides `s_<n>`; `ieumoffice slides read deck.pptx --json` lists them for follow-up `ieumoffice slides apply` ops. `ieumoffice slides audit` reports out-of-bounds, text overflow and overlap per slide with the same ids; `ieumoffice slides render` writes one PNG per slide for visual review; `ieumoffice slides replace --slide n --spec <page.json>` swaps one slide for a rebuilt page (its element ids are new).
