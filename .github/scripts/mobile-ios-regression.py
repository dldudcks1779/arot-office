"""iOS Simulator UI regression cases driven by the workflow's existing Web Inspector client."""
import hashlib
import json
import re
import runpy
import shutil
import subprocess
import sys
import time
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

REPO = Path(__file__).resolve().parents[2]
FOLDER = "iOS Regression"
TOKEN = "ioswordqa1129"
FIXTURES = {
    "word": ("notice.docx", "docx", "packages/docx2hwp/tests/fixtures/notice.docx"),
    "hangul": ("ios-hangul.hwpx", "hwpx", "apps/hwp/tests/fixtures/single-line-record-paragraph.hwpx"),
    "pdf": ("ios-text.pdf", "pdf", "apps/pdf/tests/fixtures/plain-sample.pdf"),
    "sheets": (
        "ios-filter.xlsx", "xlsx",
        "apps/mobile/src-tauri/src/sheets/engine-lib/tests/fixtures/crypto/small.xlsx",
    ),
    "hwp-table": ("ios-hwp-table.hwpx", "hwpx", "apps/hwp/tests/fixtures/generated-form-tables.hwpx"),
    # A PowerPoint-made deck without speaker notes: V8 adds the first note.
    "pptx": ("ios-deck.pptx", "pptx", "packages/pptx-engine/tests/fixtures/01_standard_business.pptx"),
}

SYNTHETIC_FIXTURES = {
    "markdown": (
        "ios-notes.md",
        "md",
        "# Ieum iOS Keyboard Test\n\nFirst paragraph for tapping.\nSecond paragraph below.\n",
    ),
    "html": (
        "ios-sample.html",
        "html",
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>Sample</title></head>"
        "<body style=\"font-family:sans-serif;padding:24px\">"
        "<h1>IeumOffice HTML</h1>"
        "<p>First paragraph</p>"
        "<p>Second paragraph</p>"
        "</body></html>\n",
    ),
}

INCOMING_PROBE_NAME = "incoming-probe.hwpx"


class SkipCase(Exception):
    """Raised when a v2 feature or simulator capability is not available in this build."""


def choose_device(devices):
    candidates = [
        (runtime, device["name"], device["udid"])
        for runtime, entries in devices["devices"].items() if ".iOS-" in runtime
        for device in entries if device.get("isAvailable") and "iPhone" in device["name"]
    ]
    if not candidates:
        raise RuntimeError("No available iPhone simulators")
    def score(candidate):
        runtime, name, _ = candidate
        version = tuple(int(piece) for piece in runtime.rsplit(".iOS-", 1)[-1].split("-") if piece.isdigit())
        return (version, "SE" not in name, "mini" not in name, "Pro" in name, name)
    return max(candidates, key=score)


def seed(container, bundle):
    directory = container / "Documents" / FOLDER
    directory.mkdir(parents=True, exist_ok=True)
    recents = []
    offset = 0
    for key, (name, format, source) in FIXTURES.items():
        file = directory / name
        shutil.copyfile(REPO / source, file)
        recents.append({
            "id": f"regression-{key}",
            "doc_key": hashlib.sha1(file.as_uri().encode()).hexdigest()[:16],
            "uri": file.as_uri(),
            "name": name,
            "format": format,
            "opened_at": int(time.time() * 1000) - offset * 60_000,
        })
        offset += 1
    for key, (name, format, text) in SYNTHETIC_FIXTURES.items():
        file = directory / name
        file.write_text(text, encoding="utf-8")
        recents.append({
            "id": f"regression-{key}",
            "doc_key": hashlib.sha1(file.as_uri().encode()).hexdigest()[:16],
            "uri": file.as_uri(),
            "name": name,
            "format": format,
            "opened_at": int(time.time() * 1000) - offset * 60_000,
        })
        offset += 1
    # Standalone file outside recent.json to probe iOS "Open from another app" URL routing.
    incoming_dir = container / "Documents" / "IncomingProbe"
    incoming_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(REPO / FIXTURES["hangul"][2], incoming_dir / INCOMING_PROBE_NAME)
    settings = {
        "lang": "ko", "theme": "light", "aiEnabled": False, "firstRunDone": True,
        "lastSeenVersion": "0.1.0", "editorsOff": [],
        "tipsSeen": ["editButton", "flowView", "firstEdit", "firstKeyboard"],
    }
    support = container / "Library" / "Application Support"
    for path in (support, support / bundle):
        path.mkdir(parents=True, exist_ok=True)
        (path / "recent.json").write_text(json.dumps(recents), encoding="utf-8")
        (path / "prefs.json").write_text(json.dumps(settings), encoding="utf-8")


class Probe:
    def __init__(self, h, inspector, container, case):
        self.h = h
        self.inspector = inspector
        self.container = container
        self.case = case
        self.shots = []
        self.evidence = {}
        self.udid = h["udid"]

    def evaluate(self, js):
        return self.inspector.eval_js(js, timeout_s=7)

    def wait(self, description, predicate, seconds=24):
        deadline = time.monotonic() + seconds
        last = None
        while time.monotonic() < deadline:
            try:
                last = predicate()
                if last:
                    return last
            except Exception as error:
                last = repr(error)
            time.sleep(0.45)
        raise AssertionError(f"{description}; last={last!r}")

    def point(self, selector):
        return self.evaluate(f"""(() => {{
          const w = visualViewport;
          const el = Array.from(document.querySelectorAll({json.dumps(selector)})).find(e => {{
            const r = e.getBoundingClientRect();
            const s = getComputedStyle(e);
            return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
              && r.right > 0 && r.left < innerWidth && r.bottom > 0
              && r.top < (w ? w.height + w.offsetTop : innerHeight);
          }});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {{
            x:(Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2,
            y:(Math.max(r.top, 0) + Math.min(r.bottom, w ? w.height + w.offsetTop : innerHeight)) / 2,
            text:el.innerText || ''
          }};
        }})()""")

    def see(self, selector, seconds=24):
        return self.wait(f"Missing visible {selector}", lambda: self.point(selector), seconds)

    def axe(self, *args):
        rc, out, err = self.h["run_cmd"](["axe", *args, "--udid", self.udid], timeout=22)
        if rc:
            raise RuntimeError(f"AXe {args[0]} failed: {(err or out).strip()}")
        return out

    def tap(self, point):
        self.axe("tap", "-x", str(round(point["x"])), "-y", str(round(point["y"])))

    def click(self, selector):
        self.tap(self.see(selector))

    def trace_touch(self, frame=False):
        self.evaluate(f"""(() => {{
          window.__qaTouchEvents = [];
          const observed = {str(frame).lower()}
            ? [...document.querySelectorAll('iframe')].find(f => f.src.includes('/studio/') && !f.closest('[data-hidden="true"]'))?.contentDocument
            : document;
          if (!observed) return;
          const kinds = ['pointerdown','pointerup','pointercancel','touchstart','touchend','touchcancel','contextmenu'];
          for (const kind of kinds) observed.addEventListener(kind, e => {{
            const contact = e.changedTouches?.[0] ?? e;
            window.__qaTouchEvents.push({{
              type: kind, pointer: e.pointerType, x: contact.clientX, y: contact.clientY,
              target: e.target?.id || e.target?.className || e.target?.nodeName, at: performance.now()
            }});
          }}, {{capture:true, passive:true}});
        }})()""")

    def touch_evidence(self):
        self.evidence["touchEvents"] = self.evaluate("window.__qaTouchEvents || []")

    def hold(self, point):
        self.axe("tap", "-x", str(round(point["x"])), "-y", str(round(point["y"])), "--hold", "1.2")

    def long_press(self, point, capture=None):
        coords = ["touch", "-x", str(round(point["x"])), "-y", str(round(point["y"])), "--down", "--up"]
        if not capture:
            self.axe(*coords, "--delay", "1.0")
            return
        with subprocess.Popen(
            ["axe", *coords, "--delay", "2.8", "--udid", self.udid],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        ) as touch:
            try:
                time.sleep(1.55)
                self.shot(capture)
            finally:
                try:
                    _, error = touch.communicate(timeout=20)
                except subprocess.TimeoutExpired:
                    touch.kill()
                    touch.communicate()
                    raise RuntimeError("AXe long press timed out")
        if touch.returncode:
            raise RuntimeError(f"AXe long press failed: {error.strip()}")

    def shot(self, stage):
        result = self.h["screenshot"](f"{self.case}-{stage}.png")
        self.shots.append(result)
        return result

    def native(self, stage):
        _, out, err = self.h["run_cmd"](["axe", "describe-ui", "--udid", self.udid], timeout=15)
        (self.h["logs_dir"] / f"ax-{self.case}-{stage}.json").write_text(out or err, encoding="utf-8")
        try:
            nodes = self.h["flatten_ax_nodes"](json.loads(out))
        except (ValueError, TypeError):
            return []
        return [str(node.get("label") or node.get("title") or "") for node in nodes]

    def open(self, kind):
        self.see('[data-testid="mobile-home-screen"]')
        selector = f'[data-testid="home-file-row-open-recent:regression-{kind}"]'
        name = FIXTURES[kind][0] if kind in FIXTURES else SYNTHETIC_FIXTURES[kind][0]
        def locate():
            return self.evaluate(f"""(() => {{
              const byId = document.querySelector({json.dumps(selector)});
              const byName = [...document.querySelectorAll('button[data-testid^="home-file-row-open-"]')]
                .find(e => (e.innerText || '').includes({json.dumps(name)}));
              const el = byId || byName;
              if (!el) return null;
              let r = el.getBoundingClientRect();
              const w = window.visualViewport;
              const maxY = (w ? w.height + w.offsetTop : innerHeight) - 72;
              if (r.top < 80 || r.bottom > maxY) {{
                el.scrollIntoView({{block:'center'}});
                r = el.getBoundingClientRect();
              }}
              if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= maxY) return null;
              return {{
                x: (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2,
                y: (Math.max(r.top, 0) + Math.min(r.bottom, maxY)) / 2,
              }};
            }})()""")
        for _ in range(2):
            point = self.wait(f"Missing visible recent row for {name}", locate, 24)
            self.tap(point)
            # If cold-start AXe tap jitter accidentally entered Home multi-select, exit and retry once.
            time.sleep(0.35)
            opened = self.evaluate("""(() => {
              if (document.querySelector('[data-testid="editor-header"]')) return 'editor';
              if (document.querySelector('[data-testid="home-act-selection-close"]')) return 'select';
              return '';
            })()""")
            if opened == 'select':
                self.click('[data-testid="home-act-selection-close"]')
                time.sleep(0.35)
                continue
            break
        self.see('[data-testid="editor-header"]', 40)


def docx_content(path):
    with ZipFile(path) as document:
        xml = ElementTree.fromstring(document.read("word/document.xml"))
        return "".join(part.text or "" for part in xml.iter() if part.tag.endswith("}t"))


def word(p):
    p.open("word")
    reader = '[data-testid="docx-read-view"]'
    p.wait(
        "Missing visible Word page or reading view",
        lambda: p.point(reader) or p.point('[data-testid="docx-page-view"]'),
        35,
    )
    if not p.point(reader) and p.point('[data-testid="view-tool-flowView"]'):
        p.click('[data-testid="view-tool-flowView"]')
    p.see(reader, 35)
    p.shot("01-read")
    original = p.container / "Documents" / FOLDER / FIXTURES["word"][0]
    old_hash = hashlib.sha256(original.read_bytes()).hexdigest()
    p.click('[data-testid="editor-mode-toggle"]')
    editor = '.m-docx-flow-editor .ProseMirror[contenteditable="true"]'
    p.see(editor)
    p.tap(p.wait("No editable Word paragraph with a measurable caret target", lambda: p.evaluate("""(() => {
      const root = document.querySelector('.m-docx-flow-editor .ProseMirror[contenteditable="true"]');
      if (!root) return null;
      for (const paragraph of root.querySelectorAll('p, h1, h2, h3')) {
        const r = paragraph.getBoundingClientRect();
        if (paragraph.innerText.trim() && r.top > 90 && r.bottom < innerHeight - 90)
          return {x:r.left + Math.min(r.width/2, 36), y:r.top + r.height/2};
      }
      return null;
    })()""")))
    def keyboard_geometry():
        return p.evaluate("""(() => {
          const bar = (
            document.querySelector('.docx-toolbar .ds-edit-bar')
            || document.querySelector('.docx-toolbar')
          )?.getBoundingClientRect();
          const viewport = visualViewport;
          return {innerHeight, viewportHeight:viewport?.height, offsetTop:viewport?.offsetTop,
            keyboardInset:parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--m-kb')),
            toolbarTop:bar?.top, toolbarBottom:bar?.bottom};
        })()""")
    time.sleep(1.0)
    before_input = keyboard_geometry()
    p.evidence["keyboardBeforeTyping"] = before_input
    p.shot("02-focus-keyboard")
    p.axe("type", TOKEN)
    p.wait("AXe text did not reach the Word editor", lambda: p.evaluate(
        f"document.querySelector({json.dumps(editor)})?.innerText.includes({json.dumps(TOKEN)})"
    ), 14)
    after_input = keyboard_geometry()
    p.evidence["keyboardAfterTyping"] = after_input
    p.evidence["keyboardAx"] = [x for x in p.native("keyboard") if re.search("keyboard|키보드", x, re.I)]
    p.shot("02-edit-keyboard")
    keyboard = max(
        [before_input, after_input],
        key=lambda sample: (sample.get("keyboardInset") or 0),
    )
    viewport_bottom = (keyboard.get("viewportHeight") or 0) + (keyboard.get("offsetTop") or 0)
    toolbar_bottom = keyboard.get("toolbarBottom")
    inset = keyboard.get("keyboardInset") or 0
    keyboard_ok = (
        inset > 0 and toolbar_bottom is not None and -4 <= viewport_bottom - toolbar_bottom <= 44
    )
    p.evidence["toolbarAboveKeyboard"] = keyboard_ok
    p.evidence["keyboardSurface"] = "software" if inset >= 140 else ("accessory" if inset else "none")
    p.click('[data-testid="editor-mode-toggle"]')
    finished = '[data-mode="view"] [data-testid="docx-workspace"] .m-docx-flow-editor .ProseMirror[contenteditable="false"]'
    p.wait("Word did not return to reading mode with the typed text after Done", lambda: p.evaluate(
        f"document.querySelector({json.dumps(finished)})?.innerText.includes({json.dumps(TOKEN)})"
    ), 45)
    p.shot("03-saved")
    saved_hash = hashlib.sha256(original.read_bytes()).hexdigest()
    with ZipFile(REPO / FIXTURES["word"][2]) as before, ZipFile(original) as after:
        old_parts = {part.filename for part in before.infolist() if not part.is_dir()}
        new_parts = {part.filename for part in after.infolist() if not part.is_dir()}
        changed = [
            name for name in sorted(old_parts | new_parts)
            if name not in old_parts or name not in new_parts or before.read(name) != after.read(name)
        ]
    p.evidence.update(oldSha256=old_hash, savedSha256=saved_hash, changedParts=changed)
    assert saved_hash != old_hash and TOKEN in docx_content(original), "The actual DOCX did not contain the typed text"
    assert set(changed) <= {"word/document.xml", "docProps/core.xml"}, f"Unexpected saved parts: {changed}"
    p.click('[data-testid="editor-back-btn"]')
    p.open("word")
    p.wait("Reopened Word document did not display the saved text", lambda: p.evaluate(
        f"document.querySelector({json.dumps(reader)})?.innerText.includes({json.dumps(TOKEN)})"
    ), 38)
    p.shot("04-reopened")
    p.evidence["savedAndReopened"] = True
    assert keyboard_ok, f"Word toolbar/keyboard geometry not confirmed: {keyboard}"


def hangul(p):
    p.open("hangul")
    if p.point('[data-testid="view-tool-pageView"]'):
        p.click('[data-testid="view-tool-pageView"]')
    ready = p.h["wait_hwp_page_ready"](p.inspector, timeout_s=35)
    assert ready["ok"], f"Hangul Studio canvas did not render: {ready}"
    # Canvas size is reported before the first painted text. Scan the single-paragraph
    # fixture's inner body for dark rows, excluding the paper's crop lines.
    try:
        point = p.wait("Hangul canvas did not paint its first body line", lambda: p.evaluate("""(() => {
          const f = [...document.querySelectorAll('iframe')].find(
            f => f.src.includes('/studio/') && !f.closest('[data-hidden="true"]'));
          const d = f?.contentDocument;
          const canvas = d?.querySelector('canvas.document-page-canvas') ?? d?.querySelector('canvas');
          if (!f || !canvas || !d.documentElement.dataset.ieumMobileTextSelection) return null;
          const context = canvas.getContext('2d');
          if (!context || !canvas.width || !canvas.height) return null;
          const x0 = Math.round(canvas.width * .18), y0 = Math.round(canvas.height * .055);
          const w = Math.round(canvas.width * .44), h = Math.round(canvas.height * .20);
          const pixels = context.getImageData(x0, y0, w, h).data;
          const rows = [];
          for (let y = 0; y < h; y++) {
            let count = 0;
            for (let x = 0; x < w; x += 2) {
              const i = (y*w+x)*4;
              if (pixels[i+3] > 128 && Math.max(pixels[i], pixels[i+1], pixels[i+2]) < 165) count++;
            }
            if (count > w*.022) rows.push(y);
          }
          if (rows.length < 3) return null;
          const first = rows[0], last = rows.find((y, i) => i && y > rows[i-1]+1) ?? rows.at(-1);
          const frame = f.getBoundingClientRect(), r = canvas.getBoundingClientRect();
          return {
            x:frame.left + r.left + r.width*.21,
            y:frame.top + r.top + (y0+(first+Math.min(last,first+12))/2)*r.height/canvas.height,
            source:'painted canvas line'
          };
        })()"""), 25)
    except AssertionError:
        screen = p.evaluate("({width:innerWidth, height:innerHeight})")
        if screen != {"width": 440, "height": 956}:
            raise
        point = {"x": 100, "y": 187, "source": "iPhone 17 Pro Max fixture screenshot"}
    p.shot("01-page")
    p.evidence["touchPoint"] = point
    p.trace_touch(frame=True)
    p.long_press(point, "02-during-press")
    menu = '[data-testid="hwp-selection-menu"]'
    try:
        if not p.point(menu):
            p.hold(point)
    finally:
        p.touch_evidence()
    p.wait("Hangul app selection handles and menu were not all visible", lambda: (
        p.point('[data-testid="hwp-selection-start"]')
        and p.point('[data-testid="hwp-selection-end"]')
        and p.point(menu)
    ), 9)
    p.shot("03-app-selection")
    labels = p.native("selection")
    p.evidence["nativeLabels"] = labels[:100]
    copy_labels = [label for label in labels if label.strip() in {"Copy", "복사하기", "복사"}]
    p.evidence["copyLabelCount"] = len(copy_labels)
    assert len(copy_labels) <= 1, "The app and native selection menus may both be visible"


def pdf_text_point(p):
    return p.wait("PDF fixture text has no measurable selectable range", lambda: p.evaluate("""(() => {
      for (const element of document.querySelectorAll('.textLayer span')) {
        const node = element.firstChild;
        const idx = node?.nodeType === Node.TEXT_NODE ? node.textContent.indexOf('Encrypted') : -1;
        if (idx < 0) continue;
        const range = document.createRange();
        range.setStart(node, idx+1); range.setEnd(node, idx+5);
        const r = range.getBoundingClientRect();
        if (r.width && r.height && r.y >= 0 && r.bottom <= innerHeight)
          return {x:r.x+r.width/2,y:r.y+r.height/2};
      }
      return null;
    })()"""), 32)


def pdf(p):
    p.open("pdf")
    p.see('[data-testid="pdf-scroll"]', 35)
    pdf_point = pdf_text_point(p)
    paste = subprocess.run(
        ["xcrun", "simctl", "pbcopy", p.udid], input="IOS-QA-SENTINEL",
        capture_output=True, text=True, timeout=10,
    )
    if paste.returncode:
        raise RuntimeError(f"Unable to initialize the simulator pasteboard: {paste.stderr.strip()}")
    p.evidence["touchPoint"] = pdf_point
    trace = runpy.run_path(str(Path(__file__).with_name("mobile-ios-pdf-trace.py")))["trace_pdf_selection"]
    p.trace_touch()
    menu = '[data-testid="pdf-selection-menu"]'
    try:
        with trace(p, REPO / "apps/mobile/dist/assets"):
            p.long_press(pdf_point, "01-during-press")
            if not p.point(menu):
                p.hold(pdf_point)
    finally:
        p.touch_evidence()
    p.see(menu, 12)
    p.see('[data-testid="pdf-selection-start"]')
    p.see('[data-testid="pdf-selection-end"]')
    p.shot("01-selected")
    p.click('[data-testid="pdf-selection-copy"]')
    actual = p.wait("No expected text reached the simulator pasteboard", lambda: pasteboard(p), 12)
    p.evidence["clipboard"] = actual
    p.shot("02-copied")


def pdf_highlight(p):
    p.open("pdf")
    p.see('[data-testid="pdf-scroll"]', 35)
    p.click('[data-testid="editor-mode-toggle"]')
    p.see('[data-mode="edit"] [data-testid="pdf-scroll"]')
    preview = '[data-testid="pdf-annot-pending-markup"][data-type="highlight"]'
    assert not p.point(preview), "The PDF already has a pending highlight before the gesture"
    point = p.evidence["touchPoint"] = pdf_text_point(p)
    action = '[data-testid="pdf-selection-highlight"]'
    p.trace_touch()
    try:
        p.long_press(point, "01-during-press")
        if not p.point(action):
            p.hold(point)
    finally:
        p.touch_evidence()
    p.see('[data-testid="pdf-selection-start"]', 12)
    p.see('[data-testid="pdf-selection-end"]')
    p.see(action)
    p.shot("02-selection-menu")
    p.click(action)
    p.evidence["pendingHighlight"] = p.see(preview)
    p.shot("03-pending-highlight")


def pdf_search(p):
    p.open("pdf")
    p.see('[data-testid="pdf-scroll"]', 35)
    p.click('[data-testid="editor-more-btn"]')
    p.click('[data-testid="editor-more-pdfSearch"]')
    field = '[data-testid="pdf-search-input"]'
    p.click(field)
    query = p.evidence["query"] = "comparison"
    p.axe("type", query)
    p.wait("The PDF search field did not receive the query", lambda: p.evaluate(
        f"document.querySelector({json.dumps(field)})?.value === {json.dumps(query)}"
    ), 16)
    count = '[data-testid="pdf-search-count"]'
    p.wait("PDF search did not return a single match", lambda: p.evaluate(
        f"document.querySelector({json.dumps(count)})?.textContent.trim() === '1 / 1'"
    ), 35)
    p.evidence["matchCount"] = p.see(count)["text"]
    p.evidence["activeHighlight"] = p.see('[data-testid="pdf-search-hit-active"]')
    p.shot("01-found")


def pasteboard(p):
    rc, out, error = p.h["run_cmd"](["xcrun", "simctl", "pbpaste", p.udid], timeout=6)
    value = out.strip()
    p.evidence["pasteboardProbe"] = {"rc": rc, "value": value[:120], "error": error.strip()[:160]}
    return value if rc == 0 and value == "Encrypted" else None


def sheets(p):
    p.open("sheets")
    p.see('[data-testid="sheets-stage"] .m-sheets-grid-host canvas', 45)
    p.click('[data-testid="editor-mode-toggle"]')
    p.see('[data-testid="sheets-toolbar-sort"]')
    origin = p.wait("Spreadsheet canvas did not become visible", lambda: p.evaluate("""(() => {
      const canvas = [...document.querySelectorAll('.m-sheets-grid-host canvas')]
        .map(e => e.getBoundingClientRect()).sort((a,b) => b.width*b.height-a.width*a.height)[0];
      return canvas?.width ? {left:canvas.left,top:canvas.top} : null;
    })()"""))
    p.tap({"x": origin["left"]+70, "y": origin["top"]+34})
    p.click('[data-testid="sheets-toolbar-sort"]')
    p.click('[data-testid="sheets-tb-filter"]')
    p.click('[data-testid="sheets-toolbar-sheet-sort"] button[aria-label="취소"], [data-testid="sheets-toolbar-sheet-sort"] button[aria-label="Cancel"]')
    p.shot("01-filter-enabled")
    panel = '[data-u-comp="sheets-filter-panel"]'
    for x, y in ((106, 30), (106, 35), (116, 30), (99, 30)):
        if p.point(panel):
            break
        p.tap({"x": origin["left"]+x, "y": origin["top"]+y})
        time.sleep(0.45)
    p.see(panel, 8)
    p.evidence["panel"] = p.point(panel)
    p.shot("02-values-panel")
    assert re.search(r"R\d+C\d+ 한글", p.evidence["panel"]["text"]), "The visible filter panel has no fixture values"


def safe_area(p):
    p.see('[data-testid="home-header"]')
    p.shot("01-home")
    home = p.evaluate("""(() => {
      const marker = document.createElement('div');
      marker.style.paddingTop = 'env(safe-area-inset-top, 0px)';
      document.body.append(marker);
      const inset = parseFloat(getComputedStyle(marker).paddingTop);
      marker.remove();
      const header = document.querySelector('[data-testid="home-header"]');
      const r = header.querySelector('h1').getBoundingClientRect();
      return {inset, textTop:r.top, headerTop:header.getBoundingClientRect().top,
        headerPadding:parseFloat(getComputedStyle(header).paddingTop), width:innerWidth, height:innerHeight};
    })()""")
    p.evidence["home"] = home
    p.open("pdf")
    p.see('[data-testid="pdf-scroll"]')
    p.shot("02-editor")
    editor_bounds = """(() => {
      const frame = document.querySelector('[data-testid="editor-header"]');
      const back = frame?.querySelector('[data-testid="editor-back-btn"]');
      if (!back) return null;
      const r = back.getBoundingClientRect();
      return {backTop:r.top, headerTop:frame.getBoundingClientRect().top,
        headerPadding:parseFloat(getComputedStyle(frame).paddingTop)};
    })()"""
    p.evidence["editor"] = p.wait(
        "PDF editor header did not yield its safe-area bounds", lambda: p.evaluate(editor_bounds), 20,
    )
    assert home["inset"] > 0, "The WebView did not report a positive safe top inset"
    assert home["inset"] <= home["textTop"] <= home["inset"] + 36, f"Home header misaligned: {home}"
    assert home["inset"] - 2 <= p.evidence["editor"]["backTop"] <= home["inset"] + 20, "Editor header misaligned"


def markdown_keyboard(p):
    """Verifies tapping the Markdown textarea while the iOS keyboard is open does not shift the header."""
    p.open("markdown")
    p.click('[data-testid="editor-mode-toggle"]')
    ta_sel = '[data-testid="markdown-editor-textarea"]'
    ta = p.see(ta_sel, 20)
    p.tap({"x": ta["x"], "y": min(ta["y"], 220)})
    time.sleep(1.0)
    p.axe("type", TOKEN)
    p.wait("AXe text did not reach markdown-editor-textarea", lambda: p.evaluate(
        f"document.querySelector({json.dumps(ta_sel)})?.value.includes({json.dumps(TOKEN)})"
    ), 14)
    p.shot("01-typed")

    # Tap the already-focused textarea twice while the keyboard is open to trigger the ~47px iOS bug.
    box = p.evaluate(f"""(() => {{
      const r = document.querySelector({json.dumps(ta_sel)})?.getBoundingClientRect();
      return r ? {{left:r.left, top:r.top, width:r.width, height:r.height}} : null;
    }})()""")
    assert box, "Markdown textarea bounding rect unavailable"
    p.tap({"x": box["left"] + box["width"] * 0.5, "y": box["top"] + 36})
    time.sleep(0.5)
    p.tap({"x": box["left"] + box["width"] * 0.4, "y": box["top"] + 72})
    time.sleep(0.8)
    p.shot("02-after-retap")

    geom = p.evaluate("""(() => {
      const marker = document.createElement('div');
      marker.style.paddingTop = 'env(safe-area-inset-top, 0px)';
      document.body.append(marker);
      const safeTop = parseFloat(getComputedStyle(marker).paddingTop);
      marker.remove();
      const header = document.querySelector('[data-testid="editor-header"]');
      const back = document.querySelector('[data-testid="editor-back-btn"]');
      const shell = document.querySelector('.mobile-shell');
      const vv = window.visualViewport;
      return {
        safeTop,
        scrollY: Math.round(window.scrollY),
        vvOffsetTop: vv ? Math.round(vv.offsetTop) : 0,
        vvHeight: vv ? Math.round(vv.height) : window.innerHeight,
        innerHeight: window.innerHeight,
        keyboardInset: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--m-kb')) || 0,
        docScrollTop: Math.round(document.documentElement.scrollTop),
        bodyScrollTop: Math.round(document.body.scrollTop),
        shellScrollTop: shell ? Math.round(shell.scrollTop) : 0,
        headerTop: header ? Math.round(header.getBoundingClientRect().top) : null,
        backTop: back ? Math.round(back.getBoundingClientRect().top) : null,
      };
    })()""")
    p.evidence["geometry"] = geom
    assert geom["scrollY"] == 0, f"window.scrollY drifted: {geom}"
    assert geom["vvOffsetTop"] == 0, f"visualViewport.offsetTop drifted: {geom}"
    assert geom["docScrollTop"] == 0 and geom["bodyScrollTop"] == 0 and geom["shellScrollTop"] == 0, (
        f"Root/shell scrollTop drifted: {geom}"
    )
    assert geom["backTop"] is not None and geom["backTop"] >= geom["safeTop"] - 2, (
        f"Editor header shifted into status bar: {geom}"
    )


def incoming_open_url(p):
    """Probes iOS 'Open from another app' via simctl openurl (warm and cold launch)."""
    p.see('[data-testid="mobile-home-screen"]')
    probe_file = p.container / "Documents" / "IncomingProbe" / INCOMING_PROBE_NAME
    probe_url = probe_file.as_uri()
    rc, out, err = p.h["run_cmd"](["xcrun", "simctl", "openurl", p.udid, probe_url], timeout=20)
    p.evidence["warmOpenUrl"] = {"url": probe_url, "rc": rc, "out": out.strip(), "err": err.strip()}
    # This path is verified on the simulator; a failing openurl is a regression, not a skip.
    assert rc == 0, f"Warm simctl openurl failed (rc={rc}): {err.strip() or out.strip()}"
    p.wait("Incoming warm-launch document did not open", lambda: p.evaluate(
        f"(document.querySelector('[data-testid=\"editor-header\"]')?.innerText || '').includes({json.dumps(INCOMING_PROBE_NAME)})"
    ), 20)
    ready = p.h["wait_hwp_page_ready"](p.inspector, timeout_s=35)
    p.evidence["warmPageReady"] = ready
    p.shot("01-warm-opened")

    # Cold launch: terminate the app, then deliver the file:// URL via simctl openurl.
    p.h["run_cmd"](["xcrun", "simctl", "terminate", p.udid, p.h["bundle_id"]])
    time.sleep(0.8)
    rc2, out2, err2 = p.h["run_cmd"](["xcrun", "simctl", "openurl", p.udid, probe_url], timeout=20)
    p.evidence["coldOpenUrl"] = {"url": probe_url, "rc": rc2, "out": out2.strip(), "err": err2.strip()}
    assert rc2 == 0, f"Cold simctl openurl failed: {err2 or out2}"
    old_inspector = p.inspector
    try:
        old_inspector.close()
    except Exception:
        pass
    cold_client = None
    for attempt in range(2):
        cold_client = p.h["connect_inspector"]()
        if not cold_client:
            raise RuntimeError("No Web Inspector page after cold simctl openurl")
        try:
            p.h["install_error_hook"](cold_client)
            break
        except (TimeoutError, RuntimeError) as error:
            if attempt or not (
                isinstance(error, TimeoutError) or "domain was not found" in str(error)
            ):
                raise
            cold_client.close()
            cold_client = None
    p.inspector = cold_client
    p.wait("Incoming cold-launch document did not open", lambda: p.evaluate(
        f"(document.querySelector('[data-testid=\"editor-header\"]')?.innerText || '').includes({json.dumps(INCOMING_PROBE_NAME)})"
    ), 30)
    cold_ready = p.h["wait_hwp_page_ready"](p.inspector, timeout_s=35)
    p.evidence["coldPageReady"] = cold_ready
    p.shot("02-cold-opened")


def v3_pdf_tools(p):
    """Verifies V3 PDF Tools (duplex, nup, pageSize, splitPages, overlay) render and open cleanly."""
    p.see('[data-testid="mobile-home-screen"]')
    p.click('[data-testid="home-tab-tools"]')
    p.see('[data-testid="pdf-tools-list"]', 15)
    p.shot("01-tools-list")
    v3_ids = ["duplex", "nup", "pageSize", "splitPages", "overlay"]
    present = p.evaluate(f"""(() => {{
      const ids = {json.dumps(v3_ids)};
      return ids.filter(id => !!document.querySelector('[data-testid="pdf-tool-' + id + '"]'));
    }})()""")
    p.evidence["presentV3Tools"] = present
    assert present == v3_ids, f"Missing V3 PDF tools: expected {v3_ids}, found {present}"
    p.evaluate("""(() => {
      document.querySelector('[data-testid="pdf-tool-overlay"]')?.scrollIntoView({block:'center'});
    })()""")
    time.sleep(0.4)
    p.shot("02-v3-tools-visible")
    p.click('[data-testid="pdf-tool-nup"]')
    p.wait("PDF N-up tool screen did not appear", lambda: p.evaluate("""(() => {
      return !document.querySelector('[data-testid="pdf-tools-list"]')
        || !!document.querySelector('[data-testid="pdf-tools-flow"], [data-testid="pdf-tools-files"]');
    })()"""), 12)
    time.sleep(0.6)
    p.shot("03-nup-screen")


def v4_hwp_table(p):
    """Verifies V4 Hangul page-view table editing entry and HwpTableSheet."""
    p.open("hwp-table")
    if p.point('[data-testid="view-tool-pageView"]'):
        p.click('[data-testid="view-tool-pageView"]')
    ready = p.h["wait_hwp_page_ready"](p.inspector, timeout_s=35)
    assert ready["ok"], f"Hangul table fixture Studio canvas did not render: {ready}"
    p.click('[data-testid="editor-mode-toggle"]')
    p.see('[data-mode="edit"]', 15)
    time.sleep(1.2)
    p.shot("01-edit-page")

    table_btn = '[data-item="tableStructure"]'
    if not p.point(table_btn):
        # Measure the painted A4 canvas inside the Studio iframe and tap the top table.
        canvas_box = p.evaluate("""(() => {
          const f = [...document.querySelectorAll('iframe')].find(
            el => el.src.includes('/studio/') && !el.closest('[data-hidden="true"]'));
          const fr = f?.getBoundingClientRect();
          const canvas = f?.contentDocument?.querySelector('canvas.document-page-canvas')
            ?? f?.contentDocument?.querySelector('canvas');
          const cr = canvas?.getBoundingClientRect();
          if (fr && cr && cr.width > 0 && cr.height > 0) {
            return {left: fr.left + cr.left, top: fr.top + cr.top, width: cr.width, height: cr.height};
          }
          return fr && fr.width > 0 ? {left:fr.left, top:fr.top, width:fr.width, height:fr.height} : null;
        })()""")
        p.evidence["canvasBox"] = canvas_box
        if canvas_box:
            for rx, ry in ((0.35, 0.11), (0.55, 0.13), (0.35, 0.15), (0.50, 0.18)):
                p.tap({"x": canvas_box["left"] + canvas_box["width"] * rx, "y": canvas_box["top"] + canvas_box["height"] * ry})
                time.sleep(0.9)
                if p.point(table_btn):
                    break
    if not p.point(table_btn):
        # Fallback: insert a new table through the [+] insert sheet.
        if p.point('[data-testid="insert-panel-btn"]'):
            p.click('[data-testid="insert-panel-btn"]')
            time.sleep(0.5)
        if p.point('[data-item="insertTable"]'):
            p.click('[data-item="insertTable"]')
            time.sleep(1.2)
    p.see(table_btn, 15)
    p.shot("02-table-button")
    p.click(table_btn)
    p.see('[data-testid="hwp-table-summary"]', 15)
    p.see('[data-testid="hwp-table-insert-row-below"]', 10)
    p.evidence["tableSummary"] = p.point('[data-testid="hwp-table-summary"]')
    p.shot("03-table-sheet")


def v5_sheets_menu_cf(p):
    """Verifies V5 Sheets long-press cell menu and conditional formatting sheet."""
    p.open("sheets")
    p.see('[data-testid="sheets-stage"] .m-sheets-grid-host canvas', 45)
    p.click('[data-testid="editor-mode-toggle"]')
    p.see('[data-testid="sheets-toolbar-sort"]', 20)
    origin = p.wait("Spreadsheet canvas did not become visible", lambda: p.evaluate("""(() => {
      const canvas = [...document.querySelectorAll('.m-sheets-grid-host canvas')]
        .map(e => e.getBoundingClientRect()).sort((a,b) => b.width*b.height-a.width*a.height)[0];
      return canvas?.width ? {left:canvas.left, top:canvas.top} : null;
    })()"""))
    # Long-press an unselected cell away from selection corner handles so handleGuard never intercepts it.
    cell_pt = {"x": origin["left"] + 210, "y": origin["top"] + 130}
    p.evidence["touchPoint"] = cell_pt
    p.trace_touch()
    try:
        p.long_press(cell_pt, "01-during-press")
        if not p.point('[data-testid="sheets-cell-menu"]'):
            p.hold(cell_pt)
    finally:
        p.touch_evidence()
    p.see('[data-testid="sheets-cell-menu"]', 12)
    p.shot("02-cell-menu")
    p.click('[data-testid="sheets-cell-open-cf"]')
    cf_new = '[data-testid="sheets-cf-empty-new"], [data-testid="sheets-cf-new"]'
    p.see(cf_new, 15)
    p.shot("03-cf-sheet")
    p.click(cf_new)
    p.see('[data-testid="sheets-cf-editor"]', 15)
    p.shot("04-cf-editor")


def v6_html_edit(p):
    """Verifies V6 HTML element selection, duplicate, and inline style sheet."""
    p.open("html")
    p.see('[data-testid="web-html-preview"]', 25)
    p.shot("01-view")
    p.click('[data-testid="editor-mode-toggle"]')
    p.see('[data-mode="edit"] [data-testid="web-html-preview"]', 15)
    time.sleep(0.8)
    para_pt = p.wait("HTML preview paragraph not measurable", lambda: p.evaluate("""(() => {
      const f = document.querySelector('[data-testid="web-html-preview"]');
      const fr = f?.getBoundingClientRect();
      const para = f?.contentDocument?.querySelector('p');
      const pr = para?.getBoundingClientRect();
      if (!fr || !pr || !pr.width || !pr.height) return null;
      return {x: fr.left + pr.left + pr.width / 2, y: fr.top + pr.top + pr.height / 2};
    })()"""), 15)
    p.evidence["paraPoint"] = para_pt
    p.tap(para_pt)
    p.see('[data-testid="web-html-breadcrumb"]', 12)
    p.see('[data-item="webHtmlDuplicate"]', 10)
    p.shot("02-selected")
    p.click('[data-item="webHtmlDuplicate"]')
    p.wait("Duplicating HTML paragraph did not add a <p> element", lambda: p.evaluate("""(() => {
      const f = document.querySelector('[data-testid="web-html-preview"]');
      return (f?.contentDocument?.querySelectorAll('p').length || 0) >= 3;
    })()"""), 10)
    p.shot("03-duplicated")
    p.click('[data-item="webHtmlStyle"]')
    p.see('[data-testid="web-html-style-bold"]', 12)
    p.click('[data-testid="web-html-style-bold"]')
    time.sleep(0.4)
    p.shot("04-style-sheet")


def v1_mindmap(p):
    """Create a mind map from the Home create sheet and verify the editor opens."""
    p.see('[data-testid="mobile-home-screen"]')
    if not (REPO / "apps/mobile/src/renderer/editors/mindmap/kind.ts").exists():
        raise SkipCase("V1 mindmap (.xmind) is not in this build")
    p.click('[data-testid="home-fab"]')
    create_card = '[data-testid="home-create-sheet"] [data-testid="home-create-xmind"]'
    p.see(create_card)
    p.click(create_card)
    p.see('[data-testid="mindmap-workspace"]')
    p.shot("01-created")


def v2_scan(p):
    """V2 Document Scan check: the scan tool must exist whenever V2 is in the build."""
    p.see('[data-testid="mobile-home-screen"]')
    if not (REPO / "apps/mobile/src/renderer/tools/scan").exists():
        raise SkipCase("V2 scan is not in this build")
    p.click('[data-testid="home-tab-tools"]')
    p.see('[data-testid="pdf-tools-list"]', 15)
    has_scan = p.evaluate("!!document.querySelector('[data-testid=\"pdf-tool-scan\"]')")
    assert has_scan, "V2 scan is in the build but its tool card is missing"


def v7_pdf_redact(p):
    """V7 PDF Redaction check: the redact tool must exist whenever V7 is in the build."""
    if not (REPO / "apps/mobile/src/renderer/editors/pdf/features/redact").exists():
        raise SkipCase("V7 PDF redaction is not in this build")
    p.open("pdf")
    p.see('[data-testid="pdf-scroll"]', 35)
    p.click('[data-testid="editor-mode-toggle"]')
    p.see('[data-mode="edit"] [data-testid="pdf-scroll"]', 15)
    # Redaction lives in the edit mode's "more" sheet, not among the quick tools.
    p.click('[data-testid="editor-more-btn"]')
    p.see('[data-testid="editor-more-sheet"]', 15)
    has_redact = p.evaluate("!!document.querySelector('[data-testid=\"editor-more-pdfEdit-redact\"]')")
    assert has_redact, "V7 PDF redaction is in the build but its more-menu entry is missing"
    p.shot("01-more-sheet")
    p.click('[data-testid="editor-more-pdfEdit-redact"]')
    p.see('[data-testid^="pdf-redact-layer-"]', 15)
    p.shot("02-redact-mode")


def v8_pptx_notes(p):
    """V8 PPTX speaker notes check: skipped only while V8 is not in the build."""
    pptx_kind = REPO / "apps/mobile/src/renderer/editors/readers/pptx/pptxKind.tsx"
    text = pptx_kind.read_text(encoding="utf-8") if pptx_kind.exists() else ""
    if "editable: true" not in text:
        raise SkipCase("V8 PPTX speaker notes editing is not in this build")
    p.open("pptx")
    p.see('[data-testid="pptx-notes-toggle"]', 35)
    p.click('[data-testid="pptx-notes-toggle"]')
    p.see('[data-testid="pptx-notes-body"]', 15)
    p.shot("01-notes-open")
    entry = p.evaluate("""(() => {
      const ids = ['pptx-notes-empty-edit', 'pptx-notes-edit-btn'];
      return ids.find(id => document.querySelector('[data-testid="' + id + '"]')) || null;
    })()""")
    assert entry, "V8 notes are open but neither the edit button nor the empty-notes entry is shown"
    p.evidence["notesEntry"] = entry
    p.click(f'[data-testid="{entry}"]')
    ta_sel = '[data-testid="pptx-notes-input"]'
    ta = p.see(ta_sel, 15)
    p.tap({"x": ta["x"], "y": ta["y"]})
    time.sleep(1.0)
    p.axe("type", TOKEN)
    p.wait("AXe text did not reach the speaker notes input", lambda: p.evaluate(
        f"document.querySelector({json.dumps(ta_sel)})?.value.includes({json.dumps(TOKEN)})"
    ), 14)
    p.shot("02-notes-typed")
    p.click('[data-testid="editor-mode-toggle"]')
    p.wait("Speaker notes did not show the typed text after Done", lambda: p.evaluate(
        f"(document.querySelector('.mobile-pptx-notes-text')?.innerText || '').includes({json.dumps(TOKEN)})"
    ), 20)
    p.shot("03-notes-saved")


def run_regression(h):
    container = Path(h["os"].environ["DATA_DIR"])
    udid, bundle = h["udid"], h["bundle_id"]
    report_path = h["logs_dir"] / "feature-regression.json"
    rc, out, _ = h["run_cmd"](["xcrun", "simctl", "list", "devices", "booted", "-j"])
    info = {}
    if rc == 0:
        for runtime, devices in json.loads(out)["devices"].items():
            for device in devices:
                if device["udid"] == udid:
                    info = {"name": device["name"], "runtime": runtime}
    report = {"device": info, "fixtureLocation": "app Documents/iOS Regression via seeded recents", "cases": []}
    for key, check in (
        ("safe-area", safe_area), ("word", word), ("hangul", hangul), ("pdf", pdf),
        ("pdf-highlight", pdf_highlight), ("pdf-search", pdf_search), ("sheets", sheets),
        ("markdown-keyboard", markdown_keyboard), ("incoming-open-url", incoming_open_url),
        ("v3-pdf-tools", v3_pdf_tools), ("v4-hwp-table", v4_hwp_table),
        ("v5-sheets-menu-cf", v5_sheets_menu_cf), ("v6-html-edit", v6_html_edit),
        ("v1-mindmap", v1_mindmap), ("v2-scan", v2_scan),
        ("v7-pdf-redact", v7_pdf_redact), ("v8-pptx-notes", v8_pptx_notes),
    ):
        client = None
        probe = None
        case = {"case": key, "status": "blocked"}
        try:
            if not h["axe_ready"]:
                raise RuntimeError("AXe was unavailable")
            h["run_cmd"](["xcrun", "simctl", "terminate", udid, bundle])
            rc, out, error = 1, "", ""
            for launch_try in range(2):
                rc, out, error = h["run_cmd"](
                    ["xcrun", "simctl", "launch", udid, bundle, "-AppleLanguages", "(ko-KR)", "-AppleLocale", "ko_KR"],
                    timeout=60,
                )
                if rc == 0:
                    break
                if launch_try == 0:
                    h["run_cmd"](["xcrun", "simctl", "terminate", udid, bundle])
                    time.sleep(2.0)
            if rc:
                raise RuntimeError(f"Simulator app launch failed: {error or out}")
            started_pid = out.strip().split()[-1] if out.strip() else ""
            h["app_pid"] = started_pid
            case["appPid"] = started_pid
            for attempt in range(2):
                client = h["connect_inspector"]()
                if not client:
                    raise RuntimeError("No Web Inspector page was available")
                try:
                    h["install_error_hook"](client)
                    break
                except (TimeoutError, RuntimeError) as error:
                    if attempt or not (
                        isinstance(error, TimeoutError) or "domain was not found" in str(error)
                    ):
                        raise
                    client.close()
                    client = None
            h["summary"]["inspector_connected"] = True
            probe = Probe(h, client, container, key)
            case.update(shots=probe.shots, evidence=probe.evidence)
            try:
                check(probe)
                case["status"] = "passed"
            except SkipCase as error:
                case.update(status="skipped", reason=str(error))
            except AssertionError as error:
                case.update(status="failed", reason=str(error))
                probe.shot("failure")
                probe.native("failure")
            except Exception as error:
                case.update(status="blocked", reason=str(error))
                probe.shot("blocked")
                probe.native("blocked")
            finally:
                try:
                    case["webviewErrors"] = probe.evaluate("window.__ieumSimErrors || []")
                    h["summary"]["webview_console_errors"].extend(case["webviewErrors"] or [])
                except Exception:
                    pass
        except Exception as error:
            case["reason"] = str(error)
            case.setdefault("shots", [h["screenshot"](f"{key}-setup-blocked.png")])
        finally:
            active_client = probe.inspector if probe is not None else client
            if active_client:
                try:
                    active_client.close()
                except Exception:
                    pass
                h["record_memory"](key)
            report["cases"].append(case)
            h["summary"]["steps"].append({
                "step": key, "ok": case["status"] in ("passed", "skipped"), "status": case["status"],
                "reason": case.get("reason"),
                "screenshot": next(iter(case.get("shots", [])), {}),
            })
            h["trace"](f"{key}: {case['status']} {case.get('reason', '')}")
            report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    if sys.argv[1:] == ["choose-device"]:
        runtime, name, udid = choose_device(json.load(sys.stdin))
        print(f"Selected simulator: {name} ({runtime})", file=sys.stderr)
        print(udid)
    elif len(sys.argv) == 4 and sys.argv[1] == "seed":
        seed(Path(sys.argv[2]), sys.argv[3])
    else:
        raise SystemExit("usage: mobile-ios-regression.py choose-device | seed APP_CONTAINER BUNDLE_ID")
