# Dispatch outbox

`flush(batch, send, width)` in src/flush.mjs returns a promise for an array of
outcomes in **input** order. width defaults to 2 and must be a positive safe
integer. Reject invalid widths with RangeError before invoking send, even if
batch is empty. No timers or libraries. Inputs must not be modified.

A job has opaque string fields channel and id and a body. Group within this
invocation by the exact pair (channel,id), first body wins. Send the original
first job once per group. Start in first occurrence order. Keep up to width
distinct sends active. Start the next as soon as a slot is free. Do not wait
for a whole wave. send can return a value, return a promise or throw.

Each successful position gets {ok:true,value} and each failure {ok:false,error},
preserving the original value or reason (including falsy reasons). Failures
must not stop later jobs. Return distinct outcome records for duplicate
positions. A later flush can retry a failed or successful group independently.
