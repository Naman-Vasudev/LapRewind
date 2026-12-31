import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import main
import numpy as np
from build_chunks import build, sample
from fastapi.testclient import TestClient
from source import demo, pits


class Replay(unittest.TestCase):
    def test_pit_pairing(self):
        self.assertEqual(pits([12, 50], [4, 31, 65], 90), [(12, 31), (50, 65)])

    def test_steps_and_linear(self):
        raw = np.array([[0] * 14, [2] * 14])
        r, valid = sample(raw, np.array([1]))
        self.assertTrue(valid[0])
        self.assertEqual(r[0, 0], 1)
        self.assertEqual(r[0, 8], 0)

    def test_export_and_api(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(main, "DATA", Path(tmp)),
        ):
            build("demo", demo(), Path(tmp))
            client = TestClient(main.app)
            self.assertEqual(client.get("/api/races").json()[0]["id"], "demo")
            m = client.get("/api/race/demo/manifest.json").json()
            self.assertEqual(m["ticks"], 3600)
            self.assertTrue(
                np.allclose(np.linalg.norm(m["normals"], axis=1), 1, atol=0.001)
            )
            self.assertNotIn("access-control-allow-origin",client.get("/api/races",headers={"origin":"https://example.org"}).headers)
            for n in range(9):
                res = client.get(
                    f"/api/race/demo/chunk/{n}",
                    headers={"origin": "http://localhost:5173"},
                )
                self.assertEqual(res.headers["content-encoding"], "gzip")
                self.assertEqual(res.headers["access-control-allow-origin"], "http://localhost:5173")
                frames = res.json()
                self.assertEqual(len(frames), 400)
                self.assertEqual(len(frames[0][0]), len(m["fields"]))
                if n == 4:
                    self.assertEqual(frames[300][1][13], 1)
            self.assertEqual(client.get("/api/race/demo/chunk/9").status_code, 404)
