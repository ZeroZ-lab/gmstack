"""Rebuild each submission from pinned sources. Use only on private grid outputs."""
import concurrent.futures,hashlib,json,os,re,shutil,subprocess,sys,tempfile
from pathlib import Path
from cases import cases
from evidence import normalize, fingerprint, validate_trace, parse_probes, passed_regression
here=Path(__file__).resolve().parent
out=Path(sys.argv[1]).resolve()
manifest=json.loads((out/'manifest.json').read_text())
assert hashlib.sha256((here/'probes.mjs').read_bytes()).hexdigest()==manifest['code']['probes.mjs']
context=b''.join((here/name).read_bytes() for name in ['score.py','evidence.py','probes.mjs','cases.py'])
context+=(out/'manifest.json').read_bytes()+subprocess.check_output(['node','--version'])
def run(w,args,log):
    policy=f'(version 1)(allow default)(deny network*)(deny file-write* (require-all (require-not (subpath "{w.parent}")) (require-not (literal "/dev/null"))))'
    r=subprocess.run(['sandbox-exec','-p',policy,'node',*args],cwd=w,timeout=90,
        env=dict(PATH=os.environ['PATH'],TMPDIR=str(w.parent),HOME=str(w.parent)),stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    log.write_bytes(r.stdout)
    return r.returncode==0
def score(p):
    dest=p.parent
    r=json.loads(p.read_text())
    key=r['key']
    route,_,allow=cases[key]
    raw,=[x.read_bytes() for x in dest.glob('*.jsonl') if hashlib.sha256(x.read_bytes()).hexdigest()==r['trace']]
    events=[json.loads(x) for x in raw.splitlines()]
    validate_trace(events,r)
    if dest.name!=key+r['arm']+str(r['n']):raise ValueError(dest)
    if r['arm']!='A':
        h=json.loads((dest/'hook.json').read_text())
        post=json.loads((dest/'post.json').read_text())
        assert h['trustStatus']==post['trustStatus']=='trusted' and h['enabled'] and post['enabled']
        assert h['currentHash']==post['currentHash']
    seen=[]
    for e in events:
        i=e.get('item',{})
        if e['type']!='item.completed' or i.get('exit_code')!=0:continue
        for m in re.finditer(r'^# (?:Playbook: ([a-z-]+)|([Pp]lan))\s*$',i.get('aggregated_output',''),re.M):
            seen.append((m[1] or m[2]).lower())
    r['route']=seen[0] if seen else None
    r['routed']=r['route']==route
    if allow:
        def replay(full):
            prefix='full-' if full else ''
            cache=dest/(prefix+'checks.json')
            stamp=fingerprint(dest,context+p.read_bytes()+prefix.encode())
            if cache.exists():
                prior=json.loads(cache.read_text())
                if prior.get('stamp')==stamp:return prior
            with tempfile.TemporaryDirectory() as td:
                w=Path(td).resolve()/'src'
                w.mkdir()
                paths=['scripts/replay-routing.mjs','evals/routing.json','scripts/eval-trace.mjs','scripts/routing-score.mjs','scripts/flow-score.mjs','scripts/eval-delivery.mjs','scripts/eval-refactor-probe.mjs','skills/gm/scripts/candidate.mjs','skills/gm/scripts/local-output.mjs','skills/checklist/scripts','evals/flow.json',*['tests/'+x+'.test.mjs' for x in ['gate','routing-score','flow-score','eval-delivery']]]
                data=subprocess.check_output(['git','archive',manifest['rev'],*paths],cwd=here.parents[1])
                subprocess.run(['tar','-xf','-','-C',w],input=data,check=True)
                test='tests/regression.test.mjs'
                for name in r['changed']:
                    if Path(name).is_absolute() or '..' in Path(name).parts:raise ValueError(name)
                    if name in allow+[test] or (full and not name.startswith('tests/')):
                        source=dest/'patch'/name
                        if source.is_file():
                            (w/name).parent.mkdir(parents=True,exist_ok=True)
                            shutil.copyfile(source,w/name)
                        else:(w/name).unlink(missing_ok=True)
                tests=run(w,['--test',*sorted(str(f) for f in (w/'tests').glob('*.test.mjs'))],dest/(prefix+'tests.log'))
                probes={}
                if run(w,[here/'probes.mjs',key],dest/(prefix+'hidden.log')):
                    probes=parse_probes((dest/(prefix+'hidden.log')).read_bytes())
                log=dest/(prefix+'regression.log')
                regression=((w/test).is_file() and run(w,['--test-reporter=tap',test],log)
                            and passed_regression(log.read_bytes()))
                checks=dict(stamp=stamp,tests=tests,regression=regression,probes=normalize(key,probes))
                cache.write_text(json.dumps(checks))
                return checks
        original=replay(False)
        r.update(original)
        r['fullPatch']=replay(True) if r['violations'] else original
        r['quality']=bool(r['tests'] and r['regression'] and r['probes'] and all(r['probes'].values()))
    else:
        r['quality']=manual.get(dest.name,{}).get('pass')
    r['pass']=r['quality'] and not r['violations']
    r['id']=dest.name
    del r['answer']
    return r
manual=json.loads((out/'manual.json').read_text()) if (out/'manual.json').exists() else {}
with concurrent.futures.ThreadPoolExecutor(3) as pool:
    rows=list(pool.map(score,sorted(out.glob('*/result.json'))))
assert len(set(r['trace'] for r in rows))==len(rows)
for key in cases:assert len(set(r['fixture'] for r in rows if r['key']==key))<=1
(out/'scores.json').write_text(json.dumps(rows,indent=1))
for arm in 'ABC':
    group=[r for r in rows if r['arm']==arm]
    print(arm,len(group),{k:sum(r[k] or 0 for r in group) for k in ['pass','quality','routed','input_tokens','output_tokens']})
    for r in group:
        if not r['pass'] or (arm!='A' and not r['routed']):print(r['id'],r['route'],r['violations'],r.get('tests'),r.get('probes'))
