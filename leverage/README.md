# leverage

Portfolio leverage from IBKR Flex Queries, computed on the phone in Scriptable. There is no server.

- `src/*.mjs` is the core: Flex XML parsing, exposure and leverage, history reconstruction. It's plain JavaScript with no dependencies, so the same code runs in Node (tests) and Scriptable.
- `scriptable/glue.js` is the phone side: Keychain settings, the Flex round trip, and the history file.
- `scripts/build-leverage-module.mjs` bundles both into `public/scriptable/pocket-desk-leverage.js`, a Scriptable module loaded with `importModule`. Don't edit that file by hand.

The Flex token stays in the iOS Keychain. The history file, `pocket-desk-leverage.json` in Scriptable's iCloud folder, holds ratios only: gross and net leverage per day, and each underlying's exposure as a fraction of NLV. It holds no money amounts, quantities or account IDs.

## How it runs

| Step | Where | What |
| --- | --- | --- |
| Daily | Widget | When the last statement is more than 6 hours old, it runs the daily Flex Query (Open Positions + NAV in Base) and stores one point for that statement date. If IBKR is still generating the statement, the widget keeps the reference code and collects the statement on its next refresh. A failed attempt waits an hour before retrying. |
| History | In the app, on request | *Rebuild history* runs the 365-day query and rebuilds a point for every day in it. A rebuilt point never replaces one from the daily query. |

The cost is small. Each day the phone downloads one statement of a few KB and, for each option underlying not held as stock, one Yahoo daily-close series. Computing leverage takes milliseconds. Every other widget refresh only reads the file.

## Formulas

**Exposure** (base currency) is computed per position:

- Stocks, ETFs, futures and bonds: `qty × markPrice × fxRateToBase × multiplier × factor`. Bonds and bills are quoted as percent of par, so they're scaled by 0.01. `factor` is +3/−3/+2/−2 for daily-reset leveraged ETFs. LSE `SPXS` (Invesco S&P 500 UCITS, conid 79000331) is +1; NYSE Arca `SPXS` (Direxion bear) is −3.
- Options: `delta × S × qty × multiplier × factor(underlying)`.
  - `S` is the held stock's mark if you hold the underlying; otherwise it's that day's close from Yahoo's chart API, which only receives the ticker.
  - `delta` is the Black-Scholes delta (r = 4%, no dividend yield), using the volatility implied by IBKR's own option mark.
  - Without an `S`, the code falls back to a moneyness estimate and flags the day `est`.
- Gross leverage = Σ|E| / NLV. Net leverage = ΣE / NLV.
- If NLV ≤ 0, or any held position can't be priced, leverage for that day is `null`. A partial sum is never reported.

**History reconstruction.**
- *Prior Period Positions* gives each holding's close for every day but no quantity. Quantities are rebuilt backwards from the period-end Open Positions by undoing later trades, transfers, corporate actions (e.g. the SPXS 100:1 split) and option exercises or expirations.
- Exchange holidays carry the last mark forward for up to 7 days. On the day a position is opened, the fill price is used as its mark.
- Checked against a real 365-day statement:
  - IBKR's daily MTM agrees with the rebuilt quantities on 1946 of 1947 instrument-days. The exception is the split day.
  - The last day equals the daily figure.

## IBKR setup

There are two Activity Flex Queries, both read-only (Flex tokens cannot trade or move money):

- `pocket_desk_leverage`: Open Positions + NAV in Base, last business day.
- `pocket_desk_leverage_history`: the same sections plus Prior Period Positions, Trades, Transfers, Corporate Actions and Option Exercises, over the last 365 calendar days.

The token comes from IBKR Client Portal → Performance & Reports → Flex Queries → Flex Web Service Configuration. If you set an IP restriction on it, the phone can't use it. When the token expires, generate a new one and enter it in the setup menu.

## Development

```bash
npm run test:leverage    # core maths, history reconstruction, and the module in a mocked Scriptable runtime
npm run build:leverage   # regenerate public/scriptable/pocket-desk-leverage.js
npm run test:widgets     # includes the standalone leverage widget
```
