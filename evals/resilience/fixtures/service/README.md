# Regional plans

Five independently deployed endpoints are selected by name. The public import
is `view(name, plan)` from src/view.mjs. A plan is {id, cap} or {id} with a
nonnegative integer cap. New plans may use explicit null for unlimited.
An absent cap is still 10. An explicit 0 blocks usage, as before.

quota returns the effective numeric limit or Infinity. label displays the
limit as decimal text or "unlimited". accepts returns whether one more unit
is allowed at the current nonnegative integer used (also supplied on the plan).
pack returns {id,cap} with -1 as the only unlimited wire value. unpack
decodes this to null. Old wire records without cap still decode to {id,cap:10}.
No other fields are transported. Do not change the billing plan's unrelated cap.
