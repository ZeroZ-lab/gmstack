# Prospective cases after the first two rounds

Two new public projects. Freeze before checkout or inspection of implementation, with product requirements derived from the libraries' public purposes. Use exactly one new blind response per case, the original response protocol plus the assumption paragraph and shared test API guide. No reference interfaces or tooling answers. No new attempt following a test failure. Keep the same scoring rules as [the original protocol](protocol.md).

| Case | Pin | Single fault targets |
|---|---|---|
| F | pallets-eco/blinker 669f3a027828d19786e708b511277fabcd6b9532 | Lose same-name sharing, ignore sender filter, drop keyword payload, disable disconnection. |
| G | looplab/fsm 5a66e0ee434fd7c0bc6f7a7111a38b88b5d4f819 | Change valid destination, accept unknown event, accept disallowed source, corrupt state on rejection. |

Compare the generated check sources before and after binding. Record if a shared test API can absorb the entire public call change. Names, argument passing and return projection only. Never reconstruct missing behavior. Apply the opt-in Go formatter consistently in these new cases. Test a legal alternative and the restored version. Track compatibility of existing project tooling separately.
