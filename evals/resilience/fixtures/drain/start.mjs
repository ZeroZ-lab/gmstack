export async function drain(source, emit, save, start) {
  let cursor = start, count = 0;
  do {
    const { items, next } = await source(cursor);
    await save(next);
    for (const item of items) {
      await emit(item);
      count++;
    }
    cursor = next;
  } while (cursor);
  return count;
}
