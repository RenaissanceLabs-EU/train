"""Offline agent regression tests. No weights, Hub or hardware needed."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).parent/'docs/train.pyz'))
import autopilot as agent


def row(x,y):
    return {'input':x,'output':{'label':y}}


class AutoTests(unittest.TestCase):
    def test_splits(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d)
            labels=['shipping','returns']
            data={s:[row(f'{s} {i} {y}',y) for y in labels for i in range(10)] for s in ('train','test')}
            data['train'].extend([data['test'][1],data['train'][3],row('person@example.com','returns')])
            report={}
            groups=agent.prepare(folder,labels,data,4,report)
            self.assertEqual(report['screening']['train']['rejected'],3)
            self.assertEqual(report['counts'],dict(train=8,validation=4,test=8))
            self.assertEqual(len(set(r['input'] for rows in groups.values() for r in rows)),20)
            self.assertFalse(any(folder.glob('raw-*')))
            model=agent.fit_nb(groups['train'],labels)
            self.assertGreater(agent.nb_logits(model,'shipping')[0],agent.nb_logits(model,'shipping')[1])

    def test_routing(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            for name in ['inkling-2-mini-base','hemma-inkling-2-mini-v0.7']:
                p=root/'models'/name
                p.mkdir(parents=True)
                for f in ('config.json','tokenizer.json','hf_quant_config.json','model.safetensors'):
                    (p/f).write_text('{}')
            self.assertIn('hemma',agent.choose_model(root,'Swedish routing')[0]['path'])
            self.assertIn('base',agent.choose_model(root,'English routing')[0]['path'])

    def test_synthetic_guard(self):
        class Fake:
            model='fake'
            mx=type('MX',(),{'argmax':lambda x:type('Index',(),{'item':lambda:0})})
            def ask(self,*args):
                assert 'some routing task' in args[0]
                return {'labels':['a','b'],'examples':['one','two']}
            def features(self,*args):
                return None,None
        record={}
        labels,splits=agent.synthetic(Fake(),'some routing task',record)
        self.assertEqual(record['synthetic_disagreements'],2)
        # Excluding difficult test examples would bias reported accuracy.
        self.assertEqual([x['output']['label'] for x in splits['test']],['a','a','b','b'])
        self.assertTrue(all(x['output']['label']=='b' for x in splits['train']))

    def test_no_model_commands(self):
        class Fake:
            def ask(self,*args):
                return {'dataset':'bad; command'}
        with patch.object(agent,'tool') as call:
            with self.assertRaises(ValueError):
                agent.discover(Fake(),'task',{})
            call.assert_not_called()

    def test_score(self):
        result=agent.metrics([[2,1],[4,2]],[0,1])
        self.assertEqual(result['accuracy'],.5)
        self.assertAlmostEqual(result['loss'],1.22009485,places=5)


if __name__=='__main__':
    unittest.main()
