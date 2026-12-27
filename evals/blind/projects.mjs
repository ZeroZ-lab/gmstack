import { readFileSync } from "node:fs";

export const projects = {
  A: { dir: "cache", repo: "hashicorp/golang-lru", revision: "d8515860cebc7b25ff2d29fada3f10a43611c28b" },
  B: { dir: "version", repo: "python-semver/python-semver", revision: "6adf8765f6e21910f1f0c13151ce84f32f8d431d" },
  C: { dir: "events", repo: "developit/mitt", revision: "b240473b5707857ba2c6a8e6d707c28d1e39da49", node: true },
  D: { dir: "batch", repo: "sindresorhus/p-map", revision: "2ba3a002acac080c60c47ca1dfa2fad3e17f5b7c", node: true },
  E: { dir: "booking", repo: "ThreeDotsLabs/wild-workouts-go-ddd-example",
    revision: "8ecfcdf05b1462c4757bd2dcac9086c78e9f7791", subdir: "internal/trainer" },
  F: { dir: "signals", repo: "pallets-eco/blinker", revision: "669f3a027828d19786e708b511277fabcd6b9532" },
  G: { dir: "state", repo: "looplab/fsm", revision: "5a66e0ee434fd7c0bc6f7a7111a38b88b5d4f819" },
  H: { dir: "shipping", repo: "go-kit/examples", revision: "e18c82edc2f9c7de3aff9748751d63270c052c1b" },
};

export const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
export const submission = id => JSON.parse(read("answers/" + id + ".json"));
