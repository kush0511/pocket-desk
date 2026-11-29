import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CSSProperties } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, ChevronDown, Code2, ExternalLink, MapPin, MousePointerClick, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";

import { InstallActions } from "@/components/install-actions";
import { SOURCES } from "@/lib/data";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const TRAIN_SITE = "https://kush0511.github.io/sg-last-train-home/";
const NEA_SITE = "https://www.nea.gov.sg/weather";

// Tap zones in the widget's 338×354 design grid; they mirror buildNightPlatform() in the script.
const zones = [
  { id: "train", label: "Last train home", href: TRAIN_SITE, host: "sg-last-train-home", rects: [[0, 0, 338, 178]] },
  { id: "sora", label: "SORA rates", href: SOURCES.sora.site, host: "sora-rates", rects: [[0, 178, 214, 78]] },
  { id: "spx", label: "SPY forward P/E", href: SOURCES.spx.site, host: "spy-valuation-bands", rects: [[214, 178, 124, 78]] },
  { id: "weather", label: "NEA 24-hour forecast", href: NEA_SITE, host: "nea.gov.sg/weather", rects: [[0, 256, 246, 98]] },
  { id: "leverage", label: "Portfolio leverage", href: "#leverage", host: "leverage setup in Scriptable", rects: [[246, 256, 92, 52]] },
  { id: "courts", label: "Tennis courts", href: "https://courts.kushlu.com/", host: "courts.kushlu.com", rects: [[256, 308, 36, 36]] },
  { id: "seerr", label: "Movies on Seerr", href: "https://seerr.kushlu.com/", host: "seerr.kushlu.com", rects: [[292, 308, 36, 36]] },
] as const;

const pct = (value: number, total: number) => `${((value / total) * 100).toFixed(3)}%`;

const signals = [
  { id: "train", tag: "ONE", title: "Board by. Arrive at.", body: "The last train from your nearest MRT to Lakeside, worked backwards from published last departures. The route is drawn in its real line colours, interchange included." },
  { id: "sora", tag: "TWO", title: "Three rates, one glance.", body: "SORA overnight, 1-month and 3-month, to two decimals, over a step chart where every line matches the colour of its number." },
  { id: "spx", tag: "THREE", title: "The market’s multiple.", body: "S&P 500 forward P/E with a needle on its 16–26× track. It turns grey when the snapshot is genuinely stale, never quietly." },
  { id: "weather", tag: "FOUR", title: "Five regions, three shifts.", body: "NEA’s official 24-hour forecast for North, East, Central, West and South across afternoon, night and morning. Your region is the black column." },
];

const steps = [
  { number: "01", title: "Get Scriptable.", body: <>Install <a href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noreferrer">Scriptable <ArrowUpRight /></a> on your iPhone. It turns one JavaScript file into a Home Screen widget.</> },
  { number: "02", title: "Paste the script.", body: <>Copy the script below. In Scriptable, tap +, paste it and name it <strong>Pocket Desk</strong>. Run it once to set up nearest-MRT location, or pick stations by hand. Lakeside is the default home.</> },
  { number: "03", title: "Add the large widget.", body: <>Long-press your Home Screen, add a <strong>Scriptable</strong> widget, choose <strong>Large</strong>, then pick Pocket Desk in Edit Widget.</> },
];

const faqs = [
  { q: "Where does the data come from?", a: <><p>The last train uses the published timetables behind your <a href={TRAIN_SITE} target="_blank" rel="noreferrer">last-train planner <ArrowUpRight /></a>. SORA uses the feed behind your <a href={SOURCES.sora.site} target="_blank" rel="noreferrer">SORA dashboard <ArrowUpRight /></a>, and the P/E uses your <a href={SOURCES.spx.site} target="_blank" rel="noreferrer">valuation snapshot <ArrowUpRight /></a> with a current S&amp;P 500 quote when one is available.</p><p>The forecast is NEA’s 24-hour forecast from <a href="https://data.gov.sg/datasets/d_ce2eb1e307bda31993c533285834ef2b/view" target="_blank" rel="noreferrer">data.gov.sg <ArrowUpRight /></a>. Nearest-MRT matching uses LTA’s <a href="https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view" target="_blank" rel="noreferrer">MRT Station Exit dataset <ArrowUpRight /></a> under the <a href="https://data.gov.sg/open-data-licence" target="_blank" rel="noreferrer">Singapore Open Data Licence <ArrowUpRight /></a>.</p></> },
  { q: "How is “my region” chosen?", a: <p>On your phone, the widget maps your current location to the nearest NEA forecast region and inverts that column. Lakeside sits in the West. If location is off, no column is highlighted. Your coordinates never leave the phone for this.</p> },
  { q: "Is the board-by time a guarantee?", a: <p>No. It is a planning estimate from published last departures, transfer walks and a safety buffer, not a live departure board. Operator notices, holiday extensions and disruptions can change it. When you’re home or abroad, the card says so instead of inventing a time.</p> },
  { q: "How often does it refresh?", a: <p>Scriptable asks for an update about every 20 minutes, but iOS decides when it actually runs. The forecast is cached for 30 minutes. If a source is unreachable, the widget keeps the last good values and greys out rates that are out of date.</p> },
  { q: "What about the small and medium sizes?", a: <p>Large is the Night Platform. Small and medium keep the focused single and paired cards: set the widget Parameter to <strong>sora</strong>, <strong>spx</strong>, <strong>train</strong> or <strong>air</strong>, or a pair such as <strong>sora,spx</strong>. Air quality now lives only on those sizes.</p> },
  { q: "Are these previews real?", a: <p>Yes. The images on this page are rendered offline from the exact widget script with sample data (<code>npm run preview:widget</code>), so they show the real layout rather than a web imitation. Times and values on your phone will differ.</p> },
];

function TapZones({ prefix }: { prefix: string }) {
  return (
    <>
      {zones.flatMap((zone) => zone.rects.map(([x, y, w, h], i) => (
        <a key={`${prefix}-${zone.id}-${i}`} className="zone" data-zone={zone.id} href={zone.href} target="_blank" rel="noreferrer" aria-label={`${zone.label}: opens ${zone.host}`}
          style={{ left: pct(x, 338), top: pct(y, 354), width: pct(w, 338), height: pct(h, 354) } as CSSProperties} />
      )))}
    </>
  );
}

export default async function Home() {
  const code = await readFile(path.join(process.cwd(), "public", "scriptable", "pocket-desk.js"), "utf8");
  const leverageCode = await readFile(path.join(process.cwd(), "public", "scriptable", "pocket-desk-leverage.js"), "utf8");
  const updaterCode = await readFile(path.join(process.cwd(), "public", "scriptable", "pocket-desk-updater.js"), "utf8");

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <a className="wordmark" href="#" aria-label="Pocket Desk home"><span className="wordmark-mark" aria-hidden="true" />Pocket Desk</a>
        <nav aria-label="Main navigation"><a href="#taps">Tap map</a><a href="#inside">Inside</a><a href="#install">Setup</a><a href="#sources">FAQ</a></nav>
        <a className="button button-small" href="#install">Get the widget</a>
      </header>

      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-inner">
            <div className="hero-copy">
              <span className="eyebrow eyebrow-light">LARGE WIDGET · NIGHT PLATFORM</span>
              <h1 id="hero-title">Your last train,<br />in pixels.</h1>
              <p className="hero-lede">One Home Screen widget for the late shift: when to board for Lakeside, today’s SORA, the market’s multiple and NEA’s forecast for all five regions. Every part taps through.</p>
              <div className="hero-actions">
                <a href="#install" className="button button-light">Get the widget <ArrowRight /></a>
                <a href="#taps" className="text-link text-link-light">See what each part opens <ArrowDown /></a>
              </div>
              <ul className="hero-facts" aria-label="Highlights">
                <li><Smartphone /> Built with Scriptable</li>
                <li><RefreshCw /> Live NEA forecast</li>
                <li><MousePointerClick /> Six tap targets</li>
              </ul>
            </div>
            <figure className="hero-widget">
              {/* eslint-disable-next-line @next/next/no-img-element -- static pixel-art SVG; optimisation would blur it */}
              <img src={`${BASE}/preview/night-platform.svg`} width={338} height={354} alt="Pocket Desk Night Platform widget: board by 23:55 from Admiralty, arrive Lakeside 00:30, SORA 1.07, 1.29 and 1.24, SPY PE 19.22, and a five-region weather grid with West highlighted." />
              <figcaption>Rendered from the widget script with sample data</figcaption>
            </figure>
          </div>
          <div className="dither-edge" aria-hidden="true" />
        </section>

        <section className="section taps" id="taps" aria-labelledby="taps-title">
          <div className="section-head">
            <span className="eyebrow">TAP MAP</span>
            <h2 id="taps-title">Every part is a door.</h2>
            <p>Tap a section on your phone and it opens its own page. Try it here: hover a row, or click a part of the widget.</p>
          </div>
          <div className="tapmap">
            <div className="tapmap-widget">
              {/* eslint-disable-next-line @next/next/no-img-element -- static pixel-art SVG */}
              <img src={`${BASE}/preview/night-platform.svg`} width={338} height={354} alt="" aria-hidden="true" />
              <TapZones prefix="map" />
            </div>
            <ol className="tapmap-legend">
              {zones.map((zone) => (
                <li key={zone.id} data-zone={zone.id}>
                  <a href={zone.href} target="_blank" rel="noreferrer">
                    <span className="legend-chip" aria-hidden="true" />
                    <span className="legend-label">{zone.label}</span>
                    <span className="legend-host">{zone.host} <ArrowUpRight /></span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section inside" id="inside" aria-labelledby="inside-title">
          <div className="section-head">
            <span className="eyebrow">WHAT’S ON THE PLATFORM</span>
            <h2 id="inside-title">Four signals. No filler.</h2>
            <p>Colour carries the meaning, so the words can stay short.</p>
          </div>
          <div className="signal-grid">
            {signals.map((signal) => (
              <article className="signal" data-zone={signal.id} key={signal.id}>
                <span className="signal-tag">{signal.tag}</span>
                <span className={`signal-art signal-art-${signal.id}`} aria-hidden="true" />
                <h3>{signal.title}</h3>
                <p>{signal.body}</p>
              </article>
            ))}
          </div>
          <div className="states">
            {/* eslint-disable-next-line @next/next/no-img-element -- static pixel-art SVG */}
            <img src={`${BASE}/preview/night-platform-home.svg`} width={338} height={354} alt="The widget when your origin is your home station: the black card reads Saved route, Lakeside, with no departure time." />
            <div>
              <span className="eyebrow">HONEST STATES</span>
              <h3>Home already? It says so.</h3>
              <p>When you’re at your home station, travelling abroad or out of range, the black card shows where you are instead of a made-up departure. Out-of-date rates turn grey rather than pretending to be live.</p>
            </div>
          </div>
        </section>

        <section className="section install" id="install" aria-labelledby="install-title">
          <div className="section-head">
            <span className="eyebrow">THREE STEPS</span>
            <h2 id="install-title">Put it on your Home Screen.</h2>
          </div>
          <ol className="steps">
            {steps.map((step) => (
              <li key={step.number}><span className="step-number">{step.number}</span><div><h3>{step.title}</h3><p>{step.body}</p></div></li>
            ))}
          </ol>
          <div className="download-panel">
            <div className="download-head">
              <span className="script-icon"><Code2 /></span>
              <div><h3>pocket-desk.js</h3><p>One script · Scriptable for iOS · Large, medium and small</p></div>
            </div>
            <InstallActions code={code} downloadUrl={`${BASE}/scriptable/pocket-desk.js`} />
            <details className="source">
              <summary>View the script <ChevronDown /></summary>
              <pre tabIndex={0} aria-label="Pocket Desk script source"><code>{code}</code></pre>
            </details>
          </div>
          <div className="download-panel" id="update">
            <div className="download-head">
              <span className="script-icon"><RefreshCw /></span>
              <div><h3>Update without pasting</h3><p>Paste the updater once as <strong>Pocket Desk Updater</strong>. After that, one tap installs the latest Pocket Desk and leverage module. Settings and Keychain credentials stay.</p></div>
            </div>
            <div className="install-actions-wrap">
              <div className="install-actions">
                <a className="button button-primary" href="scriptable:///run?scriptName=Pocket%20Desk%20Updater&mode=latest"><RefreshCw />Update now</a>
              </div>
              <p className="copy-status">Opens Scriptable and replaces the code of every Pocket Desk copy it finds. For Siri, add Scriptable’s <strong>Run Script</strong> action with Pocket Desk Updater in Shortcuts.</p>
            </div>
            <InstallActions code={updaterCode} downloadUrl={`${BASE}/scriptable/pocket-desk-updater.js`} fileName="pocket-desk-updater.js"
              copyLabel="Copy updater" note="First time only: paste into a new script named Pocket Desk Updater." />
          </div>
          <div className="download-panel" id="leverage">
            <div className="download-head">
              <span className="script-icon"><Code2 /></span>
              <div><h3>pocket-desk-leverage.js</h3><p>Optional · IBKR leverage module · name the script <strong>pocket-desk-leverage</strong></p></div>
            </div>
            <InstallActions code={leverageCode} downloadUrl={`${BASE}/scriptable/pocket-desk-leverage.js`} fileName="pocket-desk-leverage.js"
              copyLabel="Copy leverage module" note="Paste into a new script named pocket-desk-leverage, then run Pocket Desk → Set up portfolio leverage." />
          </div>
          <div className="notes">
            <p><MapPin /><span><strong>Location stays on your phone.</strong> Nearest MRT and your weather region are worked out in Scriptable. This website never asks for your location.</span></p>
            <p><ShieldCheck /><span><strong>Open script, no account.</strong> Everything the widget does is in the file above.</span></p>
          </div>
        </section>

        <section className="section faq" id="sources" aria-labelledby="faq-title">
          <div className="section-head">
            <span className="eyebrow">THE FINE PRINT</span>
            <h2 id="faq-title">Know what you’re looking at.</h2>
          </div>
          <div className="faq-list">
            {faqs.map((item, i) => (
              <details key={item.q} open={i === 0}>
                <summary>{item.q}<ChevronDown /></summary>
                <div className="faq-body">{item.a}</div>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="dither-edge dither-edge-top" aria-hidden="true" />
        <div className="footer-inner">
          <a href="#" className="wordmark wordmark-light"><span className="wordmark-mark" aria-hidden="true" />Pocket Desk</a>
          <p>Mind the gap. Get home safe.</p>
          <a href="https://github.com/kush0511/pocket-desk" target="_blank" rel="noreferrer">View on GitHub <ExternalLink /></a>
        </div>
        <p className="footer-fine">Night Platform edition · Financial figures are educational, not investment advice.</p>
      </footer>
    </>
  );
}
