export const find = notes => notes.filter(n => n.deletedAt == null).map(n => n.title);
export const suggest = rows => rows.flatMap(r => r.deletedAt == null ? [r.title] : []);
