# Asset importer

Public API `importRows(rows, existing, store)` from src/importer.mjs.
Each row has a zone string and a serial (string or safe integer). Both can
contain separators. The pair identifies an asset. Text "0" differs from number
0. Existing rows are already stored. A repeated pair with the same label is
ignored, even across input batches. A conflicting label rejects the entire
call with Error("conflict at N") for the first offending one-based input row.
Assume existing records are unique, all records are well-formed and labels
are strings.

Only after validating the entire batch, call and await store once with all new
rows in first-seen order. No writes for empty changes. Propagate errors from
store. Resolve with the number of additions. Preserve both input arrays and
every original record.
