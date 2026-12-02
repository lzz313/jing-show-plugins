import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


MOD = Path(__file__).resolve().parents[1] / "herdr" / "jing-show"
SPEC = importlib.util.spec_from_file_location("herdr_update", MOD / "update.py")
updater = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(updater)


class HerdrUpdateTest(unittest.TestCase):
    def setUp(self):
        work = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.app_home = work / "herdr home"
        self.installed = self.app_home / "mods" / "jing-show"
        self.repo = work / "repository"
        self.repo.mkdir()
        self.enterContext(patch.object(updater, "REPOSITORY", str(self.repo)))

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, text=True).strip()

    def release(self, version, *, tag=None, annotated=False):
        source = self.repo / updater.MOD_PATH
        (source / "lib").mkdir(parents=True, exist_ok=True)
        (source / "main.js").write_text(f"// v{version}", encoding="utf-8")
        (source / "mod.json").write_text('{"size":360}', encoding="utf-8")
        (source / "version.txt").write_text(version, encoding="utf-8")
        (source / "update.py").write_bytes((MOD / "update.py").read_bytes())
        (source / "lib" / "jing-client.mjs").write_text("export {}", encoding="utf-8")
        self.git("add", ".")
        self.git("commit", "-qm", version)
        options = ["-a", "-m", "stable"] if annotated else []
        self.git("tag", "-f", *options, tag or f"v{version}")
        return self.git("rev-parse", "HEAD")

    def init_repository(self):
        self.git("init", "-q")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "tests@example.com")
        self.git("config", "commit.gpgsign", "false")
        self.git("config", "tag.gpgsign", "false")
        self.git("config", "core.hooksPath", str(self.repo / "empty-hooks"))

    def test_local_migration_preserves_settings_and_backup(self):
        self.installed.mkdir(parents=True)
        original = '{"size":720,"place":"none"}'
        (self.installed / "mod.json").write_text(original, encoding="utf-8")
        (self.installed / "main.js").write_text("// legacy", encoding="utf-8")
        (self.installed / "custom.txt").write_text("keep", encoding="utf-8")
        (self.installed.parent / "another-mod").mkdir()

        result = json.loads(subprocess.check_output([
            sys.executable, "-B", str(MOD / "update.py"), "--app-home", str(self.app_home), "install-local",
        ], text=True))
        self.assertEqual(result["version"], updater.read_version(MOD))
        self.assertEqual((self.installed / "mod.json").read_text(encoding="utf-8"), original)
        self.assertEqual((self.installed / "custom.txt").read_text(encoding="utf-8"), "keep")
        self.assertEqual((self.installed / "main.js").read_bytes(), (MOD / "main.js").read_bytes())
        backup = Path(result["backup"])
        self.assertEqual((backup / "main.js").read_text(encoding="utf-8"), "// legacy")
        self.assertIn(self.app_home / "jing-show-backups", backup.parents)
        self.assertTrue((self.installed.parent / "another-mod").is_dir())

    def test_installs_latest_numeric_stable_tag_at_its_peeled_commit(self):
        self.init_repository()
        updater.install(self.app_home, source=MOD)
        self.release("0.9.0")
        expected = self.release("0.10.0", annotated=True)
        self.release("0.11.0", tag="v0.11.0-rc.1")
        latest = updater.latest_release()
        self.assertEqual(latest, {"version": "0.10.0", "commit": expected})

        result = updater.install(self.app_home, **latest)
        self.assertEqual(updater.read_version(self.installed), "0.10.0")
        self.assertEqual(updater.read_version(Path(result["backup"])), updater.read_version(MOD))
        with self.assertRaisesRegex(RuntimeError, "已安装或更旧"):
            updater.install(self.app_home, **latest)

    def test_rejects_moved_tag_before_modifying_installation(self):
        self.init_repository()
        updater.install(self.app_home, source=MOD)
        self.release("0.10.0", annotated=True)
        latest = updater.latest_release()
        self.release("0.10.1", tag="v0.10.0", annotated=True)
        with self.assertRaisesRegex(RuntimeError, "发布标签已变更"):
            updater.install(self.app_home, **latest)
        self.assertEqual(updater.read_version(self.installed), updater.read_version(MOD))
        self.assertFalse((self.app_home / "jing-show-backups").exists())

    def test_restores_previous_installation_when_final_rename_fails(self):
        updater.install(self.app_home, source=MOD)
        (self.installed / "main.js").write_text("// custom", encoding="utf-8")
        replace = updater.os.replace

        def refuse_staged(source, dest):
            if source.name == "staged":
                raise OSError("install failed")
            replace(source, dest)

        with patch.object(updater.os, "replace", side_effect=refuse_staged):
            with self.assertRaisesRegex(OSError, "install failed"):
                updater.install(self.app_home, source=MOD)
        self.assertEqual((self.installed / "main.js").read_text(encoding="utf-8"), "// custom")
        updater.install(self.app_home, source=MOD)
        self.assertEqual((self.installed / "main.js").read_bytes(), (MOD / "main.js").read_bytes())

    def test_refuses_a_concurrent_install_and_allows_retry_after_unlock(self):
        self.app_home.mkdir(parents=True)
        with updater.upgrade_lock(self.app_home):
            with self.assertRaisesRegex(RuntimeError, "无法锁定"):
                updater.install(self.app_home, source=MOD)
        self.assertEqual(updater.install(self.app_home, source=MOD)["version"], updater.read_version(MOD))


if __name__ == "__main__":
    unittest.main()
