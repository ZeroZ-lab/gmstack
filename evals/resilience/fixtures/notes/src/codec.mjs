export function compact(n) {
  const result = { id:n.id, title:n.title };
  if (n.deletedAt != null) result.deletedAt = n.deletedAt;
  return result;
}
export const read = row => row.deletedAt == null ? { id:row.id, title:row.title } : { id:row.id, title:row.title, deletedAt:row.deletedAt };
