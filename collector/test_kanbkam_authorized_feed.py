import os
import unittest
from unittest.mock import patch

from kanbkam_authorized_feed import kanbkam_authorized_feed


class KanbkamAdapterTest(unittest.TestCase):
    @patch.dict(os.environ, {}, clear=True)
    def test_requires_written_license_gate(self):
        with self.assertRaisesRegex(ValueError, "الترخيص كتابياً"):
            kanbkam_authorized_feed({})

    @patch.dict(os.environ, {
        "KANBKAM_LICENSE_CONFIRMED": "true",
        "KANBKAM_API_URL": "https://api.partner.example/v1/catalog",
        "KANBKAM_API_HOST": "different.example",
        "KANBKAM_API_TOKEN": "test-token",
    }, clear=True)
    def test_rejects_unapproved_host(self):
        with self.assertRaisesRegex(ValueError, "لا يطابق"):
            kanbkam_authorized_feed({})

    @patch.dict(os.environ, {
        "KANBKAM_LICENSE_CONFIRMED": "true",
        "KANBKAM_API_URL": "http://api.partner.example/v1/catalog",
        "KANBKAM_API_HOST": "api.partner.example",
        "KANBKAM_API_TOKEN": "test-token",
    }, clear=True)
    def test_requires_https(self):
        with self.assertRaises(ValueError):
            kanbkam_authorized_feed({})


if __name__ == "__main__":
    unittest.main()
