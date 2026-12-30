import hashlib
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

from verificar_archivo_docker import InvalidImageArchive, verify


def data(value):
    return json.dumps(value, separators=(',', ':')).encode()


def hexdigest(value):
    return hashlib.sha256(value).hexdigest()


class DockerArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.archive = Path(self.temp.name) / 'image.tar.gz'
        self.sha = 'a' * 40
        self.tag = 'ci-' + self.sha
        self.full_tag = 'amas-front:' + self.tag
        self.config = data({'os': 'linux', 'architecture': 'amd64'})
        self.image_id = 'sha256:' + hexdigest(self.config)
        self.layer = b'capa-ficticia'
        self.layer_digest = hexdigest(self.layer)
        self.legacy = [{'Config': 'blobs/sha256/' + self.image_id[7:], 'RepoTags': [self.full_tag],
                        'Layers': ['blobs/sha256/' + self.layer_digest]}]
        self.oci = {'schemaVersion': 2, 'config': {'digest': self.image_id, 'size': len(self.config)},
                    'layers': [{'digest': 'sha256:' + self.layer_digest, 'size': len(self.layer)}]}
        self.extra = []
        self.index_mode = False
        self.bad_attestation = False
        self.extra_platform = False

    def write(self):
        oci_bytes = data(self.oci)
        oci_digest = hexdigest(oci_bytes)
        top_bytes = oci_bytes
        top_media = 'application/vnd.oci.image.manifest.v1+json'
        additional = {}
        if self.index_mode:
            attestation = data({'schemaVersion': 2, 'layers': []})
            attestation_digest = hexdigest(attestation)
            manifests = [{'mediaType': top_media, 'digest': 'sha256:' + oci_digest, 'size': len(oci_bytes),
                          'platform': {'architecture': 'amd64', 'os': 'linux'}},
                         {'mediaType': top_media, 'digest': 'sha256:' + attestation_digest, 'size': len(attestation),
                          'platform': {'architecture': 'unknown', 'os': 'unknown'},
                          'annotations': {'vnd.docker.reference.type': 'attestation-manifest',
                                          'vnd.docker.reference.digest': 'sha256:' + ('0' * 64 if self.bad_attestation else oci_digest)}}]
            if self.extra_platform:
                manifests.append(dict(manifests[0]))
            top_bytes = data({'schemaVersion': 2, 'manifests': manifests})
            top_media = 'application/vnd.oci.image.index.v1+json'
            self.image_id = 'sha256:' + hexdigest(top_bytes)
            additional = {'blobs/sha256/' + oci_digest: oci_bytes,
                          'blobs/sha256/' + attestation_digest: attestation}
        else:
            self.image_id = 'sha256:' + hexdigest(self.config)
        top_digest = hexdigest(top_bytes)
        index = {'schemaVersion': 2, 'manifests': [{'mediaType': top_media,
                 'digest': 'sha256:' + top_digest, 'size': len(top_bytes),
                 'annotations': {'org.opencontainers.image.ref.name': self.tag,
                                 'io.containerd.image.name': 'docker.io/library/' + self.full_tag}}]}
        files = {'manifest.json': data(self.legacy), 'index.json': data(index),
                 'repositories': data({'amas-front': {self.tag: 'a' * 64}}),
                 'blobs/sha256/' + hexdigest(self.config): self.config,
                 'blobs/sha256/' + top_digest: top_bytes,
                 'blobs/sha256/' + self.layer_digest: self.layer}
        files.update(additional)
        if self.index_mode:
            del files['repositories']
        with tarfile.open(self.archive, 'w:gz') as tar:
            for name, value in files.items():
                info = tarfile.TarInfo(name); info.size = len(value)
                tar.addfile(info, io.BytesIO(value))
            for info in self.extra:
                tar.addfile(info, io.BytesIO(b'') if info.isfile() else None)
        return hexdigest(self.archive.read_bytes())

    def validate(self, digest):
        return verify(self.archive, service='amas-front', source_sha=self.sha,
                      expected_archive_sha=digest, expected_image_id=self.image_id)

    def test_accepts_single_matching_image(self):
        self.assertTrue(self.validate(self.write()))

    def test_rejects_extra_tag_and_archive_digest(self):
        self.legacy[0]['RepoTags'].append('amas-front:latest')
        with self.assertRaises(InvalidImageArchive): self.validate(self.write())
        with self.assertRaises(InvalidImageArchive): self.validate('0' * 64)

    def test_rejects_multiple_images_wrong_config_and_layers(self):
        for mutation in ('multiple', 'config', 'layer'):
            with self.subTest(mutation=mutation):
                previous_legacy = json.loads(json.dumps(self.legacy)); previous_oci = json.loads(json.dumps(self.oci))
                if mutation == 'multiple': self.legacy.append(self.legacy[0])
                if mutation == 'config': self.oci['config']['digest'] = 'sha256:' + '0' * 64
                if mutation == 'layer': self.oci['layers'][0]['size'] += 1
                with self.assertRaises(InvalidImageArchive): self.validate(self.write())
                self.legacy, self.oci = previous_legacy, previous_oci

    def test_rejects_links_traversal_and_duplicate_names(self):
        for name, entry_type in (('link', tarfile.SYMTYPE), ('../escape', tarfile.REGTYPE),
                                 ('manifest.json', tarfile.REGTYPE), ('blobs//escape', tarfile.REGTYPE)):
            with self.subTest(name=name):
                info = tarfile.TarInfo(name); info.type = entry_type
                if entry_type == tarfile.SYMTYPE: info.linkname = '/etc/passwd'
                self.extra = [info]
                with self.assertRaises(InvalidImageArchive): self.validate(self.write())

    def test_rejects_equivalent_directory_names(self):
        first = tarfile.TarInfo('blobs'); first.type = tarfile.DIRTYPE
        second = tarfile.TarInfo('blobs/'); second.type = tarfile.DIRTYPE
        self.extra = [first, second]
        with self.assertRaises(InvalidImageArchive): self.validate(self.write())

    def test_accepts_buildx_index_and_bound_attestation(self):
        self.index_mode = True
        self.assertTrue(self.validate(self.write()))

    def test_rejects_extra_platform_and_unbound_attestation(self):
        self.index_mode = True
        self.bad_attestation = True
        with self.assertRaises(InvalidImageArchive): self.validate(self.write())
        self.bad_attestation = False
        self.extra_platform = True
        with self.assertRaises(InvalidImageArchive): self.validate(self.write())


if __name__ == '__main__':
    unittest.main()
