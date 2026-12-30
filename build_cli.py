"""Reproducible, dependency-free zipapp. SDK dependencies stay external."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).parent
files = {
    '__main__.py': 'cli/main.py', 'runner.py': 'cli/runner.py',
    'run.py': 'docs/kit/run.py', 'requirements.txt': 'docs/kit/requirements.txt',
    'tickets.json': 'docs/tickets.json', 'LICENSE': 'LICENSE'
}
files.update({'research.py':'cli/research.py','preferences.py':'cli/preferences.py','generative.py':'cli/generative.py','run_report.py':'cli/run_report.py','autopilot.py':'cli/autopilot.py','inkling_local.py':'cli/inkling_local.py','tools_cli.py':'cli/tools_cli.py','filter_data.py':'cli/filter_data.py'})
for path in sorted((root/'cli/skills').iterdir()):
    if path.suffix in ('.py','.json') or path.name=='LICENSE':
        files['SKILLS-LICENSE' if path.name=='LICENSE' else path.name]=path
with ZipFile(root/'docs/train.pyz', 'w') as archive:
    for name, source in files.items():
        archive.writestr(ZipInfo(name), (root/source).read_bytes(), compress_type=ZIP_DEFLATED)
