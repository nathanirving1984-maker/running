# Running log

A private running log: plan runs, enter miles and time by hand, and see progress and estimated calories. Built for a phone.

## What it does
- **Week:** a lap of the track fills in as you near your weekly goal. Dashed days are planned, yellow days are done. Tap a day to add or edit, or a bar to jump to that week. Plan a run once or repeat it weekly for up to 26 weeks.
- **Today strip:** the glass bar above the tabs shows today's run on every screen, with Log run beside it.
- **Log run:** date, miles, time, type, climb and notes. Pace and calories update as you type.
- **Progress:** totals by month, year or all time, miles per week for 12 weeks, bests, streak, planned days run, and weight.
- **Runs:** everything you've logged. Tap one to edit or delete it.
- **You:** weight, build, weekly goal, CSV download, passcode.

## How it's built
- `public/`: the app, no build step
- `src/worker.js`: the API (Cloudflare Worker)
- `schema.sql`: tables in the Cloudflare D1 database `running-db`
- `public/calc.js`: the calorie estimate, tested in `test/`

No personal data is in this repo. Runs and weight live in D1, behind a passcode that is stored only as a salted hash.

## Deploy
Cloudflare dashboard → **Workers & Pages → Create application → GitHub** → pick `running`. Keep the project name `running`, leave the build command blank, keep the deploy command `npx wrangler deploy`, then **Save and Deploy**. Every push to `main` redeploys.

**Open the site right after the first deploy and set your passcode.** Until one is set, anyone who opens the link could set it.

## Forgot the passcode?
In the `running-db` console on Cloudflare, run `DELETE FROM auth; DELETE FROM sessions;`, then open the app right away and set a new one. Runs are kept.

## Run it locally
```
npx wrangler d1 execute running-db --local --file schema.sql
npx wrangler dev
node --test test/*.mjs
```
