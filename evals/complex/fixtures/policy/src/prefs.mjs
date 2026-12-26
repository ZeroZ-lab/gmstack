const defaults = { alerts: true, delay: 30, labels: ["inbox"] };
const validators = {
  alerts: v => typeof v === "boolean",
  delay: v => Number.isInteger(v) && v >= 0 && v <= 1440,
  labels: v => Array.isArray(v) && v.every(s => typeof s === "string" && s.length > 0)
};

export function resolve(layers) {
  const result = { ...defaults };
  for (const [i, layer] of layers.entries()) {
    const at = "L" + (i + 1);
    if (!layer || typeof layer !== "object" || Array.isArray(layer)) throw new TypeError(at);
    for (const [key, valid] of Object.entries(validators)) {
      if (!Object.hasOwn(layer, key)) continue;
      const v = layer[key];
      if (v === null) result[key] = defaults[key];
      else if (valid(v)) result[key] = v;
      else throw new TypeError(at + "." + key);
    }
  }
  result.labels = [...new Set(result.labels)];
  return result;
}
