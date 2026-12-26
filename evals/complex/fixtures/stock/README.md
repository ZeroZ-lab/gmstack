# Delta inventory imports

Warehouse scanners upload an array of records. Public API: `apply(initial, rows)`
returns a **new plain object** mapping a SKU to its new on-hand count. Both inputs
are read-only. Quantities and every intermediate sum must be safe integers and
stock may never go negative. SKU is any nonempty string and is treated literally.
Unknown SKU starts at zero. Never discard existing zeroes. Empty input is valid.

The legacy wire format is `{sku, delta}`. Each occurrence counts, including exact
duplicates. The new scanner sends `{v:2, op, sku, delta}`. v must be the number 2,
op a nonempty string. Other versions, an op without v, non-records or malformed
fields are invalid. Other metadata is ignored. Both formats may occur together.

Within one upload, op identifies a change across **all** SKUs. Replay of the same
op, sku and delta is ignored. Any other reuse of op rejects the upload. Separate
uploads never share op state. Validate in input order. The first error throws
`Error("row N")` with a one-based index and leaves initial unchanged.

CLI: `node src/import.mjs` reads a valid JSON object `{initial,rows}` on stdin.
On success print only the new stock as a JSON line, exit 0. For invalid rows
exit 2, no stdout, one stderr line with the error message. No partial output.
