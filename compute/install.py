"""Install in a private folder containing key, train.pyz and mini.py."""
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys

home=Path.home()
folder=Path(__file__).resolve().parent
label='eu.renaissancelabs.train-mini'
target=home/'Library/LaunchAgents'/(label+'.plist')
assert re.fullmatch('[a-f0-9]{64}',(folder/'key').read_text().strip())
assert (folder/'train.pyz').is_file() and (folder/'mini.py').is_file()
assert not (folder/'key').stat().st_mode & 0o077
assert (home/'inkling2-mlx/models').is_dir()
domain='gui/'+str(os.getuid())
os.umask(0o077)
config=dict(Label=label,ProgramArguments=[sys.executable,'-I',str(folder/'mini.py')],
            WorkingDirectory=str(folder),RunAtLoad=True,KeepAlive=True,ThrottleInterval=30,
            ProcessType='Background',StandardOutPath=str(folder/'worker.log'),StandardErrorPath=str(folder/'errors.log'))
if target.exists():
    old=plistlib.loads(target.read_bytes())
    if old.get('WorkingDirectory')!=str(folder):
        sys.exit('Different installation exists')
    subprocess.run(['launchctl','bootout',domain+'/'+label],check=False)
target.write_bytes(plistlib.dumps(config))
subprocess.run(['launchctl','bootstrap',domain,str(target)],check=True)
