# Pocket Desk

NIGHT PLATFORM: a pixel-art Scriptable widget for your iPhone Home Screen.

**Install and preview:** https://kush0511.github.io/pocket-desk/

The large widget is one pixel-drawn platform, and every section taps through to its own page:

- **Last train:** board-by and arrival times in bitmap digits, the route in real MRT line colours with a train sprite, nearest mapped MRT exit → Lakeside by default, calculated with the [Last Train Home](https://kush0511.github.io/sg-last-train-home/) engine. Opens the last-train planner.
- **SORA:** overnight, 1M and 3M to two decimals with a colour-coded step chart, from the sheet behind [SORA Rates](https://kush0511.github.io/sora-rates/). Opens SORA Rates.
- **SPY PE:** S&P 500 forward P/E with a needle on a 16–26× track, using the latest index quote and the dated earnings snapshot behind [Valuation Bands](https://kush0511.github.io/spy-valuation-bands/). Not investment advice. Opens Valuation Bands.
- **Weather:** NEA's 24-hour forecast from data.gov.sg for all five regions across afternoon, night and morning, with your current region inverted. Opens NEA.
- **Leverage:** IBKR portfolio leverage (gross exposure / NLV) with a needle on a track spanning its 1-year low to high, computed on the phone from read-only Flex Queries (see [IBKR leverage](#ibkr-leverage)). Opens leverage setup.
- **Courts and Seerr:** icon-only buttons for courts.kushlu.com and seerr.kushlu.com.

Stale or cached rates are drawn muted instead of looking live. Preview images on the site are rendered from the script itself with sample data (`npm run preview:widget`).

## Install on iPhone

1. Install [Scriptable](https://apps.apple.com/app/scriptable/id1405459188).
2. Open the Pocket Desk site, tap **Copy script**, create a script in Scriptable with **+**, paste, and name it **Pocket Desk**. The download is `public/scriptable/pocket-desk.js`.
3. Run it once in Scriptable. Choose **Set up last train** to enable nearest-MRT location or enter stations manually. Lakeside is the default destination. Location also picks your forecast region on the phone. Air quality (small and medium only) is a separate opt-in.
4. Long-press your Home Screen or Today View, add a **Scriptable** widget, choose **Large**, and set its script to Pocket Desk in **Edit Widget**.
5. To update later, paste `public/scriptable/pocket-desk-updater.js` once as a script named **Pocket Desk Updater**. Then tap **Update now** on the site (or run it from Shortcuts or Siri): it downloads the latest Pocket Desk and leverage module and writes them over every installed copy, keeping each file's icon. Settings and Keychain credentials are kept, and the previous code is backed up so **Restore previous** can undo it. It can also install the version from before the leverage changes (`c3c272c`) for comparison.

### Sizes and parameters

Set **Parameter** in the installed widget's **Edit Widget** panel:

| Size | Parameter | Cards |
| --- | --- | --- |
| Large | blank | Night Platform: train, SORA, SPY PE, NEA forecast, leverage, Courts, Seerr |
| Medium | blank or `markets` | SORA + S&P 500 |
| Medium | `local` | Last train + air quality |
| Medium | `sora,air` (or any two supported card names) | Your chosen pair |
| Small | `sora`, `spx`, `train`, or `air` | One focused card |

Medium and large sections link separately. Small widgets have one tap target. Air quality is available on small and medium widgets only.

The top-right corner shows when iOS last ran the widget and the build that drew it (for example `UPDATED 21:14 B6`). Diagnostics: Parameter `nolev` draws the large widget without loading leverage, and `tapprobe` shows bands built different ways so Scriptable can name the one a tap reached.

## Location and reliability

- Automatic nearest-MRT matching happens **on the phone**, against public station-exit coordinates. Precise coordinates are not embedded in this repository or sent to a station-search service.
- Scriptable requests iOS location permission in the app. Widget updates are best-effort, not continuous tracking. A failed location update may use a clearly labelled saved fix for up to six hours; older fixes are rejected.
- Nearest means straight-line distance to an official exit, not walking distance or confirmed exit availability. Manual station selection remains available. No nearby MRT is shown when mapped exits are more than 5 km away.
- A fresh location within 800 m of your nearest home MRT shows **Home turf :)**. This is proximity to the station, not proof you are at your home address. Saved fixes remain explicitly labelled and aged.
- More than 75 km from the approximate Singapore centre (1.3521, 103.8198), the train panel becomes **Wander mode** with an approximate straight-line distance calculated on your phone. This is a distance-based travel cue, not country/border detection. It can work even when timetable data is unavailable.
- If you enable air quality, coordinates rounded to two decimal places are sent to Open-Meteo. Air caches are keyed by location. You can use a manual air-quality location or turn the feature off.
- iOS controls refresh timing. The requested refresh interval is not a guarantee. Each card carries its own observation date/time; failures and stale data are visible.
- Last-train results exclude your walk to the station and are not live departures or guaranteed connections. Singapore's service day runs through 03:59 the next morning.
- The current upstream timetable snapshot is **29 July 2026**. Tables older than 45 days are labelled **Historical estimate**; after 180 days the script suppresses the time. Station-coordinate freshness does not make timetables fresh. Check operator notices before relying on a late journey.
- Air quality is modelled US AQI; CAMS global resolution around Singapore is coarse. It is not a street-level sensor.

## Data provenance

- SORA: public Google Sheet used by the existing `sora-rates` dashboard; inspect that project's sourcing before financial decisions.
- S&P 500: forward P/E = latest available **S&P 500 index (`^GSPC`) quote / StreetStats next-twelve-month index EPS**. SPY is an ETF and its price is not interchangeable with the SPX index numerator. Historical charts remain the original daily observations.
- Price: Yahoo Finance's public chart feed, cached independently for 10 minutes. The [Yahoo exchange list](https://help.yahoo.com/kb/finance/article-exchanges-data-delays-sln2310.html) identifies S&P indices as real-time; this unofficial no-key endpoint has no availability guarantee. The widget displays the actual quote timestamp in UTC (`Z`), not download time. A weekend/closed-market reading remains the last available quote, not a new live price. Quotes older than one hour warn; those over seven days old, malformed or older than the EPS snapshot are not used.
- EPS: `spy-valuation-bands/src/data/valuation-data.json`, sourced from StreetStats; its observation date is shown separately. Earnings are estimates, not live data. Failed price requests use a labelled valid cached quote or a labelled dated snapshot. Neither refresh nor provider availability is guaranteed; the widget never promises continuous live prices.
- Train routing: MIT-licensed `sg-last-train-home` engine, adapted to Scriptable with source notice retained. Versioned network, timetable and transfer JSON are checked before use.
- Station coordinates: Contains information from **LTA MRT Station Exit (GEOJSON)**, accessed on 2026-10-14 from [data.gov.sg](https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view), made available under the [Singapore Open Data Licence 1.0](https://data.gov.sg/open-data-licence). 146 operating MRT stations and 537 exits matched to the routing-network whitelist. No LRT-only/future station is selected automatically.
- Air quality: [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api), CAMS model data.

## IBKR leverage

There's no server. Once a day the phone fetches a read-only IBKR Flex Query and computes leverage itself, using the module `public/scriptable/pocket-desk-leverage.js`.

1. In Scriptable, create a script named exactly **pocket-desk-leverage** and paste that file's contents. Pocket Desk loads it with `importModule`.
2. Run Pocket Desk, choose **Set up portfolio leverage**, and enter the Flex token and the daily and history query IDs. They're stored in the iOS Keychain, never in a script.
3. Choose **Rebuild history** once to fill in the past year.

History is kept in `pocket-desk-leverage.json` in Scriptable's iCloud folder, as ratios only. `public/scriptable/ibkr-leverage-widget.js` is an optional standalone widget (small, medium, large, Lock Screen) that uses the same module. See [leverage/README.md](leverage/README.md) for the formulas, the history reconstruction and the Flex Query setup.

## Development and verification

```sh
npm ci
npm run lint
npm run test:pocket
npm run test:stations
npm run test:spx
npm run test:leverage
PAGES_BASE_PATH=/pocket-desk npm run build
```

`test:pocket` uses a mocked Scriptable runtime, deterministic data and routing fixtures. It checks API use, supported point-size layout budgets, offline/invalid data, location fallbacks, privacy choices and service-day logic. `test:stations` validates coordinate bounds, uniqueness, all exit matches and optional sibling-network coverage. These tests do not reproduce Apple's actual rendering or refresh scheduler: an iPhone check is still needed after installation.

The existing standalone SORA/SPX scripts remain available for users who already installed them. `npm run test:widgets` is their older live-network harness, not the new deterministic suite.

GitHub Pages uses the existing deployment workflow. The static export is produced in `out/`. No server, Apple developer account, Mac build or API key is required for this widget.
