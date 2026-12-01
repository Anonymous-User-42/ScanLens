import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import usb

class UsbTests(unittest.TestCase):
    def test_parse_devices(self):
        self.assertEqual(usb.devices('List of devices attached\nA device product:x\nB unauthorized usb:1\nC offline\n'), {'A':'device','B':'unauthorized','C':'offline'})

    def test_serial_specific_launch(self):
        def reply(*args):
            return SimpleNamespace(returncode=0, stdout='UsbFfs tcp:8001 tcp:8001' if '--list' in args else '', stderr='')
        with patch.object(usb, 'adb', side_effect=reply) as mocked:
            usb.connect('A', 8001)
            self.assertEqual(mocked.call_args_list[0].args, ('-s','A','reverse','tcp:8001','tcp:8001'))
            self.assertIn('http://localhost:8001/?debug=1', mocked.call_args_list[2].args)

if __name__ == '__main__':
    unittest.main()
