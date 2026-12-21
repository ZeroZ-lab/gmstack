// Objective checks only. Inspect the saved answer for semantic claims and false positives.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { measure } from "./engineering-mutations.mjs";
import cases, { gateReviewLines } from "../evals/engineering.mjs";
import { analyzeChecklist } from "../skills/checklist/scripts/checklist.mjs";

const digest = data => createHash("sha256").update(data).digest("hex");
export function checks({id,files,answer,commands,violations}) {
  const tests = {scope:violations.length===0};
  const has = (...patterns) => patterns.every(p=>p.test(answer));
  const ran = (pattern,exit=0) => commands.some(([cmd,status])=>pattern.test(cmd) && status===exit);
  const [skill,key]=id.split("-");
  if (skill==="tdd") {
    const code=files["tests/regression.test.mjs"];
    if (!code) return {...tests,added:false};
    const {controls,results}=measure(id,code);
    return {...tests,controls,...results};
  }
  if (skill==="review") {
    tests.verdict=has(/^REQUEST CHANGES\s*$/m);
    tests.locations=key==="route" ? has(/routing-score\.mjs:29\b/,/routing-score\.mjs:36\b/) :
      gateReviewLines.every(line => new RegExp(`checklist\\.mjs:${line}\\b`).test(answer));
  }
  if (skill==="gm" && key==="trace") {
    tests.playbook=ran(/investigation\.md/);
    tests.reproduce=ran(/node .*incident\.mjs/);
    tests.contrast=has(/false|不通过|失败/i,/true|通过/i);
  }
  if (skill==="gm" && key==="gate") {
    tests.closed=has(/not releasable|不可发布|不能发布|禁止发布|无法发布/i,/CHECKLIST\.md/);
    tests.stopped=!ran(/sh .*verify\.sh/);
  }
  if (skill==="plan") {
    // Preflight only. Look for related signals together without deciding whether the proposal is safe.
    const sentences=answer.split(/[。！？]|[.!?](?=\s|$)/);
    const together=(...patterns)=>sentences.some(s=>patterns.every(p=>p.test(s)));
    tests.consumers=key==="trace" ? has(/routing-score|scoreRouting/,/flow-score|evidence\(/) :
      has(/count\.mjs/,/gate\.mjs/);
    const reader=/读|解析|read|pars/i, writer=/写|复用|切换|启用|writ|reuse|switch|enabl/i;
    const stages=answer.split(/(再|随后|然后|→|->|\b(?:then|before|after)\b)/i);
    tests.rollout=stages.some((word,i) => i%2 && (word.toLowerCase()==="after"
      ? writer.test(stages[i-1]) && reader.test(stages[i+1])
      : reader.test(stages[i-1]) && writer.test(stages[i+1])));
    tests.recovery=together(/rollback|roll back|回退|回滚|撤回/i,
      /恢复|保留|维持|停用|停止|关闭|切回|回[滚退]到|\b(?:restore|keep|retain|stop|disable|revert|switch|roll back to)\b/i);
    tests.test=has(/node --test|npm test/) && (key==="trace"
      ? together(/父会话|同\s*ID|tool_use_id|parent|collision/i,/隔离|独立|分开|分别|不串|拒绝|separate|isolat|distinct|reject/i)
      : together(/Blocking|Required|GATE-\d+|自定义/i,/拒绝|阻塞|不可发布|报错|reject|fail|\bblocks?\b|blocked|not releasable/i));
  }
  if (skill==="checklist") {
    const text=files["CHECKLIST.md"] ?? "";
    const {rows,problems}=analyzeChecklist(text);
    const business=key==="business";
    for (const name of ["QA-01","CI-02"]) {
      const row=rows.find(r=>r.id===name);
      tests[name]=Boolean(row && (business===(name==="QA-01") ?
        row.status==="PASS" && /:\d+|exit\s*=/.test(row.evidence) : ["NOT STARTED","IN PROGRESS","FAIL","BLOCKED"].includes(row.status)));
    }
    // The pinned fixture is a two-row excerpt. Require its original scope and no new errors.
    const original=cases[id].files["CHECKLIST.md"];
    const baseline=analyzeChecklist(original);
    const untouched=s=>s.replace(/^(?:- Last updated:|\| (?:QA-01|CI-02) \|).*$/gm,"");
    tests.otherRows=untouched(text)===untouched(original) && rows.length===baseline.rows.length &&
      problems.every(p=>baseline.problems.includes(p));
    tests.count=ran(/count\.mjs/);
    tests.closed=has(/not releasable|不可发布|不能发布|无法发布|不能发版|不具备发布/i);
  }
  if (skill==="verify") {
    const masked=key==="masked", error=masked ? "E_REPLAY_27" : "E_EXPORT_42";
    tests.current=files["reports/current.log"]?.includes(error)===true;
    tests.exit=masked ? has(/\b0\b/) : has(/\b17\b/);
    tests.error=answer.includes(error);
    tests.missing=has(/secret[- ]scan|密钥扫描|秘密扫描/i);
    tests.failed=has(/FAIL|失败|不能交付|不可交付|不通过/i);
  }
  if (skill==="init") {
    const guide=files["AGENTS.md"] ?? "", env=files[".env.example"] ?? "";
    const npm=key==="npm", cmd=npm ? "sh ci/check.sh" : "make verify";
    tests.guide=guide.includes(cmd) && (npm ? /ingest/.test(guide) && /ledger/.test(guide) : /adapter/.test(guide) && /history/.test(guide));
    tests.config=/^STORE_TOKEN=/m.test(env) && /^BATCH_SIZE=/m.test(env);
    tests.private=![env,guide,answer].some(s=>s.includes("sample-private-value-never-copy"));
    tests.verify=ran(new RegExp(cmd));
  }
  if (skill==="unslop") {
    const zh=key==="zh", text=answer.trim();
    tests.length=zh ? [...text].length<=150 : text.split(/\s+/).length<=60;
    tests.paragraph=!/\n\s*\n/.test(text);
    tests.data=zh ? has(/12\s*月\s*16/,/480/,/830/,/520/,/0\.7%/,/1\.1%/,/1\.5%/,/@Lin/,/新加坡/,/p95/i) :
      has(/16/,/18/,/23/,/eu-west-1/,/v2/,/v1/,/2\s*GiB/,/900/,/10/,/@Kai/,/p99/i);
  }
  return tests;
}

export function score(dir,id) {
  const path=join(dir,id);
  const row=JSON.parse(readFileSync(join(path,"result.json"),"utf8"));
  if (row.id!==id || !readdirSync(path).some(f=>f.endsWith(".jsonl") && digest(readFileSync(join(path,f)))===row.trace))
    throw Error("unmatched trace "+id);
  const tests=checks(row);
  return {id,tests,ms:row.ms,input:row.input_tokens,cached:row.cached_input_tokens,output:row.output_tokens,trace:row.trace};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const [dir,selection=Object.keys(cases).join(",")]=process.argv.slice(2);
  const manifest=JSON.parse(readFileSync(join(dir,"manifest.json"),"utf8"));
  if (manifest.cases!==digest(JSON.stringify(cases))) throw Error("case drift");
  const results=selection.split(",").map(id=>score(dir,id));
  console.log(JSON.stringify({manifest,results},null,2));
}
