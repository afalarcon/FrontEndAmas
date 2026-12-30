import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock

from verificar_imagen import InvalidPackage, verify_bundle, verify_loaded_image


class BundleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)
        self.sha = 'a' * 40
        self.image_id = 'sha256:' + 'b' * 64
        self.write('image.tar.gz', b'imagen de prueba')
        self.write('image.tar.gz.sha256', hashlib.sha256(b'imagen de prueba').hexdigest() + '  image.tar.gz\n')
        self.write('image-id.txt', self.image_id + '\n')
        self.write('source-sha.txt', self.sha + '\n')

    def write(self, name, data):
        path = self.path / name
        path.write_bytes(data if isinstance(data, bytes) else data.encode())

    def test_valid_bundle(self):
        self.assertEqual(verify_bundle(self.path, self.sha)[1], self.image_id)

    def test_changed_payload_is_rejected(self):
        self.write('image.tar.gz', b'alterada')
        with self.assertRaises(InvalidPackage):
            verify_bundle(self.path, self.sha)

    def test_wrong_source_is_rejected(self):
        with self.assertRaises(InvalidPackage):
            verify_bundle(self.path, 'c' * 40)

    def test_invalid_checksum_format_is_rejected(self):
        self.write('image.tar.gz.sha256', '0' * 64 + '  otro-archivo\n')
        with self.assertRaises(InvalidPackage):
            verify_bundle(self.path, self.sha)

    def test_symlink_and_unexpected_file_are_rejected(self):
        (self.path / 'source-sha.txt').unlink()
        (self.path / 'source-sha.txt').symlink_to(self.path / 'image-id.txt')
        with self.assertRaises(InvalidPackage):
            verify_bundle(self.path, self.sha)
        (self.path / 'source-sha.txt').unlink()
        self.write('source-sha.txt', self.sha)
        self.write('extra', '')
        with self.assertRaises(InvalidPackage):
            verify_bundle(self.path, self.sha)

    @patch('verificar_imagen.subprocess.run')
    def test_loaded_image_os_and_architecture(self, run):
        run.return_value = Mock(returncode=0, stdout=f'{self.image_id} linux amd64\n')
        verify_loaded_image(self.image_id)
        run.return_value.stdout = f'{self.image_id} linux arm64\n'
        with self.assertRaises(InvalidPackage):
            verify_loaded_image(self.image_id)
        run.return_value.returncode = 1
        with self.assertRaises(InvalidPackage):
            verify_loaded_image(self.image_id)


if __name__ == '__main__':
    unittest.main()
