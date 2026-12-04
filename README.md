# Mohalla

Mohalla helps people in Karachi hire local workers (plumbers, electricians, cleaners, painters, AC repair and more). Customers use a website; workers use a phone app. Prices, cash and ratings are confirmed by both sides, so there is a clear record if something goes wrong.

Both apps are designed for people who may not read comfortably: big buttons, icons for everything, number keypads, and text in English or Roman Urdu with Urdu script underneath.

## What's in the repo

```
mohalla-project/
├── api/          Express + MongoDB API, used by both apps
├── web/          Customer website + admin screens (React + Vite)
├── worker-app/   Worker phone app (Expo / React Native)
├── docs/         Wireframes
└── DEMO-DATA.md  Every demo account and what to try with it
```

```
 worker-app ─┐
             ├──>  api (Express)  ──>  MongoDB Atlas
 web ────────┘
```

The apps never decide anything important themselves. The API checks who you are, what state the job is in and whether an action is allowed, so the website and the worker app always follow the same rules.

## Running it locally

You need **Node.js 20+** and a **MongoDB Atlas** connection string (free tier is fine). Ask a teammate for the team's string, or make your own cluster (see [Setting up Atlas](#setting-up-atlas)).

### 1. API

```bash
cd api
npm install
cp .env.example .env     # then fill in MONGO_URI and JWT_SECRET (see below)
npm run seed             # fills the database with demo data - WIPES it first
npm run dev              # http://localhost:4000
```

Check it's up: http://localhost:4000/api/health should return `{"ok":true}`.

### 2. Customer website

```bash
cd web
npm install
npm run dev              # http://localhost:5173
```

The admin screens are on the same site at `/admin/login`.

### 3. Worker app

```bash
cd worker-app
npm install
npx expo start
```

Press `w` to open it in the browser (easiest), or scan the QR code with **Expo Go** on your phone. On a phone, the app needs your laptop's address instead of `localhost`:

```bash
# Mac (phone and laptop on the same Wi-Fi)
EXPO_PUBLIC_API_URL=http://$(ipconfig getifaddr en0):4000/api npx expo start

# Windows PowerShell (find your IP with `ipconfig`)
$env:EXPO_PUBLIC_API_URL="http://192.168.x.x:4000/api"; npx expo start
```

If Expo Go says the project is incompatible, update Expo Go (the project uses Expo SDK 58).

## Environment variables

Only the API has a `.env` file (`api/.env`, copied from `api/.env.example`). **Never commit it**: it's already in `.gitignore`.

| Variable | Needed? | What it is |
| --- | --- | --- |
| `MONGO_URI` | yes | Atlas connection string, ending in `/mohalla` |
| `JWT_SECRET` | yes | Any long random string. Used to sign login tokens. |
| `PORT` | no | Defaults to `4000` |
| `OTP_EMAIL_MODE` | yes | `demo` = no email sent, the code is always `1234` and shows on screen. `gmail` (the default) = real emails, which need the two settings below. |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | for `gmail` mode | The project Gmail address and its App Password (see [Email codes](#email-codes)) |
| `OTP_SMS_MODE` | no | Keep `demo` (real SMS needs a paid service) |
| `OTP_WHATSAPP_MODE` | no | `demo`, `twilio` or `meta` (see [WhatsApp codes](#whatsapp-codes)) |
| `TWILIO_*`, `META_WA_*` | only for real WhatsApp | Keys from Twilio or Meta |

**To get going quickly, set every `OTP_*_MODE` to `demo`.** Every code is then `1234` and nothing needs to be set up apart from the database.

Two settings live outside `.env`:
- `EXPO_PUBLIC_API_URL` (worker app): where the API is. Defaults to `http://localhost:4000/api`. Set it when using a real phone (see above).
- `VITE_API_URL` (website): only for a deployed build. In development, Vite forwards `/api` to port 4000 (`web/vite.config.js`).

If you change `.env`, stop the API (Ctrl+C) and start it again.

## Demo accounts

`npm run seed` creates 15 customers, 56 workers (every service in every area) and jobs at every stage. **Everyone's PIN is `1234`.**

| Who | Log in with | Good for |
| --- | --- | --- |
| Customer **Sana** | `sana` (website) | Choosing between 3 workers' prices; a price waiting for her OK |
| Customer **Bilal** | `bilal` | A price to approve; "Is the work finished?" → pay and rate |
| Customer **Saad** | `saad` | Answering a problem report; Me → settings |
| Worker **Ahmed Painter** | `03261111111` (worker app) | A new request to accept; earnings; vouching |
| Worker **Javed Plumber** | `03201111111` | His turn to send a price |
| Worker **Naeem Sanitary Works** | `03202222222` | Adding a part with a bill photo |
| Worker **Shabana Bibi** | `03113333333` | Confirming cash and rating the customer |
| Worker **Faisal AC Repair** | `03271111111` | Answering a problem report |
| Worker **Arif Rang Saaz** | `03266666666` | A brand-new worker (vouching locked) |
| Admin | `03000000000` + password `password123` at `/admin/login` | Disputes, reports, users |

- **Customers** log in with their username (first name in lower case). Their number or email (`sana@example.com`) also works.
- **Workers** log in with their mobile number. The first four digits are the service (`0320` plumber, `0321` electrician, `0322` cleaner, `0323` carpenter, `0324` mechanic, `0325` pest control, `0326` painter, `0327` AC repair). The last seven go from `1111111` (most experienced) to `6666666` (brand new).

The full list is in [DEMO-DATA.md](DEMO-DATA.md), or run `npm run demo:accounts` in `api/`.

> New requests expire 4 hours after seeding and posted jobs after 24, and every demo step can only be done once. Re-seed before a demo, but warn the team first: **seeding wipes the shared database**.

## Finding your way around the code

### API (`api/src`)

| File | What's in it |
| --- | --- |
| `server.js`, `app.js` | Start-up, middleware, route mounting, error handler |
| `config.js` | Reads `.env` |
| `lib/rules.js` | **All business rules and limits**: expiry times, dispute window, vouching, strikes, PIN lock. Unit tested. |
| `middleware/auth.js` | `requireAuth(...roles)`: checks the JWT and the account status |
| `models/` | `User` (customers, workers and admin, by `role`), `Job`, `Otp`, `Photo`, `others.js` (Review, Dispute, Vouch, Report) |
| `routes/auth.js` | Sign-up, login, codes, PIN reset, change number, close account |
| `routes/jobs.js` | The job lifecycle: requests, accept/decline, prices, completion, payment, ratings |
| `routes/workers.js` | Search, worker profiles, availability, earnings summary |
| `routes/disputes.js`, `admin.js`, `vouches.js`, `photos.js`, `users.js` | The rest |
| `seed.js`, `demoData.js` | Demo data |

### Customer website (`web/src`)

| Path | Page |
| --- | --- |
| `/` | Home: pick area and service |
| `/find/:category` | Workers, with filters |
| `/workers/:id`, `/workers/:id/request` | Worker profile, ask them to come |
| `/find/:category/post` | Post a job and let workers send prices |
| `/login` | Log in (username → PIN) or sign up (email + number → code → name → username → PIN) |
| `/jobs`, `/jobs/:id` | My jobs, the job page with the price record |
| `/jobs/:id/finish`, `/jobs/:id/problem` | Finish (on time? cash? stars), report a problem |
| `/me`, `/me/*` | Settings: details, PIN, mobile number, close account |
| `/report` | Report a user |
| `/admin` | Admin: disputes, reports, users |

Pages are in `pages/`. Shared components are in `ui/kit.jsx`, all styles in `ui/app.css`, and every piece of text in `i18n.jsx`.

### Worker app (`worker-app/src`)

Expo Router: every file in `app/` is a screen.

| File | Screen |
| --- | --- |
| `welcome.js`, `login.js`, `signup.js` | Welcome, log in, sign up |
| `home.js` | "I'm working today" switch, new requests, current jobs (refreshes every 15 seconds) |
| `request/[id].js` | A new request: accept or decline |
| `job/[id]/index.js` | The job: visit charge → full price → do the work → get paid |
| `job/[id]/price.js`, `part.js`, `paid.js`, `problem.js` | Send a price, add a part with a bill photo, confirm cash and rate, report a problem |
| `near.js`, `post/[id].js` | Jobs near you (posted jobs) and sending a price |
| `earnings.js`, `vouch.js` | Earnings and vouching |
| `me.js`, `settings/*` | Profile, services and areas, preview, PIN, number, close account |

`lib/api.js` makes every request and stores the token (SecureStore on phones). `lib/auth.js` holds the logged-in worker, `lib/i18n.js` the text, and `ui/` the shared components, colours and icon animations.

## How a job works

```
customer asks a worker ──> requested ──(worker says yes)──> accepted ──(customer OKs full price)──> agreed ──(customer: work done)──> completed
                              │                                                                       │
                              └── declined / expired (4 h) / cancelled                  extra work and parts still need the customer's OK
```

- A customer can also **post a job**. Nearby workers send one price each, and the customer picks one (the post stays open for 24 hours).
- The customer's address and phone number only reach the worker **after they accept** (`jobView` in `routes/jobs.js`).
- Every price is a new entry in the job's `agreement` list. Entries can be accepted or rejected but never edited, so disputes can be judged against them. **Parts need a bill photo.**
- Worker and customer each confirm the cash amount. Matching amounts count towards the customer's "paid in full" record.
- **Ratings stay hidden until both sides have rated**, or until 7 days pass.
- Problems can be reported up to 48 hours after the job; the admin rules on them and can give strikes.

## Login and codes

- **Customers:** sign up with email + mobile number. A code is emailed, then they pick a name, username and 4-digit PIN. After that it's username + PIN. "Forgot PIN" sends a code to their email.
- **Workers:** mobile number + an SMS or WhatsApp code, then a PIN. After that it's number + PIN.
- 5 wrong PINs lock the account for 10 minutes. PINs and codes are stored only as bcrypt hashes.

### Email codes

1. Use a dedicated Gmail account for the project and turn on 2-Step Verification.
2. Create an App Password at https://myaccount.google.com/apppasswords.
3. In `api/.env`: `OTP_EMAIL_MODE=gmail`, `GMAIL_USER=...`, `GMAIL_APP_PASSWORD=...`, then restart the API.

The demo customers' `@example.com` emails don't exist, so to test real emails, sign up with your own address.

### WhatsApp codes

Optional; `demo` mode works without it.

- **Twilio sandbox:** sign up at twilio.com, then go to Messaging → Try it out → WhatsApp. Each receiving phone must send the sandbox's `join ...` message first, which lasts 3 days. Set `OTP_WHATSAPP_MODE=twilio`, `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`.
- **Meta Cloud API:** create a WhatsApp app at developers.facebook.com and an approved "Authentication" template called `mohalla_code`. Set `OTP_WHATSAPP_MODE=meta`, `META_WA_ACCESS_TOKEN` and `META_WA_PHONE_NUMBER_ID`.

If sending fails, the API terminal prints the reason. For example, Twilio error 63015 means the phone hasn't joined the sandbox.

## Setting up Atlas

1. Create a free cluster at https://www.mongodb.com/atlas.
2. **Database Access:** add a user with a password.
3. **Network Access:** allow your IP address (or `0.0.0.0/0` for a class project).
4. **Connect → Drivers:** copy the `mongodb+srv://...` string, put your password in, add `/mohalla` before the `?`, and paste it into `MONGO_URI`.

## Tests

```bash
cd api
TEST_MONGO_URI="mongodb+srv://.../mohalla-test" npm test
```

- `rules.test.js` and `app.test.js` need no database.
- `flow.test.js` runs whole journeys: a job from request to dispute ruling, sign-up and forgot PIN, settings and reports. It **wipes the database it uses**, so give it its own (`mohalla-test`) and never the shared one.

## API overview

All routes start with `/api`. Apart from login, search and worker profiles, they need `Authorization: Bearer <token>`.

| Area | Routes |
| --- | --- |
| Auth | `POST /auth/otp/request`, `/auth/otp/verify`, `/auth/register`, `/auth/login`, `/auth/pin/reset`, `/auth/pin/change`, `/auth/phone/change`, `/auth/close`, `GET /auth/me` |
| Workers | `GET /workers` (category, area, maxPrice, available, female), `GET /workers/:id`, `PATCH /workers/me`, `PATCH /workers/me/availability`, `GET /workers/me/summary` |
| Jobs | `POST /jobs`, `GET /jobs/mine`, `GET /jobs/open`, `GET /jobs/bids`, `GET /jobs/:id`, `POST /jobs/:id/accept`, `decline`, `cancel`, `complete`, `payment`, `review`, `disputes` |
| Prices | `POST /jobs/:id/agreement`, `POST /jobs/:id/agreement/:entryId/accept` (or `reject`), `POST /jobs/:id/quotes`, `POST /jobs/:id/quotes/:quoteId/pick` |
| Other | `/photos`, `/disputes`, `/vouches`, `/reports`, `/users/me`, `/admin/*` |

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Port 4000 in use` | An old API is still running: `lsof -ti :4000 \| xargs kill` |
| "Email codes are not set up" | Set `OTP_EMAIL_MODE=demo`, or fill in the Gmail settings, then restart the API |
| The phone app can't reach the server | Set `EXPO_PUBLIC_API_URL` to your laptop's IP, use the same Wi-Fi, and check the API is running |
| Demo requests are missing | They expire after 4 hours: run `npm run seed` again (after telling the team) |
| The worker app shows old code | `npx expo start -c` clears Expo's cache |

## Next steps

- Push notifications for new requests (`expo-notifications`; needs a development build)
- Deploying: API on Render, website on Vercel (`VITE_API_URL`), worker app through Expo
- Real SMS, voice notes on requests, a read-aloud button
- Native speakers should review the Roman Urdu and Urdu text (`web/src/i18n.jsx`, `worker-app/src/lib/i18n.js`)
