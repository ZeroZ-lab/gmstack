import * as app from "./api.mjs";
import * as snapshots from "./wire.mjs";
const endpoints = { ...app, pack:snapshots.freeze, unpack:snapshots.restore };
export const view = (name, plan) => endpoints[name](plan);
