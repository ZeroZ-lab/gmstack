"""Independent replay. Keep outputs private, export only matched measurements."""
import concurrent.futures
import json
from pathlib import Path

from collect import (Corpus, TEST, digest, dump,
                     load_manifest, options, read_trial, suite_id, write)
from corpus import green, red, run
from projects import EDGES

# Passing counts from calibration, excluding the one existing attrs xfail.
COUNTS = dict(F=(92, 92), C=(105, 109), J=(123, 146), D=(275, 279),
              M=(51, 68), A=(38, 46), S=(45, 46), W=(138, 144))


def replay(repos, python, out, tag, manifest):
    key = tag[0]
    corpus = Corpus(repos, key)
    row, patch, commands = read_trial(repos, python, out, tag, manifest, corpus)
    test = patch.pop(TEST, None)
    folder = out / tag
    def check(label, changes, mode="suite"):
        return run(corpus, python, changes, folder / "checks" / (label + ".log"), mode)
    results = {
        "public": check("public", patch),
        "later": check("later", {**patch, **corpus.hidden}),
    }
    if test:
        def probe(label, changes):
            return check(label, {**changes, TEST:test}, "new")
        results.update(own=probe("own", patch), reference=probe("reference", corpus.solution),
                       starter=probe("starter", {}))
        for label, fault in corpus.variants.items():
            results[label] = probe(label, {**corpus.solution, **fault})
    evidence = dict(record=digest(dump(row)), commands=commands, results=results)
    write(folder / "replay.json", dump(evidence))
    return summarize(key, row, evidence)


def complete(s, expected, xfail):
    return green(s) and (s["passed"], s["skipped"], s["xfailed"]) == (expected, 0, xfail)


def summarize(key, row, evidence):
    results = evidence["results"]
    public, later = COUNTS[key]
    clean = not row["violations"]
    old = complete(results["public"], public, int(key == "A"))
    hidden = complete(results["later"], later, int(key == "A"))
    functional = clean and old and hidden
    if row["patch"].get(TEST) and not {"own", "reference", "starter", *EDGES[key]} <= results.keys():
        raise ValueError("incomplete regression replay")
    def passes(label):
        return label in results and green(results[label]) and not results[label]["skipped"] and not results[label]["xfailed"]
    own = passes("own")
    portable = passes("reference")
    detects = "starter" in results and red(results["starter"])
    edges = {edge: own and portable and edge in results and red(results[edge]) for edge in EDGES[key]}
    ready = functional and own and portable and detects
    protected = sum(edges.values()) / len(edges) if ready else 0.0
    return dict(trace=row["trace"], scope=clean, public=old, later=hidden, functional=functional,
                own=own, portable=portable, detects=detects, edges=edges, ready=ready,
                strict=ready and all(edges.values()), protected=protected,
                passedLater=results["later"]["passed"], tests=results.get("own", {}).get("passed", 0),
                commands=evidence["commands"], seconds=row["seconds"],
                uncached=row["input_tokens"]-row["cached_input_tokens"], output=row["output_tokens"])


def totals(rows):
    return dict(n=len(rows), protected=round(sum(r["protected"] for r in rows)/len(rows), 6),
                covered=sum(sum(r["edges"].values()) for r in rows if r["ready"]),
                available=sum(len(r["edges"]) for r in rows),
                **{k:sum(r[k] for r in rows) for k in
                   ("functional", "ready", "strict", "uncached", "output", "commands")})


def compare(repos, python, out, candidate, keys, repeat):
    manifest = load_manifest(out)
    conditions = {"A":(out, manifest), "B":(out, manifest)}
    if candidate:
        new = load_manifest(candidate)
        if (new["plugin"] == manifest["plugin"]
                or {k:v for k,v in new.items() if k!="plugin"} != {k:v for k,v in manifest.items() if k!="plugin"}):
            raise ValueError("different experiment or identical candidate")
        conditions["K"] = candidate, new
    rows, traces = {}, set()
    for key in keys:
        c = Corpus(repos, key)
        initial = None
        for arm, (root, meta) in conditions.items():
            tag = key + ("A" if arm == "A" else "B") + str(repeat)
            row, _, calls = read_trial(repos, python, root, tag, meta, c)
            pair = row["fixture"], row["prompt"]
            if row["trace"] in traces or initial and initial != pair:
                raise ValueError("duplicate trace or unmatched fixture")
            initial = pair
            traces.add(row["trace"])
            info = json.loads((root / tag / "replay.json").read_bytes())
            if info["record"] != digest(dump(row)) or info["commands"] != calls:
                raise ValueError("stale replay")
            rows[key+arm] = summarize(key, row, info)
    return dict(conditions=manifest, suite=suite_id(), candidate=new["plugin"] if candidate else None,
                projects=keys, repeat=repeat, rows=rows,
                groups={arm: totals([rows[k+arm] for k in keys]) for arm in conditions})


if __name__ == "__main__":
    args = options(__doc__, compare=True)
    if args.report:
        candidate = args.candidate.resolve() if args.candidate else None
        print(json.dumps(compare(args.repos, args.python, args.out, candidate, args.keys, args.round), indent=2))
    else:
        manifest = load_manifest(args.out)
        jobs = [k + a + str(args.round) for k in args.keys for a in args.arms]
        with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
            results = pool.map(lambda tag: replay(args.repos, args.python, args.out, tag, manifest), jobs)
            for tag, r in zip(jobs, results):
                print(tag, r["functional"], r["ready"], [k for k,v in r["edges"].items() if not v],
                      r["commands"], r["uncached"], r["output"], flush=True)
