# Event timeline

`preview(rows, after, limit)` in src/preview.mjs returns the visible objects.
`download(rows, after, limit)` in src/download.mjs returns their ids as strings.
Rows have a unique nonempty string id, safe-integer timestamp ts and optional hidden
flag. Exclude hidden rows before locating the cursor. Newest timestamp first,
then ascending id in JS string order (not natural or locale order). Inputs may
be frozen. Preserve identity of visible row objects.

A null or omitted after starts at the beginning. A cursor is exclusive. An unknown
or hidden cursor returns an empty page. The default limit is 2. Zero is valid.
Reject negative, unsafe or noninteger limits with RangeError even for empty input
or missing cursor. No mutation. No public changes to the two adapters.
