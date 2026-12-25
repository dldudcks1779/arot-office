"""Synchronize a clean vendored tree without checking out or running upstream code."""

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

SKILLS = Path("apps/shell/resources/builtin-skills")
SKILL = SKILLS / "hangeul-gosu"
MANIFEST = SKILLS / "builtin-skills.json"
NOTICE = Path("NOTICE")
EXCLUDED = re.compile(
    r"^(docs/images/|samples/images/|tools/rhwp_www/|\.claude-plugin/|\.github/|"
    r"install\.|tools/setup_renderer\.|requirements\.txt$|gemini-extension\.json$|\.gitignore$)"
)
VERSION = r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)"
META = b"metadata:\n  ieum-editors: hwp\n"
BASIC = "ieumoffice-basic.md"


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def snapshot(repo, ref):
    files = {}
    for row in git(repo, "ls-tree", "-rz", ref).split(b"\0")[:-1]:
        info, name = row.decode().split("\t", 1)
        mode, kind, oid = info.split()
        if EXCLUDED.match(name):
            continue
        if (mode != "100644" or kind != "blob" or name == BASIC
                or not all(re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", p) for p in name.split("/"))):
            raise ValueError(f"Unexpected upstream entry: {name!r}")
        files[name] = oid
    return files


def blob_id(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def customize(original, local, incoming):
    def split(data):
        head, sep, body = data.partition(b"\n---\n\n")
        if not sep or not head.startswith(b"---\nname: hangeul-gosu\n") or b"\nmetadata:" in head:
            raise ValueError("Review upstream SKILL.md front matter")
        return head + b"\n" + META + b"---\n\n", body

    old_head, old_body = split(original)
    if not local.startswith(old_head) or not local.endswith(old_body):
        raise ValueError("Unexpected local edit in SKILL.md")
    guide = local[len(old_head):-len(old_body)]
    if not guide.startswith("## 이음오피스에서\n".encode()) or b"GOSU_RENDER_CMD" not in guide:
        raise ValueError("Missing IeumOffice instructions")
    head, body = split(incoming)
    return head + guide + body


def sync(repo, tag):
    if not re.fullmatch("v" + VERSION, tag, re.ASCII):
        raise ValueError("Expected a stable vX.Y.Z release")
    manifest = MANIFEST.read_text(encoding="utf8")
    entry, = [s for s in json.loads(manifest) if s["name"] == SKILL.name]
    base = entry["commit"]
    if not re.fullmatch("[0-9a-f]{40}", base) or entry["source"] != "yoorrard/hangeul-gosu":
        raise ValueError("Unexpected upstream source")
    notice = NOTICE.read_text(encoding="utf8")
    prefix = f"based on commit {base} ("
    old, = re.findall(re.escape(prefix) + f"({VERSION})" + r"\)\. MIT License", notice)
    target = git(repo, "rev-parse", f"refs/tags/{tag}^{{commit}}").decode().strip()
    if tag == "v" + old and target == base:
        return
    if tuple(map(int, tag[1:].split("."))) <= tuple(map(int, old.split("."))):
        raise ValueError("Release tag changed or version regressed")
    git(repo, "merge-base", "--is-ancestor", base, target)
    for path in ("requirements.txt", "LICENSE", "assets/LUCIDE-LICENSE.txt"):
        if git(repo, "show", f"{base}:{path}") != git(repo, "show", f"{target}:{path}"):
            raise ValueError(f"Manual dependency or license review required: {path}")

    before, after = snapshot(repo, base), snapshot(repo, target)
    if not (SKILL / BASIC).is_file():
        raise ValueError("Missing basic guide")
    for name, oid in before.items():
        if name != "SKILL.md" and blob_id((SKILL / name).read_bytes()) != oid:
            raise ValueError(f"Local changes in {name}")
    for name in after.keys() - before.keys():
        if (SKILL / name).exists():
            raise ValueError(f"New upstream path collides with local file: {name}")
    changes = {name: git(repo, "cat-file", "blob", oid)
               for name, oid in after.items() if before.get(name) != oid}
    changes["SKILL.md"] = customize(
        git(repo, "cat-file", "blob", before["SKILL.md"]),
        (SKILL / "SKILL.md").read_bytes(),
        git(repo, "cat-file", "blob", after["SKILL.md"]),
    )
    if manifest.count(base) != 1:
        raise ValueError("Ambiguous source commit")
    upstream_version = git(repo, "cat-file", "blob", after["VERSION"]).decode().strip()
    if "v" + upstream_version != tag:
        print("Release tag differs from upstream VERSION. See PR for details.")
    for name in before.keys() - after.keys():
        (SKILL / name).unlink()
    for name, data in changes.items():
        dest = SKILL / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    MANIFEST.write_bytes(manifest.replace(base, target).encode())
    notice = notice.replace(prefix + old + ")", f"based on commit {target} ({tag[1:]})")
    NOTICE.write_bytes(notice.encode())
    print(f"v{old} -> {tag} ({target})")


if __name__ == "__main__":
    sync(Path(sys.argv[1]), sys.argv[2])
