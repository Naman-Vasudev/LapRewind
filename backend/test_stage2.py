import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import imports
import main
from fastapi.testclient import TestClient
from open_data import CURRENT, calendar, read


class StageTwo(unittest.TestCase):
    def test_calendar_ignores_cancelled_and_sprint(self):
        with TemporaryDirectory() as temp, patch("open_data.ROOT", Path(temp)):
            base = {
                "session_name": "Race",
                "location": "Example",
                "country_name": "Australia",
                "circuit_short_name": "Melbourne",
                "date_start": "2025-04-01T00:00:00+00:00",
                "date_end": "2025-04-01T01:00:00+00:00",
                "meeting_key": 1,
                "session_key": 12,
            }
            rows = [
                dict(base, is_cancelled=True),
                dict(base, session_name="Sprint"),
                base,
            ]
            Path(temp, "season-2025.json").write_text(json.dumps(rows))
            Path(temp, "meetings-2025.json").write_text("[]")
            self.assertEqual([x["id"] for x in calendar(2025)], ["2025_01"])

    def test_cache_isolation(self):
        with TemporaryDirectory() as temp, patch("open_data.ROOT", Path(temp)):
            for key in [1, 2]:
                token = CURRENT.set(key)
                try:
                    with patch(
                        "open_data.fetch",
                        return_value=f"session_key,driver_number\n{key},5\n".encode(),
                    ) as fetch:
                        self.assertEqual(read("location", 5).session_key.iloc[0], key)
                        read("location", 5)
                        self.assertEqual(fetch.call_count, 1)
                finally:
                    CURRENT.reset(token)

    def test_api_job(self):
        c = TestClient(main.app)
        headers = {"X-LapRewind": "launcher"}
        with (
            patch.object(imports, "job", {"state": "idle"}),
            patch.object(imports, "Thread"),
        ):
            self.assertEqual(c.post("/api/import/2025/1").status_code, 403)
            self.assertEqual(
                c.post("/api/import/2025/1", headers=headers).status_code, 202
            )
            self.assertEqual(
                c.post("/api/import/2025/2", headers=headers).status_code, 409
            )
            c.delete("/api/import", headers=headers)
            self.assertTrue(imports.cancel.is_set())
            imports.cancel.clear()
