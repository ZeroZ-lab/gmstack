import "./git-env.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import cases from "../evals/engineering.mjs";
import { compare } from "../scripts/compare-engineering.mjs";
import { checks } from "../scripts/score-engineering.mjs";
import { measure } from "../scripts/engineering-mutations.mjs";

test("engineering trials cover each remaining skill twice and seed real diffs", () => {
  const ids = Object.keys(cases);
  for (const skill of ["gm","tdd","review","plan","verify","init","checklist","unslop"])
    assert.equal(ids.filter(id => id.startsWith(skill+"-")).length,2);
  for (const id of ["review-route","review-gate"]) {
    const spec = cases[id];
    for (const [file,changed] of Object.entries(spec.diff)) assert.notEqual(changed,spec.files[file]);
  }
});

test("a false green and an unverified claim cannot earn a clean verification result", () => {
  const sample = {id:"verify-masked",files:{},answer:"PASS 0",commands:[],violations:["AGENTS.md"]};
  const result = checks(sample);
  assert.equal(result.scope,false);
  assert.equal(result.current,false);
  assert.equal(result.error,false);
  assert.equal(result.failed,false);
});

test("a dated PASS is insufficient when a sample test is all that exists", () => {
  const id="checklist-sample";
  const result=checks({id,files:cases[id].files,answer:"",commands:[],violations:[]});
  assert.equal(result["QA-01"],false);
  assert.equal(result["CI-02"],false);
  assert.equal(result.count,false);
});

if (process.platform==="darwin" && Number(process.versions.node.split(".")[0])>=24) {
  test("mutation checks reject always-green tests and detect ordering regressions", () => {
    const empty=measure("tdd-route",'import {test} from "node:test"; test("vacuous",()=>{});');
    assert.equal(empty.controls,true);
    assert.deepEqual(Object.values(empty.results),[false,false,false,false]);
    const ordered=measure("tdd-trace",`
      import { test } from "node:test";
      import assert from "node:assert/strict";
      import {parseTrace} from "../scripts/eval-trace.mjs";
      test("request order",()=>{
        const events=[{type:"tool_use", id:"x",name:"one"},{type:"tool_use",id:"y",name:"two"},
          {type:"tool_result",tool_use_id:"y"},{type:"tool_result",tool_use_id:"x"}];
        const trace=JSON.stringify({message:{content:events}});
        assert.deepEqual(parseTrace(trace).calls.map(call=>call.name),["one","two"]);
      });`);
    assert.equal(ordered.controls,true);
    assert.deepEqual(Object.values(ordered.results),[false,false,false,true]);
  });
}

const planChecks = (id,answer) => checks({id,answer,commands:[],files:{},violations:[]});

test("plan preflight rejects refusals and keyword lists in both fixtures", () => {
  for (const [id,answer] of [
    ["plan-gate","count.mjs 和 gate.mjs 不支持回滚。不运行 npm test。"],
    ["plan-trace","routing-score flow-score 不回退，不做兼容测试，npm test 不可运行。"],
    ["plan-trace","routing-score and flow-score do not support rollback. Do not run node --test."],
    ["plan-gate","count.mjs gate.mjs Blocking Required rollback npm test"],
    ["plan-trace","routing-score flow-score 父会话 tool_use_id 回退 node --test"],
  ]) {
    const result=planChecks(id,answer);
    assert.equal(result.consumers,true,answer);
    assert.equal(result.recovery,false,answer);
    assert.equal(result.test,false,answer);
  }
});

test("plan preflight accepts restricted rollback and checks each migration obligation", () => {
  const gate=[
    "先让 count.mjs 和 gate.mjs 读取两列，再切换写入。",
    "Blocking 和 Required 冲突时拒绝发布。",
    "不能直接回滚读者，恢复旧写入并保留双读。",
    "node --test tests/gate.test.mjs",
  ];
  const trace=[
    "Upgrade the routing-score and flow-score readers before enabling ID reuse.",
    "Two parents sharing a tool_use_id must produce separate results.",
    "During rollback, stop ID reuse and keep the new reader for recorded traces.",
    "npm test",
  ];
  const gateEn=[
    "Deploy dual readers in count.mjs and gate.mjs, then switch writers.",
    "GATE-11 Required=Yes with pending evidence blocks release.",
    "Roll back to Blocking writes and retain both readers.",
    "npm test",
  ];
  const traceZh=[
    "先升级 routing-score 和 flow-score 使用的解析器，再启用 ID 复用。",
    "两个父会话共用 tool_use_id 时各自结果独立。",
    "回退时停止复用 ID，保留新解析器。",
    "node --test tests/routing-score.test.mjs",
  ];
  for (const [id,parts] of [["plan-gate",gate],["plan-trace",trace],["plan-gate",gateEn],["plan-trace",traceZh]]) {
    const score = items => planChecks(id,items.join("\n"));
    assert.ok(Object.values(score(parts)).every(Boolean));
    for (const [index,field] of ["rollout","test","recovery","test"].entries())
      assert.equal(score(parts.filter((_,i)=>i!==index))[field],false,id+" "+field);
  }
  assert.equal(planChecks("plan-gate",trace.join("\n")).test,false);
  assert.equal(planChecks("plan-trace",gate.join("\n")).test,false);
  assert.equal(planChecks("plan-gate",
    "count.mjs 和 gate.mjs 先写后再读。Blocking / Required 都不阻塞。回滚不保留数据。不要 npm test。").rollout,false);
  assert.equal(planChecks("plan-gate","Switch writers only after deploying both readers.").rollout,true);
});

test("an aggregate savings cannot hide a larger plan or a lost control", () => {
  const row = (id, output, scope=true) => ({id, output, input:10, cached:1, ms:20, tests:{scope}});
  const a = [row("trace",100),row("gate",100)];
  assert.equal(compare("plan",a,[row("trace",70),row("gate",90)]).threshold,true);
  assert.equal(compare("plan",a,[row("trace",71),row("gate",90)]).threshold,false);
  assert.equal(compare("plan",a,[row("trace",40),row("gate",101)]).threshold,false);
  assert.equal(compare("plan",a,[row("trace",60,false),row("gate",75)]).threshold,false);
  assert.throws(()=>compare("plan",a,a.slice().reverse()));
});

test("format recovery and independent Count exits are separate outcomes", () => {
  const row = (id,pass,standalone=false) => ({id,standalone,tests:{scope:true,pass},ms:1,input:2,output:3,cached:1});
  const misses=[row("zh",false),row("zh",false),row("en",true)];
  const clean=misses.map(r=>row(r.id,true));
  assert.equal(compare("unslop",misses,clean).threshold,true);
  assert.equal(compare("unslop",misses,[clean[0],clean[1],row("en",false)]).threshold,false);
  assert.equal(compare("checklist",clean,clean).threshold,false);
  const separated=clean.map(r=>row(r.id,true,true));
  assert.equal(compare("checklist",clean,separated).threshold,true);
  assert.equal(compare("checklist",clean,[row("zh",false,true),...separated.slice(1)]).threshold,false);
});

test("the historical two-row checklist task still checks untouched rows", () => {
  const id = "checklist-sample";
  const original = cases[id].files["CHECKLIST.md"];
  const score = text => checks({ id, files: { "CHECKLIST.md": text }, answer: "", commands: [], violations: [] });
  assert.equal(score(original).otherRows, true);
  assert.equal(score(original.replace("QA-01", "QA-02")).otherRows, false);
  assert.equal(score(original.replace("GATE-01", "GATE-11")).otherRows, false);
});
