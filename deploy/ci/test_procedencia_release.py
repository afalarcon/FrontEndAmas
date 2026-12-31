"""Comprueba el bloque real de procedencia sin usar credenciales de GitHub."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class ReleaseProvenanceTests(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[2]
        workflows = root / '.github/workflows'
        self.path = next((workflows / name for name in ('api-release-check.yml', 'frontend-release-check.yml')
                          if (workflows / name).is_file()), None)
        if not self.path:
            self.skipTest('La prueba se ejecuta desde un repositorio de aplicación')
        self.kind = 'api' if self.path.name.startswith('api') else 'frontend'
        text = self.path.read_text()
        section = text.split('- name: Verify CI provenance', 1)[1].split('      - name:', 1)[0]
        self.shell = '\n'.join(line[10:] for line in section.split('        run: |\n', 1)[1].splitlines())
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.directory = Path(self.tmp.name)
        executable = self.directory / 'gh'
        executable.write_text('#!/bin/sh\ncase "$*" in *git/ref/heads/main*) cat "$MAIN_FILE";; *) cat "$RUN_FILE";; esac\n')
        executable.chmod(0o700)
        self.sha = 'a' * 40
        self.record = {'repository': {'full_name': 'owner/repo'}, 'head_repository': {'full_name': 'owner/repo'},
                       'head_sha': self.sha, 'event': 'push', 'head_branch': 'main',
                       'path': '.github/workflows/' + self.kind + '-ci.yml',
                       'status': 'completed', 'conclusion': 'success', 'run_attempt': 1}

    def check(self, record, main_sha, ref='refs/heads/main'):
        (self.directory / 'run-input.json').write_text(json.dumps(record))
        (self.directory / 'main-sha').write_text(main_sha + '\n')
        env = dict(os.environ, GH_TOKEN='test-only', REQUESTED_RUN='123', REQUESTED_SHA=self.sha,
                   GITHUB_REPOSITORY='owner/repo', GITHUB_REF=ref, RUNNER_TEMP=str(self.directory),
                   GITHUB_OUTPUT=str(self.directory / 'output'), RUN_FILE=str(self.directory / 'run-input.json'),
                   MAIN_FILE=str(self.directory / 'main-sha'), PATH=str(self.directory) + os.pathsep + os.environ['PATH'])
        return subprocess.run(['bash', '-c', self.shell], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE).returncode

    def test_accepts_successful_current_main(self):
        self.assertEqual(self.check(self.record, self.sha), 0)

    def test_rejects_stale_and_untrusted_runs(self):
        self.assertNotEqual(self.check(self.record, self.sha, ref='refs/heads/staging'), 0)
        self.assertNotEqual(self.check(self.record, 'b' * 40), 0)
        for field, value in (('event', 'pull_request'), ('head_branch', 'staging'),
                             ('conclusion', 'failure'), ('status', 'in_progress'),
                             ('path', '.github/workflows/legacy.yml'), ('run_attempt', 0),
                             ('head_repository', {'full_name': 'other/repo'})):
            with self.subTest(field=field):
                record = dict(self.record, **{field: value})
                self.assertNotEqual(self.check(record, self.sha), 0)


if __name__ == '__main__':
    unittest.main()
