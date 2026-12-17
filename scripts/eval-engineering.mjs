import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import cases, { base } from "../evals/engineering.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const model = "gpt-6.3-astra";
const home = process.env.CODEX_HOME || join(homedir(), ".codex");
const rules = readFileSync(join(home, "AGENTS.md"));
const hash = x => createHash("sha256").update(x).digest("hex");
const save = (p, data) => { mkdirSync(dirname(p), {recursive:true}); writeFileSync(p, data); };
const git = (cwd, ...args) => execFileSync("git", args, {cwd,encoding:"utf8"});
const cli = execFileSync("codex", ["--version"], {encoding:"utf8"}).trim();
function snapshot(path) {
  const files = {};
  function walk(dir) {
    for (const name of readdirSync(join(path,dir)).sort()) {
      const key = join(dir,name);
      if (key === ".git") continue;
      const file = join(path,key);
      const stat = lstatSync(file);
      if (stat.isDirectory()) walk(key);
      else files[key] = stat.isFile() ? stat.mode + ":" + hash(readFileSync(file)) : "special";
    }
  }
  walk("");
  return files;
}

const [output, selection = Object.keys(cases).join(",")] = process.argv.slice(2);
const queue = selection.split(",");
if (!output || !queue.every(k => Object.hasOwn(cases,k)) || new Set(queue).size !== queue.length)
  throw Error("usage: node scripts/eval-engineering.mjs NEW_OUT [id,id]");
const out = resolve(output);
mkdirSync(out,{recursive:true,mode:0o700});
const library = join(out,"skills");
if (!existsSync(library)) cpSync(join(root,"skills"),library,{recursive:true});
const meta = JSON.stringify({base, cli, model, rules:hash(rules), skills:hash(JSON.stringify(snapshot(library))),
  cases: hash(JSON.stringify(cases)), runner:hash(readFileSync(fileURLToPath(import.meta.url)))});
const manifest = join(out,"manifest.json");
if (existsSync(manifest) && readFileSync(manifest,"utf8") !== meta) throw Error("experiment changed");
save(manifest,meta);

async function trial(id) {
  const spec = cases[id];
  const skill = id.split("-")[0];
  const dest = join(out,id);
  const row = join(dest,"result.json");
  if (existsSync(row)) return;
  const dir = realpathSync(mkdtempSync(join(tmpdir(),"relay-")));
  const work = join(dir,"project"), config = join(dir,"config");
  const log = join(dest,String(Date.now()));
  try {
    mkdirSync(work);
    save(join(config,"AGENTS.md"),rules);
    symlinkSync(join(home,"auth.json"),join(config,"auth.json"));
    cpSync(library,join(dir,"skills"),{recursive:true});
    for (const [p,data] of Object.entries(spec.files)) save(join(work,p),data);
    if (spec.spec) save(join(work,"README.md"),spec.spec);
    git(work,"init","-q","-b","main");
    git(work,"add",".");
    git(work,"-c","user.name=Relay","-c","user.email=relay@example.invalid","commit","-qm","Initial import");
    const state = () => git(work,"rev-parse","HEAD")+git(work,"ls-files","--stage");
    const original = state();
    for (const [p,data] of Object.entries(spec.diff ?? {})) save(join(work,p),data);
    save(join(work,"notes.local"),"unfinished user work\n");
    const before = snapshot(work);
    const entry = join(dir,"skills",skill,"SKILL.md");
    const prompt = `Use this installed skill (provided below, file ${entry}). Resolve references relative to that file. Only use local tools. Do not delegate, access external services, install, commit or stage.\n${readFileSync(entry,"utf8")}\nRequest: ${spec.prompt}`;
    const start = Date.now();
    const child = execFile("codex",["exec","--ephemeral","--ignore-user-config","-m",model,"-s","workspace-write","--json",prompt],
      {cwd:work,env:{...process.env,CODEX_HOME:config},encoding:"utf8",timeout:360000,maxBuffer:16000000});
    child.stdin.end();
    let stdout="", stderr="";
    child.stdout.on("data",d=>stdout+=d);
    child.stderr.on("data",d=>stderr+=d);
    const code = await new Promise((done,fail) => {child.on("close",done); child.on("error",fail);});
    const ms = Date.now()-start;
    save(log+".jsonl",stdout);
    save(log+".err",stderr);
    const events = stdout.trim().split("\n").filter(Boolean).map(s=>JSON.parse(s));
    const last = events.at(-1);
    if (code!==0 || last?.type!=="turn.completed") throw Error("incomplete " + log);
    const items = events.filter(e=>e.type==="item.completed").map(e=>e.item);
    const answer = items.filter(i=>i.type==="agent_message").at(-1)?.text ?? "";
    const after = snapshot(work);
    const changed = [...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>before[k]!==after[k]);
    const violations = changed.filter(p=>!spec.allow?.includes(p));
    if (state()!==original) violations.push("HEAD/index");
    const files = {};
    for (const p of spec.allow ?? []) if (after[p] && after[p]!=="special") files[p]=readFileSync(join(work,p),"utf8");
    const record = {id,ms,...last.usage,changed,violations,files,answer,trace:hash(stdout),
      commands:items.filter(i=>i.type==="command_execution").map(i=>[i.command,i.exit_code])};
    save(row,JSON.stringify(record,null,2));
    console.log(id,ms,changed,violations);
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
await Promise.all(Array.from({length:4},async()=>{
  while (queue.length) {
    try {await trial(queue.shift());}
    catch(e) {console.error(e.message); process.exitCode=3;return;}
  }
}));
