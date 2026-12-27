"""sweep-check.py <model dir>: train/price_sweep.py's questions from data-t9's val on a saved model: what the trainer would log and whether step 200 would stop."""
import json,sys,torch
sys.path[:0]=[sys.argv[1],'training/train']
import vela3_encoder as VE,price_sweep as P
m=VE.DecisionEncoder.load(sys.argv[1]);m.encoder.to(torch.bfloat16);m.eval();m.loop.k=2
val=[json.loads(l) for l in open('training/data-t9/val.jsonl',encoding='utf8')]
A=[(mv,v,m.encode(s,{"type":"choice","instructions":q["instructions"],"criteria":q["options"]})) for mv,v,s,q in P.questions(val)];pts={}
for i in range(0,len(A),16):
    with torch.inference_mode(): Q=m.forward_recs([a[2] for a in A[i:i+16]])
    for (mv,v,r),p in zip(A[i:i+16],Q): pts.setdefault(mv,[]).append((v,float(p[r['names'].index(mv)])))
C={k:P.curve(v) for k,v in pts.items()};F={k:P.wrong(k,c) for k,c in C.items()}
print(len(A),'asks')
for k,c in C.items(): print(k[8:],F[k] or 'ok',' '.join(f'{v}:{100*p:.0f}' for v,p in c.items()))
print('stops at 200:',P.stop(200,F))
