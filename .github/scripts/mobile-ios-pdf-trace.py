"""Record PDF long-press locals through Web Inspector breakpoint evaluations."""
import json
import re
from contextlib import contextmanager

CONTROL_URL = "ieum-ios-pdf-control.js"
CONTROL = """(() => {
  const scroll = document.querySelector('[data-testid="pdf-scroll"]');
  const listener = (event) => {
    window.__iosQaPdfEvents.push({type:event.type, primary:event.isPrimary, id:event.pointerId,
      x:event.clientX, y:event.clientY, target:event.target?.nodeName, ms:performance.now()});
  };
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'contextmenu', 'click'];
  types.forEach(type => scroll.addEventListener(type, listener, {capture:true, passive:true}));
  window.__iosQaPdfRemoveListeners = () =>
    types.forEach(type => scroll.removeEventListener(type, listener, true));
})()
//# sourceURL=ieum-ios-pdf-control.js"""

BREAKPOINTS = {
    "pointer": (
        "event.pointerType !==",
        "{type:event.pointerType, primary:event.isPrimary, target:target.tagName, "
        "rendered:target.closest('.m-pdf-page')?.dataset.rendered ?? null, "
        "editable:!!target.closest('textarea,input,[contenteditable]')}",
    ),
    "armed": (
        "const runs = loadRuns(pageIndex)",
        "{pageIndex, rect:page.getBoundingClientRect().toJSON(), point:[p.x,p.y]}",
    ),
    "resolved": (
        "request !== generation.current || page !==",
        "{count:list.length, rect:page.getBoundingClientRect().toJSON(), clientToPdf:at, "
        "generationMatches:request===generation.current, pageConnected:page.isConnected, "
        "runs:list.slice(0,6).map(({str,x,y,width,height,ascent}) => ({str,x,y,width,height,ascent}))}",
    ),
    "word": (
        "if (!p.word) {",
        "{wordAt:p.word}",
    ),
}


def breakpoint_positions(assets):
    for asset in assets.glob("*.js"):
        source = asset.read_text(encoding="utf-8")
        anchor = source.find(".m-pdf-text-insert-preview, .m-pdf-text-edit-preview")
        if anchor < 0:
            continue
        start = source.rfind("const down = ", 0, anchor)
        end = source.find("const move = ", anchor)
        if start >= 0 and end > anchor and "loadRuns(pageIndex)" in source[start:end]:
            positions = {}
            for name, (marker, _) in BREAKPOINTS.items():
                offset = source.index(marker, start, end)
                line_start = source.rfind("\n", 0, offset) + 1
                positions[name] = (source.count("\n", 0, offset), len(source[line_start:offset]) - len(source[line_start:offset].lstrip()))
            return asset.name, positions
    raise RuntimeError("PDF text selection handler not found in the unminified Vite bundle")


def request(inspector, method, params=None):
    response = inspector.request(method, params)
    if "error" in response:
        raise RuntimeError(f"{method}: {response['error']}")
    return response.get("result", {})


@contextmanager
def trace_pdf_selection(probe, assets):
    evidence = probe.evidence["selectionTrace"] = {"breakpoints": {}, "entries": []}
    enabled = False
    try:
        evidence["streams"] = probe.evaluate("""({
          getReader: typeof ReadableStream.prototype.getReader,
          asyncIterator: typeof ReadableStream.prototype[Symbol.asyncIterator]
        })""")
        probe.evaluate("window.__iosQaPdfSelection = []; window.__iosQaPdfEvents = []")
        probe.evaluate(CONTROL)
        asset, positions = breakpoint_positions(assets)
        request(probe.inspector, "Debugger.enable")
        enabled = True
        request(probe.inspector, "Debugger.setBreakpointsActive", {"active": True})
        points = [(name, asset, line, column, BREAKPOINTS[name][1]) for name, (line, column) in positions.items()]
        control_line = next(i for i, line in enumerate(CONTROL.splitlines()) if "PdfEvents.push" in line)
        points.append(("control", CONTROL_URL, control_line, 0, "{type:event.type}"))
        for name, source, line, column, value in points:
            expression = (
                f"try {{ window.__iosQaPdfSelection.push({{step:{json.dumps(name)}, "
                f"ms:performance.now(), ...{value}}}) }} catch (error) {{ "
                f"window.__iosQaPdfSelection.push({{step:{json.dumps(name)}, error:String(error)}}) }}"
            )
            evidence["breakpoints"][name] = request(probe.inspector, "Debugger.setBreakpointByUrl", {
                "urlRegex": re.escape(source) + "$",
                "lineNumber": line,
                "columnNumber": column,
                "options": {"actions": [{"type": "evaluate", "data": expression}], "autoContinue": True},
            })
    except Exception as error:
        evidence["setupError"] = str(error)

    try:
        root = request(probe.inspector, "DOM.getDocument", {"depth": 0})["root"]["nodeId"]
        node = request(probe.inspector, "DOM.querySelector", {
            "nodeId": root, "selector": '[data-testid="pdf-scroll"]',
        })["nodeId"]
        listeners = request(probe.inspector, "DOM.getEventListenersForNode", {
            "nodeId": node, "includeAncestors": False,
        })["listeners"]
        evidence["listeners"] = [
            item for item in listeners if item["type"] in {"pointerdown", "pointerup", "pointercancel"}
        ]
    except Exception as error:
        evidence["listenerError"] = str(error)

    try:
        yield
    finally:
        try:
            evidence["entries"] = probe.evaluate("window.__iosQaPdfSelection ?? []")
            evidence["scrollEvents"] = probe.evaluate("window.__iosQaPdfEvents ?? []")
            probe.evaluate("window.__iosQaPdfRemoveListeners?.()")
        except Exception as error:
            evidence["readError"] = str(error)
        if enabled:
            try:
                request(probe.inspector, "Debugger.disable")
            except Exception as error:
                evidence["cleanupError"] = str(error)
