"""Offline checks for the TI release client. Never contacts GitHub or launches Setup."""
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

QA = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(QA.parents[1] / "app"))
import ti_update as update

NAME = "TI工具箱_V1.5.1_安装包.exe"
TAG = "V1.5.1"
BASE = "https://github.com/" + update.DEFAULT_REPO + "/releases/"
BLOB = b"MZ" + bytes(58) + (64).to_bytes(4, "little") + b"PE\0\0" + bytes(600000)
SHA = hashlib.sha256(BLOB).hexdigest()


class Reply(io.BytesIO):
    def __init__(self, body, status=200, **headers):
        super().__init__(body)
        self.status = status
        self.headers = {"Content-Length": str(len(body)), **headers}


class UpdateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=QA)
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.version = "1.5.0"
        self.sha = SHA
        self.tag = TAG
        self.client = update.Updater(self.root, self.get, lambda: self.version,
                                     lambda: update.DEFAULT_REPO)
        self.headers = []

    def get(self, url, headers=None, timeout=None):
        self.assertTrue(url.startswith(BASE.rstrip("/")))
        if url.endswith(".atom"):
            return Reply(('<feed><entry><title>TI</title><link href="' + BASE +
                          'tag/' + self.tag + '"/></entry></feed>').encode())
        if "/expanded_assets/" in url:
            return Reply("".join('<a href="' + BASE + 'download/' + self.tag + '/' +
                                 quote(n) + '">asset</a>' for n in (NAME, "SHA256SUMS")).encode())
        if url.endswith("SHA256SUMS"):
            return Reply((self.sha + "  " + NAME).encode())
        self.headers.append(headers)
        if "Range" in headers:
            n = int(headers["Range"][6:-1])
            return Reply(BLOB[n:], 206, ETag='"TI"', **{
                "Content-Range": "bytes %d-%d/%d" % (n, len(BLOB) - 1, len(BLOB))})
        return Reply(BLOB, ETag='"TI"')

    def test_resume_and_switch(self):
        c = self.client
        c.stage.mkdir(parents=True)
        (c.stage / "installer.part").write_bytes(BLOB[:10000])
        update.save_json(c.stage / "partial.json",
                         dict(url=BASE+"download/"+TAG+"/"+quote(NAME), etag='"TI"', sha=SHA))
        r = c.request("update", {})
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.headers[0]["Range"], "bytes=10000-")
        self.assertEqual(c.progress["got"], len(BLOB))
        for p in ("data/mapping", "data/indexes", "output"):
            (self.root / p).mkdir()
        (self.root / "settings.json").write_text("{}")
        with patch.object(update.subprocess, "Popen") as launch:
            self.assertTrue(c.startup())
            self.assertIn("/DIR=" + str(self.root.resolve()), launch.call_args[0][0])
            self.assertFalse(c.pending.exists())
        self.version = "1.5.1"
        new = update.Updater(self.root, self.get, lambda: self.version, lambda: update.DEFAULT_REPO)
        self.assertFalse(new.startup())
        rpt = new.request("update-result", {})["result"]
        self.assertEqual(rpt["missing"], [])
        self.assertTrue(rpt["changelog"])
        self.assertFalse(new.request("update-result", {"seen": self.version})["result"]["changelog"])

    def test_bad_hash_never_stages(self):
        self.sha = "f" * 64
        self.assertEqual(self.client.request("update", {})["code"], "checksum")
        self.assertFalse(self.client.pending.exists())

    def test_tampered_after_download(self):
        r = self.client.request("update", {})
        path = Path(r["staged"])
        path.write_bytes(BLOB[:-1] + b"x")
        with patch.object(update.subprocess, "Popen") as launch:
            self.assertFalse(self.client.startup())
            launch.assert_not_called()

    def test_no_downgrade_or_foreign_install(self):
        self.tag = "V1.3.3fix"
        self.assertEqual(self.client.request("update", {"force": True})["code"], "current")
        self.assertEqual(self.client.request("update", {"repo": "different/repo"})["code"], "repo")
        self.assertFalse(self.headers)

    def test_paths_and_version_boundary(self):
        self.assertTrue(update.tag_in_name(NAME, TAG))
        self.assertFalse(update.tag_in_name(NAME.replace("1.5.1", "1.5.10"), TAG))
        self.assertEqual(update.asset_names('<a href="https://invalid.example/x.exe">',
                                            update.DEFAULT_REPO, TAG), [])
        self.assertEqual(update.repo_name("https://github.com/woqispace/TI-ToolBox.git"),
                         update.DEFAULT_REPO)


if __name__ == "__main__":
    unittest.main(verbosity=2)
