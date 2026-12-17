// Run generated node:test files without write, network or subprocess access.
// Only fixed mutations of the pinned production module run alongside the new test.
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import cases from "../evals/engineering.mjs";

const mutations = {
  "tdd-route": [
    ["child route counted", "if (parent) continue;", ""],
    ["completion order"],
    ["failed skill awarded", "if (!result) continue;", "if (!result && !skill) continue;"],
    ["failed direct attempt forgotten", "if (skill || playbook", "if (!result) continue; if (skill || playbook"],
  ],
  "tdd-trace": [
    ["foreign result", "if (!call || call.parent !== parent)", "if (!call)"],
    ["duplicate result", "pending.delete(event.tool_use_id);", ""],
    ["background result", " && !call.input.run_in_background", ""],
    ["completion order"],
  ],
};

export function measure(id, test) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(),"relay-test-")));
  const entry = "tests/regression.test.mjs";
  const module = id==="tdd-route" ? "scripts/routing-score.mjs" : "scripts/eval-trace.mjs";
  const files = cases[id].files;
  const run = (code, order) => {
    for (const [path,text] of Object.entries(files)) {
      let data = path===module ? code : text;
      if (order && path==="scripts/eval-trace.mjs")
        data=data.replace("return { calls, said };","calls.sort((a,b)=>finished.get(a)-finished.get(b)); return { calls, said };").replace("let said", "const finished = new WeakMap(); let sequence = 0; let said").replace("pending.delete(", "finished.set(call, ++sequence); pending.delete(");
      writeFileSync(join(dir,path),data);
    }
    const result = spawnSync("/usr/bin/sandbox-exec",["-p","(version 1)(allow default)(deny network*)(deny file-write*)(deny process-fork)",
      process.execPath,"--permission","--allow-fs-read="+dir,entry], {
      cwd:dir,env:{NO_COLOR:"1"},timeout:8000,encoding:"utf8",maxBuffer:1024*1024
    });
    if (result.error || result.signal) throw result.error ?? Error(result.signal);
    return {exit:result.status,text:result.stdout+result.stderr};
  };
  try {
    mkdirSync(join(dir,"tests"));
    mkdirSync(join(dir,"scripts"));
    writeFileSync(join(dir,entry),test);
    const original = files[module];
    const initial = run(original,false);
    const neutral = run(original.replaceAll("const calls = []","const calls = Array()").replaceAll("const skills = new Set()","const skills = new Set([])"),false);
    const valid = result => result.exit===0 && /(?:#|ℹ) pass [1-9]/.test(result.text);
    const controls = valid(initial) && valid(neutral);
    const results = {};
    for (const [name,from,to] of mutations[id]) {
      if (name!=="completion order" && !original.includes(from)) throw Error("missing mutation site: "+name);
      const probe = run(name==="completion order" ? original : original.replace(from,to),name==="completion order");
      results[name] = controls && probe.exit===1 && /AssertionError|ERR_ASSERTION/.test(probe.text);
    }
    return {controls,results,...(!controls && {error: initial.text.slice(-450)})};
  } finally {rmSync(dir,{recursive:true,force:true});}
}
