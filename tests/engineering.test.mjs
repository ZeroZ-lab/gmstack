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
