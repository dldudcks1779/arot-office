import json
import os
import tempfile
import unittest
from pathlib import Path

from sync_gosu import BASIC, MANIFEST, META, NOTICE, SKILL, git, sync


class SyncTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(temp.name)
        self.repo = Path("upstream")
        self.repo.mkdir()
        git(self.repo, "init", "-q")
        git(self.repo, "config", "core.autocrlf", "false")
        guide = "## 이음오피스에서\nGOSU_RENDER_CMD\n\n".encode()
        header = b"---\nname: hangeul-gosu\ndescription: fixture\n"
        self.local = header + META + b"---\n\n" + guide
        for path in (SKILL, self.repo):
            (path / "assets").mkdir(parents=True)
            for name in ["LICENSE", "assets/LUCIDE-LICENSE.txt", "obsolete.py", "VERSION"]:
                (path / name).write_bytes(b"1.0.0\n")
        (SKILL / BASIC).write_bytes(b"local")
        (SKILL / "SKILL.md").write_bytes(self.local + b"old")
        (self.repo / "SKILL.md").write_bytes(header + b"---\n\nold")
        (self.repo / "requirements.txt").write_bytes(b"pillow")
        base = self.commit()
        MANIFEST.write_text(json.dumps([dict(name=SKILL.name, source="yoorrard/hangeul-gosu", commit=base)]))
        NOTICE.write_bytes(f"based on commit {base} (1.0.0). MIT License".encode())
        (self.repo / "SKILL.md").write_bytes(header + b"---\n\nnew")
        (self.repo / "obsolete.py").unlink()
        (self.repo / "VERSION").write_bytes(b"1.1.0\n")

    def commit(self):
        git(self.repo, "add", ".")
        git(self.repo, "-c", "user.name=test", "-c", "user.email=test@example.org",
            "-c", "commit.gpgsign=false", "commit", "-qm", "fixture")
        return git(self.repo, "rev-parse", "HEAD").decode().strip()

    def update(self):
        target = self.commit()
        git(self.repo, "tag", "v1.1.0")
        sync(self.repo, "v1.1.0")
        return target

    def test_update_and_rerun(self):
        excluded = ["samples/images/x.png", "docs/images/x.png", "install.py",
                    "tools/setup_renderer.py", "tools/rhwp_www/a", ".github/workflows/a.yml"]
        for name in excluded + ["tools/build.py"]:
            path = self.repo / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(b"new")
        target = self.update()
        sync(self.repo, "v1.1.0")
        self.assertEqual((SKILL / "SKILL.md").read_bytes(), self.local + b"new")
        self.assertEqual((SKILL / BASIC).read_bytes(), b"local")
        self.assertEqual((SKILL / "tools/build.py").read_bytes(), b"new")
        for name in excluded + ["obsolete.py", "requirements.txt"]:
            self.assertFalse((SKILL / name).exists())
        self.assertIn(target, MANIFEST.read_text())
        self.assertIn(f"{target} (1.1.0)", NOTICE.read_text())

    def test_dependency_review(self):
        (self.repo / "requirements.txt").write_bytes(b"new")
        with self.assertRaisesRegex(ValueError, "requirements"):
            self.update()
        self.assertTrue((SKILL / "obsolete.py").exists())

    def test_local_edit(self):
        (SKILL / "obsolete.py").write_bytes(b"local edit")
        with self.assertRaisesRegex(ValueError, "Local changes"):
            self.update()
        self.assertEqual((SKILL / "obsolete.py").read_bytes(), b"local edit")

    def test_reject_reserved_path(self):
        (self.repo / BASIC).write_bytes(b"collision")
        with self.assertRaisesRegex(ValueError, "Unexpected upstream"):
            self.update()

    def test_reject_unstable_tag(self):
        with self.assertRaisesRegex(ValueError, "stable"):
            sync(self.repo, "v1.1.0-beta")


if __name__ == "__main__":
    unittest.main()
