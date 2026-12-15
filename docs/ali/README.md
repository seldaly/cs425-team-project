# Documentation: Ali (Member 3)

CS425 Service-Oriented Computing, MSA University. Team project: the **WWS Nursery** website.

My part is two NestJS microservices (`meals-service` and `naps-service`), the real-time feature **"my child's day"**
(short polling) and five website pages that cover all four rendering types: `teacher/meals` and `teacher/naps` (CSR), `parent/meals` (ISR),
`parent/day` (SSR) and `daily-routine` (SSG).

| # | Point |
| --- | --- |
| 1 | [Overview of the services](#1-overview-of-the-services) |
| 2 | [Architecture](#2-architecture) |
| 3 | [Endpoints](#3-endpoints) |
| 4 | [Database schemas](#4-database-schemas) |
| 5 | [The real-time feature](#5-the-real-time-feature-live-my-childs-day-short-polling) |
| 6 | [Next.js pages](#6-nextjs-pages) |
| 7 | [NestJS building blocks](#7-nestjs-building-blocks-and-where-they-are-used) |
| 8 | [Integration with a teammate's service](#8-integration-with-a-teammates-service) |
| 9 | [Deployment](#9-deployment) |
| 10 | [How to run and test locally](#10-how-to-run-and-test-locally) |

## 1. Overview of the services

| Service | Port | Database | What it does |
| --- | --- | --- | --- |
| `meals-service` | 4005 | `meals-service` | Teachers log what a child ate (breakfast, lunch or snack, the food, how much). Parents read their own child's meals. |
| `naps-service` | 4006 | `naps-service` | Teachers start a nap when a child falls asleep and end it when the child wakes up. Parents read their own child's naps. |

Two services because meals and naps are different things that change at different times: a nap has a start and an end
that the teacher updates, a meal is written once. Each has its own database and can be deployed alone. Neither reads
another service's database: both store only `childId` and ask `children-service` over HTTP.

## 2. Architecture

```mermaid
flowchart LR
  subgraph Browser
    TM["teacher/meals (CSR)"]
    TN["teacher/naps (CSR)"]
    PM["parent/meals (ISR)"]
    PD["parent/day (SSR + live)"]
  end
  G["api-gateway :4000"]
  M["meals-service :4005"]
  N["naps-service :4006"]
  C["children-service :4003 (Hala)"]
  TM & PM & PD -->|"HTTP + token"| G
  TN & PD -->|"HTTP + token"| G
  G -->|/meals| M
  G -->|/naps| N
  M -->|"GET /children/:id"| C
  N -->|"GET /children/:id"| C
  M --- MDB[("meals-service db")]
  N --- NDB[("naps-service db")]
```

## 3. Endpoints

Roles: `admin` and `teacher` write; `parent` only reads their own child. Errors always look like
`{ statusCode, message, path, timestamp }`.

### meals-service (`/meals`)

| Method | Path | Who | What |
| --- | --- | --- | --- |
| POST | `/meals` | admin, teacher | Log a meal `{ childId, mealType, food, amount, notes?, eatenAt? }` |
| GET | `/meals?date=YYYY-MM-DD` | admin, teacher | All meals, or one day's |
| GET | `/meals/summary` | open | Today's counts per meal type (no names), used by the ISR page |
| GET | `/meals/child/:childId?date=&since=` | admin, teacher, parent | One child's meals |
| PATCH | `/meals/:id` | admin, teacher | Fix a meal |
| DELETE | `/meals/:id` | admin, teacher | Delete a meal |

`mealType` is `breakfast`, `lunch` or `snack`. `amount` is `all`, `most`, `some` or `none`.

### naps-service (`/naps`)

| Method | Path | Who | What |
| --- | --- | --- | --- |
| POST | `/naps` | admin, teacher | The child falls asleep `{ childId, startedAt?, notes? }` (400 if already asleep) |
| PATCH | `/naps/:id/end` | admin, teacher | The child wakes up `{ endedAt?, quality?, notes? }` |
| GET | `/naps?date=YYYY-MM-DD` | admin, teacher | All naps, or one day's |
| GET | `/naps/summary` | open | `{ sleepingNow, napsToday }` for today |
| GET | `/naps/child/:childId?date=&since=` | admin, teacher, parent | One child's naps |
| PATCH | `/naps/:id` | admin, teacher | Fix a nap |
| DELETE | `/naps/:id` | admin, teacher | Delete a nap |

`quality` is `restful`, `restless` or `short`. Both services also have `GET /health` (200, or 503 when MongoDB is down).

## 4. Database schemas

**Meal**: `childId`, `mealType`, `food`, `amount`, `notes`, `eatenAt`, `recordedBy` (teacher's name from the token),
`createdAt`, `updatedAt`. Index on `{ childId, eatenAt }`.

**Nap**: `childId`, `startedAt`, `endedAt` (null while asleep), `quality` (null until it ends), `notes`, `recordedBy`,
`createdAt`, `updatedAt`. Index on `{ childId, startedAt }`.

## 5. The real-time feature: live "my child's day" (short polling)

Shahd's feature uses Server-Sent Events and Hala's uses WebSockets. Mine uses **short polling**: the page asks "anything
new?" on a timer.

1. `parent/day` is rendered on the server (SSR) with the parent's children and the first child's day already in it.
2. In the browser, `usePolling` (`frontend/src/features/day/usePolling.js`) calls the services every **5 seconds**. It
   pauses while the tab is hidden.
3. `useChildDay` sends `GET /meals/child/:id?date=today&since=<newest updatedAt I have>` and the same for naps. The
   `since` query is read by `ParseSincePipe` and becomes `updatedAt > since`, so each answer holds only what is new
   (usually an empty list). A nap that was just ended comes back because ending it changes `updatedAt`.
4. New records are merged by `_id` and shown on one timeline: meals, "fell asleep" and "woke up".

A parent can only ask for their own child: the service forwards the parent's token to `children-service`, which answers
403 for someone else's child. A teacher who saves a meal on `teacher/meals` sees it reach the parent's page within 5 seconds.

## 6. Next.js pages

| Page | Mode | Why |
| --- | --- | --- |
| `teacher/meals` | CSR | A form and a table that change as the teacher works, using the teacher's login in the browser |
| `teacher/naps` | CSR | Start nap / Wake up buttons that update the list at once |
| `parent/meals` | ISR (60 s) | The nursery-wide numbers from `/meals/summary` are the same for everybody, so they are cached and rebuilt every minute; the parent's own meals load in the browser |
| `parent/day` | SSR + live | Needs the logged-in parent (cookie), so it is built per request; then it polls |
| `daily-routine` | SSG | "Meals and naps: guidelines for parents". The text is the same for every visitor and loads nothing from a service, so Next.js builds it once when the site is built |

Code: `frontend/src/features/{meals,naps,day}`. Every page that loads data has loading, empty and error states (`AsyncView`).

**How the SSG page works.** `frontend/src/app/daily-routine/page.js` exports `dynamic = 'force-static'` and renders
`features/day/GuidelinesPage.js`, which has no `fetch`, no `revalidate`, no cookies and no login check. `npm run build`
prints it as `○ /daily-routine` (static) and writes `.next/server/app/daily-routine.html`; every visit is served that
file. It is public and linked from the footer ("Daily routine"). The typical times and nap lengths on it are general
guidance and should be confirmed with the nursery before the final demo.

So each of the four rendering types is in my own pages: CSR (`teacher/meals`, `teacher/naps`), SSR (`parent/day`),
ISR (`parent/meals`, 60 s) and SSG (`daily-routine`).

## 7. NestJS building blocks and where they are used

Both services have the same blocks (`src/common`):

| Block | File | Use |
| --- | --- | --- |
| Module | `meals.module.ts`, `naps.module.ts`, `app.module.ts` | Wiring |
| Controller / Service | `*.controller.ts`, `*.service.ts` | Routes and rules |
| Provider (HTTP client) | `children-client/children.client.ts` | Calls children-service |
| DTO + ValidationPipe | `dto/*.ts`, `configure-app.ts` | Rejects bad bodies with 400 |
| Custom pipes | `ParseObjectIdPipe`, `ParseDayPipe`, `ParseSincePipe` | Check `:id`, `?date=`, `?since=` |
| Guards | `JwtAuthGuard`, `RolesGuard` | 401 without a token, 403 for a wrong role |
| Custom decorators | `@Role(...)`, `@CurrentUser()` | One-line access rule, the logged-in user |
| Interceptor | `TimingInterceptor` | `X-Response-Time` header |
| Exception filter | `HttpErrorFilter` | One error shape for every error |
| Middleware | `RequestLoggerMiddleware` | One log line per request |
| Config / Mongoose / JWT | `app.module.ts` | `.env`, own database, token check |

## 8. Integration with a teammate's service

Both services call **children-service (Hala)**: `GET /children/:id` with the caller's token. A teacher's meal or nap is
only saved if the child exists (404 otherwise). A parent's read is allowed only if children-service allows that child
(403 otherwise). If children-service is down the answer is 503. The frontend also uses children-service
(`/children`, `/children/parent/:id`) for the child lists, and the login from auth-service (Shahd).

## 9. Deployment

Same as Hala's guide (`docs/hala/deployment.md`): one Render web service per folder, `rootDir: services/meals-service` /
`services/naps-service`, build `npm ci --include=dev && npm run build`, start `npm run start:prod`, health check `/health`.
Environment: `MONGO_URI`, `JWT_SECRET` (same as auth-service), `CHILDREN_SERVICE_URL`, `CHILDREN_SERVICE_TIMEOUT_MS=60000`,
`FRONTEND_ORIGIN`. Then set `MEALS_SERVICE_URL` and `NAPS_SERVICE_URL` on the api-gateway.

| Part | URL |
| --- | --- |
| meals-service | TBD |
| naps-service | TBD |

## 10. How to run and test locally

**Needs:** Node.js 22 or newer and a MongoDB (a local one on `mongodb://127.0.0.1:27017`, or an Atlas cluster).

**1. Settings.** In every service folder: `copy .env.example .env`, then fill in `MONGO_URI` (one database per service, for
example `meals-service` and `naps-service`) and the team's `JWT_SECRET`, the same value in every service. In `meals-service`
and `naps-service` set `CHILDREN_SERVICE_URL=http://localhost:4003`. In `services/api-gateway/.env` set
`MEALS_SERVICE_URL=http://localhost:4005` and `NAPS_SERVICE_URL=http://localhost:4006`. In `frontend/.env.local` set
`NEXT_PUBLIC_API_URL=http://localhost:4000`.

**2. Install and start** (one terminal each; `npm install` once per folder):

```
cd services/users-service && npm run seed:admin && npm run start:dev       (4002, once: creates the admin)
cd services/auth-service && npm run start:dev                              (4001)
cd services/registration-service && npm run start:dev                      (4011)
cd services/children-service && npm run start:dev                          (4003)
cd services/meals-service && npm run start:dev                             (4005)
cd services/naps-service && npm run start:dev                              (4006)
cd services/api-gateway && npm run start:dev                               (4000)
cd frontend && npm run build && npm start                                  (3000)
```

`http://localhost:4005/health` and `http://localhost:4006/health` show `{"status":"ok"}`, and `http://localhost:4000/health`
shows `meals-service` and `naps-service` as `up` (screenshot 10; the other services marked `down` there belong to
teammates who have not plugged them in yet).

**3. Try it** (this is exactly what the screenshots below show). As the admin, create a teacher and a parent in **Users**
and add two children for the parent in **Children**. Then:

1. Log in as the parent in one browser window and open **Child's day**. It says "Nothing yet today" (screenshot 5).
2. Log in as the teacher in another window, open **Meals**, choose the child, type what was served and press **Save meal**
   (screenshot 1). Open **Naps** and press **Start nap** next to the child (screenshot 2).
3. Look at the parent's window without touching it: within 5 seconds the lunch and "Fell asleep" appear (screenshot 6).
4. As the teacher press **Wake up**. The parent's page adds "Woke up, slept 1 min, restful" (screenshot 7).
5. As the parent open **Meals** (ISR): the nursery-wide counts and the child's meals (screenshot 3).
6. Open `http://localhost:3000/daily-routine` without logging in (SSG): the guidelines (screenshots 4 and 8).

**4. Screenshots** (taken on the running application: all services above, the website built with `npm run build` and started
with `npm start`, Chrome at 1280 px wide, and 390 px for the phone ones).

| # | Page | Rendering | What it shows |
| --- | --- | --- | --- |
| 1 | `teacher/meals` | CSR | The form after saving a lunch, the counters and today's table |
| 2 | `teacher/naps` | CSR | One child asleep, with the Wake up button |
| 3 | `parent/meals` | ISR (60 s) | Nursery-wide counts and the parent's own child's meals |
| 4 | `daily-routine` | SSG | The meal and nap guidelines (public) |
| 5 | `parent/day` | SSR | The parent's page before anything is logged |
| 6 | `parent/day` | SSR + short polling | The same page, not reloaded, after the teacher saved a meal and a nap |
| 7 | `parent/day` | SSR + short polling | After the teacher pressed Wake up |
| 8 | `daily-routine` | SSG | On a phone (390 px) |
| 9 | `parent/day` | SSR + short polling | On a phone (390 px) |
| 10 | api-gateway `/health` | | The gateway reaching meals-service and naps-service |

![1 teacher/meals (CSR)](screenshots/01-teacher-meals-csr.png)
![2 teacher/naps (CSR)](screenshots/02-teacher-naps-csr.png)
![3 parent/meals (ISR)](screenshots/03-parent-meals-isr.png)
![4 daily-routine (SSG)](screenshots/04-daily-routine-ssg.png)
![5 parent/day before (SSR)](screenshots/05-parent-day-ssr-before.png)
![6 parent/day live, after a meal and a nap](screenshots/06-parent-day-live-after.png)
![7 parent/day live, after Wake up](screenshots/07-parent-day-woke-up.png)
![8 daily-routine on a phone](screenshots/08-daily-routine-phone.png)
![9 parent/day on a phone](screenshots/09-parent-day-phone.png)
![10 api-gateway health](screenshots/10-gateway-health.png)

**5. Automated tests** (no database or other service needed):

| Folder | Command | Tests |
| --- | --- | --- |
| `services/meals-service` | `npm test` | 30 unit |
| `services/naps-service` | `npm test` | 30 unit |
| `frontend` | `npm run build` | all pages build (`/daily-routine` static, `/parent/meals` ISR 1m, `/parent/day` dynamic) |
