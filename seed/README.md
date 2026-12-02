# Curated community routes

Routes the DriveReady team adds to the community library, shown as **Added by DriveReady**. They work like routes families share: anyone signed in can find them (including with **Near me**), save them, report them, and rate them after driving them. Moderators can remove them.

## Seed file

`augusta-routes.json` is a list of routes:

| Field | |
| --- | --- |
| `slug` | Lower-case words joined by hyphens. Fixed per route: the library entry is `seed-<slug>`, so re-importing updates it. |
| `name`, `area`, `description` | Shown in the library (80, 60 and 300 characters at most). |
| `practicedSkills`, `practicedConditions` | Labels from `src/app/practiceData.js`. |
| `stops` | 2–10 places in order: `"Place name, Town, ST"` or `{ "lat": 33.47, "lng": -82.01 }`. Use public places only. |
| `reviewed` | `true` only after you've checked the route on the preview map. Only reviewed routes are imported. |

The entries in `augusta-routes.json` are drafts written from place names; nobody has checked them on a map yet. Each one starts as `"reviewed": false`.

## Steps

```powershell
# 1. Look up the places, snap them to roads and build a map preview (needs internet)
node scripts/seed-routes.mjs prepare seed/augusta-routes.json

# 2. Open seed/augusta-routes.preview.html in a browser and check every line.
#    Fix a wrong place by making it more specific or using {"lat", "lng"},
#    adjust the skills, then set "reviewed": true. Run prepare again after changing stops.

# 3. Dry run, then import
node scripts/seed-routes.mjs import seed/augusta-routes.json
node scripts/seed-routes.mjs import seed/augusta-routes.json --write
```

The project and service-account key come from `.env.development.local` and `firebase-adminsdk.json` (see `scripts/adminEnv.mjs`), or from `FIREBASE_PROJECT_ID` and `GOOGLE_APPLICATION_CREDENTIALS`.

Place search uses the public OpenStreetMap Nominatim service, one request a second; set `SEED_CONTACT_EMAIL` to include a contact address in requests as its usage policy asks. Road snapping uses the public OSRM demo unless `ROUTING_URL` is set. `prepare` reuses earlier results for routes whose stops haven't changed.

To take a route out of the library, remove it as a moderator in the app, and delete it from the seed file or set `"reviewed": false` so the next import doesn't add it back.
