# list47.py: the answers an automatic block or step replaced though they had seen the shot (F61), one row each -> seen47.json
import sys,os,json
sys.path.insert(0,'scratch')
import importlib;m=importlib.import_module('shots-first-1226')
from concurrent.futures import ProcessPoolExecutor
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if '2026-12-23T00-10'<=d<'2026-12-23T03' or d.startswith('2026-12-26T14')]
    with ProcessPoolExecutor(6) as ex: R=list(ex.map(m.one,ds,chunksize=2))
    A=[a for r in R for a in r[0]]
    D=[dict(kind=a[0],pick=a[2],since=a[3],lost=a[4],run=a[5],tick=a[6],who=json.load(open(f'runs/{a[5]}/manifest.json'))['character']) for a in A if a[1]=='seen' and a[2]!='defend']
    json.dump(D,open('scratch/audit-1226/seen47.json','w'))
    for d in D: print(d)
