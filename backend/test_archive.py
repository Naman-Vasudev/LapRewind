"""Regression checks for the public Melbourne archive adapter."""

import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
from archive import driver_data


class Archive(unittest.TestCase):
    def test_lap_anchors_and_channels(self):
        car = pd.DataFrame(
            {
                "t": [0, 1, 2, 3, 4],
                "speed": [100] * 5,
                "rpm": [9000] * 5,
                "throttle": [104] * 5,
                "brake": [0, 100, 0, 0, 0],
                "n_gear": [4, 6, 6, 6, 6],
                "drs": [0, 12, 12, 0, 0],
            }
        )
        loc = pd.DataFrame(
            {"t": [0, 0.5, 2, 4], "x": [10, 20, 50, 100], "y": [30] * 4, "z": [15] * 4}
        )
        laps = pd.DataFrame({"t": [0, 2], "lap_number": [1, 2], "lap_duration": [2, 2]})
        with patch("archive.channel", side_effect=[car, loc]):
            data = driver_data(4, laps, pd.DataFrame(), None, 4)
        np.testing.assert_allclose(data[:, 4], [0, 0.25, 0.5, 1, 1.5, 2])
        np.testing.assert_allclose(data[1, 1:4], [2, 3, 1.5])
        self.assertEqual(data[1, 9], 4)
        self.assertEqual(data[2, 8], 1)
        self.assertEqual(data[2, 7], 100)

    def test_missing_starter(self):
        car = pd.DataFrame({"speed": [0, 0]})
        loc = pd.DataFrame({"x": [0, 0], "y": [0, 0]})
        with patch("archive.channel", side_effect=[car, loc]):
            self.assertIsNone(driver_data(6, None, None, None, 10))
