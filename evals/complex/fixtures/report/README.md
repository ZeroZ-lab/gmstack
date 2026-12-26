# Expenses

Public modules are `src/split.mjs` and `src/export.mjs`. All data is in memory.
`split(cents, weights)` splits a signed safe integer over a nonempty array of
nonnegative safe integer weights. At least one weight must be positive. Reject
any other input with RangeError. The total weight can exceed the safe integer
limit. Return a new array of safe integers without changing any input.

For the absolute amount, take the floor of each exact proportional share. Distribute
the remaining cents one at a time in descending order of the exact fractional
remainder, earlier input wins ties. Apply the sign last. A zero share is positive
zero. No floating point drift even for large products.

`exportLines(records)` returns a flat array of `{ref, part, cents}` for records
`{ref,cents,weights}`. Preserve input order, repeated references, all zero lines
and one-based part numbers. Empty batches are valid. Report the first bad record
as RangeError("record N") with one-based N. Each record is a plain object.
