# Documentation: Hala Mohammed (Member 2)

CS425 Service-Oriented Computing, MSA University. Team project: the **WWS Nursery** website.
This document covers my part, in the ten points the project brief asks for.

My part is two NestJS microservices (`children-service` and `attendance-service`), the live attendance feed
(WebSockets with socket.io), QR check-in and pick-up, and five website pages: `admin/children`, `teacher/scan`,
`parent/children`, `parent/attendance` and `attendance-rules`.

| # | Point |
| --- | --- |
| 1 | [Overview of the services](#1-overview-of-the-services) |
| 2 | [Architecture diagram](#2-architecture-diagram) |
| 3 | [Endpoints, with request and response examples](#3-endpoints) |
| 4 | [Database schemas](#4-database-schemas) |
| 5 | [The real-time feature](#5-the-real-time-feature-live-attendance-feed-websockets) |
| 6 | [Next.js pages and how each is rendered](#6-nextjs-pages) |
| 7 | [Where each NestJS building block is used](#7-nestjs-building-blocks-and-where-they-are-used) |
| 8 | [Integration with a teammate's service](#8-integration-with-a-teammates-service) |
| 9 | [Deployment](#9-deployment) |
| 10 | [How to run and test locally](#10-how-to-run-and-test-locally) |

---

## 1. Overview of the services

| Service | Port | Database | Owner | What it does |
| --- | --- | --- | --- | --- |
| `children-service` | 4003 | `children-service` | **Hala** | Owns the children: name, age, class, parent and the QR `code` each child carries. Admins manage children; teachers read all; a parent reads only their own. |
| `attendance-service` | 4004 | `attendance-service` | **Hala** | Owns the daily records: check-in, pick-up, present or absent. Handles the QR scan and pushes every check-in and pick-up live to the staff and to that child's parent. |

The folders are `services/children-service` and `services/attendance-service`. My page code is in
`frontend/src/app/{admin/children, teacher/scan, parent/children, parent/attendance, attendance-rules}` and
`frontend/src/features/{children, attendance}`.

**Why two services.** Children and attendance change for different reasons and at different rates: a child is added
once a year, attendance is written twice a day per child. Kept apart, a busy morning of scans never touches the
children data, and either service can be restarted or redeployed alone.

**No shared database.** attendance-service stores only the child's id (`childId`). When it needs to know who a child
is, it asks children-service over HTTP. In the same way children-service stores only the parent's id and asks
users-service whether it is a real parent (section 8).

A **login token** is the team's JWT with `{ sub, role, name }`, made by auth-service. Both of my services check it with
the shared `JWT_SECRET`, so they never call auth-service to know who a person is.

---

## 2. Architecture diagram

```mermaid
flowchart LR
  subgraph Browser["Browser (Next.js website)"]
    A["admin/children<br/>CSR"]
    T["teacher/scan<br/>CSR"]
    PC["parent/children<br/>SSR"]
    PA["parent/attendance<br/>ISR + live"]
    R["attendance-rules<br/>SSG"]
  end
  G["api-gateway :4000"]
  C["children-service :4003<br/>Hala"]
  AT["attendance-service :4004<br/>Hala"]
  U["users-service :4002<br/>Shahd"]
  CDB[("children-service<br/>database")]
  ADB[("attendance-service<br/>database")]

  A & T & PC & PA -->|"HTTP + login token"| G
  T & PA <-.->|"WebSocket /socket.io<br/>attendance:update"| G
  G -->|/children| C
  G -->|"/attendance and /socket.io"| AT
  AT -->|"who is this child?<br/>GET /children/code/:code, /children/:id"| C
  C ==>|"is this parentId a parent?<br/>GET /users/:id (my integration)"| U
  U -->|"does this parent still have children?<br/>(Shahd's integration)"| C
  C --- CDB
  AT --- ADB
```

**A QR scan and its live update, step by step:**

```mermaid
sequenceDiagram
  actor T as Teacher
  participant W as teacher/scan
  participant G as api-gateway
  participant A as attendance-service
  participant C as children-service
  participant P as parent/attendance
  actor M as Parent

  T->>W: scan or type WWS-0001
  W->>G: POST /attendance/scan {code} + teacher token
  G->>A: forwarded
  A->>C: GET /children/code/WWS-0001 + teacher token
  C-->>A: the child (name, class, parentId)
  A->>A: today's record: check in, check out, or already complete
  A-->>W: {action, message, child, attendance}
  A-)W: attendance:update (room "staff")
  A-)P: attendance:update (room "parent:<parentId>" only)
  P-->>M: "Layla was picked up at 3:05 PM."
```

---

## 3. Endpoints

Browser calls go through the gateway: `http://localhost:4000/<path>`. Protected routes need
`Authorization: Bearer <token>`. Lists are plain arrays (attendance newest first); single routes return the object.

Common answers: `400` invalid input or bad id, `401` no or expired token, `403` wrong role or someone else's child,
`404` not found, `409` duplicate code, `502` / `503` a service it depends on failed / did not answer in time.

Error shapes: children-service `{ "statusCode": 404, "message": "Child not found" }` with an `X-Request-Id` header;
attendance-service `{ "statusCode": 404, "message": "Record not found", "path": "/attendance/…", "timestamp": "…" }` with an
`X-Response-Time` header.

Ready-made requests: `services/children-service/children.http` and `services/attendance-service/attendance.http`.

### 3.1 children-service (port 4003)

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `POST /children` | admin | add a child. First checks with users-service that `parentId` is a parent (section 8) |
| `GET /children` | admin, teacher | all children |
| `GET /children/:id` | admin, teacher, parent (own child) | one child |
| `GET /children/code/:code` | admin, teacher, parent (own child) | one child by QR code. attendance-service calls this for every scan |
| `GET /children/classroom/:classroom` | admin, teacher | one class |
| `GET /children/parent/:parentId` | admin, teacher, parent (only their own id) | a parent's children. users-service calls this before deleting a parent |
| `PATCH /children/:id` | admin | update. A new `parentId` is checked with users-service too |
| `DELETE /children/:id` | admin | delete, answers with the deleted child |
| `GET /health` | nobody (public) | `{ "status": "ok" }`, or `503` when MongoDB does not answer within 2 s |

"Own child" means the child's `parentId` equals the `sub` in the parent's token.

**Example: add a child**

```http
POST /children
Authorization: Bearer <admin token>

{ "code": "WWS-0001", "name": "Mariam", "age": 4, "parentId": "665f00000000000000000001", "classroom": "Butterflies" }
```

```json
201
{ "_id": "665f1c2e9b1e8a0012345678", "code": "WWS-0001", "name": "Mariam", "age": 4,
  "parentId": "665f00000000000000000001", "classroom": "Butterflies", "photoUrl": "",
  "createdAt": "2026-12-14T10:00:00.000Z", "updatedAt": "2026-12-14T10:00:00.000Z" }
```

Errors: `400 parentId … is a teacher account, not a parent`, `400 No parent account with id …`,
`409 A child with code WWS-0001 already exists`, `400 age must not be greater than 6`.

### 3.2 attendance-service (port 4004)

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `POST /attendance/scan` | admin, teacher | the QR scan: check in, check out, or "already complete". Sends a live update |
| `POST /attendance` | admin, teacher | add a record by hand, e.g. mark a child absent |
| `GET /attendance` and `GET /attendance?date=2026-12-14` | admin, teacher | all records, or one day's |
| `GET /attendance/child/:childId` | admin, teacher, parent (own child) | one child's history. For a parent, children-service decides whether it is their child |
| `GET /attendance/summary` | nobody (public) | today's counts for the whole nursery. No names or ids. Feeds the ISR page |
| `PATCH /attendance/:id` | admin, teacher | update a record |
| `DELETE /attendance/:id` | admin | delete a record |
| `GET /health` | nobody (public) | `{ "status": "ok" }` |

**Example: the QR scan**

```http
POST /attendance/scan
Authorization: Bearer <teacher token>

{ "code": "WWS-0001" }
```

```json
200
{
  "action": "check-in",
  "message": "Mariam checked in successfully.",
  "child": { "_id": "665f...", "code": "WWS-0001", "name": "Mariam", "classroom": "Butterflies" },
  "attendance": { "_id": "6b20...", "childId": "665f...", "date": "2026-12-14T...", "status": "present",
                  "checkInTime": "2026-12-14T06:05:00.000Z", "checkOutTime": null }
}
```

| Today's record | What the scan does | `action` |
| --- | --- | --- |
| none yet, or marked absent | present, checked in now | `check-in` |
| checked in, not out | checked out now | `check-out` |
| checked in and out | nothing changes, no live update | `already-complete` |

Errors: `404 No child found for code "WWS-0001"`, `503` children-service did not answer within
`CHILDREN_SERVICE_TIMEOUT_MS`, `502` children-service answered with another error.

**Example: today's summary (public)**

```json
GET /attendance/summary
200
{ "date": "2026-12-14", "atNursery": 12, "pickedUp": 5, "absent": 2, "total": 19, "updatedAt": "2026-12-14T10:30:00.000Z" }
```

---

## 4. Database schemas

One MongoDB Atlas cluster, one database per service. Collections are made by Mongoose; `createdAt` and `updatedAt`
are added automatically.

### 4.1 database `children-service`, collection `children` (`src/children/schemas/child.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | the child's id, used by attendance-service as `childId` |
| `code` | String | required, **unique**, trimmed. The text inside the child's QR card |
| `name` | String | required, trimmed |
| `age` | Number | required, whole number 1 to 6 |
| `parentId` | String | required, indexed. The parent's id in users-service (a plain string, not a reference: users live in another service's database) |
| `classroom` | String | required, trimmed, indexed |
| `photoUrl` | String | default empty |
| `createdAt`, `updatedAt` | Date | automatic |

### 4.2 database `attendance-service`, collection `attendances` (`src/attendance/schemas/attendance.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | the record's id |
| `childId` | String | required, trimmed, indexed. The child's `_id` in children-service |
| `date` | Date | required. The day of the record |
| `status` | String | required, `present` or `absent` |
| `checkInTime` | Date or null | default `null` |
| `checkOutTime` | Date or null | default `null`. Set at pick-up |
| `createdAt`, `updatedAt` | Date | automatic |

Index `{ childId: 1, date: 1 }`: every scan looks up "this child, today".

---

## 5. The real-time feature: live attendance feed (WebSockets)

**What people see.**
- **Teacher, QR attendance:** when any teacher scans a child, today's list refreshes and a short message appears, with no refresh.
- **Parent, Attendance:** "Layla was picked up at 3:05 PM." appears the moment the teacher scans, and the history updates.
- A green "Live updates on" badge shows the connection is open.

**Method: WebSockets with socket.io.** The feed goes to many people at once and must reach only the right ones.
socket.io rooms give exactly that, and it reconnects by itself when a phone loses signal. Shahd's live alert uses
Server-Sent Events, so the team uses two different techniques.

**How it works** (`attendance-service/src/attendance/attendance.gateway.ts`, `AttendanceGateway`):

1. The browser connects with its login token: `io(url, { auth: { token }, transports: ['websocket'] })`.
   `url` is the gateway, which forwards `/socket.io` and the WebSocket upgrade to attendance-service.
2. The server checks the token with `JWT_SECRET`. No valid token: it sends `error { message: "Please log in first" }`
   and closes the connection.
3. Admins and teachers join the room `staff`; a parent joins `parent:<their id>`.
4. After every check-in or check-out, the server emits `attendance:update` (same body as the scan answer) to `staff`
   and to `parent:<that child's parentId>`. **Another parent never receives it.**

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as AttendanceGateway
  B->>S: connect { auth: { token } }
  alt token valid
    S->>S: join "staff" (admin, teacher) or "parent:<sub>" (parent)
    Note over B,S: connection stays open
    S-)B: attendance:update after each check-in / check-out for this room
  else no or bad token
    S-)B: error "Please log in first"
    S->>B: disconnect
  end
```

Frontend code: `frontend/src/features/attendance/useAttendanceFeed.js`.

**How to test:** log in as a teacher in one window (**QR attendance**) and as the child's parent in another
(**Attendance**). Scan the child's code: both windows update at once. A second parent's window shows nothing.
Automated: `attendance-service/test/live-feed.e2e-spec.ts` with real socket.io clients (the right parent gets it,
another parent does not, no token = closed).

---

## 6. Next.js pages

| Page | Rendering | Why |
| --- | --- | --- |
| `/admin/children` | **CSR** (`'use client'`) | an admin tool: search, filter by class, add, edit, delete, print QR cards, all with instant feedback. Always behind a login |
| `/teacher/scan` | **CSR** (`'use client'`) | needs the camera, a USB QR reader typing into the box, and the live feed, which only exist in the browser |
| `/parent/children` | **SSR** (`dynamic = 'force-dynamic'`) | private and different for every parent. The server reads the HTTP-only login cookie, calls children-service with the parent's token, and sends the page already filled in, QR cards included. Not logged in: redirect to `/login` before any data is loaded |
| `/parent/attendance` | **ISR** (`revalidate = 60`) | the top panel shows the whole nursery's numbers from the public `GET /attendance/summary`, rebuilt in the background at most once a minute. Below it, the parent's own history is loaded in the browser with their login and kept live by the feed |
| `/attendance-rules` | **SSG** (`dynamic = 'force-static'`) | plain text, the same for everyone, built once |

**Why the ISR page shows counts only.** A page rebuilt in the background has no visitor and so no login, so it must
not contain anything private. That is why `/attendance/summary` is public and returns only numbers.

`next build` confirms the modes: `/parent/attendance` 1m (ISR), `/parent/children` ƒ (dynamic), the others ○ (static).

### Screenshots

Taken from the production build against the real services on Atlas, with test children that were deleted afterwards.

**QR attendance (CSR + live).** A scan: the green box confirms the check-in, the list updates, and the dark message is
the live update every teacher receives.

![Teacher QR scan with live update](screenshots/03-teacher-scan-csr-live.png)

**Parent attendance (ISR + live).** "The nursery today" is the ISR part, with the time it was built. While the page
was open a teacher checked Omar out, and the message appeared without a refresh.

![Parent attendance](screenshots/06-parent-attendance-isr-live.png)

| Admin children (CSR) | QR card, ready to print |
| --- | --- |
| ![Admin children](screenshots/01-admin-children-csr.png) | ![QR card](screenshots/02-admin-child-qr-card.png) |

The parent column says "Unknown parent" in this screenshot because the test parents were not real accounts.

| My children (SSR) | Attendance rules (SSG) |
| --- | --- |
| ![Parent children](screenshots/04-parent-children-ssr.png) | ![Attendance rules](screenshots/05-attendance-rules-ssg.png) |

On a phone (390 pixels wide):

| QR attendance | Parent attendance |
| --- | --- |
| ![Teacher scan on a phone](screenshots/07-teacher-scan-phone.png) | ![Parent attendance on a phone](screenshots/08-parent-attendance-phone.png) |

---

## 7. NestJS building blocks and where they are used

| Block | children-service | attendance-service |
| --- | --- | --- |
| Modules | `ChildrenModule`, `CommonModule`, `HealthModule` | `AttendanceModule`, `CommonModule`, `HealthModule` |
| Controllers | `ChildrenController` (8 routes), `HealthController` | `AttendanceController` (7 routes), `HealthController` |
| Providers | `ChildrenService`, `UsersClient` (calls users-service), `HealthService` | `AttendanceService`, `ChildrenClient` (calls children-service with `@nestjs/axios`), `HealthService` |
| Schemas | `Child` | `Attendance` |
| DTOs + validation | `CreateChildDto`, `UpdateChildDto` (`PartialType`) | `CreateAttendanceDto`, `UpdateAttendanceDto`, `ScanDto` |
| Pipes | global `ValidationPipe`, `ParseObjectIdPipe` on `:id` | global `ValidationPipe`, `ParseObjectIdPipe`, `ParseDayPipe` for `?date=` |
| Guards | `JwtAuthGuard` (login), `RolesGuard` (role) | the same two |
| Custom decorators | `@Roles(...)`, `@CurrentUser()` | `@Roles`, `@CurrentUser`, and `@Role(...)`, which applies both guards and the roles in one line |
| Exception filter | `AllExceptionsFilter`: every error is `{ statusCode, message }` | `HttpErrorFilter`: `{ statusCode, message, path, timestamp }` |
| Interceptor | `LoggingInterceptor`: logs method, path, status and time | `TimingInterceptor`: `X-Response-Time` header |
| Middleware | `RequestIdMiddleware`: `X-Request-Id` on every answer | `RequestLoggerMiddleware`: logs every request |
| WebSocket gateway | | `AttendanceGateway` (section 5), with `CorsIoAdapter` for the allowed websites |
| Config | `@nestjs/config` (`.env`), CORS from `FRONTEND_ORIGIN` | the same |

Order for each request: middleware → guards → interceptor (before) → pipes → controller → service → MongoDB →
interceptor (after). Any error goes to the exception filter.

---

## 8. Integration with a teammate's service

**children-service asks Shahd's users-service** whether a child's parent is a real parent account, when an admin
adds a child or changes a child's parent.

Why: a child must belong to a real parent. Without the check, a typing mistake or a teacher's id would create a child
that no parent can see, and its QR card would never reach the family.

```mermaid
sequenceDiagram
  actor Admin
  participant Web as admin/children
  participant GW as api-gateway
  participant C as children-service (Hala)
  participant U as users-service (Shahd)
  Admin->>Web: Add child, parent = Mona
  Web->>GW: POST /children (admin token)
  GW->>C: forwarded
  C->>U: GET /users/:parentId (the admin's own token)
  U-->>C: { id, role, name }
  alt role is "parent"
    C->>C: save the child
    C-->>Web: 201 the child
  else another role, or no such account
    C-->>Web: 400 "parentId ... is a teacher account, not a parent"
  end
```

| Situation | Answer |
| --- | --- |
| `parentId` is a parent account | `201` (or `200` for an update), saved |
| a teacher or admin account | `400 parentId … is a teacher account, not a parent`, nothing saved |
| no such account | `400 No parent account with id …`, nothing saved |
| users-service refuses the token | the same `401` / `403` |
| users-service does not answer within `USERS_SERVICE_TIMEOUT_MS` | `503`, nothing saved |
| an update that does not change `parentId` | users-service is not asked |
| `USERS_SERVICE_URL` is not set | the check is skipped and children-service works alone |

The admin's own login token is forwarded, so users-service applies its own rules (an admin may read any account).
Code: `services/children-service/src/users-client/users.client.ts` and `ChildrenController.create` / `update`.

**The other connections of my services:**
- users-service → children-service (Shahd's integration): before deleting a parent it asks
  `GET /children/parent/:id`, and refuses while the parent still has children.
- attendance-service → children-service (between my own services): every QR scan asks `GET /children/code/:code`,
  and a parent's history asks `GET /children/:id` with the parent's token, so children-service decides whose child it is.

**How to test**

1. Run users-service (4002) and children-service (4003) with `USERS_SERVICE_URL=http://localhost:4002` in
   children-service's `.env`. Log in as the admin.
2. In **Admin > Children**, add a child and pick a parent from the list. It is saved.
3. Try again with a teacher's id as the parent (for example with `children.http`). The answer is
   `400 parentId … is a teacher account, not a parent`, and the child is not saved.
4. Stop users-service and add a child: `503`, nothing saved.
5. Automated: `services/children-service/test/parent-check.e2e-spec.ts` (6 tests, with a small fake users-service on
   a real port) and `src/users-client/users.client.spec.ts` (8 tests).

---

## 9. Deployment

Status: **deployed on Vercel** (checked on 24 December 2026). Each service is its own Vercel project that builds from the `main` branch of `seldaly/cs425-team-project`. The older step-by-step Render guide is kept in [deployment.md](deployment.md).

| Part | Platform | Address |
| --- | --- | --- |
| children-service | Vercel | `https://wws-children-service.vercel.app` |
| attendance-service | Vercel | `https://wws-attendance-service.vercel.app` |
| api-gateway (shared) | Vercel | `https://wws-api-gateway.vercel.app` |
| Website (shared) | Vercel | `https://wws-nursery.vercel.app` |
| Databases | MongoDB Atlas, one database per service | not public |

Each Vercel project uses root directory `services/<name>`; `GET /health` on both answers `{"status":"ok"}` and `https://wws-api-gateway.vercel.app/health` lists both as `up`. Deploy children-service first: attendance-service needs its address.

**Environment variables (names only; the values are kept out of the repository)**

| Service | Variables |
| --- | --- |
| children-service | `PORT`, `MONGO_URI`, `JWT_SECRET`, `FRONTEND_ORIGIN`, `USERS_SERVICE_URL`, `USERS_SERVICE_TIMEOUT_MS` (`60000` on a free host) |
| attendance-service | `PORT`, `MONGO_URI`, `JWT_SECRET`, `FRONTEND_ORIGIN`, `CHILDREN_SERVICE_URL`, `CHILDREN_SERVICE_TIMEOUT_MS` (`60000` on a free host), `TZ` (`Africa/Cairo`) |
| api-gateway (Shahd) | `CHILDREN_SERVICE_URL`, `ATTENDANCE_SERVICE_URL` |
| users-service (Shahd) | `CHILDREN_SERVICE_URL` |

`JWT_SECRET` must be the **same value in every service**. On the free plan the first request after a quiet period
takes up to a minute while a service wakes, which is why both timeouts are `60000` there. `TZ` makes "today" for
the scan the nursery's day.

---

## 10. How to run and test locally

**Needs:** Node.js 22 or newer, and a MongoDB Atlas cluster (database user and network access steps in `services/README.md`).

**1. Settings.** In `services/children-service` and `services/attendance-service`: `copy .env.example .env`, then fill in
`MONGO_URI` (databases `children-service` and `attendance-service`) and the team's `JWT_SECRET`. In attendance-service set
`CHILDREN_SERVICE_URL=http://localhost:4003`. Optional: `USERS_SERVICE_URL=http://localhost:4002` in children-service for
the parent check. In `frontend/.env.local`: `NEXT_PUBLIC_API_URL=http://localhost:4000`.

**2. Install and start** (one terminal each, in this order; users-service, auth-service and the gateway as in Shahd's guide):

```
cd services\children-service && npm install && npm run start:dev      (port 4003)
cd services\attendance-service && npm install && npm run start:dev    (port 4004)
cd services\api-gateway && npm install && npm run start:dev           (port 4000)
cd frontend && npm install && npm run dev                             (port 3000)
```

`http://localhost:4003/health` and `http://localhost:4004/health` should show `{"status":"ok"}`, and
`http://localhost:4000/health` should show children and attendance as `up`.

**3. Try it:**

1. Log in as the admin, open **Children**, add a child for a parent, and open its **QR card**.
2. Log in as a teacher in another window, open **QR attendance**, and type the child's code: "checked in".
3. Log in as that parent in a third window and open **Attendance**. Scan the code again as the teacher:
   "picked up at …" appears for the parent without a refresh. A third scan shows "already complete".
4. As the parent, open **My children** (SSR): only their own children, with QR cards.
5. Open `http://localhost:3000/attendance-rules` (SSG), no login needed.
6. Try a teacher address as a parent: `http://localhost:3000/teacher/scan` sends you back to your own area.

**4. Automated tests** (no database or other services needed; they use an in-memory stand-in and small fake services):

| Folder | Command | Tests |
| --- | --- | --- |
| `services/children-service` | `npm test` / `npm run test:e2e` | 106 unit / 49 end to end |
| `services/attendance-service` | `npm test` / `npm run test:e2e` | 95 unit / 40 end to end |
| `frontend` | `npm run build` | all pages build (`/parent/attendance` ISR 1m, `/parent/children` dynamic) |

`npm run lint` and `npm run build` also pass in both services.

### Known limits

- No "late" status: a record is present or absent, with times.
- The opening times on `attendance-rules` are placeholders until the nursery confirms them.
- The camera scanner was tested in the browser, not yet on a real phone. Typing the code or a USB QR reader always works.

### Still to add after deployment

- The two service addresses in section 9.
- A screenshot of the "is a teacher account, not a parent" message from section 8.
