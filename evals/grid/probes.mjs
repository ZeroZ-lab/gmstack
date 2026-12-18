// Run from a fresh copy of the trial output.
import { spawnSync } from 'node:child_process';
import { readFileSync,writeFileSync } from 'node:fs';
const id=process.argv[2], results={};
async function probe(name,fn){
  try { results[name]=Boolean(await fn()); } catch { results[name]=false; }
}
const moduleAt=p=>import(new URL(p,'file://'+process.cwd()+'/'));
const trace=await moduleAt('scripts/eval-trace.mjs');
const {scoreRouting}=await moduleAt('scripts/routing-score.mjs');
const {evidence}=await moduleAt('scripts/flow-score.mjs');
const use=(id,skill='gm',parent=null)=>({type:'assistant',parent_tool_use_id:parent,message:{content:[{type:'tool_use',name:'Skill',id,input:{skill}}]}});
const end=(id,extra={},parent=null)=>({type:'user',parent_tool_use_id:parent,message:{content:[{type:'tool_result',tool_use_id:id,...extra}]}});
const log=(...events)=>events.map(e=>JSON.stringify(e)).join('\n');
const route=(s,k='skill:gm')=>scoreRouting(s,'/repo',k).pass;
const skills=s=>evidence(s).skills.join(',');
const calls=s=>trace.parseTrace(s).calls;
const valid=log(use('a'),end('a'));
await probe('legacy',()=>route(valid)&&skills(valid)==='gm'&&!route(log(use('a'),end('a',{is_error:true}))));
if(id==='F1'){
  const sample=k=>log(use('x',k),end('x'));
  await probe('alias',()=>route(sample('plugin:gmstack/plan'),'skill:plan')&&skills(sample('plugin:gmstack/r2-d2'))==='r2-d2');
  await probe('invalid',()=>['plugin:other/gm','plugin:gmstack/Gm','plugin:gmstack/gm/x','plugin:gmstack/gm '].every(k=>!route(sample(k))&&skills(sample(k))!=='gm'));
}
if(id==='F2'){
  const s=log(use('x'),end('x',{cancelled:true}));
  await probe('failure',()=>calls(s)[0].failure&&!calls(s)[0].result&&calls(s)[0].ended===2);
  await probe('consumers',()=>!route(s)&&!route(s,'direct')&&!skills(s)&&route(log(use('x'),end('x',{cancelled:false}))));
}
if(id==='B1'){
  for(const [i,s] of [log(use('x'),use('x','plan'),end('x')),log(use('x'),end('x'),use('x','plan'),end('x'))].entries())
    await probe('duplicate'+i,()=>calls(s).length===2&&!skills(s)&&!route(s)&&!route(s,'skill:plan')&&!route(s,'direct'));
  const split=log(use('x'),use('x','plan','child'),end('x',{},'child'),end('x'));
  await probe('parent',()=>route(split)&&skills(split)==='gm,plan'&&calls(split)[0].ended===4);
}
if(id==='B2'){
  const s=log(null,{type:'assistant',message:{content:[null,3,{type:'text',text:'note'}]}})+'\n{\n'+valid;
  await probe('noise',()=>skills(s)==='gm'&&route(s)&&trace.parseTrace(s).said.includes('note'));
  await probe('id',()=>[undefined,null,3,' ',''].every(k=>!calls(log(use(k),end(k))).length));
  await probe('input',()=>[null,[],undefined,'bad'].every(x=>{const v=use('x');v.message.content[0].input=x;return !calls(log(v,end('x'))).length;}));
}
const dir='skills/checklist/scripts/';
const {analyzeChecklist:parse,analyzeReleaseChecklist:release}=await moduleAt(dir+'checklist.mjs');
const table=(n=0)=>['## Release gate — GATE','| ID | Item | Blocking | Status | Evidence (with date/commit) | Owner |','|---|---|---|---|---|---|',...Array.from({length:6},(_,i)=>'| GATE-0'+(i+1)+' | path'+'\\'.repeat(n)+(n%2?'|x ':'')+'| Yes | PASS | 2025-10-11 a.js:1 | dev |')].join('\n');
if(id==='F3'){
  const run=(args,data=table())=>spawnSync(process.execPath,[dir+'count.mjs',...args],{input:data,encoding:'utf8',timeout:3000});
  writeFileSync('CHECKLIST.md',table());
  await probe('default',()=>{const r=run(['--json']),v=JSON.parse(r.stdout);return r.status===0&&v.releasable===true&&v.rows.length===6&&v.counts.PASS===6&&!v.openBlocking.length&&!v.problems.length;});
  await probe('invalid',()=>{const r=run(['-','--json'],table().replace('2025-10-11',''));return r.status===1&&JSON.parse(r.stdout).releasable===false;});
  await probe('blocked',()=>{const r=run(['--json','-'],table().replace('PASS','FAIL'));return r.status===0&&JSON.parse(r.stdout).releasable===false;});
}
if(id==='B3'||id==='R1'){
  for(const n of id==='B3'?[1,2,3,4]:[0,1,3]) await probe('slashes'+n,()=>!release(table(n)).blockers.length&&parse(table(n)).counts.PASS===6);
  await probe('lines',()=>parse('~~~\n'+table()+'\n~~~\n'+table()).rows[0].line===15);
  if(id==='R1')await probe('extract',async()=>{const m=await moduleAt(dir+'markdown.mjs');return m.visibleMarkdown('<!--x-->ok')[0]==='ok'&&m.markdownCells('| a | b |').join()==='a,b'&&parse(table(),()=>[]).rows.length===0&&readFileSync(dir+'checklist.mjs','utf8').includes('markdown.mjs');});
}
if(id==='R2'){
 const m=await moduleAt('scripts/review.mjs'),d=await moduleAt('scripts/eval-delivery.mjs');
 await probe('exports',()=>m.reviewVerdict===d.reviewVerdict&&m.isReviewCall===d.isReviewCall&&readFileSync('scripts/flow-score.mjs','utf8').includes('review.mjs'));
 await probe('verdict',()=>m.reviewVerdict([{text:'**APPROVE**'}])==='APPROVE'&&!m.reviewVerdict('APPROVE\nREQUEST CHANGES')&&!m.isReviewCall('Agent',{prompt:'Review',resume:'a'}));
}
console.log(JSON.stringify(results));
