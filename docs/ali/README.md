# Documentation: Ali (Member 3)

CS425 Service-Oriented Computing, MSA University. Team project: the **WWS Nursery** website.

My part is two NestJS microservices (`meals-service` and `naps-service`), the real-time feature **"my child's day"**
(short polling) and five website pages that cover all four rendering types: `teacher/meals` and `teacher/naps` (CSR),
`parent/meals` (ISR), `parent/day` (SSR) and `meal-nap-guidelines` (SSG).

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
    PD["parent/day (SSR + polling every 4 s)"]
    GS["meal-nap-guidelines (SSG)"]
  end
  G["api-gateway :4000"]
  A["auth-service :4001 (Shahd)"]
  M["meals-service :4005"]
  N["naps-service :4006"]
  C["children-service :4003 (Hala)"]
  TM & TN & PM & PD -->|"HTTP + token"| G
  G -->|/auth| A
  G -->|/meals| M
  G -->|/naps| N
  M -->|"GET /children/:id (caller's token)"| C
  N -->|"GET /children/:id (caller's token)"| C
  A -.->|"signs the token (shared JWT_SECRET)"| M
  A -.->|"signs the token (shared JWT_SECRET)"| N
  M --- MDB[("meals-service db")]
  N --- NDB[("naps-service db")]
```

`meal-nap-guidelines` calls no service: it is built once at build time. auth-service signs the login token; meals-service
and naps-service only check it with the same `JWT_SECRET` and never call auth-service.

## 3. Endpoints

Roles: `admin` and `teacher` write; `parent` only reads their own child. Every route needs a login (`Authorization: Bearer
<token>`) except the ones marked *open*. Errors always look like
`{ statusCode, error, message, details?, requestId, path, timestamp }`. Through the api-gateway the paths are the same.

### meals-service (`/meals`)

| Method | Path | Who | What |
| --- | --- | --- | --- |
| POST | `/meals` | admin, teacher | Log a meal `{ childId, mealType, food, amount, notes?, eatenAt? }` |
| GET | `/meals?date=&mealType=` | admin, teacher | All meals, one day's, or one kind of meal |
| GET | `/meals/summary` | open | Today's counts per meal type (no names), used by the ISR page |
| GET | `/meals/child/:childId?date=&since=&mealType=` | admin, teacher, parent | One child's meals |
| PATCH | `/meals/:id` | admin, teacher | Fix a meal |
| DELETE | `/meals/:id` | admin, teacher | Delete a meal (a soft delete, see point 4) |

`mealType` is `breakfast`, `lunch` or `snack`. `amount` is `all`, `most`, `some` or `none`. `date` is `YYYY-MM-DD`, `today`
or `yesterday`. `since` is an ISO date and time.

### naps-service (`/naps`)

| Method | Path | Who | What |
| --- | --- | --- | --- |
| POST | `/naps` | admin, teacher | The child falls asleep `{ childId, startedAt?, notes? }` (400 if already asleep) |
| PATCH | `/naps/:id/end` | admin, teacher | The child wakes up `{ endedAt?, quality?, notes? }` |
| GET | `/naps?date=&status=` | admin, teacher | All naps, one day's, or only `sleeping` / `finished` |
| GET | `/naps/summary` | open | `{ sleepingNow, napsToday }` for today |
| GET | `/naps/child/:childId?date=&since=&status=` | admin, teacher, parent | One child's naps |
| PATCH | `/naps/:id` | admin, teacher | Fix a nap |
| DELETE | `/naps/:id` | admin, teacher | Delete a nap (a soft delete) |

`quality` is `restful`, `restless` or `short`. Both services also have `GET /health` (open; 200 with the uptime, or 503 when
MongoDB is down).

### Examples (real answers from the running services, through the api-gateway; long ones shortened)

**`POST /meals`** as the teacher, body `{ "childId": "6b21978074f64e9d5abcf8e7", "mealType": "snack", "food": "Banana and water", "amount": "all", "notes": "Asked for more" }` gives `201`:

```json
{ "childId": "6b21978074f64e9d5abcf8e7", "mealType": "snack", "food": "Banana and water", "amount": "all",
  "notes": "Asked for more", "eatenAt": "2026-12-15T20:09:27.665Z", "recordedBy": "Miss Noor", "deletedAt": null,
  "_id": "6b219e777a18c4446427dfcb", "createdAt": "2026-12-15T20:09:27.665Z", "updatedAt": "2026-12-15T20:09:27.665Z" }
```

**`POST /meals`** with `{ "childId": "...", "mealType": "dinner", "amount": "lots" }` gives `400`, every problem listed:

```json
{ "statusCode": 400, "error": "Bad Request",
  "message": "mealType must be breakfast, lunch or snack; food must be shorter than or equal to 200 characters; food should not be empty; food must be a string; amount must be all, most, some or none",
  "details": ["mealType must be breakfast, lunch or snack", "food must be shorter than or equal to 200 characters", "food should not be empty",
              "food must be a string", "amount must be all, most, some or none"],
  "requestId": "66bf1f55-0885-4211-a59c-89ef89994d46", "path": "/meals", "timestamp": "2026-12-15T20:09:29.288Z" }
```

**`GET /meals/child/<another family's child>`** as a parent gives `403` (the answer of children-service is passed on):

```json
{ "statusCode": 403, "error": "Forbidden", "message": "You can only see your own children",
  "requestId": "a50d5f39-902e-4256-8b6e-d003acb9b969", "path": "/meals/child/6b21978074f64e9d5abcf8e7", "timestamp": "2026-12-15T20:09:30.200Z" }
```

**`POST /naps`** gives `201` with `"endedAt": null, "quality": null`. A second `POST /naps` for the same child gives
`400 "This child is already asleep. End that nap first."`. **`PATCH /naps/:id/end`** with `{ "quality": "restful", "notes": "Slept well" }`
gives `200`:

```json
{ "_id": "6b219e7d10dc79643e6769af", "childId": "6b21978074f64e9d5abcf8e7", "startedAt": "2026-12-15T20:09:33.992Z",
  "endedAt": "2026-12-15T20:09:46.694Z", "quality": "restful", "notes": "Slept well", "recordedBy": "Miss Noor",
  "deletedAt": null, "updatedAt": "2026-12-15T20:09:46.694Z" }
```

**`DELETE /meals/:id`** gives `200` with the record, now with `"deletedAt": "2026-12-15T20:09:47.132Z"`. After that the meal is in no
list (`GET /meals/child/:id` gives `[]`) and a second `DELETE` is `404`. A parent's page that polls with
`GET /meals/child/:id?since=<its last answer>` gets that one record once more, with `deletedAt` set, so it can remove it.

**`GET /meals/summary`** (open): `{ "date": "2026-12-15", "breakfast": 1, "lunch": 1, "snack": 2, "total": 4, "updatedAt": "..." }`.
**`GET /naps/summary`** (open): `{ "date": "2026-12-15", "sleepingNow": 2, "napsToday": 3, "updatedAt": "..." }`.

## 4. Database schemas

**Meal**: `childId`, `mealType`, `food`, `amount`, `notes`, `eatenAt`, `recordedBy` (teacher's name from the token),
`deletedAt` (null, or when it was deleted), `createdAt`, `updatedAt`. Index on `{ childId, eatenAt }`.

**Nap**: `childId`, `startedAt`, `endedAt` (null while asleep), `quality` (null until it ends), `notes`, `recordedBy`,
`deletedAt`, `createdAt`, `updatedAt`. Index on `{ childId, startedAt }`.

**Why a deleted meal or nap is only marked.** The parent's page asks "what changed since my last answer?". A record that
is really removed cannot be part of that answer, so a parent's page would never learn about the deletion (this was a real
bug found while verifying the real-time feature, point 5). Deleting therefore sets `deletedAt`, which also changes
`updatedAt`. Every normal read leaves deleted records out (`deletedAt: null`); only a read with `?since` includes them, once,
so the page can remove them. Old records without the field are read as not deleted.

## 5. The real-time feature: live "my child's day" (short polling)

Shahd's feature uses Server-Sent Events and Hala's uses WebSockets. Mine uses **short polling**: the page asks "anything
new?" on a timer.

1. `parent/day` is rendered on the server (SSR) with the parent's children and the first child's day already in it.
2. In the browser `usePolling` (`frontend/src/features/day/usePolling.js`) calls `useChildDay` every **4 seconds**
   (`POLL_MS`). A change the teacher saves right after one answer waits for the next one, so the longest wait is 4 seconds
   plus the request, under the 5 seconds promised to parents. It pauses while the tab is hidden and asks at once when the tab is shown.
3. `useChildDay` sends `GET /meals/child/:id?date=today&since=<cursor>` and the same for naps, where the cursor is the
   newest `updatedAt` it has received. The `since` query is read by `SincePipe` and becomes `updatedAt > since`, so each
   answer holds only what is new, changed or deleted (usually an empty list). A nap that was just ended comes back because
   ending it changes `updatedAt`.
4. Records are merged by `_id` (a changed record replaces its old version, nothing is shown twice) and a record with
   `deletedAt` is removed. The cursor is kept apart from the list, so a deletion is not sent again on every poll.
5. Only one poll is in flight at a time: if a service answers slowly the next tick is skipped instead of piling up requests.
6. One timeline shows meals, "fell asleep" and "woke up". A "Connection lost, retrying" label shows when a poll fails, and
   the data stays on screen; with no data yet the page shows the loading state, then an error with "Try again".

A parent can only ask for their own child: the service forwards the parent's token to `children-service`, which answers
403 for someone else's child.

### Verification in real browsers

Run with `docs/ali/verification` (a teacher and two parents in three Chrome windows against the whole running stack; the
raw outputs are in `docs/ali/verification/results/`). **All 25 checks passed.**

| Requirement | Result |
| --- | --- |
| A meal the teacher saves reaches the parent's open page within 5 s | 5 trials at different moments of the poll: 1.7, 2.0, 1.4, 4.0 and 0.4 s (longest 4.0 s). Screenshots: `realtime-meal-update.png` took 3.3 s |
| A nap start and a nap end reach the parent within 5 s | 2.1 s and 1.4 s (screenshots 3.7 s and 3.0 s). "Asleep now" shows while the child sleeps and "Awake" after |
| A corrected meal appears, the old text is gone | New text after 3.9 s, old text not shown any more |
| A deleted meal disappears | Gone after 3.6 s (**failed before the fix**: it stayed on the page for ever) |
| No duplicates after many polls | Each of 5 meals shown once; the counter equals 5 |
| A hidden tab stops polling, a shown tab resumes | 0 requests in 13 s while hidden; requests straight away when shown again (hidden state set with `document.visibilityState`, as headless Chrome has no real tab switching) |
| No unnecessary requests | 20 quiet seconds: 5 requests to each service (one every 4 s). One request per service each time the tab is shown. A service answering in 9 s never had more than 1 request in flight |
| Loading and error states | A lost connection shows "Connection lost, retrying", keeps the timeline and recovers by itself. With naps-service stopped the page shows the loading state, then "We could not load this" with "Try again", and loads after the service is back |
| Parents see only their own children | Mona's page has no Yara, Sara's has only Yara, and Sara's own token gets 403 for Lina's meals and naps |

Limit: polling with a `status` or `mealType` filter cannot hear that a record stopped matching the filter. The website
does not use those filters for the polling.

## 6. Next.js pages

| Page | Mode | Why |
| --- | --- | --- |
| `teacher/meals` | CSR | A form and a table that change as the teacher works, using the teacher's login in the browser |
| `teacher/naps` | CSR | Start nap / Wake up buttons that update the list at once |
| `parent/meals` | ISR (60 s) | The nursery-wide numbers from `/meals/summary` are the same for everybody, so they are cached and rebuilt every minute; the parent's own meals load in the browser |
| `parent/day` | SSR + live | Needs the logged-in parent (cookie), so it is built per request; then it polls |
| `meal-nap-guidelines` | SSG | "Meal and nap guidelines" (nutrition, meals, sleep, naps, the nursery's routine and advice for parents). The text is the same for every visitor and loads nothing from a service, so Next.js builds it once when the site is built |

Final rendering of my pages (this is what `npm run build` prints for them: `○` static for the CSR shells, the SSG page and the
ISR page with a revalidate time of 1m, `ƒ` dynamic for the SSR page):

| Page | Rendering | `npm run build` |
| --- | --- | --- |
| `/teacher/meals` | CSR | `○` |
| `/teacher/naps` | CSR | `○` |
| `/parent/meals` | ISR (60 s) | `○` with revalidate `1m` |
| `/parent/day` | SSR (then short polling) | `ƒ` |
| `/meal-nap-guidelines` | SSG | `○`, no revalidate time |

Code: `frontend/src/features/{meals,naps,day}`. Every page that loads data has loading, empty and error states (`AsyncView`).

**How the SSG page works.** `frontend/src/app/meal-nap-guidelines/page.js` exports `dynamic = 'force-static'` and renders
`features/day/GuidelinesPage.js`, which has no `fetch`, no `revalidate`, no cookies and no login check. `npm run build`
prints it as `○ /meal-nap-guidelines` and writes `.next/server/app/meal-nap-guidelines.html`; every visit is served that
file (screenshots `meal-nap-guidelines-ssg.png` and `meal-nap-guidelines-phone.png`; it has no horizontal scrolling at 390 px).
It is public. It is linked from the footer ("Meal & nap guidelines", replacing the old "Daily routine" link that pointed to a
placeholder) and from the parent menu ("Meal & nap guide"); that is the only change in a shared file (`lib/navItems.js`, two
lines). The typical times and nap lengths on the page are general guidance and should be confirmed with the nursery before the final demo.

## 7. NestJS building blocks and where they are used

Both services have the same blocks in `src/common` (paths below are the same in `services/meals-service/src` and
`services/naps-service/src`). **Shared** means the team's own kit in `services/_shared-auth` (Shahd), copied unchanged
except for `.js` at the end of the imports, because the services are ES modules. **Custom** means written for these
services. Where the code looks like Hala's `attendance-service`, I measured it (token comparison without comments):
the three shared files are 100% the same on purpose; my filter is 44%, children client 49%, middleware 57%, pipes 59 to 64%.

| Component | File | Purpose | Shared or custom | Registered | Used |
| --- | --- | --- | --- | --- | --- |
| `JwtAuthGuard` | `common/auth/jwt-auth.guard.ts` | Checks the login token and saves `{ sub, role, name }` on the request. 401 without or with a bad token | **Shared** | Not directly: `AppAuthGuard` extends it | Every protected route, through `AppAuthGuard` |
| `RolesGuard` | `common/auth/roles.guard.ts` | Lets a request in only if its role is in `@Roles(...)`. 403 otherwise | **Shared** | `APP_GUARD` in `common/common.module.ts` | Every route that has `@Roles` |
| `@Roles(...)` | `common/auth/roles.decorator.ts` | Says which roles may call a route | **Shared** | Decorator, nothing to register | `meals.controller.ts`, `naps.controller.ts` |
| `AppAuthGuard` | `common/auth/app-auth.guard.ts` | Runs the kit's `JwtAuthGuard` for the whole app, unless the route is `@Public()`. A new route is protected by default | Custom | `APP_GUARD` in `common/common.module.ts` | All routes |
| `@Public()` | `common/auth/public.decorator.ts` | Opts one route out of the login check | Custom | Decorator | `GET /health`, `GET /meals/summary`, `GET /naps/summary` |
| `@CurrentUser()` | `common/auth/current-user.decorator.ts` | Gives the token's user, or one field of it (`@CurrentUser('name')`) | Custom | Decorator | `POST` routes in both controllers (`recordedBy`, role checks) |
| `ApiExceptionFilter` (+ `filters/problem.ts`) | `common/filters/` | One error shape `{ statusCode, error, message, details?, requestId, path, timestamp }`; Mongoose errors to 400, duplicate key to 409; unexpected errors logged and hidden as 500 | Custom | `APP_FILTER` in `common/common.module.ts` | Every error from any route, guard or pipe |
| `RequestContextMiddleware` | `common/middleware/request-context.middleware.ts` | Gives each request an id (keeps a safe `X-Request-Id` from the gateway), sends it back, and logs one line with status, time and who asked | Custom | `consumer.apply(...).forRoutes('{*splat}')` in `common/common.module.ts` | Every request, before the guards |
| `ServerTimingInterceptor` | `common/interceptors/server-timing.interceptor.ts` | Sends `Server-Timing: app;dur=...` and warns when a handler is slower than `SLOW_REQUEST_MS` (default 500 ms) | Custom | `APP_INTERCEPTOR` in `common/common.module.ts` | Every route handler |
| `ObjectIdPipe` | `common/pipes/object-id.pipe.ts` | Checks `:id` is a real MongoDB id and names the parameter in the 400 | Custom | Used inline: `@Param('id', ObjectIdPipe)` | `PATCH` and `DELETE` routes (and `PATCH /naps/:id/end`) |
| `DayQueryPipe` | `common/pipes/day-query.pipe.ts` | Reads `?date=` as `YYYY-MM-DD`, `today` or `yesterday` | Custom | Inline: `@Query('date', DayQueryPipe)` | `GET /meals`, `GET /naps`, and `/child/:childId` in both |
| `SincePipe` | `common/pipes/since.pipe.ts` | Reads `?since=` as a date and time (the polling) | Custom | Inline: `@Query('since', SincePipe)` | `/child/:childId` in both |
| `MealTypePipe` | `meals-service/src/meals/pipes/meal-type.pipe.ts` | Reads `?mealType=breakfast, lunch or snack` | Custom, **meals only** | Inline: `@Query('mealType', MealTypePipe)` | `GET /meals`, `GET /meals/child/:childId` |
| `NapStatusPipe` | `naps-service/src/naps/pipes/nap-status.pipe.ts` | Reads `?status=sleeping or finished` (who is asleep right now) | Custom, **naps only** | Inline: `@Query('status', NapStatusPipe)` | `GET /naps`, `GET /naps/child/:childId` |
| `ValidationPipe` + DTOs | `configure-app.ts`, `*/dto/*.ts` | Checks bodies, removes fields the DTO does not declare, turns dates into `Date` | Standard NestJS | `app.useGlobalPipes` in `configure-app.ts` (used by `main.ts` and the tests) | Every body |
| CORS | `common/cors.ts` | Allows the websites in `FRONTEND_ORIGIN` and calls with no Origin; exposes `Server-Timing` and `X-Request-Id` | Custom | `app.enableCors(corsOptions(...))` in `configure-app.ts` | Every browser call |
| `ChildrenDirectory` | `children-directory/children-directory.service.ts` | Provider that asks children-service for a child with the caller's token and translates its refusals (404, 403, 401, 400, 502, 503) | Custom | `providers` and `HttpModule` in `meals.module.ts` / `naps.module.ts` | `MealsService`, `NapsService` |
| `HealthService` | `health/health.service.ts` | Pings MongoDB with its own `timeoutMS` (2 s) and reports uptime | Custom | `HealthModule` in `app.module.ts` | `GET /health` |

Standard NestJS parts: modules, controllers and services (`*.module.ts`, `*.controller.ts`, `*.service.ts`), and
`ConfigModule`, `MongooseModule` and `JwtModule` (global, same `JWT_SECRET` as auth-service) in `app.module.ts`.

Order for one request: middleware, `AppAuthGuard`, `RolesGuard`, interceptor, pipes, controller. Any error ends in the filter.

## 8. Integration with a teammate's service

Both services call **children-service (Hala)** through `ChildrenDirectory.requireChild`: `GET /children/:id` with the caller's
token. A teacher's meal or nap is only saved if the child exists (404 otherwise). A parent's read is allowed only if
children-service allows that child (403 otherwise). If children-service is down the answer is 503. The frontend also uses
children-service (`/children`, `/children/parent/:id`) for the child lists, and the login from auth-service (Shahd).
I did not change any teammate's code.

### Verification on the running stack

`docs/ali/verification/integration-check.mjs` calls everything through the api-gateway with real tokens from auth-service
(raw output in `docs/ali/verification/results/integration-check.txt`). **All 44 checks passed.**

| Area | What was checked | Result |
| --- | --- | --- |
| children-service | An existing child is accepted by meals-service and naps-service (201); a child that does not exist is 404 "Child not found"; an id that is not an id is a clear 400; another family's child is 403 for a parent; an unknown child is 404 for a parent | Passed |
| children-service down | Both services answer **503** "children-service is not reachable" (no crash, no hang); reads that do not need children-service still work; meals-service stays healthy; after children-service is back the next request works | Passed |
| api-gateway | The same call through the gateway and directly gives the same body; POST, GET, PATCH, DELETE and `PATCH /naps/:id/end` are routed; query strings pass through; a 400 with its list of messages, a 401 and a 404 reach the client unchanged; `X-Request-Id` travels through; `/children`, `/auth` and `/users` are not affected; `/mealsfoo` is not sent to meals-service | Passed |
| meals-service down | The gateway answers 502 with a JSON message, naps-service and children-service are not affected, the gateway `/health` shows meals-service as `down`, and routing works again after a restart | Passed |
| Shared JWT | A token from auth-service is accepted by both services; an expired token, a token signed with another secret, a token whose role was edited by hand, a garbage token and a token without `Bearer ` are all 401 | Passed |
| Roles | Admin and teacher may read; a parent cannot record a meal, start a nap, list everything or delete (403); a parent reads their own children (200) and not another parent's (403); a teacher may read any child | Passed |

One check of mine was wrong at first and was corrected, not the service: it expected exactly one nap in a window, but a nap
deleted a moment earlier is correctly returned once more with `deletedAt` (point 4).

## 9. Deployment

Both services run on Vercel, one project per folder, with the NestJS preset and a MongoDB Atlas database each
(`wws_meals` and `wws_naps`).

| Part | URL | Health check |
| --- | --- | --- |
| meals-service | https://wws-meals-service.vercel.app | `/health` |
| naps-service | https://wws-naps-service.vercel.app | `/health` |

- Root directory: `services/meals-service` / `services/naps-service`.
- Environment: `MONGO_URI` (Atlas), `JWT_SECRET` (same as auth-service),
  `CHILDREN_SERVICE_URL=https://wws-children-service.vercel.app`, `CHILDREN_SERVICE_TIMEOUT_MS=15000`,
  `FRONTEND_ORIGIN=https://wws-nursery.vercel.app`. No `PORT`.
- Atlas network access allows `0.0.0.0/0`, because Vercel has no fixed addresses.
- The api-gateway has `MEALS_SERVICE_URL` and `NAPS_SERVICE_URL` set to the two URLs above.

What Vercel needed:

- **Start without waiting for MongoDB.** Vercel stops a function that does not call `listen()` quickly, so the
  connection is lazy (`lazyConnection`) and is tried again if it fails.
- **Cairo time.** Vercel runs in UTC and does not allow `TZ` as a variable, so `main.ts` sets it when `VERCEL` is set.
  Without it, what is logged after midnight was missing from "today".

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

`http://localhost:4005/health` and `http://localhost:4006/health` show `{"status":"ok","database":"connected",...}`, and
`http://localhost:4000/health` shows `meals-service` and `naps-service` as `up` (the other services marked `down` there belong
to teammates who have not plugged them in yet). Screenshots: `meals-service-running.png` and `naps-service-running.png`.

**3. Try it** (this is exactly what the screenshots below show). As the admin, create a teacher and a parent in **Users**
and add two children for the parent in **Children**. Then:

1. Log in as the parent in one browser window and open **Child's day**.
2. Log in as the teacher in another window, open **Meals**, choose the child, type what was served and press **Save meal**.
3. Look at the parent's window without touching it: within 4 seconds or so the meal appears.
4. As the teacher open **Naps**, press **Start nap** and later **Wake up**. The parent's page shows "Fell asleep" and then
   "Woke up, slept 1 min, restful".
5. As the parent open **Meals** (ISR): the nursery-wide counts and the child's meals.
6. Open `http://localhost:3000/meal-nap-guidelines` without logging in (SSG): the guidelines.

**4. Screenshots** in `docs/ali/screenshots/`. The application ones were taken in Chrome on the running application (all
services above, the website built with `npm run build` and started with `npm start`; 1180 px wide, 390 px for the phone
ones). The real-time images put real screenshots of the two windows side by side, unchanged, with captions. The terminal ones are
**rendered from the real output** of each command (command, output, exit code, date and duration, saved by
`verification/capture-terminal-output.sh`); they are not photos of a terminal window.

| Screenshot | Shows |
| --- | --- |
| `meals-service-running.png`, `naps-service-running.png` | Each service's start-up (all routes mapped), its last requests with the user, and `/health` |
| `teacher-meals.png` | `teacher/meals` (CSR): the form after saving a lunch, the counters and today's table |
| `teacher-naps.png` | `teacher/naps` (CSR): one child finished, one asleep |
| `parent-meals.png` | `parent/meals` (ISR): nursery-wide counts and the parent's child's meals |
| `parent-day.png`, `parent-day-phone.png` | `parent/day` (SSR + polling), on desktop and on a phone |
| `meal-nap-guidelines-ssg.png`, `meal-nap-guidelines-phone.png` | `meal-nap-guidelines` (SSG), on desktop and on a phone |
| `realtime-meal-update.png` | Parent's page before, the teacher saving the lunch, the parent's page 3.3 s later (not reloaded). Parts: `realtime-meal-parent-before.png`, `realtime-meal-teacher-form.png`, `realtime-meal-teacher.png`, `realtime-meal-parent-after.png` |
| `realtime-nap-update.png` | Teacher starts a nap and the parent sees it (3.7 s), teacher wakes the child and the parent sees it (3.0 s). Parts: `realtime-nap-teacher-start.png`, `realtime-nap-parent-start.png`, `realtime-nap-teacher-end.png`, `realtime-nap-parent-end.png` |
| `meals-unit-tests.png`, `meals-e2e-tests.png`, `meals-build.png` | `npm test`, `npm run test:e2e`, `npm run build` in meals-service |
| `naps-unit-tests.png`, `naps-e2e-tests.png`, `naps-build.png` | The same in naps-service |
| `frontend-build.png` | `npm run build` of the website, with the rendering of every route |

![meals-service running](screenshots/meals-service-running.png)
![naps-service running](screenshots/naps-service-running.png)
![teacher meals (CSR)](screenshots/teacher-meals.png)
![teacher naps (CSR)](screenshots/teacher-naps.png)
![parent meals (ISR)](screenshots/parent-meals.png)
![parent day (SSR + polling)](screenshots/parent-day.png)
![meal and nap guidelines (SSG)](screenshots/meal-nap-guidelines-ssg.png)
![real-time meal update](screenshots/realtime-meal-update.png)
![real-time nap update](screenshots/realtime-nap-update.png)
![parent day on a phone](screenshots/parent-day-phone.png)
![guidelines on a phone](screenshots/meal-nap-guidelines-phone.png)
![meals unit tests](screenshots/meals-unit-tests.png)
![meals e2e tests](screenshots/meals-e2e-tests.png)
![meals build](screenshots/meals-build.png)
![naps unit tests](screenshots/naps-unit-tests.png)
![naps e2e tests](screenshots/naps-e2e-tests.png)
![naps build](screenshots/naps-build.png)
![frontend build](screenshots/frontend-build.png)

**5. Automated tests** (no database and no other service needed):

| Folder | Command | Result |
| --- | --- | --- |
| `services/meals-service` | `npm test` | 88 unit tests passed |
| `services/meals-service` | `npm run test:e2e` | 42 end-to-end tests passed |
| `services/meals-service` | `npm run build`, `npm run lint` | built, no lint warnings |
| `services/naps-service` | `npm test` | 87 unit tests passed |
| `services/naps-service` | `npm run test:e2e` | 34 end-to-end tests passed |
| `services/naps-service` | `npm run build`, `npm run lint` | built, no lint warnings |
| `frontend` | `npm run build` | all pages build (`/meal-nap-guidelines` static, `/parent/meals` ISR 1m, `/parent/day` dynamic) |

### End-to-end tests

`test/*.e2e-spec.ts` start the real Nest application (all modules, the global guards, pipes, filter, interceptor and
middleware, the real `ChildrenDirectory` HTTP client) on a free port and call it with `supertest`. Only two things are
replaced, both in `test/helpers`:

- **MongoDB** by `MemoryModel`, a small in-memory model with the calls and filters the services use.
- **children-service** by `fake-children-service.ts`, a real HTTP server that answers 401, 403 and 404 like the real one and
  records what it received, so the tests can check that the caller's token is passed on.

Nothing touches a real database, so the tests cannot read or change real data. They also pass when run twice in a row.

| Area | meals-service (42) | naps-service (34) |
| --- | --- | --- |
| Login and roles | 401 without or with a forged token on every route; a parent gets 403 on write and list routes; health and summary are open | same |
| Create | 201 with the teacher's name and default time; token forwarded to children-service; unknown fields ignored; unknown child 404; invalid meal type or amount 400 with every message listed; too long text 400; bad JSON 400; children-service down 503 | start a nap 201 and open; a sleeping child cannot start a second nap (400); can start again after it ended; unknown child 404; invalid body or start time 400; 503 |
| Read | newest first; day filter with a date, `today`, an empty day and bad dates (400); filter by meal type | same, with the `status` filter (`sleeping`, `finished`) |
| A parent's child feed | only their child's records; another family's child 403; unknown child 404; a teacher needs no children-service check; `?since` returns only new or corrected records; a bad `since` 400 | same, and a nap that just ended comes back through `?since` |
| Change | PATCH keeps the child and checks values; bad id 400 with the parameter named; unknown id 404 | end a nap with a quality (200); cannot end twice, before it started, or with a bad time (400); bad quality 400; PATCH with invalid values leaves the nap unchanged |
| Delete | gone from every list and the summary; a second DELETE and a PATCH of a deleted meal are 404; a polling parent gets it once more with `deletedAt` | same; a deleted nap cannot be ended, and a child whose sleeping nap was deleted can start a new one |
| Summary | counts per meal type, no names | sleeping now and naps today, no names |
| Every response | `X-Request-Id`, `Server-Timing`, the same shape of 404, CORS for the website only | request id and `Server-Timing`, an error quotes the caller's request id |

I also checked that the tests really catch bugs: removing the "already asleep" rule and the parent check each made tests fail.

### Verification scripts

`docs/ali/verification/` holds the scripts behind points 5 and 8 and the screenshots (`README.md` there says how to run
them) and their raw outputs in `results/`. They need the whole stack, and two of them stop and restart services, so they are
for a test machine only.
