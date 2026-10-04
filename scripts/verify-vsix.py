"""Verify the produced archive and extract/read it in a task-owned temporary directory."""
import hashlib
import json
import sys
import tempfile
import zipfile
from pathlib import Path

file = Path(sys.argv[1]).resolve()
expected = {
    '[Content_Types].xml', 'extension.vsixmanifest',
    'extension/LICENSE.txt', 'extension/changelog.md', 'extension/readme.md',
    'extension/package.json', 'extension/language-configuration.json',
    'extension/bin/sas-runner.js', 'extension/python/sas_runner.py', 'extension/python/README.md',
    'extension/docs/ARCHITECTURE.md', 'extension/docs/USER_GUIDE.md', 'extension/docs/SASPY_ONDEMAND_SETUP.md',
    'extension/programs/example.sas', 'extension/programs/intentional-error.sas', 'extension/programs/selection-example.sas',
    *('extension/src/' + n for n in ['extension.js', 'runController.js', 'diagnostics.js', 'settings.js']),
    *('extension/src/shared/' + n for n in ['environment.js', 'protocol.js', 'runSasProcess.js', 'outputFormatter.js']),
}
with zipfile.ZipFile(file) as archive:
    names = archive.namelist()
    assert len(names) == len(set(names)) and set(names) == expected, set(names) ^ expected
    assert archive.testzip() is None
    with tempfile.TemporaryDirectory(prefix='sas-runner-vsix-inspect-') as temp:
        root = Path(temp).resolve()
        for item in archive.infolist():
            destination = (root / item.filename).resolve()
            assert root in destination.parents and not ((item.external_attr >> 16) & 0o170000) == 0o120000
            data = archive.read(item)
            assert b'KVN-2507' not in data and b'FAKE_TEST_SECRET' not in data
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
            assert destination.read_bytes() == data
        manifest = json.loads((root / 'extension/package.json').read_text(encoding='utf-8'))
        assert manifest['publisher'] + '.' + manifest['name'] == 'local-dev.sas-runner-vscode'
        assert manifest['version'] == '0.4.0'
        assert not manifest.get('dependencies')
print(json.dumps({'ok': True, 'version': manifest['version'], 'sha256': hashlib.sha256(file.read_bytes()).hexdigest(),
                  'file_count': len(names), 'archive_bytes': file.stat().st_size, 'files': sorted(names)}, indent=2))
