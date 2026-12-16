# Glitch Marketing Intelligence

A campaign-versus-game dashboard for Glitch: ad revenue from AdMob and AppLovin MAX, spend and installs from Google Ads, and a cross-check against Firebase / Google Analytics.

It has the same shape as the Gamistan dashboard it is modelled on: a Firebase-hosted website with Google sign-in that reads from Firestore, and a separate importer that fills Firestore.

```
Google Ads ─┐
AdMob ──────┤   importer (Google Apps Script,        Firestore        website (Firebase Hosting,
AppLovin ───┼─► runs every 6 hours under your  ─►  one record per  ─►  Google sign-in, reads only)
Analytics ──┘   Google account)                    game per day
```

## What is in this folder

| Path | What it is |
|---|---|
| `public/` | The website. `config.js` is the only file you need to edit. |
| `importer/` | The Apps Script importer. `Config.gs` is the only file you need to edit. |
| `firestore.rules` | Who can read and write what. |
| `firestore.indexes.json`, `firebase.json`, `.firebaserc` | Firebase deploy settings. |

Until `public/config.js` has a Firebase config, the site runs on built-in sample data, so you can open `public/index.html` through any local web server and click through every page first.

## Part 1: the website

1. **Create a Firebase project** at console.firebase.google.com. A dedicated project (for example `glitch-marketing-intelligence`) keeps dashboard data apart from your games' projects. The free Spark plan is enough.
2. **Turn on Google sign-in:** Build → Authentication → Get started → Sign-in method → Google → Enable.
3. **Create the database:** Build → Firestore Database → Create database → production mode. Pick a region near you; it cannot be changed later.
4. **Register a web app:** Project settings → General → Your apps → Web. Copy the `firebaseConfig` values into `firebase` in `public/config.js`.
5. **Deploy.** With Node.js installed:
   ```
   npm install -g firebase-tools
   firebase login
   firebase use --add          # pick the project; this fills in .firebaserc
   firebase deploy
   ```
   The site is then live at `https://<project-id>.web.app`.

Nobody can sign in yet: the access list is empty. Part 2 adds you to it.

## Part 2: the importer

1. **Create the script.** At script.google.com make a new project called `Glitch importer`. In Project Settings tick *Show "appsscript.json" manifest file in editor*. Create script files named `Config`, `Firestore`, `Games`, `Sources` and `Main`, paste in the matching files from `importer/`, and replace the contents of `appsscript.json`.
2. **Attach it to the Firebase project.** In Project Settings → Google Cloud Platform (GCP) Project → Change project, enter the Firebase project's *project number* (Firebase console → Project settings → General). Google asks you to set up an OAuth consent screen on that project first. Set its publishing status to **In production**: while it is in *Testing*, Google expires the authorisation every seven days and the schedule stops. You will see a one-time "unverified app" warning when you authorise; that is expected for a script only you use.
3. **Enable the APIs** in the Google Cloud console for that project (APIs & Services → Library): AdMob API, Google Analytics Data API, Google Analytics Admin API and Google Ads API. Cloud Firestore API is already on.
4. **Google Ads access.** Open the Google Ads API *Overview* page in the Cloud console and apply for **Explorer** access. Without it, calls to live accounts fail with `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION`. No developer token is needed any more.
5. **AppLovin key.** In the script's Project Settings → Script properties add `MAX_REPORT_KEY` with your Report Key (AppLovin dashboard → Account → Keys).
6. **Fill in `Config.gs`:**
   - `FIREBASE_PROJECT_ID`: the Firebase project ID.
   - `ADMOB_PUBLISHER_ID`: AdMob → Settings → Account information (`pub-…`).
   - `GA4_PROPERTY_IDS`: leave as `'all'` to read every Analytics property the account can see (each Firebase project has one), or list specific property IDs.
   - `GOOGLE_ADS_CUSTOMER_IDS`: the ten-digit account IDs, digits only.
   - `GOOGLE_ADS_FX_TO_USD`: only if an Ads account bills in a currency other than USD.
   Leave a source's setting empty to skip that source.
7. **Run, in this order,** from the editor's function menu:
   - `testConnections`: authorise when asked, then read the Execution log. It tries each source and writes nothing.
   - `setup`: adds you to the access list as Super Admin, finds your games, schedules the import and runs it once.
   - `backfill`: loads the last 45 days. It continues by itself if it runs out of time.

The Google account that runs the script needs read access to the AdMob account, the Analytics properties and the Google Ads accounts, and Owner or Editor on the Firebase project.

Now open the site, sign in with that account, and check **Connectors**.

## Day to day

- **People:** Users → Add user. They sign in with that Google account. Roles: Super Admin, Admin, Manager, Viewer.
- **Games** are added automatically the first time AdMob, MAX, Google Ads or a Firebase project's Analytics reports them, and matched across sources by store ID (Android package name, or App Store ID on iOS). The importer looks for new apps and new Firebase projects once a day. Fix a name or an identifier under Games. Group games under Teams.
- **A game shows revenue but no Firebase numbers:** its Analytics stream is not linked. Run `discoverGames`, or type the stream ID on the game.
- **A campaign is missing:** only App campaigns are matched automatically. Map others in `GOOGLE_ADS_CAMPAIGN_GAMES`.
- **Renaming:** `appName` in `public/config.js`, and the `<title>` in `public/index.html`.

## How the numbers are worked out

- **Revenue** = AdMob mediation report (every ad source, in USD) + AppLovin MAX. When AdMob is imported, Google's networks are left out of the MAX figures so Google-paid revenue is counted once.
- **Spend, clicks and installs** come from Google Ads, by campaign, day and country. Installs are conversions in Google's *download* category; if that breakdown is refused, all conversions are used and the Connectors page says so.
- **Profit** = revenue − spend. **ROAS** = revenue ÷ spend. **CPI** = spend ÷ installs. **eCPM** = revenue ÷ impressions × 1,000.
- **Campaign revenue is an estimate.** Each day, a game's revenue in a country is shared between the campaigns that spent on that game in that country, in proportion to spend. Revenue where nothing was spent is shown as revenue with no campaign. The ad networks do not report revenue per campaign, so true per-campaign revenue would need an attribution partner (AppsFlyer, Adjust) or Firebase/BigQuery cohorts.
- **Change on the tiles** compares the selected dates with the same number of days immediately before.
- **Days** are each source's own days: AdMob, Google Ads and Analytics use their account timezones, MAX uses UTC. Totals for one day can therefore differ slightly from what a single network's console shows.

## Things to know

- **The importer has not been run against live accounts.** It was written from each API's current documentation and tested against mocked responses of the documented shape. Expect the first `testConnections` run to surface any account-specific surprises; the error for each source appears in the Execution log and on the Connectors page.
- **The security rules have not been run in the Firebase emulator.** Test sign-in as a Viewer before inviting people.
- **Team and game visibility is enforced by the interface, not the database.** Anyone on the access list could read every game's numbers through the Firebase API. Do not add people who must not see some games.
- **AppLovin MAX only serves the last 45 days**, so earlier MAX history cannot be backfilled.
- **Google Ads API versions retire** roughly a year after release. If Google Ads imports fail with a version error, raise `GOOGLE_ADS_API_VERSION` in `Config.gs`.
- **Engagement tab** comes from each game's Firebase Analytics, by day, app version and country: installs (new users), daily active users, sessions, play time and engaged sessions, plus day 1, 3, 7, 14 and 30 retention of each install day. Region and market tier are worked out from the country. Version is the version a player was on that day. GameAnalytics was not used because its Metrics API needs the paid Pro plan.
- **Crashlytics tab** uses the crash events (`app_exception`) that Firebase Crashlytics logs to each game's Google Analytics, broken down by app version: crash-affected users, crash events and crash-free users. Crashlytics itself has no reporting API, so stack traces and issue titles stay in the Firebase console. Crash-free users over several days is averaged over user-days.
- **Firebase revenue** is requested in USD and is only a cross-check; it is never added to revenue.
