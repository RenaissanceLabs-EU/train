"""Reproducible, dependency-free zipapp. SDK dependencies stay external."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).parent
files = {
    '__main__.py': 'cli/main.py', 'runner.py': 'cli/runner.py',
    'run.py': 'docs/kit/run.py', 'requirements.txt': 'docs/kit/requirements.txt',
    'tickets.json': 'docs/tickets.json', 'LICENSE': 'LICENSE'
}
with ZipFile(root/'docs/train.pyz', 'w') as archive:
    for name, source in files.items():
        archive.writestr(ZipInfo(name), (root/source).read_bytes(), compress_type=ZIP_DEFLATED)
