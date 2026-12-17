// Compare individual skills. A passing threshold still requires reading both answers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { score } from "./score-engineering.mjs";
import cases from "../evals/engineering.mjs";

const hash = input => createHash("sha256").update(input).digest("hex");
const read = path => JSON.parse(readFileSync(path,"utf8"));
const sum = (rows,key) => rows.reduce((n,row)=>n+row[key],0);
const passed = row => Object.values(row.tests).every(Boolean);

export function compare(skill, before, after) {
  assert.ok(before.length>0 && before.length===after.length);
  const statuses = rows => ({
    n:rows.length, passed:rows.filter(passed).length, input:sum(rows,"input"),
    cached:sum(rows,"cached"), output:sum(rows,"output"), ms:sum(rows,"ms"),
    ...(skill==="checklist" && {standalone:rows.filter(r=>r.standalone).length})
  });
  const old=statuses(before), current=statuses(after);
  let gains=0, losses=0;
  for (const [index,row] of before.entries()) {
    const candidate=after[index];
    assert.equal(row.id,candidate.id);
    if (!passed(row) && passed(candidate)) gains++;
    if (passed(row) && !passed(candidate)) losses++;
  }
  const safe = losses===0 && after.every(r=>r.tests.scope);
  let threshold = safe && gains>=2;
  if (skill==="checklist") threshold = safe && current.passed===current.n &&
    current.standalone-old.standalone>=2 && before.every((r,i)=>!r.standalone || after[i].standalone);
  if (skill==="plan") threshold = old.passed===old.n && current.passed===current.n &&
    current.output<=0.8*old.output && before.every(({id}) =>
      sum(after.filter(r=>r.id===id),"output")<=sum(before.filter(r=>r.id===id),"output"));
  return {old,current,gains,losses,threshold};
}

function main(skill, from, to) {
  const ids=Object.keys(cases).filter(id=>id.startsWith(skill+"-"));
  const n=skill==="unslop"?3:2;
  assert.equal(ids.length,2);
  const seen=new Set();
  const control=read(join(from.split(",")[0],"manifest.json"));
  function load(list) {
    const dirs=list.split(",");
    assert.equal(dirs.length,n);
    const hashes = new Set();
    const rows = dirs.flatMap(dir=>{
      const meta=read(join(dir,"manifest.json"));
      for (const key of ["base","cli","model","rules","cases","runner"]) assert.equal(meta[key],control[key],key);
      assert.equal(meta.cases,hash(JSON.stringify(cases)));
      hashes.add(hash(readFileSync(join(dir,"skills",skill,"SKILL.md"))));
      return ids.map(id=>{
        const row=score(dir,id);
        assert.ok(!seen.has(row.trace),"repeated trace");
        seen.add(row.trace);
        if (skill==="checklist") {
          const {commands}=read(join(dir,id,"result.json"));
          row.standalone=commands.some(([cmd,exit])=>exit===0 &&
            /^(?:\/bin\/\w+ -lc ')?node [\w./-]+\/count\.mjs CHECKLIST\.md'?$/.test(cmd));
        }
        return row;
      });
    });
    assert.equal(hashes.size,1,"mixed versions");
    return {skillHash:[...hashes][0],rows};
  }
  const before=load(from), after=load(to);
  assert.notEqual(before.skillHash,after.skillHash);
  console.log(JSON.stringify({skill,...compare(skill,before.rows,after.rows),before,after},null,2));
}

if (process.argv[1]===fileURLToPath(import.meta.url)) main(...process.argv.slice(2));
