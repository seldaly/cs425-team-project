# Documentation: Eyad Amgad (Member 4)

CS425 Service-Oriented Computing, MSA University. Team project: the **WWS Nursery** website.
This document covers my part, in the ten points the project brief asks for.

My part is two NestJS microservices (`activities-service` and `learning-service`), the live classroom board
(HTTP long polling), and six website pages: `teacher/activities`, `teacher/board`, `teacher/lessons`,
`parent/lessons`, `parent/grades` and `learning`.

| # | Point |
| --- | --- |
| 1 | [Overview of the services](#1-overview-of-the-services) |
| 2 | [Architecture diagram](#2-architecture-diagram) |
| 3 | [Endpoints, with request and response examples](#3-endpoints) |
| 4 | [Database schemas](#4-database-schemas) |
| 5 | [The real-time feature](#5-the-real-time-feature-live-classroom-board-http-long-polling) |
| 6 | [Next.js pages and how each is rendered](#6-nextjs-pages) |
| 7 | [Where each NestJS building block is used](#7-nestjs-building-blocks-and-where-they-are-used) |
| 8 | [Integration with a teammate's service](#8-integration-with-a-teammates-service) |
| 9 | [Deployment](#9-deployment) |
| 10 | [How to run and test locally](#10-how-to-run-and-test-locally) |

---

## 1. Overview of the services

| Service | Port | Database | Owner | What it does |
| --- | --- | --- | --- | --- |
| `activities-service` | 4009 | `activities_db` | **Eyad** | What each class is doing now. A teacher starts an activity with a length in minutes; it feeds the live classroom board. |
| `learning-service` | 4010 | `learning_db` | **Eyad** | Lesson plans and the children's grades. Parents read the plan, and the grades of their own children only. |

The folders are `services/activities-service` and `services/learning-service`. My page code is in
`frontend/src/features/{activities, learning}` and the six `page.js` files listed in section 6.

**Why two services.** A board keeps a question open all day, while lessons and grades are read a few times a day and
grades are private. Kept apart, a busy board never slows down the grades, and either service can be redeployed alone.

**No shared database.** learning-service stores only a child's id (`childId`). Whether that child exists, and whose child it
is, is answered by Hala's children-service (section 8).

A **login token** is the team's JWT with `{ sub, role, name }`, made by auth-service. Both services check it themselves with
the shared `JWT_SECRET`.

---

## 2. Architecture diagram

```mermaid
flowchart LR
  subgraph Browser["Browser (Next.js website)"]
    TA["teacher/activities<br/>CSR"]
    TB["teacher/board<br/>CSR + long polling"]
    TL["teacher/lessons<br/>CSR"]
  end
  subgraph Next["Next.js server"]
    PG["parent/grades<br/>SSR"]
    PL["parent/lessons<br/>ISR"]
    HL["learning<br/>SSG, calls nothing"]
  end
  G["api-gateway :4000"]
  A["activities-service :4009<br/>Eyad"]
  L["learning-service :4010<br/>Eyad"]
  C["children-service :4003<br/>Hala"]
  U["users-service :4002<br/>Shahd"]
  ADB[("activities_db")]
  LDB[("learning_db")]

  TA & TL -->|"HTTP + login token"| G
  TB -->|"GET /activities/board/:classroom?after=version<br/>stays open until something changes"| G
  PG -->|"the parent's token, from the login cookie"| G
  PL -->|"GET /lessons/plan, no login"| G
  G -->|/activities| A
  G -->|"/lessons and /grades"| L
  G -->|/children| C
  G -->|"/users/:id, the teacher's own class"| U
  L ==>|"does this child exist, and may this person see them?<br/>GET /children/:id (my integration)"| C
  A --- ADB
  L --- LDB
```

---

## 3. Endpoints

Browser calls go through the gateway: `http://localhost:4000/<path>`. Protected routes need `Authorization: Bearer <token>`.
Lists are plain arrays, newest first. Every error has the shape `{ "statusCode": 404, "message": "Activity not found" }`, and
every answer carries an `X-Request-Id` header.

Both services also have an interactive Swagger page at `/docs` (`src/swagger.ts`): http://localhost:4009/docs and
http://localhost:4010/docs. Click **Authorize** and paste a login token to try the protected routes.

| activities-service | learning-service |
| --- | --- |
| ![Swagger page of activities-service](screenshots/10-swagger-activities-service.png) | ![Swagger page of learning-service](screenshots/11-swagger-learning-service.png) |

Common answers: `400` invalid input or bad id, `401` no or expired token, `403` wrong role or someone else's child, `404` not found.

### 3.1 activities-service (port 4009)

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `POST /activities` | admin, teacher | start an activity now. Ends the class's current one |
| `GET /activities` and `GET /activities?classroom=Bees` | admin, teacher | the 50 newest, for all classes or one |
| `GET /activities/board/:classroom` | admin, teacher | what is live in this class, at once |
| `GET /activities/board/:classroom?after=<version>` | admin, teacher | the same, but the answer waits until the board is no longer that version, at most 25 seconds (section 5) |
| `GET /activities/child/:childId` | admin, teacher, parent (own child) | what a child's class is doing now, and what it did in the last 24 hours. children-service decides whose child it is (section 8) |
| `PATCH /activities/:id/end` | admin, teacher | end it now. Ending a finished one changes nothing |
| `DELETE /activities/:id` | admin, teacher | delete, answers with the deleted activity |
| `GET /health` | nobody (public) | `{ "status": "ok" }`, or `503` when MongoDB does not answer |

**Example: start an activity**

```http
POST /activities
Authorization: Bearer <teacher token>

{ "classroom": "Butterflies", "title": "Finger painting", "description": "Paint the sea with two colours", "durationMinutes": 20 }
```

```json
201
{ "_id": "6941b0…", "classroom": "Butterflies", "title": "Finger painting", "description": "Paint the sea with two colours",
  "durationMinutes": 20, "startedAt": "2026-12-15T08:10:00.000Z", "endsAt": "2026-12-15T08:30:00.000Z",
  "teacherId": "665f1c…", "teacherName": "Mona Adel", "createdAt": "2026-12-15T08:10:00.012Z", "updatedAt": "2026-12-15T08:10:00.012Z" }
```

Rules: `title` up to 80 characters, `classroom` up to 60, `description` up to 300, `durationMinutes` a whole number from 1 to 180.

**Example: the board**

```json
GET /activities/board/Butterflies
200
{ "classroom": "Butterflies", "version": "6941b0…:1797323400000", "serverTime": "2026-12-15T08:17:13.000Z",
  "current": { "_id": "6941b0…", "title": "Finger painting", "durationMinutes": 20, "endsAt": "2026-12-15T08:30:00.000Z", "…": "…" } }
```

When nothing is on, `current` is `null` and `version` is `none`.

**Example: a parent looks at their child's class** (added 23 December 2026)

```http
GET /activities/child/665f1c2e9b1e8a0012345678
Authorization: Bearer <parent token>
```

```json
200
{ "child": { "name": "Mo", "classroom": "Butterflies" },
  "board": { "classroom": "Butterflies", "version": "6941b0…:1797323400000", "serverTime": "2026-12-15T08:17:13.000Z",
             "current": { "_id": "6941b0…", "title": "Finger painting", "endsAt": "2026-12-15T08:30:00.000Z", "…": "…" } },
  "recent": [ { "_id": "6941b0…", "title": "Finger painting", "startedAt": "2026-12-15T08:10:00.000Z", "…": "…" } ] }
```

`recent` holds the class's activities of the last 24 hours, newest first (at most 20). Errors: `403` "You can only see your own
children" for another family's child, `404` "Child not found", `401` no token, `503` children-service did not answer, `502` it
answered with an error. A parent still gets `403` on every other activities route.

### 3.2 learning-service (port 4010)

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `GET /lessons/plan` | nobody (public) | today and the next 6 days, every class. No ids. Feeds the ISR page |
| `GET /lessons` | admin, teacher | the 200 newest lessons |
| `POST /lessons` | admin, teacher | plan a lesson |
| `PATCH /lessons/:id` | admin, teacher | change the fields that are sent |
| `DELETE /lessons/:id` | admin, teacher | delete a lesson |
| `POST /grades` | admin, teacher | grade a child. Asks children-service first (section 8) |
| `GET /grades` | admin, teacher | the 200 newest grades |
| `GET /grades/child/:childId` | admin, teacher, parent (own child) | one child's grades. children-service decides whose child it is |
| `DELETE /grades/:id` | admin, teacher | delete a grade |
| `GET /health` | nobody (public) | as above |

**Example: plan a lesson**

```http
POST /lessons
Authorization: Bearer <teacher token>

{ "classroom": "Butterflies", "day": "2026-12-16", "subject": "Science", "title": "What floats?", "description": "Bring an old plastic bottle" }
```

```json
201
{ "_id": "6941b2…", "classroom": "Butterflies", "day": "2026-12-16", "subject": "Science", "title": "What floats?",
  "description": "Bring an old plastic bottle", "teacherId": "665f1c…", "teacherName": "Mona Adel", "createdAt": "…", "updatedAt": "…" }
```

**Example: the public plan**

```json
GET /lessons/plan
200
{ "from": "2026-12-15", "to": "2026-12-21",
  "lessons": [ { "classroom": "Butterflies", "day": "2026-12-16", "subject": "Science", "title": "What floats?",
                 "description": "Bring an old plastic bottle", "teacherName": "Mona Adel" } ] }
```

**Example: grade a child**

```http
POST /grades
Authorization: Bearer <teacher token>

{ "childId": "665f1c2e9b1e8a0012345678", "subject": "Drawing", "grade": "excellent", "note": "Lovely use of colours" }
```

```json
201
{ "_id": "6941b4…", "childId": "665f1c2e9b1e8a0012345678", "subject": "Drawing", "grade": "excellent", "note": "Lovely use of colours",
  "teacherId": "665f1c…", "teacherName": "Mona Adel", "createdAt": "…", "updatedAt": "…" }
```

`grade` is `excellent`, `very good`, `good` or `needs practice`. Errors: `404` "Child not found", `403` "You can only see your own
children", `503` children-service did not answer, `502` it answered with an error.

---

## 4. Database schemas

One MongoDB cluster, one database per service. `_id` is made by MongoDB; `createdAt` and `updatedAt` are added automatically.

### 4.1 `activities_db`, collection `activities` (`src/activities/schemas/activity.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `classroom` | String | required |
| `title` | String | required |
| `description` | String | default empty |
| `durationMinutes` | Number | required, 1 to 180 |
| `startedAt` | Date | required, set by the server |
| `endsAt` | Date | required: `startedAt` + the duration. Ending early moves it to now |
| `teacherId`, `teacherName` | String | who started it, from the login token |

Index `{ classroom: 1, endsAt: -1 }`: every board asks "what is live in this class?".

**There is no "live" field.** An activity is live while `endsAt` is in the future, so it finishes by itself and no timer has to
run on the server. That also works when a free host puts the service to sleep.

### 4.2 `learning_db`, collection `lessons` (`src/lessons/schemas/lesson.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `classroom` | String | required |
| `day` | String | required, indexed, `2026-12-16`. Text and not a Date, so a time zone can never move it to another day |
| `subject`, `title` | String | required |
| `description` | String | default empty |
| `teacherId`, `teacherName` | String | from the login token |

### 4.3 `learning_db`, collection `grades` (`src/grades/schemas/grade.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `childId` | String | required, indexed. The child's `_id` in children-service |
| `subject` | String | required |
| `grade` | String | required, one of the four grades |
| `note` | String | default empty |
| `teacherId`, `teacherName` | String | from the login token |

### 4.4 The collections in MongoDB Atlas

Sample data saved through the gateway on 15 December 2026.

![activities_db, collection activities](screenshots/14-atlas-activities.jpg)

![learning_db, collection lessons](screenshots/16-atlas-lessons.jpg)

![learning_db, collection grades](screenshots/15-atlas-grades.jpg)

---

## 5. The real-time feature: live classroom board (HTTP long polling)

**What people see.** A screen in the classroom shows what the class is doing, in large letters, with a countdown. When a teacher
starts another activity on any computer, the board changes at once, with no refresh. When the time is up, the activity leaves the
board by itself.

**Method: HTTP long polling.** The browser asks "tell me when the board is no longer version X". The server keeps that question
open and answers the moment something changes, or after 25 seconds with "still the same". Then the browser asks again.

**Why long polling:**

- An activity changes a few times an hour. Asking every few seconds would bring nothing new almost every time; here a question
  waits until there is something to say, and the board still changes at once.
- The part that moves every second, the countdown, needs no server: the browser counts down to `endsAt`.
- News only goes one way, to the board, so a two-way WebSocket connection is more than it needs.
- Each question is a normal request with the normal login header, so it passes the gateway like every other one. When the network
  drops, the next question repairs the board.

Every teammate uses another method: Server-Sent Events (Shahd), WebSockets (Hala) and short polling (Ali).

**How it works**

```mermaid
sequenceDiagram
  actor T as Teacher
  participant W as teacher/activities
  participant S as activities-service
  participant B as teacher/board
  B->>S: GET /activities/board/Butterflies
  S-->>B: at once: { version: "none", current: null }
  B->>S: GET ...?after=none
  Note over S: nothing changed, so the question waits
  T->>W: Start "Finger painting", 20 minutes
  W->>S: POST /activities
  S->>S: end the class's old activity, save the new one, wake this class's boards
  S-->>B: { version: "a1", current: { title, endsAt } }
  S-->>W: 201
  B->>S: GET ...?after=a1
  Note over B: counts down by itself
  Note over S: waits, at most 25 seconds each time, or until endsAt
  S-->>B: the time is up: { version: "none", current: null }
```

(All calls go through the gateway; it is left out here.)

Server: `ActivitiesService.nextBoard` in `services/activities-service/src/activities/activities.service.ts`, called by
`ActivitiesController.board`. Browser: `useLiveBoard` in `frontend/src/features/activities/useLiveBoard.js`. Details that matter:

- **No change is missed.** The server starts listening before it reads the database, and the browser sends the version it has. A
  change between two questions gives another version, and then the answer comes at once.
- **25 seconds** is shorter than the gateway's limit of 65, so a waiting question is never cut off.
- **A wrong clock does not matter.** Each answer carries `serverTime`; the browser counts with the server's time.
- **When the service is down** the last board stays, keeps counting and says "Reconnecting…". It tries again every 3 seconds.
- Leaving the page or choosing another class cancels the waiting question, and the server stops waiting too.

**How to test**

1. Log in as a teacher and open **Live board**. Open **Activities** in a second window.
2. Start an activity of 1 minute for the same class. It appears on the board at once and counts down.
3. Wait: after one minute the board says "Nothing on right now".
4. Open the browser's developer tools, **Network**: one `board/…?after=…` request is pending. It ends after 25 seconds, or at once
   when you start or end an activity, and the next one begins.
5. Stop activities-service: the badge says "Reconnecting…" and the countdown goes on. Start it again: "Live".

Automated: the group "long polling" in `services/activities-service/test/activities.e2e-spec.ts` (6 tests).

---

## 6. Next.js pages

| Page | Rendering | Why |
| --- | --- | --- |
| `/teacher/activities` | **CSR** | a tool behind a login: a form and a table that change with every click |
| `/teacher/board` | **CSR** | long polling and the countdown only exist in the browser |
| `/teacher/lessons` | **CSR** | add, edit and delete lessons and grades, with instant feedback |
| `/parent/activities` | **SSR** (`dynamic = 'force-dynamic'`) + refresh every 10 s | what a parent's children's classes are doing now. Private per parent, so it is built on the server with the parent's own token (like grades). A small client part asks Next.js to build it again every 10 seconds while the tab is visible, so a new activity shows up without a reload. Not logged in: `/login` |
| `/parent/grades` | **SSR** (`dynamic = 'force-dynamic'`) | private and different for every parent. The server reads the HTTP-only login cookie and sends the page already filled in. Not logged in: `/login` |
| `/parent/lessons` | **ISR** (`revalidate = 10`) | the same plan for every family, and it changes a few times a day. It is built once and rebuilt in the background at most every 10 seconds (it was 60 until 23 December, when a new lesson took over a minute to appear) |
| `/learning` | **SSG** (`dynamic = 'force-static'`) | plain text, built once. **The text is a placeholder** written for this project, until the nursery gives the real one |

**Why the plan is public.** A page that is rebuilt in the background has no visitor and so no login. `GET /lessons/plan` therefore
needs no token and holds nothing private: no ids and no children.

`next build` confirms it: `/parent/lessons` 10s (ISR), `/parent/grades` and `/parent/activities` ƒ (dynamic), the others ○ (static).

### Screenshots

Taken from the production build with all the services running and sample names.

**Live board (CSR, long polling)**

![Live board](screenshots/02-live-board-csr-long-polling.png)

**Activities (CSR).** "Music and dance" was just started, so the class's earlier activity is finished.

![Activities](screenshots/01-activities-csr.png)

| Lessons (CSR) | Grades (CSR) |
| --- | --- |
| ![Lessons](screenshots/03-teacher-lessons-csr.png) | ![Grades](screenshots/04-teacher-grades-csr.png) |

**A parent's grades page (SSR).** Only this parent's two children.

![Parent grades](screenshots/05-parent-grades-ssr.png)

**Lesson plan (ISR).** "Plan updated at" only changes when the page is rebuilt.

![Lesson plan](screenshots/06-parent-lessons-isr.png)

**How we learn (SSG)**

![How we learn](screenshots/07-how-we-learn-ssg.png)

On a phone (390 pixels wide):

| Live board | Parent grades |
| --- | --- |
| ![Live board on a phone](screenshots/08-live-board-phone.png) | ![Grades on a phone](screenshots/09-parent-grades-phone.png) |

---

## 7. NestJS building blocks and where they are used

Paths are inside `src/` of each service.

| Block | activities-service | learning-service |
| --- | --- | --- |
| **Module** | `activities/activities.module.ts`, `common/common.module.ts`, `health/health.module.ts`, `app.module.ts` | `lessons/lessons.module.ts`, `grades/grades.module.ts`, `common/common.module.ts`, `health/health.module.ts`, `app.module.ts` |
| **Controller** | `activities/activities.controller.ts`, `health/health.controller.ts` | `lessons/lessons.controller.ts`, `grades/grades.controller.ts`, `health/health.controller.ts` |
| **Service** | `activities/activities.service.ts`, `health/health.service.ts` | `lessons/lessons.service.ts`, `grades/grades.service.ts`, `children-client/children.client.ts`, `health/health.service.ts` |
| **DTO** | `activities/dto/start-activity.dto.ts` | `lessons/dto/create-lesson.dto.ts`, `lessons/dto/update-lesson.dto.ts` (`PartialType`), `grades/dto/create-grade.dto.ts` |
| **Pipe** | global `ValidationPipe` in `common/common.module.ts`; `common/pipes/parse-object-id.pipe.ts` on `:id` | the same two |
| **Guard** | `common/auth/jwt-auth.guard.ts` (valid token), `common/auth/roles.guard.ts` with `@Roles(...)` | the same two |
| **Interceptor** | `common/interceptors/logging.interceptor.ts`: method, path, status and time | the same |
| Exception filter | `common/filters/all-exceptions.filter.ts`: one error shape | the same |
| Middleware | `common/middleware/request-id.middleware.ts`: `X-Request-Id` | the same |
| Custom decorators | `@Roles`, `@CurrentUser`, `@Trim` (`common/trim.decorator.ts`: "   " counts as empty) | the same |
| Schema | `activities/schemas/activity.schema.ts` | `lessons/schemas/lesson.schema.ts`, `grades/schemas/grade.schema.ts` |

Order for each request: middleware → guards → interceptor → pipes → controller → service → MongoDB → interceptor. Any error goes to
the exception filter. The guards come from the team's `services/_shared-auth`. The filter, interceptor, middleware, `:id` pipe and
health check are the ones Hala wrote for children-service, so the team's services behave the same.

---

## 8. Integration with a teammate's service

**learning-service asks Hala's children-service** before it saves or shows a child's grades.

Why: a grade for a child who does not exist would never reach anyone, and a parent must never see another family's grades.
learning-service does not know whose child it is, and keeps no copy that could become wrong.

```mermaid
sequenceDiagram
  actor P as Parent
  participant N as parent/grades (Next.js server)
  participant G as api-gateway
  participant L as learning-service (Eyad)
  participant C as children-service (Hala)
  P->>N: open Grades
  N->>G: GET /children/parent/:parentId
  G-->>N: this parent's children
  N->>G: GET /grades/child/:childId (the parent's token)
  G->>L: forwarded
  L->>C: GET /children/:childId (the same token)
  alt the parent's own child
    C-->>L: 200
    L-->>N: 200, the grades
  else another family's child
    C-->>L: 403
    L-->>N: 403 "You can only see your own children"
  end
```

| children-service answers | learning-service answers |
| --- | --- |
| `200` | the grades, or `201` after saving one |
| `404` no such child | `404` "Child not found", nothing saved |
| `403` not this parent's child | `403` "You can only see your own children" |
| `401` | `401` |
| another error | `502`, nothing saved or shown |
| nothing within `CHILDREN_SERVICE_TIMEOUT_MS` | `503`, nothing saved or shown |

The caller's own token is passed on, so children-service applies its own rules. When it does not answer, the grades stay hidden:
waiting is better than showing them to the wrong parent.
Code: `services/learning-service/src/children-client/children.client.ts`, used in `grades/grades.service.ts`.

**activities-service asks children-service too** (added 23 December 2026), for the parent's view of activities. A parent opens
**Activities**; the page reads the parent's children from children-service, then calls `GET /activities/child/:childId` on
activities-service with the parent's own token. activities-service passes that token on to `GET /children/:childId`: children-service
answers `403` for another family's child, and otherwise returns the child's name and class, which is how activities-service knows
which class to show. The answers match the table above (`404`, `403`, `401`, `502`, `503`), and nothing is shown when
children-service does not answer. Code: `services/activities-service/src/children-client/children.client.ts`, used by
`ActivitiesService.forChild`. Automated: `services/activities-service/test/parent-activities.e2e-spec.ts`, with a small fake
children-service on a real port.

**Other connections.** The teacher pages read the classes from children-service, and the teacher's own class from Shahd's
users-service (`frontend/src/features/activities/useClassrooms.js`).

**How to test**

1. As a teacher, open **Lessons**, **Grades**, and grade a child. Log in as that child's parent: the grade is on **Grades**.
2. With the parent's token, call `GET /grades/child/<another child's id>`: `403` (screenshot below).
3. Stop children-service and save a grade: `503`, nothing is saved.
4. Automated: `services/learning-service/test/grades.e2e-spec.ts`, with a small fake children-service on a real port.

A parent asks for another family's child in Swagger. (The `curl` line is left out because it holds the login token.)

![403 You can only see your own children](screenshots/13-403-another-familys-child.png)

---

## 9. Deployment

Status: **deployed on Vercel** (23 December 2026). Every part is a separate Vercel project that builds from the `main` branch of
`seldaly/cs425-team-project`, so a change that reaches `main` goes live by itself.

| Part | Platform | Address |
| --- | --- | --- |
| Website (Next.js, shared) | Vercel | `https://wws-nursery.vercel.app` |
| api-gateway (Shahd) | Vercel | `https://wws-api-gateway.vercel.app` |
| activities-service | Vercel | `https://wws-activities-service.vercel.app` |
| learning-service | Vercel | `https://wws-learning-service.vercel.app` |
| Databases | MongoDB Atlas, one database per service | not public |

Checks: `https://wws-activities-service.vercel.app/health` and `https://wws-learning-service.vercel.app/health` answer
`{"status":"ok"}`, and `https://wws-api-gateway.vercel.app/health` lists both as `up`.

**Steps on Vercel** (for each service). Add New, Project, import the repository, then:

| Setting | Value |
| --- | --- |
| Project name | `wws-activities-service` / `wws-learning-service` |
| Root Directory | `services/activities-service` / `services/learning-service` |
| Application Preset | **NestJS** (Vercel suggests Vite first, so change it) |
| Environment Variables | the table below |

Vercel may ask for an email code when the first project is created. After that every push to `main` builds the project again.

**Environment variables (names only; the values are kept out of the repository)**

| Service | Variables |
| --- | --- |
| activities-service | `MONGO_URI`, `JWT_SECRET`, `FRONTEND_ORIGIN` (`https://wws-nursery.vercel.app`), `CHILDREN_SERVICE_URL` (`https://wws-children-service.vercel.app`), `CHILDREN_SERVICE_TIMEOUT_MS` (`60000`). The last two are for the parent view (section 8) |
| learning-service | `MONGO_URI`, `JWT_SECRET`, `FRONTEND_ORIGIN`, `CHILDREN_SERVICE_URL`, `CHILDREN_SERVICE_TIMEOUT_MS` (`60000`) |
| api-gateway (Shahd) | `ACTIVITIES_SERVICE_URL`, `LEARNING_SERVICE_URL` (and one address for every other service) |

`PORT` is not set: Vercel decides it. `JWT_SECRET` must be the same value in every service. Do not put `PORT` from the local `.env`
into Vercel.

**The gateway reads the service addresses only when it is built.** After a `*_SERVICE_URL` changes, the gateway has to be built
again; the Redeploy button is not enough to be sure, so push a commit to `main` (an empty one works: `git commit --allow-empty`).

**A quiet service wakes slowly.** The first request after a quiet period can take several seconds while a service starts, which is
why `CHILDREN_SERVICE_TIMEOUT_MS` is `60000`. Open the pages once before a demonstration.

---

## 10. How to run and test locally

**Needs:** Node.js 22 or newer, and a MongoDB Atlas cluster (steps in `services/README.md`). users-service, auth-service,
children-service and the gateway must run too, as in Shahd's and Hala's guides.

**1. Settings.** In `services/activities-service` and `services/learning-service`: `copy .env.example .env`, then fill in `MONGO_URI`
(databases `activities_db` and `learning_db`) and the team's `JWT_SECRET`. In `frontend/.env.local`:
`NEXT_PUBLIC_API_URL=http://localhost:4000`.

**2. Install and start** (one terminal each):

```
cd services\activities-service && npm install && npm run start:dev    (port 4009)
cd services\learning-service && npm install && npm run start:dev      (port 4010)
cd services\api-gateway && npm install && npm run start:dev           (port 4000)
cd frontend && npm install && npm run dev                             (port 3000)
```

`http://localhost:4009/health` and `http://localhost:4010/health` should show `{"status":"ok"}`, and
`http://localhost:4000/health` should show both as `up`. (When this was written messaging and reports were `down`: they were not built yet. On the deployed gateway all of them are `up`.)

![The gateway's health page](screenshots/12-gateway-health.png)

**3. Try it:**

1. As the admin, add a parent, a teacher with a class, and a child of that parent.
2. As the teacher, do the board test in section 5.
3. As the teacher, open **Lessons**, plan a lesson for today, then switch to **Grades** and grade the child.
4. As the parent, open **Grades** (SSR) and **Lesson plan** (ISR: with `npm run build` and `npm run start` a new lesson can take
   10 seconds and one more refresh).
5. Open `http://localhost:3000/learning` (SSG), no login needed.

**4. Automated tests** (no database or other services needed):

| Folder | Command | Tests |
| --- | --- | --- |
| `services/activities-service` | `npm test` | 33 (26 before the parent view was added) |
| `services/learning-service` | `npm test` | 23 |
| `services/api-gateway` | `npm run test:e2e` | 20, one of them for `/lessons` and `/grades` |
| `frontend` | `npm run build` | all pages build |

**The real results, 15 December 2026** (`npm test -- --reporter=verbose`)

| Service | Result |
| --- | --- |
| activities-service | `Test Files 1 passed (1)`, `Tests 26 passed (26)` |
| learning-service | `Test Files 2 passed (2)`, `Tests 23 passed (23)` |

<details>
<summary>activities-service: the full output</summary>

```
RUN  v4.1.12 services/activities-service

 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > who may call it > post /activities: 401 without a token, 403 for a parent 134ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > who may call it > get /activities: 401 without a token, 403 for a parent 12ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > who may call it > get /activities/board/Butterflies: 401 without a token, 403 for a parent 13ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > who may call it > patch /activities/665f1c2e9b1e8a0012345678/end: 401 without a token, 403 for a parent 11ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > who may call it > delete /activities/665f1c2e9b1e8a0012345678: 401 without a token, 403 for a parent 11ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > starting an activity puts it on the board of that class only 30ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > a class has one live activity: starting another ends the first, other classes go on 20ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > leaves the board by itself when the time is up 12ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > ending takes it off the board; ending it again does not move the end time 16ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > long polling: ?after=<version> > answers at once when the browser has an old version 16ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > long polling: ?after=<version> > waits, then answers the moment an activity starts, is ended or is deleted 336ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > long polling: ?after=<version> > another class starting something does not wake it 410ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > long polling: ?after=<version> > answers when the time is up, without anybody touching it 311ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > long polling: ?after=<version> > answers with the same version when nothing happens, and leaves no listener behind 188ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > long polling: ?after=<version> > stops waiting when the browser goes away 213ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > lists all activities or one class, and deletes one 19ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > refuses an empty title with 400 and saves nothing 8ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > refuses no classroom with 400 and saves nothing 7ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > refuses 0 minutes with 400 and saves nothing 7ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > refuses more than 3 hours with 400 and saves nothing 6ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > refuses half a minute with 400 and saves nothing 12ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > refuses minutes as text with 400 and saves nothing 12ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > refuses a title that is not text with 400 and saves nothing 7ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > cleans spaces and ignores fields the DTO does not have 8ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > a bad id is 400, and every answer carries a request id 6ms
 ✓ test/activities.e2e-spec.ts > activities-service (e2e) > GET /health is open, and 503 when the database is gone 9ms

 Test Files  1 passed (1)
      Tests  26 passed (26)
   Start at  22:53:52
   Duration  3.44s (transform 130ms, setup 0ms, import 1.46s, tests 1.84s, environment 0ms)
```

</details>

<details>
<summary>learning-service: the full output</summary>

```
RUN  v4.1.12 services/learning-service

 ✓ test/lessons.e2e-spec.ts > days > uses the day in Cairo, not in UTC 1ms
 ✓ test/lessons.e2e-spec.ts > days > crosses a year 0ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > saves a grade after asking children-service with the teacher's own token 166ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > a child that does not exist: the grade is not saved 30ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > post /lessons: 401 without a token, 403 for a parent 150ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > get /lessons: 401 without a token, 403 for a parent 16ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > patch /lessons/665f1c2e9b1e8a0012345678: 401 without a token, 403 for a parent 13ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > delete /lessons/665f1c2e9b1e8a0012345678: 401 without a token, 403 for a parent 12ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > a teacher adds, changes, lists and deletes a lesson 54ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > refuses a day that does not exist with 400 11ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > refuses a day with a time with 400 10ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > refuses an empty title with 400 9ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > refuses no subject with 400 11ms
 ✓ test/lessons.e2e-spec.ts > lessons (e2e) > the public plan needs no login, covers 7 days and holds no ids 22ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > an error in children-service: the grade is not saved 21ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > no answer in time: the grade is not saved 317ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > a parent reads their own child's grades, never another child's 40ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > shows nothing when children-service is down 17ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > only staff may add, list all or delete; nobody without a token 26ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > staff list and delete grades 29ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > refuses an unknown grade with 400 before asking children-service 12ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > refuses a bad child id with 400 before asking children-service 9ms
 ✓ test/grades.e2e-spec.ts > grades (e2e) > refuses an empty subject with 400 before asking children-service 11ms

 Test Files  2 passed (2)
      Tests  23 passed (23)
   Start at  22:55:15
   Duration  2.49s (transform 249ms, setup 0ms, import 3.29s, tests 995ms, environment 0ms)
```

</details>

### Known limits

- On purpose: a grade cannot be edited. A wrong one is deleted and added again, so the date and teacher always belong to the
  grade that is shown.
- On purpose: any teacher can start or end an activity in any class, so a substitute teacher can help.
- The service wakes waiting boards from its own memory. That is right for one running copy; several
  copies would need a shared channel such as Redis. Even then a board is at most 25 seconds late. On Vercel the copies are not
  guaranteed to be one (see the measurement in section 5).
- The text on `/learning` is a placeholder until the nursery gives the real one.
