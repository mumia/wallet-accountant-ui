# wallet-accountant-ui

The frontend for Wallet Accountant: track where a Household's money goes and how that compares to what it planned. The backend lives in [`wallet-accountant`](../wallet-accountant). Its OpenAPI document, pinned here as `src/api/openapi.yaml`, is the contract between the two.

## What it does

- **Households**: register, create a Household or join one by Invitation, switch between Households, invite and remove members.
- **Accounts**: add bank, credit card and cash Accounts; set and correct the opening count.
- **Categories**: organise Categories in a tree, with a warning before moving a budgeted one.
- **Statement import**: set up Connections that map a bank's file to Imported transactions, then import statements, preview them and void an import.
- **To review**: Accept or Match Imported transactions, with Category and Transfer suggestions.
- **Rules**: categorise Imported transactions automatically, preview a Rule before applying it, and undo an application.
- **Transactions**: record and reverse Transactions by hand.
- **Month close**: see each Account's Open month and what's still In transit, then close it.
- **Budgets**: plan per Category and compare against actuals by month and by year.

Screen labels use the backend's domain language: start at `../wallet-accountant/CONTEXT-MAP.md`.

## Running locally

Node runs only in Docker. Every task is a `make` target that runs inside the official Node image, at the version in `.node-version`. Run `make help` to list them all.

**You need:** Docker and `make`. For the dev loop against the real backend, you also need [mkcert](https://github.com/FiloSottile/mkcert), `kubectl`, and a checkout of `wallet-accountant` next to this repo.

### Quickest: against the mock API

No backend and no sign-in setup:

```sh
make dev-mock
```

Open http://localhost:5173. You're signed in to a mock API typed by the contract. Its data lives in the browser tab's sessionStorage, so it survives a reload but not a new tab.

### Against the real backend

1. **Once:** run `make local-ca` in `wallet-accountant` so your machine trusts the mkcert CA. Then run `make dev-cert` here.
2. Start the local cluster (`make local-up`, then `make local-deploy`, in `wallet-accountant`). Then run `make dev-config` here to write `public/config.json`.
3. Run `make dev` and open https://localhost:5173.

The dev server forwards `/api` to the cluster at `https://wallet.localhost:18443`. To use the backend's `make run` instead:

```sh
make dev API_PROXY_TARGET=http://host.docker.internal:8080
```

### Checks

```sh
make test       # Vitest
make lint       # ESLint, Prettier and actionlint
make typecheck  # tsc
make e2e        # Playwright and axe against the mock build
make check      # everything CI runs
```

More on the dev loop, the image and the local cluster: [docs/architecture/conventions.md](docs/architecture/conventions.md).
