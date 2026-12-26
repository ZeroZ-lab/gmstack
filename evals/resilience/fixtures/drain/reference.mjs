export async function drain(source, emit, save, start) {
  let cursor = start, count = 0;
  for (;;) {
    const { items, next } = await source(cursor);
    for (const item of items) {
      await emit(item);
      count++;
    }
    await save(next);
    if (next === null) return count;
    cursor = next;
  }
}
