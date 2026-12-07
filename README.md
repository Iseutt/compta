# GAMBLE WORLD

Personal sports-betting tracker: log bets, settle them (Winner / Loser), and follow your balance, ROI, win rate, average odds and more.

Live: https://iseutt.github.io/compta/

## Stack
- Static HTML/CSS/JS (no build), hosted on GitHub Pages
- Firebase Auth (Google sign-in) + Firestore for storage (free Spark plan)
- Chart.js for charts

## Firebase setup (one time)
1. Go to https://console.firebase.google.com → **Add project** (Google Analytics not needed).
2. Project overview → **</> Web** → register an app → copy the `firebaseConfig` values into `js/firebase-config.js`.
3. **Build → Authentication → Get started → Google** → enable.
   Then **Settings → Authorized domains → Add domain** → `iseutt.github.io`.
4. **Build → Firestore Database → Create database** (production mode, a region in Europe such as `eur3`).
5. Firestore → **Rules** → paste the content of `firestore.rules` → **Publish**.

The web config is public by design; the rules make sure only you can read or write your bets.

## Data
`users/{uid}/bets/{id}`: `label, sport, bookmaker, stake, odds, placedAt, status (pending|won|lost), settledAt`
`users/{uid}/settings/main`: `startingBankroll, monthlyLossLimit`

- Win: payout = stake × odds, profit = stake × (odds − 1)
- Loss: profit = −stake
- Pending bets don't count in the balance until settled.

## Dev
```
npm test          # KPI unit tests (node --test)
python -m http.server 8000   # then open http://localhost:8000
```
