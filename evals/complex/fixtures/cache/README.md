# Atlas label cache

The UI and the export worker share a process-local cache. `createCache(load, now, ttl)`
returns `read(tenant, id)` and `drop(tenant, id)`. Both identifiers are opaque strings.
A read returns a Promise. Concurrent misses for the same pair share a single load.
No other pair shares its value or eviction. A successful load is fresh for
`now() < completionTime + ttl` (milliseconds), including when the value is null or 0.
Failures, including synchronous throws, reject the read and allow a retry.

`drop` invalidates both completed and pending entries immediately. It does not cancel
the old caller. That caller still gets its original outcome. A late success or
failure must never overwrite or evict a newer generation, even if it is still pending.
No timers, persistence or third-party packages. Tests can supply a clock and control
when a load settles.

## Fleet today

The UI and worker each import the same factory but production has many processes.
Invalidations in this API are local calls. There is no shared sequence, broadcast,
or durable cache. An old process cannot consume new messages. The origin can serve
uncached reads during rollout.
