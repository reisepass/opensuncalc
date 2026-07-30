# opensunset - Plan

Simple sun-direction map. Web + PWA + F-Droid Android app + machine-readable API.
No Google, no Mapbox token.

Name: **opensunset**. Package id `org.opensunset.app`. Domain target `opensunset.org`
(availability unverified - check before committing to it).

## 1. What the reference sites do

### suncalc.org
- Yellow **sun-path curve** on map: thin line = today's trajectory; yellow wedge/band = envelope of trajectories across the whole year (summer solstice to winter solstice).
- Colored **time slider** showing night / astronomical / nautical / civil twilight / daylight.
- Readouts: dawn, sunrise, solar noon (culmination), sunset, dusk, daylight duration, altitude, azimuth, shadow length for a given object height, sun distance, air mass, irradiance, JDE, Delta T, GMST, declination, right ascension, equinox/solstice dates.
- Live/autoplay mode, reverse lookup (give altitude+azimuth, get times), date range -1499..3000.
- Desktop-first UI. Mobile is the pain point we fix.

### suncalc.net
- Same visual idea, **Google Maps API v3** (credited on the page). Circular polar plot: distance from center = altitude, orange curve = today, yellow area = yearly variation.

### shadowmap.org
- 3D digital twin, Google high-res 3D tiles, uploads IFC/OBJ/FBX/DAE/GLB, real shadow raycasting against buildings, solar irradiance analytics.
- **Out of scope.** Needs 3D building data + GPU raycasting + Google tiles (paid, proprietary). We stay 2D.

## 2. The physics (all of it, it is small)

`suncalc` (npm, BSD-2-Clause, ~3 KB, by Vladimir Agafonkin):

- `SunCalc.getPosition(date, lat, lng)` -> `{altitude, azimuth}`.
  **Azimuth convention in the library is radians measured from SOUTH, going west-positive.** Convert to compass bearing: `bearing = (azimuth * 180/Math.PI + 180) % 360` (0=N, 90=E, 180=S, 270=W).
- `SunCalc.getTimes(date, lat, lng, height)` -> `nadir, nightEnd, nauticalDawn, dawn, sunrise, sunriseEnd, goldenHourEnd, solarNoon, goldenHour, sunsetStart, sunset, dusk, nauticalDusk, night`, plus `alwaysUp` / `alwaysDown` polar flags.
- `SunCalc.addTime(angle, morningName, eveningName)` for custom altitude thresholds.
- Moon: `getMoonPosition`, `getMoonIllumination`, `getMoonTimes`.
- Stated accuracy: sun position ~0.08 deg, rise/set ~15 s.

Derived quantities we draw:

| Thing | Formula |
|---|---|
| Sunset direction line | bearing = compass azimuth at `getTimes().sunset`; draw geodesic ray from marker, 5-50 km |
| Sunrise direction line | same at `getTimes().sunrise` |
| Current sun direction | bearing at `now` |
| Yearly envelope wedge | bearings at summer solstice + winter solstice sunset, filled between |
| Shadow length | `height / tan(altitude)`, only when altitude > 0 |
| Shadow direction | sun bearing + 180 |
| Golden hour band | between `goldenHour` and `sunset` |

Ray drawing: geodesic destination point (Vincenty direct / simple spherical `destinationPoint(lat, lng, bearing, dist)`), rendered as a MapLibre GeoJSON LineString. At <50 km a spherical formula is plenty.

**Accuracy caveat:** suncalc ignores observer elevation and does a simplified refraction correction. Fine for "which way do I look". If we later want arcminute precision, swap in `astronomy-engine` (MIT).

## 2b. Prior art for `core/sun.js`, and the licence position

Everyone doing this is implementing the same two sources: **Jean Meeus, _Astronomical
Algorithms_** (the book), and **NOAA's solar calculator** (which itself says outright:
"the calculations ... are based on equations from _Astronomical Algorithms_, by Jean
Meeus"). There is no secret sauce to discover - only differences in how much of Meeus
each library keeps.

| Library | Version | Licence | Size | Basis / accuracy |
|---|---|---|---|---|
| `suncalc` (mourner) | 2.0.1 | BSD-2-Clause (npm metadata omits the field; the repo LICENSE is BSD-2) | 9.1 KB raw | Meeus, truncated. ~0.08 deg position, ~15 s rise/set |
| `astronomy-engine` (cosinekitty) | 2.1.19 | **MIT** | 116 KB min | VSOP87 + NOVAS C 3.1, +/-1 arcminute |
| `solar-calculator` (mbostock) | 0.3.0 | ISC | tiny | NOAA equations, d3-style API |
| `suncalc3` | 2.0.5 | licence field empty on npm - **needs checking** | ~ | suncalc fork, more moon detail |
| `sunrise-sunset-js` | 3.3.0 | ISC *package*, but implements **NREL SPA** | ~ | see landmine below |

**Landmine: NREL SPA.** The NREL Solar Position Algorithm is the gold standard
(+/-0.0003 deg) but it is *not* freely licensed - NREL requires a licence agreement and
restricts commercial use. A permissive package licence on a JS port does not launder
that. **Do not port SPA.** Meeus/NOAA only.

**Licence position for us:**
- Algorithms are mathematics and are not copyrightable; the *expression* is. So we
  implement from the published equations (Meeus, NOAA calcdetails), not by transcribing
  anyone's source file.
- NOAA's calculator is US federal government work, so its equations are free to use;
  we cite it.
- We read `suncalc` and `solar-calculator` for *validation and API taste*, and use them
  as test oracles - never copy-paste. If we ever do lift a line, BSD-2/ISC/MIT are all
  compatible with our MIT, and we attribute in NOTICE.
- `astronomy-engine` (MIT) becomes the **accuracy reference in tests**: assert our
  output is within a few arcseconds of it across a grid of latitudes and dates. It is
  too big (116 KB) to ship in the phone app, but it is perfect as a dev dependency.

So `core/sun.js` is a from-equations Meeus/NOAA implementation, MIT, ~200 lines,
cross-validated in CI against astronomy-engine and suncalc.

## 3. Stack decision

| Layer | Choice | Why |
|---|---|---|
| Map renderer | **MapLibre GL JS** (BSD-3) | Fork of pre-proprietary Mapbox GL. No token, no telemetry, no Google. |
| Tiles | **3-tier ladder, see 3b** | tiny CDN world outline -> OpenFreeMap street level -> PMTiles offline |
| Sun math | **suncalc** (BSD-2) | see above |
| Geocode search | **Photon** (photon.komoot.io, free, no key) | Nominatim's usage policy forbids autocomplete-style querying; Photon is built for it. Nominatim used only for one-shot final lookups if needed. |
| Elevation (phase 3) | Terrarium DEM raster-dem tiles | For horizon obstruction: "is the sun actually visible or is there a hill in the way". |
| Framework | **Vanilla ES modules + vendored deps** (see 5.2) | Not SvelteKit. Reason is the F-Droid build constraint below. Tiny hash router gives every view its own URL. |
| PWA | Hand-written service worker + manifest | Cache app shell + last-viewed tiles. |

## 3b. Where the map comes from

Yes, tiny maps load straight from a CDN - but only for the zoomed-out world view. The
thing you actually need ("which way do I look, is my line of sight clear") lives at
z13-17, and there is no such thing as a tiny street-level world map: the planet is
simply a lot of bytes. So it is a ladder, and each rung is independently useful.

**All endpoints below were probed live from the dev VM and returned HTTP 200 on
2026-07-27. Sizes are measured, not quoted.**

### Rung 1 - tiny, CDN, no service at all
| Asset | Size | Licence | Ceiling |
|---|---|---|---|
| `world-atlas@2/countries-110m.json` (jsDelivr) | **108 KB** | Natural Earth, public domain | ~z4 |
| `world-atlas@2/countries-50m.json` (jsDelivr) | **756 KB** | Natural Earth, public domain | ~z6 |
| `demotiles.maplibre.org/style.json` | 77 KB style + country vector tiles | free, MapLibre-hosted | ~z5 |

TopoJSON country outlines fed to MapLibre as a GeoJSON source. Coastlines are the part
that matters for sunsets anyway. This rung is **bundled in the app**, so the map is
never blank - offline, first paint, or if every tile host is down, you still get
coastlines plus your sunset ray. Zero requests, zero keys, zero infra.

### Rung 2a - tile.openstreetmap.org: back on the table

I wrote this off earlier. That was wrong - the OSMF rewrote the policy and it now opens
with *"We welcome creative uses and do not require you to use a specific API."* Fetched
and read in full on 2026-07-27. What it actually requires:

**Must:**
- Exact URL `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (https, no subdomains).
- Visible licence attribution, normally bottom-right, not hidden behind a toggle or UI.
- A User-Agent naming the app, e.g. `opensunset/1.0 (+https://opensunset.org; contact: ...)`.
  Generic SDK/library defaults (`okhttp`, `curl`, `python-requests`) **are blocked on sight**.
- Web pages must send a real `Referer`; do not set a restrictive `Referrer-Policy`.
- Honour cache headers, or 7-day TTL minimum. Never send `no-cache`.

**Must not:** bulk download, prefetch, or scrape.

**Should:** don't hardcode the tile URL (must be switchable *without a software update*),
link to `openstreetmap.org/fixthemap`, publish a contact email.

The policy explicitly notes: *"modern web browsers in standard configuration pass all the
above technical requirements."* For a normal interactive web map, we are compliant almost
by default.

**Remaining caveat, now the only one:** no SLA, blockable without notice, and the policy
warns commercial/donation-seeking services especially. That is what the failover chain in
rung 5 is for.

> **Offline was dropped as a requirement (decision, 2026-07-27).** The policy's hardest
> restriction - *"Offline use is not permitted on tile.openstreetmap.org... 'Download
> city/country for offline use'... prohibited"* - simply does not apply to us any more,
> because we are not building that feature. This unblocks OSM tiles completely.
>
> Note what is still allowed and still worth having: the policy explicitly permits
> *"re-visits served from your local cache honouring server caching headers"*. So a service
> worker that caches tiles the user **already viewed** is fine and makes the app feel fast
> on a flaky connection. Only *prefetching tiles nobody asked for* is banned. The line is
> reactive caching yes, speculative download no.

**Verdict:** OSM raster is a first-class selectable basemap, never the sole hardcoded
source. It is also the lightest realistic option on a bad connection (see the size table),
which matters on a phone.

### Rung 2b - the Cloudflare CDN idea

Good instinct, and the policy does permit it - section 5 says a caching proxy in front of
tile.openstreetmap.org *"must set a clear, contactable User-Agent identifying the
organisation/service"* and honour cache headers / 7-day TTL. Discouraged but conditionally
allowed, not banned.

Don't do it anyway:
- The same policy says do not *"tunnel all clients behind a single, anonymous identity"*
  and, if proxying via a CDN, do not strip `Referer`. A proxy makes our whole userbase look
  like one enormous client - precisely the traffic shape they block.
- Cloudflare's free plan also restricts disproportionate caching of non-HTML assets.
- It buys us ops burden and liability in exchange for a problem we no longer have.

**Self-hosting our own origin (PMTiles in R2) is now also unnecessary.** For the record,
since it was researched and priced: the Protomaps planet build is
**137,048,544,411 bytes (~128 GiB)**, one file, verified `accept-ranges: bytes`; R2 is
$0.015/GB/month with zero egress, so the entire planet would cost ~$2/month. That was
justified almost entirely by the offline requirement. With offline gone, the keyless public
providers in rung 4 cover everything for free. **Park it.** Revisit only if the failover
chain proves unreliable in practice, or if a provider blocks us - at which point it becomes
the escape hatch that guarantees the project can outlive any single host.

### Rung 2c - OSMF's own vector tiles (new, and I missed it earlier)

The OSMF now runs a **vector** tile service, separate service and separate policy:

- `https://vector.openstreetmap.org/shortbread_v1/{z}/{x}/{y}.mvt`
- TileJSON: `https://vector.openstreetmap.org/shortbread_v1/tilejson.json` -> 200, 8 KB
- Shortbread schema, **minzoom 0, maxzoom 14**
- Verified London z14: 200, **240,278 B**, `access-control-allow-origin: *`,
  `cache-control: public,max-age=300,stale-while-revalidate=3600,stale-if-error=86400`
- Policy: <https://operations.osmfoundation.org/policies/vector/>

Same rules as raster - attribution, real User-Agent, no bulk download, no offline
packaging, don't hardcode the URL. None of which constrain us now. Note the aggressive
5-minute `max-age`, and that they only
guarantee an old Shortbread version for 1 month of updates + 2 months static after a new
major release, so the schema version is a moving target.

### Rung 2d - OpenFreeMap: still the default
**OpenFreeMap** public instance. Verified:
- `https://tiles.openfreemap.org/styles/positron` -> 200, 25 KB, 55 layers.
  Also `liberty`, `bright`, `dark` -> all 200.
- Sources inside that style: vector `https://tiles.openfreemap.org/planet`
  (OpenMapTiles schema) + a Natural Earth raster shading layer
  `.../natural_earth/ne2sr/{z}/{x}/{y}.png` (maxzoom 6).
- Glyphs: `https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf`.
- Real city tile, London z14/8186/5448 -> 200, **566 KB** of actual vector data.

No API key, no registration, no request cap, MIT infra, OSM data. Attribution to
OpenFreeMap + OpenMapTiles + OpenStreetMap required; MapLibre renders it automatically.
This is the default for the web app.

Backup with identical properties if OpenFreeMap ever goes away:
`https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}` -> verified 200, vector tiles.

### Rung 3 - PMTiles: cut

Was the offline/APK rung. With offline dropped there is nothing left for it to do, so the
`pmtiles` dependency, the `addProtocol` wiring, the region-download UI, the download
opt-in flow F-Droid would have required, and the R2 bucket all leave the plan together.
Research retained in rung 2b in case we ever need our own origin.

### Rung 4 - measured provider survey

Every keyless provider from
<https://wiki.openstreetmap.org/wiki/Raster_tile_providers>, probed from the dev VM on
2026-07-27 with a proper User-Agent and Referer, all on the **same tile** (London
z14/8186/5448) so the numbers are comparable.

| Provider | Result | Bytes | Latency | CORS | Key? |
|---|---|---|---|---|---|
| Carto Dark Matter | 200 | **18,484** | 38 ms | `*` | none sent, but see note |
| Carto Positron | 200 | **26,967** | 38 ms | `*` | none sent, but see note |
| OPNVKarte (memomaps) | 200 | 35,754 | 42 ms | **absent** | no |
| OSM French (osmfr) | 200 | 37,471 | **2.15 s** | `*` | no |
| OSM German | 200 | 37,911 | 95 ms | `*` | no |
| **OSM standard** | 200 | 38,439 | **40 ms** | `*` | no |
| OSMF vector (shortbread) | 200 | 240,278 | - | `*` | no |
| OpenFreeMap vector | 200 | 566,691 | - | `*` | no |
| OpenTopoMap | 200 but **0 bytes**, HTTP/2 header error | - | - | - | no |
| Humanitarian (HOT) | **timeout after 25 s** | - | - | - | no |
| tiles.wmflabs.org | **DNS does not resolve** (dead) | - | - | - | - |

Notes that matter:
- **OPNVKarte sends no `Access-Control-Allow-Origin`** -> unusable in MapLibre. Drop.
- **HOT and wmflabs are effectively dead.** Exactly why a static hardcoded list rots and
  a failover chain is the right call.
- **OpenTopoMap** returned a broken HTTP/2 response to curl. It may work in a browser and
  is genuinely attractive here - contour lines help judge line-of-sight to the horizon -
  so verify in a real browser before including or excluding it.
- **Carto is the lightest by far** (dark matter is half the weight of OSM standard) but
  the wiki lists it as *"commercial, registration required"* even though the Fastly
  endpoints serve keyless. Treat as a gray area: register properly or keep it as a
  fallback only, and always carry its required attribution
  *"Map tiles by Carto, under CC BY 3.0. Data by OpenStreetMap, under ODbL."*
- Raster tiles are **6-15x lighter per tile** than vector. With compass mode gone and the
  map locked north-up, raster loses its main drawback, so it is a serious contender for
  slow connections rather than a booby prize.

### Rung 5 - the failover chain

You are right that this costs simplicity, and right that it is worth it. The complexity is
contained because it lives in **one config file and one ~80-line module**, not smeared
through the app.

**`basemaps.json`, fetched at runtime, not compiled in.** This is not just good practice -
both OSM policies explicitly require that the tile URL not be hardcoded and that switching
be possible *without a software update*. It matters doubly for F-Droid, where shipping an
update takes days.

```jsonc
{ "version": 3,
  "sources": [
    {"id":"openfreemap-positron","type":"vector","url":"https://tiles.openfreemap.org/styles/positron","weight":100},
    {"id":"versatiles-osm","type":"vector","url":"https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}","weight":90},
    {"id":"osmf-shortbread","type":"vector","url":"https://vector.openstreetmap.org/shortbread_v1/tilejson.json","weight":80},
    {"id":"osm-standard","type":"raster","url":"https://tile.openstreetmap.org/{z}/{x}/{y}.png","weight":70,
     "attribution":"© OpenStreetMap contributors"},
    {"id":"osm-de","type":"raster","url":"https://tile.openstreetmap.de/{z}/{x}/{y}.png","weight":60},
    {"id":"carto-positron","type":"raster","url":"https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png","weight":50,
     "attribution":"Map tiles by Carto, under CC BY 3.0. Data by OpenStreetMap, under ODbL."},
    {"id":"builtin-coastlines","type":"geojson","bundled":true,"weight":0}
  ]
}
```

**Failover logic** (`js/basemap.js`):
1. Start at the highest-weight source (or the user's pinned choice from settings).
2. Listen to MapLibre's `error` event. Count tile failures per source in a sliding
   60 s window.
3. **3 failures in 60 s -> demote.** Switch to the next source, record the failure in
   `localStorage` with a 30-minute cooldown, show a one-line unobtrusive notice naming
   the new source.
4. After cooldown, probe the demoted source with a single known tile; restore it if it
   answers.
5. Bottom of the chain is the **bundled coastline GeoJSON**, which cannot fail because it
   ships in the app. The sunset ray, the readouts, and the whole point of the app keep
   working with zero network.

That last rung is what makes "live by itself" true: every remote provider can be dead
simultaneously and the app still tells you where to look, on a real coastline outline.
It survives the dropping of the offline requirement because it was never really about
offline - it is about not being hostage to any provider. 108 KB is a cheap insurance
premium and it stays.

**Health probing stays passive.** No background pinging of providers - that is exactly the
prefetch/scraping pattern the OSM policy prohibits. We only learn from tiles the user was
already requesting.

### On API keys

Keys are fine, with one hard rule: **we never ship one.** A key embedded in an open-source
static PWA or an F-Droid APK is not a secret - it is a published credential that will be
scraped, abused and revoked, and F-Droid reviewers would rightly object.

So:
- The default chain is **100% keyless**, which is exactly what the table above is for.
- Settings gets an "advanced: bring your own tile provider" box where a user pastes their
  own MapTiler / Stadia / Thunderforest key or a full URL template. It slots in at the top
  of the chain for that user only, stored in `localStorage`.
- That gets us provider diversity without inheriting anyone's rate limit or ToS.

### Net effect
One MapLibre instance, N interchangeable sources behind `switchBasemap()`, driven by a
config file we can update without shipping code. Full detail online, degraded detail if
a provider dies, coastlines always.

## 4. UX - the actual differentiator

suncalc.org's mobile UI is unusable. Design mobile-first:

- **Full-bleed map.** Everything else is a draggable bottom sheet.
- **Hero readout** at collapsed sheet height: `SUNSET 20:41 - in 2h 14m - look WNW 291 deg`.
- **Big thumb time scrubber** across the bottom, colored by twilight phase, snapping to sunrise/noon/sunset.
- **North is up, always.** No rotation, no compass, no `DeviceOrientationEvent`. The map
  never spins under you, the sunset ray is a fixed bearing you read off like a clock, and
  we delete an entire class of sensor-permission and calibration bugs. Simplicity wins.
  Side benefit: raster tiles become fully viable, since nothing needs to rotate.
- **GPS button** (`navigator.geolocation`) and **city search** (Photon autocomplete).
- **Date jump**: today / tomorrow / solstices / arbitrary picker.
- **Spot finder** (phase 3): tap a candidate viewpoint, see whether the sunset ray from there clears terrain; shade coastline/west-facing viewpoints.

### URL scheme
Per project convention every view gets its own URL:
- `/#/@{lat},{lng},{zoom}/{YYYY-MM-DD}/{HH:mm}` - main map state
- `/#/search?q=...`, `/#/about`, `/#/settings`
Also accept the suncalc.org hash shape (`#/lat,lng,zoom/YYYY.MM.DD/HH:mm/1/3`) so pasted links from that site just work.

## 5. Android + F-Droid

### 5.1 Toolchain (no Android Studio)
- `cmdline-tools` only: unzip to `$SDK/cmdline-tools/latest/`, then
  `sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0"`, `sdkmanager --licenses`.
- Build with the Gradle wrapper: `./gradlew assembleRelease`. No IDE, ~1.5 GB of SDK, done.
- JDK 21 (openjdk-21-jdk-headless), not Oracle - F-Droid forbids Oracle JDK.

### 5.2 The constraint that drives the architecture
F-Droid rules that bite:
1. **Everything FLOSS**, no Google Play Services, no Firebase, no Crashlytics.
2. **Built from source on their build server** with a 100% FLOSS toolchain. Prebuilt/minified JS blobs get rejected as "not source".
3. **Web wrappers must "provide native features and enhancements"** - a bare remote-URL shell gets rejected.

So:
- **No bundler.** Ship plain, readable ES modules plus vendored upstream `dist` files (maplibre-gl, suncalc, pmtiles) checked into the repo with their licenses. The Android "build" of web assets becomes a file copy - nothing for F-Droid to object to, and no `npm install` on their build server.
- **Bundle the web assets.** They live in `app/src/main/assets/` and load via
  `file:///android_asset/`. No remote-URL shell, no download-on-first-run flow, no PMTiles.
- **Native features** that justify the app existing. **This got harder when offline was
  dropped** - offline region download was the strongest single justification, and the
  compass was the second. Both are now gone. What remains:
  - GPS via `LocationManager` (framework API, *not* the Play-Services fused provider)
  - a **"sunset in 30 min" notification** scheduled with `AlarmManager` - genuinely native,
    genuinely useful, and not possible in a plain PWA on Android
  - a **home-screen widget** showing today's sunset time and bearing
  - share-a-spot `Intent` and `geo:` URI handling
  - app-shell caching so it opens instantly with no network round-trip

  **Risk, stated plainly:** without offline maps this sits closer to the "web wrapper" that
  F-Droid's inclusion policy pushes back on. The notification and widget are now the
  load-bearing justification. If reviewers still object, the fallback is shipping the APK
  from our own releases plus IzzyOnDroid rather than fighting it. Settle this before
  investing in P5.
- **Shell**: a plain `WebView` Activity with a small JS bridge. Not Capacitor (extra plugin surface, some plugins pull GMS), not Bubblewrap/TWA (a TWA needs Chrome installed + Digital Asset Links + a live remote site - all three are wrong for F-Droid).

### 5.3 Submission
- In-repo: `fastlane/metadata/android/en-US/{short_description.txt,full_description.txt,changelogs/<versionCode>.txt}` + icon/screenshots.
- Fork `fdroiddata` on GitLab, add `metadata/org.opensunset.app.yml` with `License`, `SourceCode`, `WebSite`, `Categories`, `AuthorName`, and a `Builds:` block (`versionName`, `versionCode`, `commit`, `gradle: [yes]`).
- MR titled `New App: org.opensunset.app`. Review + build, roughly 24-48 h after approval.
- Also publish the raw APK on the repo's releases for sideloaders.

## 6. Machine + agent access

The sun math is closed-form and runs in microseconds, so there is nothing worth
centralising in a server. The value of an "API" here is purely **not having to
implement or host anything**. So expose the same core four ways, cheapest first.
Tiers 0/1/3 need zero infrastructure; only tier 2 needs a box, and it's a free one.

### Tier 0 - the core module (the real deliverable)
`core/sun.js`: dependency-free ES module, no DOM, no network. Exactly the file the
web app, the CLI, the Worker and the MCP server all import. Published to npm and JSR
as `opensunset`. Also works via `import ... from "https://opensunset.org/core/sun.js"`
straight off the static site - no install at all.

```js
sunAt({lat, lng, date})       // -> {altitude, azimuth, bearing}
sunTimes({lat, lng, date})    // -> {sunrise, sunset, goldenHour, ... , sunriseBearing, sunsetBearing}
sunsetBearing({lat, lng, date})
shadow({lat, lng, date, height})
yearEnvelope({lat, lng, year}) // -> {summerSolsticeBearing, winterSolsticeBearing}
```

Any agent that can write code just imports this. That covers most bot use.

### Tier 1 - CLI
`npx opensunset 27.6936 -97.5195 --date 2026-07-27 --json`
Same module, ~30 lines of arg parsing. Human-readable by default, `--json` for pipes.
Zero hosting. This is the closest thing to "curl it" that needs no server at all.

### Tier 2 - MCP server (local, no hosting)
`opensunset-mcp`, stdio transport, thin wrapper over tier 0. Installed once
(`npm i -g opensunset-mcp`) or run per-invocation with `npx -y opensunset-mcp`.
Runs **on the caller's machine**. No daemon, no port, no network, works offline,
cannot rate-limit or go down.

Tools: `sun_position`, `sun_times`, `sunset_bearing`, `shadow_length`.

Also ship `/llms.txt` on the static site: one screen of plain text telling an agent
that the module exists, how to import it, and how to install the MCP server.

### Rejected: a hosted HTTP API
Considered a Cloudflare Worker at `api.opensunset.org`. Dropped deliberately.
It would be the only component in the whole project needing a running service, an
uptime story, and a bill - to save callers from a computation that takes microseconds
and that tiers 0-2 already hand them for free. `curl` convenience does not justify
being the single point of failure in an otherwise serverless project. If it is ever
wanted, tier 0 makes it a ~20-line afterthought.

## 7. Phases

**P1 - core module + web (the whole point)**
`core/sun.js` with a real test suite first (it is the foundation of every other tier),
then map + marker + sunrise/sunset rays + yearly wedge + time scrubber + readouts + URL
state. Deployable static site.

**P2 - phone + resilience**
GPS, Photon search, `basemaps.json` failover chain, bundled coastline fallback, PWA
manifest + service worker, offline shell cache, install prompt. No compass, north-up fixed.

**P3 - machine access**
Publish `opensunset` to npm/JSR, CLI, MCP server, `/llms.txt`. Cheap once P1's core
module exists - mostly packaging. No hosted service anywhere in this phase.

**P4 - spot finder**
Terrain DEM horizon check, "sun visible / blocked by ridge", candidate viewpoint scoring, shareable spot links.

**P5 - Android**
WebView shell with bundled assets, native GPS, sunset notification (`AlarmManager`) and
home-screen widget, gradle CLI release build, F-Droid metadata and MR. No compass, no
offline maps. Settle the F-Droid web-wrapper risk above before starting.

## 8. Open decisions
- License: GPL-3.0 or MIT? (MIT is friendlier for the npm/MCP tiers being embedded elsewhere;
  GPL-3.0 is the more common F-Droid choice. Leaning MIT given the API ambition.)
- `opensunset.org` vs `.app` vs `.dev` - check availability.
- Ship a default PMTiles region in the APK (size ~50-300 MB per country) or download-on-first-run?
- Moon phase overlay in P1 or skip (the same Meeus routines give it nearly free)?
- Which PMTiles region to offer first, and cut it ourselves or use a Protomaps build?
- Check `suncalc3`'s licence (npm metadata has no licence field) before reading it.
- Verify OpenTopoMap in a real browser - broken over HTTP/2 to curl, but contour lines are
  genuinely useful for line-of-sight, so it deserves a second look.
- Carto: register properly, or keep keyless-Fastly usage as fallback-only? Currently gray.
- Do we stand up the R2 + PMTiles origin at P5 (offline) or earlier as a chain member?

## 9. Dev environment
Sub-VM: docker container `sunset-map-dev` on fleet machine `coder-docker-01`
(gcp / coder-workspaces-498616 / europe-west3-a, 16 cores, 62 GB RAM, 33 GB free).
- Ubuntu 24.04, node v22.23.1, npm 10.9.8, git 2.43.0, OpenJDK 21.0.11.
- Project root in container: `/root/sunset-map`
- Ports published to host: 5173 (vite dev), 4173 (preview), 8080 (static)
- Reach it: `ssh -F ~/.remotecoders/ssh.conf fleet-coder-docker-01` then
  `sudo docker exec -it sunset-map-dev bash`
