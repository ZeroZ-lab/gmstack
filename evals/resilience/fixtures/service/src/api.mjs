export const quota = ({ cap = 10 }) => cap === null ? Infinity : cap;
export const label = p => p.cap === null ? "unlimited" : String(p.cap ?? 10);
export const accepts = ({ used, cap = 10 }) => cap === null || used < cap;
