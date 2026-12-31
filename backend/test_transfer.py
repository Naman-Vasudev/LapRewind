import unittest
from unittest.mock import patch, Mock, MagicMock
from concurrent.futures import ThreadPoolExecutor
import open_data
from transfer import METER, Transfer


class TransferTests(unittest.TestCase):
    def test_phase_estimates(self):
        now = [0]
        m = Transfer(lambda: now[0])
        m.plan(8, 100)
        self.assertIsNone(m.snapshot()["etaSeconds"])
        with ThreadPoolExecutor(4) as workers:
            list(workers.map(m.record, [10000] * 4))
        now[0] = 4
        m.complete()
        m.complete()
        self.assertEqual(m.snapshot()["bytesPerSecond"], 10000)
        self.assertEqual(m.snapshot()["etaSeconds"], 20)
        now[0] = 15
        self.assertEqual(m.snapshot()["bytesPerSecond"], 0)
        m.export(0, 100)
        now[0] = 17
        m.export(20, 100)
        self.assertEqual(m.snapshot()["etaSeconds"], 8)
        self.assertEqual(m.snapshot()["downloadedBytes"], 40000)

    def test_cached_plan(self):
        m = Transfer()
        m.plan(0, 250)
        self.assertEqual(m.snapshot()["phase"], "Processing")
        self.assertEqual(m.snapshot()["bytesPerSecond"], 0)
        self.assertEqual(m.snapshot()["etaSeconds"], 20)

    def test_stream_uses_transport_bytes(self):
        m = Transfer()
        token = METER.set(m)
        session = Mock()
        response = MagicMock(status_code=200)
        session.http.get.return_value = response
        response.iter_content.return_value = [b"hello", b" world"]
        response.raw.tell.side_effect = [3, 7]
        try:
            with (
                patch.object(open_data, "clients", session),
                patch.object(open_data, "last", 0),
            ):
                self.assertEqual(open_data.fetch("location", {}), b"hello world")
                self.assertEqual(m.snapshot()["downloadedBytes"], 7)
        finally:
            METER.reset(token)
