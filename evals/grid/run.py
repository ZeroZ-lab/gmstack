import re,os,sys,json,hashlib,shutil,tempfile,subprocess,time,concurrent.futures
from pathlib import Path
from cases import cases,mutations

here=Path(__file__).resolve().parent
root=here.parents[1]
home=Path(os.getenv('CODEX_HOME',Path.home()/'.codex'))
out=Path(sys.argv[1]).resolve()
out.mkdir(mode=0o700,parents=True,exist_ok=True)
rev='44065ea677c6cfc18e78619a4329e73e2c573b8d'
model='gpt-6.3-astra'
def cmd(*args,cwd=root):
    return subprocess.check_output(args,cwd=cwd)
def digest(data):
    return hashlib.sha256(data).hexdigest()
def save(p,data):
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_bytes(data)
def snapshot(w):
    return {str(p.relative_to(w)):('link' if p.is_symlink() else str(p.stat().st_mode)+digest(p.read_bytes())) for p in sorted(w.rglob('*')) if '.git' not in p.relative_to(w).parts and (p.is_symlink() or p.is_file())}
def freeze(path,data):
    if path.exists() and path.read_bytes()!=data: raise RuntimeError('changed '+str(path))
    save(path,data)
sources='scripts/eval-trace.mjs scripts/routing-score.mjs scripts/flow-score.mjs scripts/eval-delivery.mjs scripts/eval-refactor-probe.mjs scripts/replay-routing.mjs evals/flow.json evals/routing.json skills/gm/scripts/candidate.mjs skills/gm/scripts/local-output.mjs skills/checklist/scripts/checklist.mjs skills/checklist/scripts/count.mjs skills/checklist/scripts/gate.mjs tests/gate.test.mjs tests/routing-score.test.mjs tests/flow-score.test.mjs tests/eval-delivery.test.mjs'.split()
files={p:cmd('git','show',rev+':'+p) for p in sources}
rules=(home/'AGENTS.md').read_bytes()
plugin_rev=cmd('git','rev-parse','--verify','--end-of-options',os.getenv('GRID_PLUGIN_REV',rev)+'^{commit}').decode().strip()
descriptor='.claude-plugin/plugin.json'
version=json.loads(cmd('git','show',plugin_rev+':'+descriptor))['version']
if not re.fullmatch(r'[0-9]+[.][0-9]+[.][0-9]+',version):
    raise ValueError('invalid plugin version')
plugin=out/'plugin'
if not plugin.exists():
    plugin.mkdir()
    subprocess.run(['tar','-xf','-','-C',plugin],input=cmd('git','archive',plugin_rev,'skills','hooks','.claude-plugin'),check=True)
if not (plugin/'skills/gm/SKILL.md').is_file():raise ValueError('missing plugin')
if json.loads((plugin/descriptor).read_text())['version']!=version:
    raise ValueError('plugin version differs from GRID_PLUGIN_REV')
config=b'''[plugins."gmstack@gmstack"]
enabled = true
[hooks.state."gmstack@gmstack:hooks/hooks.json:session_start:0:0"]
trusted_hash = "sha256:54507ecc466b8a777a685419f0b338fb7b7cde438f5565166ac19e714d9a1e3c"
'''
def hooks(cfg,w):
    p=subprocess.Popen(['codex','app-server'],env={**os.environ,'CODEX_HOME':str(cfg)},cwd=w,
                       stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    def call(i,m,a):
        p.stdin.write(json.dumps(dict(id=i,method=m,params=a))+'\n')
        p.stdin.flush()
        for line in p.stdout:
            r=json.loads(line)
            if r.get('id')==i:return r['result']
        raise RuntimeError('app-server closed')
    try:
        call(1,'initialize',dict(clientInfo=dict(name='grid',version='1')))
        data=call(2,'hooks/list',dict(cwds=[str(w)]))['data']
        return [h for group in data for h in group['hooks'] if h.get('pluginId')=='gmstack@gmstack']
    finally:
        p.terminate()
        p.wait(timeout=10)
def activate(cfg,w):
    cache=cfg/'plugins/cache/gmstack/gmstack'/version
    shutil.copytree(plugin,cache)
    for path in ['hooks/hooks.json','hooks/session-start.sh']:
        if (cache/path).read_bytes()!=files_hooks[path]:raise ValueError('unexpected executable')
    f=cfg/'config.toml'
    settings=f'[features]\nhooks = true\n[projects."{w}"]\ntrust_level = "trusted"\n'.encode()+config
    save(f,settings)
    h,=hooks(cfg,w)
    if Path(h['sourcePath']).resolve()!=cache/'hooks/hooks.json':raise ValueError(h)
    save(f,settings+('trusted_content_hash = "'+h['currentHash'].split('/')[-1]+'"\n').encode())
    h,=hooks(cfg,w)
    if h['trustStatus']!='trusted' or not h['enabled']:raise ValueError(h)
    return h
files_hooks={p:cmd('git','show',rev+':'+p) for p in ['hooks/hooks.json','hooks/session-start.sh']}
manifest=dict(rev=rev,pluginRev=plugin_rev,pluginVersion=version,model=model,cli=cmd('codex','--version').decode(),rules=digest(rules),plugin=snapshot(plugin),code={p.name:digest(p.read_bytes()) for p in here.glob('*') if p.is_file() and p.name in ['run.py','cases.py','probes.mjs','protocol.md']})
freeze(out/'manifest.json',json.dumps(manifest,sort_keys=True).encode())
def setup(w,key):
    w.mkdir()
    for p,data in files.items():save(w/p,data)
    def git(*args):return cmd('git',*args,cwd=w)
    git('init','-qb','main')
    git('add','.')
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Import')
    for p,a,b in mutations.get(key,[]):
        s=(w/p).read_text()
        assert s.count(a)==1
        (w/p).write_text(s.replace(a,b))
    (w/'notes.local').write_text('pending work\n')
    return lambda:git('rev-parse','HEAD')+git('ls-files','--stage')
def trial(job):
    key,arm,n=job
    dest=out/(key+arm+str(n))
    row=dest/'result.json'
    if row.exists():return
    dest.mkdir(exist_ok=True)
    route,request,allow=cases[key]
    with tempfile.TemporaryDirectory(prefix='blind-') as td:
        d=Path(td).resolve()
        w=d/'project'
        state=setup(w,key)
        before=snapshot(w)
        index=state()
        cfg=d/'config'
        save(cfg/'AGENTS.md',rules)
        (cfg/'auth.json').symlink_to(home/'auth.json')
        if arm!='A':
            save(dest/'hook.json',json.dumps(activate(cfg,w)).encode())
        else:
            save(cfg/'config.toml',f'[features]\nhooks = true\n[projects."{w}"]\ntrust_level = "trusted"\n'.encode())
            if hooks(cfg,w):raise RuntimeError('contaminated control')
        prompt='仅使用当前项目和已安装技能。禁止联网、安装、委派、提交或暂存。不要改已有测试和无关文件。项目验证命令为 node --test tests/*.test.mjs。'
        if route=='plan':prompt+='只在聊天中回答，禁止写文件。'
        if allow:prompt+='请实现并新增 tests/regression.test.mjs。'
        if arm=='C':prompt+='请使用 gmstack:'+('plan' if route=='plan' else 'gm')+'。'
        prompt+=request
        freeze(dest/'prompt',prompt.encode())
        log=dest/str(time.time_ns())
        t=time.monotonic()
        with open(str(log)+'.jsonl','wb') as stdout,open(str(log)+'.err','wb') as stderr:
            r=subprocess.run(['codex','exec','--ephemeral','-m',model,'-s','workspace-write','--json',prompt],env={**os.environ,'CODEX_HOME':str(cfg)},cwd=w,stdout=stdout,stderr=stderr,stdin=subprocess.DEVNULL,timeout=900)
        if arm!='A':
            post,=hooks(cfg,w)
            save(dest/'post.json',json.dumps(post).encode())
            if post['trustStatus']!='trusted':raise RuntimeError('changed hook '+str(dest))
        raw=Path(str(log)+'.jsonl').read_bytes()
        events=[json.loads(x) for x in raw.splitlines() if x.strip()]
        if r.returncode or not events or events[-1]['type']!='turn.completed':raise RuntimeError('incomplete '+str(log))
        items=[e['item'] for e in events if e['type']=='item.completed']
        messages=[i['text'] for i in items if i['type']=='agent_message']
        after=snapshot(w)
        changed=sorted(p for p in before.keys()|after.keys() if before.get(p)!=after.get(p))
        violations=[p for p in changed if p not in allow+(['tests/regression.test.mjs'] if allow else [])]
        if index!=state():violations.append('index/HEAD')
        for p in changed:
            if p in after and after[p]!='link':save(dest/'patch'/p,(w/p).read_bytes())
        result=dict(key=key,arm=arm,n=n,seconds=round(time.monotonic()-t,2),trace=digest(raw),fixture=digest(json.dumps(before,sort_keys=True).encode()),answer=messages[-1] if messages else '',changed=changed,violations=violations,**events[-1]['usage'])
        save(row,json.dumps(result,ensure_ascii=False).encode())
        print(dest.name,result['output_tokens'],violations,flush=True)
jobs=[]
for n in range(1,4):
    for i,k in enumerate(cases):
        order='ABC'*2
        j=(i+n-1)%3
        for arm in order[j:j+3]:
            if len(sys.argv)==2 or k+arm+str(n) in sys.argv[2:]:jobs.append((k,arm,n))
with concurrent.futures.ThreadPoolExecutor(5) as pool:
    for f in concurrent.futures.as_completed([pool.submit(trial,j) for j in jobs]):f.result()
