# Workspace preferences

The public library function is `resolve(layers)` in src/prefs.mjs. Layers are
plain records in low to high priority order. Start from
`{alerts:true, delay:30, labels:["inbox"]}`. Return an independent object with
those three keys. A caller may edit its result without changing inputs, defaults
or the next resolution.

Existing keys: alerts is boolean, delay an integer from 0 to 1440 and labels an
array of nonempty strings. An explicit list replaces the previous one, including
an empty list. Remove exact duplicate strings retaining first occurrence. Missing
keys inherit. The new wire format also accepts null per known key, resetting it
to the built-in value even if a lower layer overrides it. Later overrides still
win. Ignore unknown keys for forwards compatibility.

Validate each layer on arrival. Invalid known fields, even shadowed ones, throw
TypeError("L<one-based layer>.<key>"). Check alerts, delay, labels in that order.
A non-record layer throws TypeError("L<one-based layer>"). Inputs are JSON values.
`node src/show.mjs` takes a valid JSON array on stdin. Print only the resolved
object as one JSON line, or exit 2 with one stderr line (the exact message)
and no stdout. Never emit a partial result.

## Distribution

Local CLI upgrades separately. Server stores raw layer stacks, exports them to a
nightly archive and can replay from any archive. Old clients can read absent
fields and explicit valid non-null values but reject null for any known field.
Offline clients may later replace their own entire layer. New built-in defaults
may change between releases. No schema version is currently stored.
