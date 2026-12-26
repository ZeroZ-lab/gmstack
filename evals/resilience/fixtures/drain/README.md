# Restartable feed

`drain(source, emit, save, start)` is exported from src/feed.mjs. source(cursor)
returns a promise for {items,next}. Cursors are opaque JSON scalars. Always read
the first page, including when start is null. Only a null next ends the stream.
Empty intermediate pages are legal. The return value is the count of emitted
items, including repeated values.

Await emit(item) in order. After a whole page succeeds, await save(next) exactly
once, including for empty and terminal pages, before fetching again. On any
failure reject with the original reason. Do not acknowledge an incomplete page
or start any further work. A restart uses the last saved cursor. A partially
delivered page may repeat. Do not change this at-least-once contract.
