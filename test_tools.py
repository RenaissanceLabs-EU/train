import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

cli=Path(__file__).parent/'docs/train.pyz'


def invoke(*args):
    return subprocess.check_output([sys.executable,'-I',str(cli),*map(str,args)],text=True)


class Tools(unittest.TestCase):
    def test_commands(self):
        for command in ('models','datasets','quality','multilingual','skills','personas','open-data','filter','synth','plan'):
            self.assertIn('usage',invoke(command,'--help'))
        self.assertIn('Swedish',invoke('multilingual','rubric','--lang','sv'))

    def test_filter(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            def row(text,target='x',**meta):
                return json.dumps(dict(input=text,output={'team':target},meta=meta))
            hold=d/'held'
            hold.write_text(row('New case',group='A'))
            rows=[row('new CASE'),row('Keep'),row('ＫＥＥＰ'),row('changed',group='A'),
                  row('example@example.com'),row('dispute'),row('Dispute','y'),'{}','bad json']
            (d/'data').write_text('\n'.join(rows))
            receipt=json.loads(invoke('filter',d/'data','--holdout',hold,'--out',d/'clean'))
            self.assertEqual(receipt['kept'],1)
            self.assertEqual(receipt['reasons'],dict(held_out=2,duplicate=1,sensitive=1,conflicting_targets=2,schema=2))
            self.assertNotIn('example@example.com',(d/'clean/receipt.json').read_text())
            self.assertEqual((d/'data').read_text(),'\n'.join(rows))

    def test_flow(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            invoke('demo',d/'project')
            raw=d/'pairs'
            raw.write_text(invoke('synth','preference','--count','5'))
            invoke('filter',raw,'--kind','preference','--out',d/'clean')
            decision=json.loads(invoke('plan','Write answers','--data',d/'clean/accepted.jsonl'))
            self.assertEqual(decision['recommendation'],'DPO')
            self.assertEqual(decision['pairs'],5)
            self.assertIn('8 train',invoke('check',d/'project'))
            self.assertIn('quality_score',invoke('quality','eval',d/'project/train.jsonl','--type','sft','--format','json'))


if __name__=='__main__':
    unittest.main()
