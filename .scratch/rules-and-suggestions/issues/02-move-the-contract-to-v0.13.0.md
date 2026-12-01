# 02: Move the contract to v0.13.0

Status: ready-for-agent
Blocked by: —
Waits on backend: no. v0.13.0 is tagged.

## What to build

Move `src/api/openapi.yaml` to backend **v0.13.0** with `make contract-update ref=v0.13.0`. Nothing the UI reads or sends changes shape, so no screen changes.

- **Mocks:** pending Imported transactions in `db.ts` carry `category_suggestions` from fixture data, with no logic: one Learned (Mercadona → Groceries), one Conflict (Amazon: Household from one Rule, Shopping from two), three Similar (Cafe Lua), one Rule (salary), one single Similar, and one with `[]`. Fixture Rules exist only as IDs for now; ticket 03 adds storage. Rows in any other state carry none.
- The mock leaves `category_source` out until ticket 04.

## Acceptance criteria

- [ ] `src/api/CONTRACT_VERSION` is `v0.13.0`; `make contract-check` passes
- [ ] The mock's pending rows carry the fixture suggestions; other states carry none
- [ ] `make check` and `make e2e` pass unchanged

## Spec

[spec.md](../spec.md): "Contract and mocks (ticket 02)".

## Comments
