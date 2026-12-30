# Training tracker

A training log for Android and iPhone, installed from Chrome or Safari as an app. It logs gym, calisthenics,
running, boxing and other sports, works offline, and saves each session as one JSON file in
your private `training-data` repo on GitHub. Claude reads that repo to review your training,
and writes `coach.json` (plan, weekly targets, next weights, notes), which the app picks up at
its next sync.

- **Local first.** Everything is saved on the phone (IndexedDB) before it goes anywhere, so
  logging never waits for the network. The app syncs on start, when it comes back to the
  foreground, when the phone goes online, after each save, every 30 s while changes wait, and
  when you tap the sync pill or Settings → Sync now.
- **One file per session** at `sessions/YYYY/YYYY-MM-DD_<id>.json`, in the schema described in
  the `training-data` README. A file never moves, even if you change the session's date.
- **The token stays on the phone.** It is only sent to `api.github.com`, in the Authorization
  header. This repo holds only the app code: no token, no training data.
- **Runs from the watch.** Runs recorded on a Garmin watch need no form: the `training-data`
  repo's Import runs workflow brings them in from intervals.icu. **Import from Garmin** (on the
  planned run on Today, on the run screen and in Settings) starts it, then syncs; the workflow
  can also run on a schedule of its own. Imported runs ask for the effort on Today ("Add
  effort"), and their screen shows what the watch measured: heart rate, cadence, climb and the
  laps. The app shows the button only when the repo has that workflow; its setup is in the
  `training-data` README, "Runs from your watch".

## Develop

```sh
npm install
npm run dev            # http://localhost:5173/training-app/
npm test               # unit tests (Vitest)
npm run typecheck
npm run test:e2e       # Playwright at 390×844: logs gym, run and boxing against a fake GitHub
                       # and checks the files it writes; installability; offline
npm run check:mobile   # every screen and sheet at 360 px, light and dark: no sideways
                       # overflow, tap targets at least 44 px; screenshots in test-results/screens/
npm run check:pwa      # Lighthouse 11 PWA audit (run npm run build first)
npm run check:secrets  # no token or personal data in published files
```

Playwright uses `/usr/bin/chromium` when it exists (or `CHROMIUM_PATH`), otherwise its own
browser: `npx playwright install chromium`.

## Deploy

Push to `main`. The workflow in `.github/workflows/deploy.yml` runs the checks above, builds,
and deploys to GitHub Pages (repo Settings → Pages → Source: **GitHub Actions**). Pull requests
into `main` run the same checks without deploying, so a change shows a green tick or a red cross
before it is merged. Installed apps switch to the new version the next time they start, or right
away from the Reload button on Today or Settings. It never reloads during a workout.

## Set up the phone

1. On the phone, in Chrome, sign in to github.com and create a token: profile picture →
   Settings → Developer settings → Personal access tokens → **Fine-grained tokens** →
   Generate new token.
   - Expiration: Custom, one year from today.
   - Repository access: Only select repositories → `training-data`.
   - Permissions → Repository permissions → **Contents: Read and write**, and for Import from
     Garmin, **Actions: Read and write**. An existing token can be edited to add it.
   - Generate, then copy the token.
2. Open `https://<your-user>.github.io/training-app/` in Chrome → menu ⋮ → **Install app**.
3. Open the app → Settings → paste the token → **Save**. The owner is filled in from the
   address, the repo is `training-data`. **Test connection** shows what it found.

## Set up an iPhone

1. Create the token as in step 1 above (on any device signed in to the GitHub account that owns
   the repo), and send it to the phone in a message you delete afterwards.
2. On the iPhone, in **Safari**, open the app's address (or the setup link, below) → Share →
   **Add to Home Screen** → Add.
3. Open the app **from the Home Screen** → Settings → paste the token → **Save**. Do this in the
   Home Screen app, not in Safari: an iPhone keeps their data apart.

Needs iOS 17.5 or later. iPhones don't let web apps vibrate, so timers only beep, and Silent mode
mutes the beeps. The screen stays on during a timer from iOS 18.4.

## A second person

Each person has their own private training-data repo, so their own plan, profile and sessions.
The same app serves everyone; a token for that repo alone decides whose data a phone syncs.

1. Create a private repo (for example `training-data-sam`) with a `coach.json`, like
   `training-data`. `"theme": "purple"` in it makes the app purple on that person's phone at the
   next sync (`red` is the default).
2. Create a fine-grained token on the account that owns the repo, as in "Set up the phone", with
   access to that repo only.
3. Send them a setup link: `https://<your-user>.github.io/training-app/?theme=purple&repo=training-data-sam`.
   It colours the app and fills in the repo name before the token is saved. On an iPhone, open
   it in Safari before Add to Home Screen, so the Home Screen icon is purple too. The link never
   holds the token.

## Rotate the token

GitHub emails you before the token expires. When it does, or if the phone is lost:

1. If the phone is lost, delete the old token first: GitHub → Settings → Developer settings →
   Fine-grained tokens → the token → Delete.
2. Create a new token as in step 1 above, or open the old one and choose Regenerate token.
3. In the app: Settings → paste it in Token → Save.

An expired or revoked token shows "Token rejected". Nothing is lost: sessions wait on the
phone and sync once the new token is saved. Settings → "Remove the token from this phone"
deletes it from the app.

## Add a workout template

Templates live in `coach.json` in `training-data`, not in this app. Add one under `templates`
(on github.com, or ask Claude):

```json
"Gym D": { "kind": "gym", "sub": "Upper body, volume", "ex": [
  ["Incline bench press", 3, "8–10", "2'"],
  ["Plank", 3, "45", "60\"", "sec"]
]}
```

Each exercise is `[name, sets, target, rest, unit]`. The unit is optional: `reps` (default),
`sec` or `m`. `kind` is `gym` or `cal`. Put `{ "t": "Gym D" }` in `planDefault` or a week of
`plan` to schedule it. After the next sync it shows as a tile under "Log something else".

The rest sets the rest timer, so start it with a time: `2'`, `90"`, `1'30"`, `1:30`, `2 min`,
`45 s`, or a range such as `2–3'` (the timer uses the lower end). Text after the time is fine
(`2' · heavy day`). A rest without a time (`other side straight away`) starts no timer. Put `/side` (or `/côté`) in the target of a timed exercise held on each side (`30/side`, `30/côté`), and
`max` in the target of a hold to the limit.

**Supersets.** An exercise whose rest says `superset` is done back to back with the next one, and
the last one of the group has the rest of the round:

```json
["Calf raise", 3, "15", "superset with leg raises"],
["Leg raise", 3, "10", "90\""]
```

They show as one card of rounds: a single ✓ ticks a set of each and starts the rest (90 s when the
last one gives no time). A hold that ends a round ticks the round too. **Split** (Séparer) turns them
back into separate exercises for this workout, when a machine is taken for example, and **Put
back** (Regrouper) undoes it. Three exercises or more work the same way.

## Effort and note per exercise

**Effort and note** (Effort et note), under each exercise, opens an effort (5 to 10, by halves from
6) and a note, both optional. They are saved with the exercise in the session file (`rpe`,
`notes`), show in its "Last" line the next time, and can be added later from History. The note of
an exercise with no set ticked goes in the session's notes. The effort and notes of the whole
session are still asked at the end.

## Add exercises during a workout

**+ Add an exercise** (Ajouter un exercice), under the exercises, opens the exercise picker:

- **Groups**: Recent (the latest exercises logged), each template in `coach.json`, Others
  (exercises in no template: past sessions and a few suggestions) and All (A to Z). It opens on
  the group shown last. Each row says when the exercise was last done and how, or its target in
  a template, and "In this workout" when it is there already.
- **Search**: any part of the name; case, accents and hyphens don't matter (`dev cou` finds
  Développé couché, `pullup` finds Pull-up). Enter picks the name typed or the only result.
- **A new exercise**: a name that matches nothing offers **+ Create “…”**. Its unit (reps, sec
  or m) is guessed from the name and can be changed on the workout screen.
- Tap several, then **Add N exercises**: they join the workout in the order tapped. An exercise
  from a template brings its sets, target, rest and unit, even into another workout (Free
  included). Back closes the picker without adding anything.

## Reorder exercises during a workout

Hold an exercise's title for a moment: every exercise folds to its name. Without lifting the
finger, drag it to its new place, then let go: they unfold, with everything typed or ticked. Near
the top or bottom of the screen the list scrolls. A superset moves whole; split it first to move
its exercises apart. A title let go in place changes nothing.

The order is saved with the session and counts for this workout only: the next one follows the
template in `coach.json` again.

## Timers

- **Rest.** Ticking a set (or a superset's round) starts a countdown above the Finish bar, from the exercise's rest
  (90 s for an exercise without one, such as a new one added during the workout). −15 and +15 change
  it, and the new length is kept for the next sets of that exercise; Skip ends it. The last
  three seconds beep, the end beeps and vibrates, then the panel counts the time over until you
  tap OK or tick the next set, and goes away by itself after five minutes. Unticking the set
  cancels the rest, and ticking the last set left in the workout starts none. The rest is kept
  with the workout, so it goes on if you leave the screen or close the app; Today's resume card
  shows it.
- **Holds.** Timed sets (unit `sec`) have a ▶ button. It opens a full-screen timer: a get-ready
  countdown (Start now skips it), then a countdown from the set's time, typed or the grey hint.
  At 0:00 it fills in the seconds, ticks the set and starts the rest; Stop ends it early and
  records the time held. A per-side target runs twice, with 5 s to switch sides. A `max`
  target, or a set without a time, runs a stopwatch instead: it beeps when you pass the set's
  time, and Stop records the time held. Cancel or Back closes the timer without recording
  anything.
- **Settings → Timers**: rest timer on or off, sound on or off (the phone always vibrates),
  the volume of the beeps (10 to 100 %, on top of the phone's media volume), their sound (soft,
  classic or sharp; each choice plays it), and the get-ready time (3, 5, 10 or 15 s). These stay on the phone.
- The screen stays on while a countdown runs. The beeps are queued ahead on the phone's audio
  clock, so they go on with the screen off or another app in front; the vibration doesn't. If a
  phone still cuts them off, let the browser that installed the app use the battery without
  restrictions (Android Settings → Apps → Chrome → Battery).
- iPhones only play sound in the background for an app that takes over the audio, which stops
  other apps' music. So there it is a choice, off at first: **Settings → Timers → Sound in the
  background**.

## Language

The app is in French by default. **Réglages → Langue** switches it to English and back; the
choice stays on the phone and applies at once. Only the app's
own text changes: what comes from `coach.json` (the message from Claude, notes, workout and
exercise names, goals) shows as written there, and the session files and commit messages are
the same in both languages (`"tpl": "Boxing"`, `"type": "Easy"`, `Log Boxing …`). The app
shows run types and sports under French names (Intervals: Fractionné, Easy: Footing, 5 km test:
Test 5 km, Boxing: Boxe, MTB: VTT).

The screens are named Aujourd’hui (Today), Historique (History), Progrès (Progress) and
Réglages (Settings).

## Troubleshooting

| The app says | What to do |
| --- | --- |
| Token refusé (Token rejected) | The token expired or was revoked: create a new one and save it in Settings. |
| Pas d’accès en écriture (No write access) | The token needs Contents: Read and write on `training-data`. |
| Dépôt introuvable (Repo not found) | Check the owner and repo in Settings, and that the token includes that repo. |
| coach.json contient une erreur (coach.json has an error) | Fix the JSON on GitHub. Until then the app keeps the last good copy. |
| N en attente (changes waiting) | They are on the phone and sync when GitHub can be reached. |
