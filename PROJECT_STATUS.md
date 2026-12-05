# DriveReady project status

Updated December 2, 2026. The pilot area is Augusta, Georgia; all data so far is fictional.

## Where things stand

DriveReady is deployed for development: the web app on Vercel (https://drive-ready-ivory.vercel.app) and the shared service on Railway, against the `driveready-dev-jh-261102` Firebase project. A walkthrough on the live site with fictional data passed: sign-in, creating a learner, drawing and road-snapping a route, logging a drive with skills, and the dashboard update. The phase 1 milestone from [PRODUCT_PLAN.md](PRODUCT_PLAN.md) works end to end.

| Area | State |
| --- | --- |
| Data model | Shared learner spaces only. The single-supervisor workspace, its backup and import, and its rules were removed on November 12. |
| Visual design | Road-sign direction (December 3): highway-sign green #0B6E4F, lane-line yellow #F4C430 for the main action, asphalt #262A2E text on concrete #ECEEEA; Overpass headings and Atkinson Hyperlegible text (no monospace, no all-caps labels); plain skill tags; hours shown as a road with mile markers and a night road (`RoadProgress`, `MiniRoad` in `src/app/design.tsx`); the next-drive idea as a green guide sign. Tokens live in `src/styles/theme.css` and `design.tsx`. Responsive from phone to desktop. |
| Navigation and welcome (December 3) | Signed-out visitors see a welcome page with sign-in instead of the app's menu. Phones (under 640 px) get a bottom tab bar (Dashboard, Routes, Logs, Community, More); the sidebar is for tablets and computers. Pages reload when you switch to them or return to the tab after 30 seconds, so the manual Refresh buttons and developer labels are gone; an unconfirmed save offers "Check again". US spelling (practice, practiced, canceled) throughout. |
| Learner switcher and Community (December 3) | One learner switcher in the top bar sets the learner for Where to start, Dashboard, Routes and Driving Logs; it asks before discarding an unsaved drive or route and locks while a save is unconfirmed. Community leads with a compact filter bar (where, distance, skill, difficulty, sort); moderators review reports in a separate Reports view. |
| Dashboard | Hours toward Georgia's 40 (6 at night), recent drives, skill and condition coverage, saved routes, per learner. |
| Routes | Leaflet drawing with OSRM road snapping (required before saving), saved-route list beside a large map. Since December 4: dragging the map never adds a pin; pins can be dragged, a click on the line inserts a point between its neighbours, and a pin's menu removes it; after roads are found, edits re-find them automatically and pins sit on the road; "Close the loop" joins the last point to the first; start and destination are optional, and routes without them read "Join anywhere" (or "Loop, join anywhere"). Saved routes can be edited (service action `editRoute`, revision-checked and retry-safe): the manager edits any route, a supervisor or learner the routes they created, and a learner's edit goes back for approval. Changing the line of a route saved from the community makes it the family's own version ("based on" the original, no longer counted toward its drives), which can then be shared as a new community route with that credit; an unedited saved copy can't be re-shared. The manager can also update the community version of a route they shared ("Updated" date shown; ratings and tips kept). Saved community routes now start with blank start and end descriptions. |
| Driving logs | Drives use a mapped route and record skills, conditions and notes. Edits keep attribution and detect conflicts; retries are safe. New routes appear automatically. |
| Drive timer | Start, pause, resume, stop & log on the Dashboard and Driving Logs; fills the date and minutes; survives reloads; keeps the screen awake where supported. |
| Night minutes | Suggested from an optional start time, the drive length and the route's start point (sunrise/sunset within about a minute of reference values); filled in unless changed by hand. The drive form now has the Figma styling. Start times are not stored with drives. |
| Practice log | Printable one-learner log with totals, every drive and signature lines; prints or saves as PDF through the browser. Supervisor emails show for managers; others see "Supervisor". |
| Deletion | Drives, routes, leaving a space, deleting a whole space (manager, name confirmation), and deleting your own account (email and password confirmation; managers delete their spaces first); permanent. |
| Privacy notice | In-app plain-language page (not a reviewed policy); linked from sign-in. The contact address is a placeholder (`src/app/contact.js`). |
| Learner contributions | Learners suggest routes (the managing supervisor approves or declines them before they can be used) and add reflections to drives (November 13). |
| Community library | Managers share approved routes (the whole route as drawn, no names or start/end text; the manager confirms on a map preview that it starts and ends at public places); signed-in families browse, filter by skill and save them; reports go to moderators (`MODERATOR_EMAILS`), who remove or dismiss (November 13). |
| Community reviews | Saved/practised/driven counts, star ratings and a community difficulty (Beginner to Expert) from families who drove the route, anonymous tips with reporting (November 13). |
| People & access | Figma-styled page (November 13): learner spaces, joining with a link, and a manage card per learner with people, invitation links (copy or share; the invitee reviews and joins in one tap), pending invitations, removal and space deletion. |
| Shared service | Deployed (`server/main.mjs`): origin allow-list, rate limit, request logs that record no content. |
| Code health | Unused Figma-export kit and about 50 unused dependencies removed; strict TypeScript check (`npm run typecheck`) passes. |
| Where to start | New menu item (December 1). Supervisors answer how much the learner has driven and what to focus on; the answer is saved on the learner space so every member sees it (learners read only). Suggests three steps: setup, a next drive (place, length, skills, conditions, tips) and before/after habits, plus skills not yet practised from logged drives. "Find a community route" opens Community filtered to a suggested skill, easiest first, near the family if a location is set. New accounts with no learner land here once per tab; the Dashboard shows a dismissible "Ideas for your next drive" card. Product-written suggestions, labelled as not a plan or readiness check. |
| Routes near me | Community has Anywhere / Near me with a 5–50 mile radius (December 1). The practice location (typed town or ZIP via Nominatim, or the browser's location) is rounded to about 1 km and kept only in the browser. Public routes now store a bounding-box centre; the query sends a latitude band and distances are computed in the browser. Routes shared before December 1 need `scripts/backfill-public-route-centers.mjs` run once to appear. |
| Skills | Added Mirror and blind-spot checks, Speed control and Following distance (December 1). |
| Email | Optional, through Resend; off until `RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL` are set (OPERATIONS.md). Invitation emails (December 2): managers can have DriveReady email the one-time link, limited per account per day; the link is still shown to copy, and the manager is told if email isn't available. Moderator alerts: content-free, one per 15 minutes by default. |
| Licensing state | Each learner space records Georgia, South Carolina or another state (December 2), chosen when it's created and changeable by the manager under People & access. Spaces created earlier count as Georgia. The Dashboard, printable log and Where to start use that state's hours (GA 40 with 6 at night; SC 40 with 10 at night, from SCDMV and S.C. Code § 56-1-175); other states show hours without a target. State Requirements covers both states. |
| Curated routes | `scripts/seed-routes.mjs` (December 2) looks up places, snaps them to roads, writes a map preview for review, and imports reviewed routes as "Added by DriveReady" (`seed/README.md`). Six draft Augusta-area candidates are in `seed/augusta-routes.json`, unreviewed. |
| State requirements | Sourced Georgia DDS and SCDMV overviews; no eligibility calculation; no other states. |

All suites pass as of this update: unit (`npm test`), type check, rules, service (`npm run test:shared`), browser (`npm run test:browser`), and the production build.

## Next steps

1. **CI (added November 12):** `.github/workflows/ci.yml` runs every suite and the build on each push and pull request. Optionally require it through branch protection on `main`.
2. **Make logging easier:** done (November 13): drive timer, night-minute suggestions and the printable practice log.
3. **Community library:** built (November 13). Reviews, counts and community difficulty added the same day. Next ideas: seeded Augusta routes, moderator email alerts, and letting learners ask their manager to share a route.
4. **Before real families:** privacy notice and in-app deletion done (November 13). Account deletion done (November 13). Routing and tile providers are now configurable (`VITE_ROUTING_URL`, `VITE_MAP_TILE_URL`, `VITE_MAP_TILE_ATTRIBUTION`). Remaining: a real privacy inbox to replace the placeholder, backups (plan and commands in [OPERATIONS.md](OPERATIONS.md)), choosing a routing and tile provider, invitation emails (links work today; sending them for you needs a mail provider), and independent security review ([SECURITY_REVIEW.md](SECURITY_REVIEW.md)).
5. **Housekeeping:** choose a Railway plan before the trial ends. Optionally delete the retired `users/{uid}/learners` and `users/{uid}/drives` test records in the Firebase console.

## Next steps (December 1, 2026)

1. Run `scripts/backfill-public-route-centers.mjs --write` against the development project so existing community routes show up in near-me searches.
2. Create the project mailbox, a Resend account and a domain; set the Resend variables on Railway and the privacy forwarding address in `src/app/contact.js`.
3. Run `node scripts/seed-routes.mjs prepare seed/augusta-routes.json`, check the preview, fix or drop candidates, mark the good ones reviewed and import them.
4. Backups stay off for now by decision (December 1); revisit before real family data.

## Known limits

- Dashboard totals cover up to 1,000 drives per learner; the logs page loads 50 at a time.
- Rate limiting is per service instance and in memory.
- Public OSRM and OpenStreetMap services are for light testing only.
- Moderator email alerts are optional and off until configured; otherwise moderators must open the Community page to see new reports.
- Near-me search considers up to 200 routes in the latitude band and finds routes by their centre plus 25 km, so a very long route centred far away may be missed. The public Nominatim service is for light use only. Sorting and filtering apply to the routes loaded so far (24 at a time).
