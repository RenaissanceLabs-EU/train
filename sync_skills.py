"""Vendor an explicit set of source files from a reviewed Renaissance Skills checkout."""
import sys
from pathlib import Path

source=Path(sys.argv[1])
dest=Path(__file__).parent/'cli'/'skills'
dest.mkdir(exist_ok=True)
files={
 'hf-dataset-search':'hfmeta', 'hf-model-search':'hfmodels',
 'dataset-quality':'dataset_quality', 'multilingual-dataset-quality':'multilingual_quality',
 'nemotron-personas-builder':'personas_cli', 'open-data':'open_data',
 'renaissance-skill-finder':'find_renaissance_skill', 'training-strategy':'training_strategy',
 'synthetic-training-data':'synthetic_training_data',
}
for skill,module in files.items():
    (dest/(module+'.py')).write_bytes((source/skill/'scripts'/(module+'.py')).read_bytes())
(dest/'rubric.json').write_bytes((source/'multilingual-dataset-quality/references/rubric.json').read_bytes())
(dest/'LICENSE').write_bytes((source/'LICENSE').read_bytes())
