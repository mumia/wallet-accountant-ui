# 08: Say Rules won't change a hand-picked Category

Status: ready-for-agent
Blocked by: 02
Waits on backend: no. v0.13.0 is tagged.

## What to build

Since v0.13.0, changing a Transaction's Category on the Transactions tab (`changeTransaction`) marks it Manual, and no Rule application overwrites it again. After the change saves (`useChangeCategory` in `transactions-query.ts`), show an info toast: "Category changed. Rules won't change it again."

## Acceptance criteria

- [ ] A Category change shows the toast once it saves; a failed save shows only the existing error toast
- [ ] `make check` and `make e2e` pass

## Spec

[spec.md](../spec.md): story 17; "The Manual hint (ticket 08)".

## Comments
