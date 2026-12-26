# Notebook archive

All public functions are re-exported from src/index.mjs. Existing live notes
and stored records have {id,title}. A soft deletion adds deletedAt, an integer
timestamp (0 is valid). Missing or null means live. Inputs are read-only.

find and suggest list titles in input order for live notes only. The sync
channel still uploads every record including tombstones. compact must retain
tombstones even with empty titles. read restores tombstones. In both directions
keep live records in their original two-field wire shape. summary returns
{count,characters} for live notes only. A note title's character count uses
JavaScript string length. The deletedAt in billing metadata is not a note.
