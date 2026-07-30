# STATUS - resume here

Last updated: 2026-07-27, end of planning session (laptop went down, work moved to VM).

## Where things live
- **VM host**: `coder-docker-01` (gcp / coder-workspaces-498616 / europe-west3-a, 16 cores, 62 GB RAM)
  - `ssh -F ~/.remotecoders/ssh.conf fleet-coder-docker-01`
- **Repo on host**: `~/sunset-map` (git, 5 commits, this is the working copy)
- **Dev container**: `sunset-map-dev` on the same host, repo mirrored at `/root/sunset-map`
  - `sudo docker exec -it sunset-map-dev bash`
  - Ubuntu 24.04, node v22.23.1, npm 10.9.8, git 2.43.0, OpenJDK 21.0.11
  - Ports published to host: 5173 (vite dev), 4173 (preview), 8080 (static)
- **tmux session on host**: `sunset` (created for continuing this work)

## State
Planning only. **No code written yet.** `PLAN.md` is complete and current - read it first.
Directories `web/`, `android/`, `docs/` exist but are empty.

## Decisions locked in
- Name **opensunset**, package id `org.opensunset.app`. No "forest" anywhere.
- **North-up fixed.** No compass, no rotation, no DeviceOrientation.
- **Offline is NOT a requirement** (decided 2026-07-27). This unblocked OSM tiles entirely
  and cut the whole PMTiles / R2 / region-download branch.
- **No hosted HTTP API.** Machine access = ES module + CLI + local stdio MCP server only.
- **No bundler.** Vanilla ES modules + vendored deps, so F-Droid builds from readable source.
- Sun math written from Meeus/NOAA equations ourselves, MIT. Never port NREL SPA (licence).
- Tile chain is keyless by default; we never ship an API key.

## Next step
Start **P1**: `core/sun.js` with its test suite, cross-validated against `astronomy-engine`
(MIT, dev dependency only) and `suncalc` as oracles.

**First bug to watch for:** suncalc returns azimuth in **radians measured from south,
west-positive**. Convert with `bearing = (az * 180/Math.PI + 180) % 360`. One doc summary
claimed "degrees clockwise from north" - that is wrong. Verify against the real library
before trusting either.

## Open questions for the user
- Licence: MIT or GPL-3.0? (leaning MIT, given the npm/MCP tiers)
- Domain: `opensunset.org` / `.app` / `.dev` - none checked for availability yet
- Verify OpenTopoMap in a real browser (broken over HTTP/2 to curl, but contour lines would
  genuinely help line-of-sight judgement)
- Carto: register properly, or keep keyless Fastly usage as fallback-only? Currently gray.
- F-Droid web-wrapper risk: offline download was the strongest native-feature justification
  and it is gone. Notification + widget now carry it. Settle before investing in P5.
