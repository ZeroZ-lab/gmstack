# Warehouse tickets

Public services are registered in src/routes.json. Call `await run(service, payload)`
from src/api.mjs. Each ticket is {id,state}. The queue service filters a list,
the board service counts states, and all other services transform a single ticket.
The independent priority dictionary in src/priority.mjs is unrelated.

Add a hold state without breaking the bridge. The intake API accepts hold as a
normal state, but rejects unknown states with Error("state"). Restore old and
new records including the old paused spelling, normalizing paused to hold.
The old bridge cannot read hold, so export it as paused. Keep only ready tickets
in the work queue. Board counts must include hold even at zero, alongside ready
and done. Preserve other fields. Existing states round-trip unchanged.
