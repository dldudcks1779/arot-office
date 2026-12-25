"""Run with the application's bundled Python, in the read-only job only."""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

skill = Path("apps/shell/resources/builtin-skills/hangeul-gosu").resolve()
reviews = 0
with tempfile.TemporaryDirectory() as work:
    for sample in ("report_box", "worksheet", "formative"):
        spec = skill / "samples" / f"spec_{sample}.json"
        title = json.loads(spec.read_bytes())["blocks"][0][1]
        output = Path(work) / f"{sample}.hwpx"
        result = output.with_suffix(".json")
        subprocess.run(
            [sys.executable, "-B", skill / "tools/build.py", spec, output,
             "--check", "--json-result", result], cwd=work, check=True, timeout=90,
        )
        status = json.loads(result.read_bytes())
        if not status["ok"] or status["check"]["must_fix"]:
            raise ValueError(f"{sample}: {status}")
        with ZipFile(output) as doc:
            section = ElementTree.fromstring(doc.read("Contents/section0.xml"))
            # itertext() alone drops the HWPX non-breaking spaces in Korean titles.
            for space in section.iter("{http://www.hancom.co.kr/hwpml/2011/paragraph}nbSpace"):
                space.text = " "
            if doc.testzip() or not title or title not in "".join(section.itertext()):
                raise ValueError(f"Invalid HWPX or missing title: {sample}")
        reviews += status["check"]["to_review"]
        print(f"{sample}: {output.stat().st_size} bytes, {status['check']}")

if "GITHUB_OUTPUT" in os.environ:
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf8") as stream:
        print(f"reviews={reviews}", file=stream)
