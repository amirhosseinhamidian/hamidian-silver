import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


NGINX = Path(__file__).parent / "nginx"
PAGE = "storefront-maintenance.html"


class StorefrontMaintenanceInstallTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = tempfile.TemporaryDirectory()
        cls.addClassCleanup(root.cleanup)
        cls.bundle = Path(root.name) / "bundle"
        subprocess.run(["node", NGINX / "build-storefront-maintenance.mjs", cls.bundle], check=True)

    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name) / "webroot"
        self.root.mkdir()

    def install(self, bundle):
        return subprocess.run(
            [
                "python3",
                NGINX / "install-storefront-maintenance.py",
                bundle,
                "--webroot",
                self.root,
            ],
            capture_output=True,
        )

    def test_publishes_all_versioned_assets_and_preserves_rollback_on_reinstall(self):
        page = self.root / PAGE
        page.write_text("previous page")
        for _ in range(2):
            result = self.install(self.bundle)
            self.assertEqual(result.returncode, 0, result.stderr.decode())

        self.assertEqual(page.read_bytes(), (self.bundle / PAGE).read_bytes())
        self.assertEqual((self.root / (PAGE + ".previous")).read_text(), "previous page")
        for asset in (self.bundle / "__maintenance_assets").glob("*/*"):
            installed = self.root / asset.relative_to(self.bundle)
            self.assertEqual(installed.read_bytes(), asset.read_bytes())
            self.assertEqual(installed.stat().st_mode & 0o777, 0o644)

    def test_rejects_tampered_bundle_before_replacing_current_html(self):
        tampered = self.root.parent / "tampered"
        shutil.copytree(self.bundle, tampered)
        (css,) = (tampered / "__maintenance_assets").glob("*/maintenance.css")
        css.write_text("changed")
        page = self.root / PAGE
        page.write_text("current page")

        result = self.install(tampered)

        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"asset checksums do not match", result.stderr)
        self.assertEqual(page.read_text(), "current page")
        self.assertFalse((self.root / "__maintenance_assets").exists())
