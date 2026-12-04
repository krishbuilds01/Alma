# Alma — Verified Alumni Mentorship & Career Network

<p align="center">
  <img src="public/alma-emblem.png" alt="Alma Emblem" width="120" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16.3.4-black?style=flat-square&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19.2.8-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/MongoDB-7%2B-47A248?style=flat-square&logo=mongodb&logoColor=white" alt="MongoDB" />
  <img src="https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square" alt="License: MIT" />
</p>

Alma connects university students with verified alumni mentors inside one institution-backed platform. Instead of informal outreach over email and social media, mentorship on Alma is structured: alumni are verified by the institution, mentor capacity is enforced by the system, contact details stay private, and every relationship has sessions, goals, and a measurable history.

## Who it serves

**Students** find mentors through an explainable matching engine, send a limited number of mentorship requests, schedule sessions, chat in-platform, and track goals and action items from a daily planner.

**Alumni** set a hard limit on how many mentees they take, get verified once by their institution, schedule 1-on-1 or cohort sessions, assign tasks, and broadcast announcements and polls — without ever exposing a personal email or phone number.

**Institution officers** verify alumni credentials, watch mentor capacity and stalled relationships, and read programme analytics backed by an immutable audit log.

## Features

- Explainable mentor matching with a percentage fit score and a plain-language reason for every recommendation
- Mentorship requests throttled to 5 pending per student, auto-expiring after 14 days
- Session scheduling for 1-on-1 and cohort sessions (15–240 minutes), with double-booking prevented by atomic slot indices
- Real-time chat over Pusher with file attachments up to 10 MB, plus a 15-minute edit/delete window
- Daily planner and milestone tracking; completing an action item awards +20 reputation points
- Mentor broadcasts and live polls for active mentees
- Alumni degree verification with mandatory officer justification on every decision
- Programme analytics: match conversion, response times, session completion, capacity utilisation

## Two rules the system never breaks

1. **Mentor capacity is never exceeded.** A mentor declares `maxMentees`; accepting a request runs under a Redis distributed lock and an atomic MongoDB update (`activeMentees < maxMentees`), so concurrent accepts cannot overshoot the limit.
2. **Alumni contact details never leak.** Personal email, phone, and address are stripped at the server boundary and never appear in student-facing API responses or UI payloads.

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.3 (App Router), React 19 |
| Language | TypeScript 5 (strict), Tailwind CSS v4 |
| Database | MongoDB 7+ with Mongoose 9 |
| Cache & locks | Upstash Redis (OTP store, rate limits, capacity lock, response cache) |
| Auth | Better Auth with Mongo adapter, JWT access/refresh rotation, TOTP for officers, CSRF double-submit |
| Validation | Zod 4 |
| Realtime | Pusher Channels |
| Media | Cloudinary |
| Email | Resend (OTP and notifications) |
| Package manager | pnpm 10 |

## Project structure

```text
src/
  app/
    (marketing)/   Public pages: home, features, discover, community
    (auth)/        Login and registration
    (app)/         Signed-in areas: student, mentor, officer, profile
    api/           Better Auth handler, Pusher auth, REST API under api/v1
  actions/         Server Actions (mentorship, chat, tasks, officer, profile)
  components/      Marketing and shared UI components
  lib/
    models/        Mongoose models, one file per domain area
    recommendation/  Matching engine: retrieval, ranking, diversity, explanations
    auth.ts, app-tokens.ts, auth-security.ts   Auth, token lifecycle, CSRF and rate limits
    db.ts, redis.ts, cloudinary.ts, pusher-*.ts   Service clients
docs/              PRD, SRS, architecture, database design, API specification
```

Detailed design documents live in [`docs/`](docs/), including the [API specification](docs/API_Specification.yaml), [database design](docs/Database_Design.md), and [system architecture](docs/System_Architecture.md).

## Getting started

Prerequisites: Node.js 20+, pnpm 10, and a MongoDB instance (local standalone works — no replica set needed). Accounts on Upstash, Cloudinary, Resend, and Pusher are needed for the full feature set.

```bash
git clone https://github.com/krishbuilds01/Alma.git
cd Alma
pnpm install
cp .env.example .env.local   # then fill in your values
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), register a student account, and you land on the student dashboard.

## Environment variables

`.env.example` is the full template with comments. The variables the app will not start without:

| Variable | Purpose |
|---|---|
| `MONGODB_URI`, `MONGODB_DB` | MongoDB connection and database name |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Auth signing secret (32+ characters) and app base URL |
| `AUTH_TRUSTED_ORIGINS` | Origins allowed past CSRF/origin checks |
| `MAX_MENTEES_PER_MENTOR`, `MAX_MENTORS_PER_STUDENT`, `MAX_PENDING_REQUESTS_PER_STUDENT` | Capacity and throttling thresholds |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Transactional email and OTP delivery |
| `CLOUDINARY_*`, `NEXT_PUBLIC_CLOUDINARY_*` | Media uploads and delivery |
| `PUSHER_*`, `NEXT_PUBLIC_PUSHER_*` | Realtime messaging |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Cache, rate limits, and the capacity lock |

## Commands

```bash
pnpm dev      # development server
pnpm build    # production build
pnpm start    # run the production build
pnpm lint     # ESLint
npx tsc --noEmit   # type check
```

There is no automated test suite yet; changes are verified with the type checker, lint, and a production build.

## Deployment

The simplest path is Vercel: import the repository, set the framework preset to Next.js, add the production environment variables, and deploy. For self-hosting, run `pnpm install --frozen-lockfile`, `pnpm build`, and `pnpm start` on any Node.js 20+ host with the same environment variables set.

## Contributing

1. Create a branch for your change.
2. Keep the change focused, and do not weaken the two system rules above.
3. Run `npx tsc --noEmit`, `pnpm lint`, and `pnpm build` before opening a pull request.

## License

MIT — see [LICENSE](LICENSE).
