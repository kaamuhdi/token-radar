# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kaamuhdi/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kaamuhdi/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

TokenScope — token launch radar for make.fun token-radar-01: 200 pre-token protocols ranked by implied value from the DefiLlama snapshot. It is an entry for make.fun's "Build the best token launch radar" bounty (token-radar-01).

TokenScope ranks pre-token protocols by implied launch value, from a sealed
DefiLlama snapshot, and shows a farm plan for each one.

## What it does

`main.ts` reads the snapshot (`/input/snapshot.json`, or `--input`), scores
every pre-token protocol with the model in `lib/model.ts`, and writes:

- `board.json` — 200 ranked rows: the 40 watchlist protocols plus the 160
  largest-TVL pre-token protocols below the watchlist floor.
- `data.js` — the same board, compact, for the dashboard.
- `dashboard/` — the static page (no network, no framework).
- `screenshots/` — three renders of the page.
- `dossier.json` — built with the vendored make.fun library.

## The model

```
multiple  = median mcap/TVL of tokenized protocols in the same category
            (at least 3 of them, else the global median), clamped 0.1x–3x
growth    = clamp(change_7d, -60, 120) per cent
implied   = round( tvl_usd x multiple x (1 + growth/100 x 0.5)
                   x (0.6 + min(age_days, 1095)/1095 x 0.4) )
```

Age is the time since the protocol was first listed — how long it has run
with no token. No protocol name is special-cased; the multiples table the
model derives is part of the output. Implied value is an estimate, never a
price and never a prediction that a token is coming.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

Then serve `out/` and open `dashboard/` in a browser. Node 22.18 or later.

## Verify it

The build is deterministic: run it twice into two directories and the
bytes must agree.

```sh
mkdir -p out1 out2
MAKEFUN_OUTPUT_DIR=out1 node main.ts --input ../token-radar-01-kit/input/snapshot.json
MAKEFUN_OUTPUT_DIR=out2 node main.ts --input ../token-radar-01-kit/input/snapshot.json
diff -r out1 out2   # no output: both runs wrote identical bytes
```

`main.ts` already checks its own output before it exits: the board must
have 200 rows with ranks exactly 1–200 and strictly decreasing implied
values, every row needs 3–12 farm steps of 20–600 characters, and every
screenshot must fit the gate (at most 512 KiB, long side at most 1440 px,
short side at least 800 px). It reads `dossier.json` back, parses it, and
confirms it names the screenshots that were handed in. A failure exits
non-zero with the reason on stderr.

## The dashboard

`dashboard/` is a static page with no network requests: `index.html`,
`app.css` and `app.js` plus `data.js` beside it. It shows the 200-row
board, sortable by rank, implied value, TVL, 7-day change and age, and
filterable by category, chain, minimum TVL, pre-token vs already-trading,
and free-text search. Every view is shareable: the filters and the open
detail sheet live in the URL hash, and a "Copy link to this view" button
copies it. Each protocol opens a detail sheet with the implied value, the
exact numbers behind it (the page recomputes the value from the snapshot
figures and checks it against the board), and a six-step farm plan.

## Farm plans

The top 10 watchlist rows carry hand-written plans grounded in each
protocol's real product (checked 2026-11-28): Steakhouse and Gauntlet
curate Morpho/Aave lending vaults, Veda builds the vault infrastructure
behind ether.fi Liquid, USDD is TRON's stablecoin, Upshift runs curated
yield vaults, Bittensor dTAO is subnet staking, OnRe tokenises reinsurance
(ONyc), Nonce Capital curates ether.fi Liquid and Midas funds, OpenTrade
tokenises US T-bills, and Plume Vaults are Nest RWA vaults. Every other
row gets a plan composed from its own snapshot data — category, chains and
TVL — with a concrete cost and time on each step. Nothing in a plan names
a chain the protocol does not run on.

## Caveats

The snapshot is dated 2026-11-14. A protocol records no token when its
entry carries no market cap, no CoinGecko id and no symbol — the snapshot
is a record, not proof, so a listed protocol may still have a token its
record does not carry. Implied value is an estimate built from the
snapshot's own figures, never a price and never a prediction that a token
is coming.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
