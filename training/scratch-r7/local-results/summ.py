import json,sys
for f in sys.argv[1:]:
    ev=[json.loads(l) for l in open(f)]
    print('==',f)
    st=None
    for e in ev:
        k=e['event']
        if k=='eval_flips':
            fam={n:v.get('so_joint',v.get('joint_pass')) for n,v in e.items() if isinstance(v,dict) and ('so_joint' in v or 'joint_pass' in v)}
            tro={n:v.get('so_top_ruled_out',v.get('top_ruled_out')) for n,v in e.items() if isinstance(v,dict) and ('so_joint' in v or 'joint_pass' in v)}
            print(' flips', ' '.join(f"{n[:14]}={fam[n]}/{tro[n]}" for n in fam))
        if k=='eval' and e.get('split')=='val':
            a=e['action']; print(' val top1',a['top1'],'kl',a['kl'],'avoid',a.get('avoidance'),'unlike_p',a.get('unlike_prob'))
        if k=='select_score':
            print(' SEL step',e['step'],'probe',e.get('probe_mean',e.get('score')),'hb',e.get('hard_blunders'),'gates',e.get('gate_blunder'),e.get('gate_flips'),e.get('gate_head'),'head',e.get('head'))
        if k=='train' and e['step']%100==0:
            print(' train',e['step'],e['loss'],e.get('parts'))
