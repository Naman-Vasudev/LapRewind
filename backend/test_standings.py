import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import open_data


class Championship(TestCase):
    def test_cached_tables_and_missing_prior_position(self):
        with TemporaryDirectory() as folder, patch.object(open_data, "ROOT", Path(folder)):
            entrants = [dict(number=1, team="T", code="ABC", color="#764db2")]
            row = dict(session_key=9, position_current=1, position_start=None,
                       points_current=25, points_start=0)
            drivers = json.dumps([dict(row, driver_number=1)]).encode()
            teams = json.dumps([dict(row, team_name="T")]).encode()
            with patch.object(open_data, "fetch", side_effect=[drivers, teams]) as api:
                result = open_data.standings(9, "2026_01", entrants)
                self.assertEqual(result["teams"][0]["label"], "T")
                self.assertEqual(result["drivers"][0]["label"], "ABC")
                self.assertIsNone(result["drivers"][0]["previous"])
                self.assertEqual(open_data.standings(9, "2026_01", entrants), result)
                self.assertEqual(api.call_count, 2)

    def test_optional_endpoints(self):
        with TemporaryDirectory() as folder, patch.object(open_data, "ROOT", Path(folder)):
            with patch.object(open_data, "fetch", side_effect=[None, RuntimeError("offline")]):
                self.assertEqual(open_data.standings(9, "2026_01", []), {})
            with patch.object(open_data, "fetch", side_effect=open_data.Cancelled):
                with self.assertRaises(open_data.Cancelled):
                    open_data.standings(9, "2026_01", [])
