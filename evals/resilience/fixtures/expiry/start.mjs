export const stale = (record, now) => record.until < now;
export const invalidations = (records, now) => [];
