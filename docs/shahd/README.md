# Documentation: Shahd Eldaly (Member 1)

CS425 Service-Oriented Computing, MSA University. Team project: the **WWS Nursery** website.
This document covers my part, in the ten points the project brief asks for.

My part is two NestJS microservices of my own, **`registration-service`** and **`notifications-service`**, and the live alert for admins (Server-Sent Events), which `notifications-service` now serves. It also covers the **review trail** and the **reject, correct and resubmit** path for sign-up requests, the website pages
for login, sign-up, resubmit, staff, About and the admin pages, the shared page layout, and the pieces the whole team shares:
the **API Gateway**, the **Authentication Service** (`auth-service`) and the **Users Service** (`users-service`). These three are shared by the whole team (everyone needs accounts, login and one entry point), so they are **not counted as my own services**.

| # | Point |
| --- | --- |
| 1 | [Overview of the services](#1-overview-of-the-services) |
| 2 | [Architecture diagram](#2-architecture-diagram) |
| 3 | [Endpoints, with request and response examples](#3-endpoints) |
| 4 | [Database schemas](#4-database-schemas) |
| 5 | [The real-time feature](#5-the-real-time-feature-server-sent-events) |
| 6 | [Next.js pages and how each is rendered](#6-nextjs-pages) |
| 7 | [Where each NestJS building block is used](#7-nestjs-building-blocks-and-where-they-are-used) |
| 8 | [Integration with a teammate's service](#8-integration-with-a-teammates-service) |
| 9 | [Deployment](#9-deployment) |
| 10 | [How to run and test locally](#10-how-to-run-and-test-locally) |

---

## 1. Overview of the services

| Service | Port | Database | Owner | What it does |
| --- | --- | --- | --- | --- |
| `registration-service` | 4011 | `registration_db` | **Shahd** (own service 1) | Takes public sign-up requests, lets an admin approve or reject them (the request keeps who decided and when, and the reason for a rejection), lets a rejected applicant see the reason, correct the details and send the request again. Every change is reported to notifications-service. |
| `notifications-service` | 4012 | `notifications_db` | **Shahd** (own service 2) | The admins' notification centre. Saves a notification for every sign-up event, keeps an unread count per admin, pushes each one live to every open admin page with **Server-Sent Events**, replays what an admin missed after a dropped connection, and asks Hala's `children-service` whether a newly approved parent has a child yet. |
| `users-service` | 4002 | `users_db` | shared (started by Shahd) | Owns every account (parent, teacher, admin). Stores passwords only as bcrypt hashes. Admins manage accounts; people read and update only themselves. Serves the public staff list. |
| `auth-service` | 4001 | none | shared | Login. Checks the password with users-service and signs the login token (JWT) every service reads. |
| `api-gateway` | 4000 | none | shared (built by Shahd) | The one address the website calls. Forwards each request to the right service. |

The folders are `services/registration-service`, `services/notifications-service`, `services/users-service`, `services/auth-service` and `services/api-gateway`.

Why `auth-service` has no database: it keeps no data. Accounts live in users-service, sign-up requests in registration-service and notifications in notifications-service,
so each piece of data has exactly one owner and one database. Auth only checks a password and signs a token.

A **login token** is a JWT with `{ sub, role, name }`, valid for one day (`JWT_EXPIRES_IN`). Every service checks it with the same secret
(`JWT_SECRET`), so a service never has to call auth-service to know who a person is.

---

## 2. Architecture diagram

```mermaid
flowchart LR
  B["Browser<br/>Next.js website"] --> G["api-gateway :4000"]
  G -->|/auth| A["auth-service :4001"]
  G -->|/users| U["users-service :4002"]
  G -->|/registrations| R["registration-service :4011"]
  G -->|/notifications| N["notifications-service :4012"]
  G -->|/children| C["children-service :4003<br/>Hala"]
  G -->|"/attendance and /socket.io"| T["attendance-service :4004<br/>Hala"]
  G -.->|"/meals /naps /messages /reports /activities /lessons"| O["teammates' services<br/>4005 to 4010"]

  A -->|"verify password, x-internal-key"| U
  A -->|"is the sign-up pending? x-internal-key"| R
  R -->|"create account, x-internal-key"| U
  R -->|"report every sign-up event, x-internal-key"| N
  N ==>|"does this new parent have a child yet? (my integration)"| C
  U -->|"does this parent still have children? (shared users-service)"| C
  T -->|"who is this child? (Hala's integration)"| C

  U --- UDB[("users_db")]
  R --- RDB[("registration_db")]
  N --- NDB[("notifications_db")]
  C --- CDB[("children_db")]
  T --- TDB[("attendance_db")]

  N -. "live alert (SSE)" .-> B
```

How to read it:

- The browser talks **only** to the gateway. The gateway forwards by the first part of the address (`routes.ts`), keeps `/internal/...` routes private, and answers CORS once.
- Solid arrows between services are HTTP calls. Calls marked `x-internal-key` carry a shared secret (`INTERNAL_API_KEY`) that only the services know, so the browser can never call them.
- Every service has its **own** database. No service reads another service's database; it asks that service over HTTP.
- The dotted arrow is the live alert: notifications-service pushes events to the admin's browser (section 5).

---

## 3. Endpoints

Every error has the same shape, in every service: `{ "statusCode": 404, "message": "User not found", "path": "/users/…", "timestamp": "…" }`.
Browser calls go through the gateway: `http://localhost:4000/<path>`. Protected routes need `Authorization: Bearer <token>`.

Common answers: `400` invalid input, `401` no or expired token, `403` wrong role, `404` not found, `409` conflict, `429` too many requests, `503` a service it depends on is down.

### 3.1 users-service (port 4002)

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `POST /users` | admin | create a user (any role, including admin) |
| `GET /users` and `GET /users?role=teacher` | admin | list users, optionally by role |
| `GET /users/role/:role` | admin | same as the filter above |
| `GET /users/:id` | admin, or the user themselves | one user |
| `PATCH /users/:id` | admin, or the user themselves | update. A normal user can only change their name and password |
| `DELETE /users/:id` | admin | delete a user. A parent who still has children is refused (section 8) |
| `GET /users/public/teachers` | nobody (public) | teacher names and classrooms only. Feeds the public "Our staff" page |
| `GET /health` | nobody | `{ "status": "ok", "database": "connected", "uptimeSeconds": 12 }` |
| `POST /internal/users` | other services only (`x-internal-key`) | create an account from an approved request (password already hashed) |
| `POST /internal/users/verify` | other services only | check email and password; used by auth-service at login |
| `GET /internal/users/exists?email=` | other services only | `{ "exists": true }` |

Request, create a user: `POST /users`

```json
{ "name": "Mona Adel", "email": "mona@example.com", "password": "longenough1", "role": "teacher", "classroom": "Butterflies" }
```

Response `201`:

```json
{ "name": "Mona Adel", "email": "mona@example.com", "role": "teacher", "classroom": "Butterflies",
  "createdAt": "2026-12-14T10:00:00.000Z", "updatedAt": "2026-12-14T10:00:00.000Z", "id": "665f1c2e9b1e8a0012345678" }
```

The password hash is never sent out. Rules: `name` up to 80 characters; a valid `email`; `password` 8 to 72 characters;
`role` is `parent`, `teacher` or `admin`; `classroom` up to 60 characters. Errors: `409` "email already exists", `400` for a bad field.

Response of `GET /users/public/teachers` (no login, no email, no id):

```json
[ { "name": "Mona Adel", "classroom": "Butterflies" } ]
```

Delete a parent who still has children: `DELETE /users/665f…` answers `409`

```json
{ "statusCode": 409, "message": "This parent still has 2 children in the nursery. Remove or reassign them first.", "path": "/users/665f…", "timestamp": "…" }
```

### 3.2 registration-service (port 4011) and 3.2b notifications-service (port 4012)

#### registration-service

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `POST /registrations` | nobody (public), 10 a minute per address | send a sign-up request (parent or teacher) |
| `GET /registrations` and `GET /registrations?status=pending` | admin | list requests (`pending`, `approved` or `rejected`) |
| `PATCH /registrations/:id/approve` | admin | approve: creates the account in users-service. A teacher needs a `classroom` |
| `PATCH /registrations/:id/reject` | admin | reject, with an optional `reason` the applicant can read later |
| `POST /registrations/status` | nobody (public), 10 a minute per address | the applicant sends the email and password from sign-up and gets the status and, if rejected, the reason |
| `POST /registrations/resubmit` | nobody (public), 10 a minute per address | a rejected applicant sends corrected details. The request returns to `pending` |

The live stream used to be `GET /registrations/stream`. It moved to notifications-service (below); that address now answers `404`.

#### notifications-service (own service 2, port 4012)

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `GET /notifications` and `GET /notifications?unread=true&limit=20` | admin | the notification centre, newest first. `read` is that admin's own read state. An approved parent also carries `childrenCount` (from Hala's children-service, `null` when unknown) |
| `GET /notifications/unread-count` | admin | `{ "unread": 3 }` for the calling admin |
| `GET /notifications/stream?token=<jwt>` | admin | the live alert (Server-Sent Events, section 5). Honours `Last-Event-ID` |
| `PATCH /notifications/:id/read` | admin | mark one as read for the calling admin (`404` if it does not exist, `400` for a malformed id) |
| `POST /notifications/read-all` | admin | mark everything read for the calling admin, returns `{ "updated": 2 }` |
| `POST /internal/notifications` | **other services only** (`x-internal-key`) | registration-service reports an event: `{ "kind": "request.created", "title": "New parent sign-up: Mona", "request": { ... }, "userId": "..." }` |
| `GET /health` | anyone | `{ "status": "ok", "database": "connected" }` |

Example (admin token):

```
GET /notifications?unread=true
200 [ { "id": "6761...", "kind": "request.updated", "title": "Approved parent: Mona", "read": false,
        "request": { "name": "Mona", "role": "parent", "status": "approved" },
        "userId": "6760...", "childrenCount": 0, "createdAt": "2026-12-19T15:04:11.000Z" } ]
```
| `DELETE /registrations/:id` | admin | remove a request |
| `GET /health` | nobody | health and database state |
| `GET /internal/registrations/status?email=` | other services only | `{ "status": "pending" }`, `"rejected"` or `null` |

Request, sign up: `POST /registrations`

```json
{ "name": "Sara Hassan", "email": "sara@example.com", "password": "longenough1", "role": "parent" }
```

Response `201`:

```json
{ "message": "Request sent. An administrator will review it shortly.", "pending": true,
  "request": { "name": "Sara Hassan", "email": "sara@example.com", "role": "parent", "status": "pending",
               "classroom": "", "reviewedAt": null, "reviewedBy": null, "id": "665f…" } }
```

Errors: `409` "An account already exists with this email" or "A request for this email is already waiting for admin approval"; `400` role must be parent or teacher.

Request, approve a teacher: `PATCH /registrations/665f…/approve` with `{ "classroom": "Butterflies" }`. The answer is the request with `"status": "approved"`.
Errors: `400` "A classroom is required to approve a teacher" or "This request was already approved".

The admin's name and the time are saved when the decision is made. The answer to approve or reject now includes them:

```json
{ "id": "665f…", "status": "approved", "reviewedBy": "664a…", "reviewedByName": "Mona Adel",
  "reviewedAt": "2026-12-15T18:42:10.000Z", "rejectionReason": "", "resubmitCount": 0 }
```

The website shows it as "Approved by Mona Adel on 15 Dec at 8:42 PM". `reviewedBy` and `reviewedByName` come from the admin's login token, never from the request body, so an admin cannot sign a decision with another name.

Request, reject with a reason: `PATCH /registrations/665f…/reject` with `{ "reason": "Please use your school email address" }` (at most 200 characters, optional). The website offers four ready reasons in a menu and will not reject until one is chosen.

Request, the applicant checks the request: `POST /registrations/status`

```json
{ "email": "sara@example.com", "password": "longenough1" }
```

Response `200`:

```json
{ "status": "rejected", "name": "Sara Hassan", "email": "sara@example.com", "role": "parent",
  "rejectionReason": "Please use your school email address", "resubmitCount": 0 }
```

The reason is only shown to someone who knows the password chosen at sign-up, so a stranger who guesses the email learns nothing. A wrong password and an unknown email give the same answer, `401` "Incorrect email or password", and the service does the same amount of work for both (a dummy bcrypt check), so the response time does not reveal which emails have a request. `reason` is sent only when the status is `rejected`.

Request, correct and resubmit: `POST /registrations/resubmit`

```json
{ "email": "sara@example.com", "password": "longenough1", "name": "Sara Hassan", "role": "parent",
  "newEmail": "sara@school.edu", "newPassword": "a-new-password" }
```

`newEmail` and `newPassword` are optional. Response `200`: `{ "message": "Request sent again. An administrator will review it shortly.", "pending": true, "request": { … "status": "pending", "resubmitCount": 1 } }`.
The request goes back to `pending`, the old review (`reviewedAt`, `reviewedBy`, `reviewedByName`) is cleared, the old reason is kept as history, and every admin with the page open gets a `request.resubmitted` alert (section 5).
Errors: `401` "Incorrect email or password"; `400` "This request is already waiting for admin approval" (nothing to correct) or "This request was approved. You can log in now"; `409` the new email already has an account or a waiting request.

### 3.3 auth-service (port 4001, shared)

| Method and path | Who may call | What it does |
| --- | --- | --- |
| `POST /auth/login` | nobody (public), 10 a minute per address | log in, get the token |
| `GET /auth/me` | any logged-in user | `{ "id", "role", "name" }` from the token |
| `GET /health` | nobody | health |

Request: `POST /auth/login` with `{ "email": "mona@example.com", "password": "longenough1" }`. Response `200`:

```json
{ "message": "Login successful", "token": "eyJhbGciOi…",
  "user": { "name": "Mona Adel", "email": "mona@example.com", "role": "teacher", "classroom": "Butterflies", "id": "665f…" } }
```

Errors: `401` "Incorrect email or password" (the same answer for a wrong password and an unknown email);
`403` "Your registration request is still waiting for admin approval" or "Your registration request was rejected. Choose "Request rejected? See why and resubmit" below to correct it" (auth-service asks registration-service, section 1). The login page then shows that link, which opens `/resubmit`.

### 3.4 api-gateway (port 4000, shared)

| Method and path | What it does |
| --- | --- |
| `GET /` | the list of routes and where they go |
| `GET /health` | asks every service for `/health` and shows `up` or `down`. `degraded` when a required service is down |
| `/<prefix>/...` | forwarded unchanged to the service that owns the prefix (`services/api-gateway/src/gateway/routes.ts`) |

Answers added by the gateway: `502` "<service> is not reachable right now", `504` "<service> took too long to answer", `404` for any `/internal/...`, `429` over 600 requests a minute.
Every answer carries an `x-request-id`.

Swagger pages (interactive): `http://localhost:4001/docs`, `http://localhost:4002/docs`, `http://localhost:4011/docs`.

---

## 4. Database schemas

One MongoDB Atlas cluster (`wws-nursery`), one database per service. Collections are made by Mongoose; `createdAt` and `updatedAt` are added automatically.

### 4.1 `users_db`, collection `users` (users-service, `src/users/schemas/user.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | sent to the website as `id` |
| `name` | String | required, trimmed |
| `email` | String | required, **unique**, lower-case, trimmed |
| `passwordHash` | String | required, bcrypt hash. **Never sent out** |
| `role` | String | required, one of `parent`, `teacher`, `admin` |
| `classroom` | String | default empty; only teachers have one |
| `createdAt`, `updatedAt` | Date | automatic |

### 4.2 `registration_db`, collection `registrationrequests` (registration-service, `src/requests/schemas/registration-request.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | sent as `id` |
| `name` | String | required, trimmed |
| `email` | String | required, lower-case, trimmed |
| `passwordHash` | String | required, bcrypt hash. **Never sent out** |
| `role` | String | required, `parent` or `teacher` (admins are created by an admin) |
| `status` | String | `pending` (default), `approved` or `rejected` |
| `classroom` | String | default empty; set when a teacher is approved |
| `reviewedAt` | Date or null | when an admin approved or rejected it. Cleared when the request is sent again |
| `reviewedBy` | String or null | the deciding admin's user id (from the token). Cleared on resubmit |
| `reviewedByName` | String or null | the deciding admin's name, saved with the decision so the list never needs a second lookup. Cleared on resubmit |
| `rejectionReason` | String | default empty; the reason chosen on rejection (max 200). Kept after a resubmit as history, replaced by the next rejection |
| `resubmitCount` | Number | default 0; how many times the applicant corrected and sent it again |
| `resubmittedAt` | Date or null | when it was last sent again |
| `createdAt`, `updatedAt` | Date | automatic |

### 4.3 `notifications_db`, collection `notifications` (notifications-service, `src/notifications/schemas/notification.schema.ts`)

| Field | Type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | sent as `id`. It grows with time, so the stream uses it as the event id for replay |
| `kind` | String | required: `request.created`, `request.updated` or `request.resubmitted` |
| `title` | String | required, max 160, for example `New parent sign-up: Mona` |
| `request` | Object | a copy of the sign-up request, **without** the password hash |
| `userId` | String or null | the new account's id when a request is approved (used to ask children-service about the parent's children) |
| `readBy` | [String] | ids of the admins who have read it, so every admin has their own read state |
| `createdAt`, `updatedAt` | Date | automatic |

auth-service has no database. The password travels hashed between services, so a clear password is never sent from one service to another.

---

## 5. The real-time feature: Server-Sent Events

**What the admin sees.** On **Admin > Sign-up requests**, the moment someone sends a sign-up the new row appears and a message pops up, with no refresh. A badge shows the state of the connection: green "Live alerts on", amber "Reconnecting…" when it dropped and the browser is trying again, pink "Live alerts off" if the browser gave up.

**Method: Server-Sent Events (SSE).** The browser opens one long HTTP connection (`EventSource`) and the server writes events into it.

**Why SSE and not WebSocket.** The alert only ever goes one way, from server to browser, so a two-way channel is not needed. SSE is plain HTTP, so it works through the gateway and any proxy, and the browser reconnects by itself if the connection drops.
(Hala's attendance feed uses WebSockets, so our real-time features differ, as the brief requires.)

**Event flow**

```mermaid
sequenceDiagram
  actor Admin
  participant Web as Website (admin page)
  participant GW as api-gateway
  participant Reg as registration-service
  participant Not as notifications-service
  actor Parent as Parent or teacher
  Admin->>Web: open Sign-up requests
  Web->>GW: GET /notifications/stream?token=JWT (EventSource)
  GW->>Not: same request, no time limit
  Not-->>Web: connection stays open, "ping" every 25 s
  Parent->>GW: POST /registrations
  GW->>Reg: forwarded
  Reg->>Reg: save the request
  Reg->>Not: POST /internal/notifications (x-internal-key)
  Not->>Not: save the notification, publish it
  Not-->>Web: event: request.created + the notification
  Web->>Web: add the row and show the alert
  Admin->>GW: PATCH /registrations/:id/approve
  Reg->>Not: POST /internal/notifications
  Not-->>Web: event: request.updated
```

| Event | When | Data |
| --- | --- | --- |
| `request.created` | someone sent a sign-up | the notification: `{ id, kind, title, request, userId, read, createdAt }`. The sign-up is in `request` (no password hash) |
| `request.updated` | an admin approved or rejected one | the same shape |
| `request.resubmitted` | a rejected applicant corrected the details and sent it again | the same shape (status `pending` again). The page shows a message and reloads the list |
| `ping` | every 25 seconds | `{}` (keeps proxies from closing an idle connection) |

**Reconnecting.** `EventSource` reconnects by itself and, because every event carries an `id`, it sends `Last-Event-ID` when it does. notifications-service looks that id up in `notifications_db` and **replays everything saved since**, before the live events continue (at most 50, so an unusual id cannot flood a connection; a malformed id is ignored). On top of that, `RequestsPage.js` listens to `onerror` and `onopen`:
when the connection drops the badge turns amber ("Reconnecting…"); when it opens again the page **reloads the list** and shows "Live alerts are back. The list was refreshed.", so a sign-up that arrived while the admin was offline is not missed.
If the browser gives up for good (`readyState` is `CLOSED`) the badge says "Live alerts off".

**How it is built.** `NotificationsClient` (`services/registration-service/src/notifications-client/notifications-client.service.ts`) is called by `RequestsService` after each sign-up, approval, rejection or resubmission. It posts to `POST /internal/notifications` and **never fails the sign-up**: if notifications-service is off or slow it only logs a warning, because the sign-up matters more than the alert.
In notifications-service, `NotificationsService.create` saves the notification, then `LiveFeedService` (`src/notifications/live-feed.service.ts`, an RxJS `Subject`) publishes it; the `@Sse('stream')` route in `notifications.controller.ts` returns it as an `Observable`.
The browser side is in `frontend/src/features/admin/RequestsPage.js` (`new EventSource(url)`).
`EventSource` cannot send an `Authorization` header, so the token goes in the address (`?token=`) and `JwtQueryAuthGuard` checks it. The service's logging interceptor hides this value in its logs.
On shutdown, `onModuleDestroy` ends every open stream.

**How to test it**

1. Log in as admin and open `http://localhost:3000/admin/requests`. Look for "Live alerts on".
2. In another browser window open `http://localhost:3000/signup` and send a request. The row appears in the first window by itself.
3. Or watch the raw stream: `curl -N "http://localhost:4000/notifications/stream?token=<paste an admin token>"` and send a sign-up. You will see `event: request.created`.
4. Reconnecting: open the requests page, stop **notifications-service** (Ctrl+C in its terminal) and watch the badge turn amber, send a sign-up while it is stopped (it still works), start the service again, and see the list refresh by itself when the badge turns green. The missed notification is replayed.
5. Automated: `npm run test:e2e` in `services/notifications-service` (11 tests: the stream, replay with `Last-Event-ID`, read state per admin) and in `services/registration-service` (that every event is reported, and that a down notifications-service never breaks a sign-up).

---

## 6. Next.js pages

Website: `frontend/` (Next.js 16, React 19, App Router). Pages I built:

| Page | File | Rendering | Why this method |
| --- | --- | --- | --- |
| `/` Home | `src/app/page.js` | **SSG** (static) | the same for everyone and loads no data, so it is built once and served instantly |
| `/about` | `src/app/about/page.js` | **SSG** (`force-static`) | the address, hours and map never change per visitor |
| `/staff` Our staff | `src/app/staff/page.js` | **ISR** (`revalidate = 60`) | everyone sees the same teacher list, but teachers change now and then. It is built once and rebuilt in the background at most every 60 seconds. The page shows the time it was built, so ISR can be seen working |
| `/admin/requests` | `src/app/admin/requests/page.js` | **SSR** (`force-dynamic`) | it shows private data (the admin's waiting requests). The server reads the login cookie, asks registration-service with the admin's token, and sends the page with the table already filled. A visitor who is not an admin is redirected to `/login` |
| `/login` | `src/app/login/page.js` | **CSR** | an interactive form that runs in the browser and posts to auth-service |
| `/signup` | `src/app/signup/page.js` | **CSR** | the same: an interactive form |
| `/resubmit` | `src/app/resubmit/page.js` (`features/auth/ResubmitForm.js`) | **CSR** | a rejected applicant proves who they are with the email and password from sign-up, reads the reason, corrects the details and sends the request again. All of it happens in the browser against registration-service |
| `/admin/users` | `src/app/admin/users/page.js` | **CSR** | a private, interactive list (filter, add, delete) loaded in the browser with the admin's token |

The admin requests page also has the **review trail** ("Approved by Mona Adel on 15 Dec at 8:42 PM", from `features/admin/reviewTrail.js`), a **reason menu** next to every Reject button, a "Sent again" mark on corrected requests, and the live connection badge (section 5).

The shared layout I also built: `Header.js` (menu; a logged-in person sees only Dashboard, their name and Log out), `Footer.js`, `DashboardShell.js` (wraps the admin, teacher and parent areas and **re-checks the login role**, so a parent who opens an admin address is sent back to their own area), `globals.css`, and `src/lib/` (`config.js` with the service addresses, `api.js`, `auth.js`, `server.js`, `useFetch.js`).

**How the login is kept.** After login the website stores the token in the browser (`localStorage`) for the client pages, and also asks `POST /api/session` (`src/app/api/session/route.js`) to set an **HTTP-only cookie** `wws_token`, so server-rendered pages can read it. `DELETE /api/session` clears it at logout.

---

## 7. NestJS building blocks and where they are used

| Building block | users-service (shared) | registration-service | auth-service (shared) | api-gateway (shared) |
| --- | --- | --- | --- | --- |
| **Module** | `users/users.module.ts`, `health/health.module.ts`, `children-client/children-client.module.ts`, `app.module.ts` | `requests/requests.module.ts`, `users-client/users-client.module.ts`, `health/health.module.ts`, `app.module.ts` | `auth/auth.module.ts`, `users-client/…`, `registration-client/…`, `health/…`, `app.module.ts` | `gateway/gateway.module.ts`, `app.module.ts` |
| **Controller** | `users/users.controller.ts`, `users/public.controller.ts`, `users/internal.controller.ts`, `health/health.controller.ts` | `requests/requests.controller.ts`, `requests/internal.controller.ts`, `health/health.controller.ts` | `auth/auth.controller.ts`, `health/health.controller.ts` | `gateway/gateway.controller.ts` |
| **Service** | `users/users.service.ts`, `children-client/children-client.service.ts`, `health/health.service.ts` | `requests/requests.service.ts`, `users-client/users-client.service.ts`, `notifications-client/notifications-client.service.ts` | `auth/auth.service.ts`, `users-client/…service.ts`, `registration-client/…service.ts` | `gateway/gateway.service.ts` |
| **DTO** (checked input) | `users/dto/create-user.dto.ts`, `update-user.dto.ts`, `internal-create-user.dto.ts`, `verify-credentials.dto.ts` | `requests/dto/register.dto.ts`, `approve-request.dto.ts`, `reject-request.dto.ts` (optional reason, max 200), `lookup-request.dto.ts` (status check), `resubmit.dto.ts` (extends the lookup DTO) | `auth/dto/login.dto.ts` | none (it forwards bodies untouched) |
| **Pipe** | global `ValidationPipe` in `setup-app.ts` (whitelist and transform); `common/parse-object-id.pipe.ts` (a bad id gives `400`) | the same two | `ValidationPipe` in `setup-app.ts` | none |
| **Guard** | `common/jwt-auth.guard.ts` (valid token), `common/roles.guard.ts` with `@Roles(...)`, `common/internal-key.guard.ts` (`x-internal-key`), global `ThrottlerGuard` (120 a minute) | the same, plus a stricter limit on sign-up (10 a minute) | `jwt-auth.guard.ts`, `roles.guard.ts`, `ThrottlerGuard` (login 10 a minute) | `express-rate-limit` (600 a minute) |
| **Interceptor** | `common/logging.interceptor.ts` (logs method, address, status and time) | the same | the same | request log in `setup-app.ts` |
| **Exception filter** | `common/all-exceptions.filter.ts` (one error shape) | the same | the same | `common/all-exceptions.filter.ts` |
| **Middleware** | `common/request-id.middleware.ts` (adds `x-request-id`) | the same | the same | `common/request-id.middleware.ts` |
| **Custom decorators** | `common/roles.decorator.ts`, `common/current-user.decorator.ts` | the same | the same | none |

**notifications-service** (my second own service) uses the same building blocks:

| Building block | Where in `services/notifications-service/src` |
| --- | --- |
| **Module** | `notifications/notifications.module.ts`, `children-client/children-client.module.ts`, `health/health.module.ts`, `app.module.ts` |
| **Controller** | `notifications/notifications.controller.ts` (admin routes and the `@Sse('stream')` route), `notifications/internal.controller.ts`, `health/health.controller.ts` |
| **Service / provider** | `notifications/notifications.service.ts`, `notifications/live-feed.service.ts` (RxJS `Subject`), `children-client/children-client.service.ts`, `health/health.service.ts` |
| **DTO** | `notifications/dto/create-notification.dto.ts` (`kind` one of three, `title` 1 to 160, `request` an object), `notifications/dto/list-notifications.query.ts` (`unread` boolean, `limit` 1 to 100) |
| **Pipe** | global `ValidationPipe` in `setup-app.ts`; `common/parse-object-id.pipe.ts` |
| **Guard** | `common/jwt-auth.guard.ts`, `common/jwt-query-auth.guard.ts` (token in `?token=` for the SSE stream), `common/roles.guard.ts` with `@Roles('admin')`, `common/internal-key.guard.ts`, global `ThrottlerGuard` |
| **Interceptor** | `common/logging.interceptor.ts` (a stream is logged once, the token is hidden) |
| **Exception filter** | `common/all-exceptions.filter.ts` |
| **Middleware** | `common/request-id.middleware.ts` |
| **Custom decorators** | `common/roles.decorator.ts`, `common/current-user.decorator.ts`, `common/auth-header.decorator.ts` (hands a route the caller's `Authorization` header to forward) |
| **Lifecycle hooks** | `LiveFeedService.onModuleDestroy` (ends every open stream), `HealthService.onApplicationBootstrap` and `onApplicationShutdown` |

Every service also exposes `GET /health`, and each of mine has Swagger at `/docs` (`src/swagger.ts`).

---

## 8. Integration with a teammate's service

**notifications-service asks Hala's children-service** whether a newly approved parent already has a child. This is my integration, from my own service.

Why: after an admin approves a parent, the next job is to add that parent's child. The notification centre shows the answer on the approved-parent entry, `childrenCount: 0` meaning "no child linked yet, add one in **Admin > Children**".

```mermaid
sequenceDiagram
  actor Admin
  participant Reg as registration-service
  participant N as notifications-service
  participant C as children-service (Hala)
  Admin->>Reg: approve a parent
  Reg->>N: POST /internal/notifications (userId of the new account)
  Admin->>N: GET /notifications (admin token)
  N->>C: GET /children/parent/:userId (the admin's own token)
  C-->>N: the parent's children
  N-->>Admin: notification with childrenCount
```

| Situation | Answer |
| --- | --- |
| The parent has children | `childrenCount` is the number of children |
| No children yet | `childrenCount: 0` |
| children-service does not answer, or `CHILDREN_SERVICE_URL` is not set | `childrenCount: null` (unknown). The list still loads: this is a nice-to-have, not a requirement |
| The entry is not an approved parent | no `childrenCount` |

The admin's own login token is forwarded, so children-service applies its own rules.
Code: `services/notifications-service/src/children-client/children-client.service.ts` and `NotificationsService.list`. Tests: `services/notifications-service/test/notifications.e2e-spec.ts` ("an approved parent shows how many children are linked...", including the case where children-service is down).

**Also in the project (shared users-service).** users-service asks Hala's children-service before an admin deletes a parent.

Why: a parent who still has children at the nursery must not vanish, because the children would be left without a parent.

```mermaid
sequenceDiagram
  actor Admin
  participant Web as Website
  participant GW as api-gateway
  participant U as users-service
  participant C as children-service (Hala)
  Admin->>Web: Delete this parent
  Web->>GW: DELETE /users/:id (admin token)
  GW->>U: forwarded
  U->>C: GET /children/parent/:id (the admin's own token)
  C-->>U: list of this parent's children
  alt the list is not empty
    U-->>Web: 409 "This parent still has 2 children..."
  else the list is empty
    U->>U: delete the account
    U-->>Web: 204
  end
```

| Situation | Answer |
| --- | --- |
| The parent has children | `409`, the account stays |
| No children | `204`, deleted |
| children-service does not answer | `503` "Could not check this parent's children right now", the account stays (deleting without knowing is worse than waiting) |
| The account is a teacher or an admin | deleted, children-service is not asked |
| `CHILDREN_SERVICE_URL` is not set | the check is skipped and users-service works alone |

The admin's own login token is forwarded, so children-service applies its own rules (it knows who is allowed to list a parent's children).
Code: `services/users-service/src/children-client/children-client.service.ts` and `UsersService.remove` in `users/users.service.ts`.

**How to test the users-service check**

1. Run children-service (4003) and users-service. As admin, add a child for a parent in **Admin > Children**.
2. In **Admin > Users**, delete that parent. The message "This parent still has 1 child…" appears and the parent stays.
3. Remove the child, then delete the parent again. It is deleted.
4. Automated: `services/users-service/test/children-integration.e2e-spec.ts` (7 tests, with a small fake children-service on a real port).

Other connections between services, for context: auth-service ↔ users-service and registration-service (login and approval), and Hala's attendance-service ↔ children-service (QR scan).

---

## 9. Deployment

Status: **deployed on Vercel** (checked on 24 December 2026). Every part is a separate Vercel project that builds from the `main` branch of `seldaly/cs425-team-project`; nothing here is a secret.

| Part | Platform | Address |
| --- | --- | --- |
| Website (Next.js) | Vercel | `https://wws-nursery.vercel.app` |
| api-gateway | Vercel | `https://wws-api-gateway.vercel.app` |
| users-service | Vercel (project named `z`) | `https://z-teal-one.vercel.app` |
| registration-service | Vercel | `https://wws-registration-service.vercel.app` |
| notifications-service | Vercel | `https://wws-notifications-service.vercel.app` |
| auth-service | Vercel | `https://wws-auth-service.vercel.app` |
| Databases | MongoDB Atlas, cluster `wws-nursery`, one database per service | not public |

Each Vercel project has the root directory `services/<name>` (for example `services/users-service`), and `GET /health` is its health check. `https://wws-api-gateway.vercel.app/health` lists every service as `up` or `down`. The repository also keeps `render.yaml`, a Render Blueprint written earlier for the same services; the team deployed on Vercel instead.

**Environment variables (names only; the values are kept out of the repository)**

| Service | Variables |
| --- | --- |
| users-service | `PORT`, `MONGO_URI`, `JWT_SECRET`, `INTERNAL_API_KEY`, `FRONTEND_ORIGIN`, `CHILDREN_SERVICE_URL`, `CHILDREN_SERVICE_TIMEOUT_MS`, `BCRYPT_ROUNDS`, and for the one-time first admin: `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` |
| registration-service | `PORT`, `MONGO_URI`, `JWT_SECRET`, `INTERNAL_API_KEY`, `USERS_SERVICE_URL`, `USERS_SERVICE_TIMEOUT_MS`, `NOTIFICATIONS_SERVICE_URL`, `NOTIFICATIONS_SERVICE_TIMEOUT_MS`, `FRONTEND_ORIGIN`, `BCRYPT_ROUNDS` |
| notifications-service | `PORT`, `MONGO_URI` (database `notifications_db`), `JWT_SECRET`, `INTERNAL_API_KEY`, `CHILDREN_SERVICE_URL`, `CHILDREN_SERVICE_TIMEOUT_MS`, `FRONTEND_ORIGIN` |
| auth-service | `PORT`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `INTERNAL_API_KEY`, `USERS_SERVICE_URL`, `USERS_SERVICE_TIMEOUT_MS`, `REGISTRATION_SERVICE_URL`, `FRONTEND_ORIGIN` |
| api-gateway | `PORT`, `FRONTEND_ORIGIN`, `AUTH_SERVICE_URL`, `USERS_SERVICE_URL`, `REGISTRATION_SERVICE_URL`, `NOTIFICATIONS_SERVICE_URL`, `CHILDREN_SERVICE_URL`, `ATTENDANCE_SERVICE_URL`, the other teammates' `*_SERVICE_URL`, `GATEWAY_TIMEOUT_MS`, `RATE_LIMIT_PER_MINUTE` |
| Website | `NEXT_PUBLIC_API_URL` (the gateway address), or one `NEXT_PUBLIC_<SERVICE>_SERVICE_URL` per service |

`JWT_SECRET` and `INTERNAL_API_KEY` must be the **same value in every service**. On a free host the first request after a quiet period can take about a minute while the service wakes up; the gateway waits up to 65 seconds for it (`GATEWAY_TIMEOUT_MS`).

---

## 10. How to run and test locally

**Needs:** Node.js 22 or newer, and a MongoDB Atlas cluster (steps for the database user and the network access list are in `services/README.md`).

**1. Settings.** In each of `services/users-service`, `services/registration-service`, `services/notifications-service`, `services/auth-service`, `services/api-gateway` and `frontend`:
`copy .env.example .env` (the website uses `.env.local`), then fill in `MONGO_URI` (use `users_db`, `registration_db` and `notifications_db`), the same `JWT_SECRET` and `INTERNAL_API_KEY` everywhere, and in the website `NEXT_PUBLIC_API_URL=http://localhost:4000`.

**2. Install and start** (one terminal each, in this order):

```
cd services\users-service && npm install && npm run start:dev          (port 4002)
cd services\users-service && npm run seed:admin                          (once: creates the first admin)
cd services\registration-service && npm install && npm run start:dev    (port 4011)
cd services\notifications-service && npm install && npm run start:dev   (port 4012)
cd services\auth-service && npm install && npm run start:dev            (port 4001)
cd services\api-gateway && npm install && npm run start:dev             (port 4000)
cd frontend && npm install && npm run dev                               (port 3000)
```

Each service prints `... is running on http://localhost:<port>`. `http://localhost:4000/health` should show auth, users, registration and notifications as `up`. (notifications-service is optional for the gateway, but the live alert needs it.)

**3. Try it:**

1. Open `http://localhost:3000/signup` and send a request (section 5, step 2).
2. Log in as the admin, open **Sign-up requests**, approve it (live alert), then log in as the new person.
3. Open `http://localhost:3000/staff` (ISR) and `http://localhost:3000/about` (SSG).
4. Reject a request from **Sign-up requests** (pick a reason), then open `http://localhost:3000/resubmit` as that person, read the reason, change the email and send it again. The admin gets a live message; approve it and log in as the person.
5. Try an admin address as a parent: `http://localhost:3000/admin/users` sends you back to your own area.

**4. Automated tests** (no database needed; they use an in-memory stand-in):

| Folder | Command | Tests |
| --- | --- | --- |
| `services/users-service` | `npm run test:e2e` | 23 |
| `services/registration-service` | `npm run test:e2e` | 34 |
| `services/notifications-service` | `npm run test:e2e` | 11 |
| `services/auth-service` | `npm run test:e2e` | 14 |
| `services/api-gateway` | `npm run test:e2e` | 19 |
| `frontend` | `npm run build` | all pages build (About static, Staff ISR 1m) |

### Screenshots

Taken from the built website (production build) with sample names. The rendering type is written under each.

| Sign-up form (CSR) | Login form (CSR) |
| --- | --- |
| ![Sign-up form](screenshots/01-signup.png) | ![Login form](screenshots/02-login.png) |

**Sign-up requests (SSR).** The server fills the table before the page reaches the browser. The green "Live alerts on" badge shows the live stream is connected; the message at the bottom right appeared the moment a new request arrived, with no refresh.

![Sign-up requests with a live alert](screenshots/03-admin-requests-live-alert.png)

**Users (CSR).** List with a role filter, add user, and delete with a confirmation step. The admin's own row cannot be deleted.

![Users list](screenshots/04-admin-users.png)

**Our staff (ISR).** Built once and rebuilt in the background about once a minute. It shows only names and classrooms.

![Our staff](screenshots/05-staff-isr.png)

**About (SSG).** Built once when the site is built.

![About](screenshots/06-about-ssg.png)

**Review trail and rejection reason.** The admin's list with the filter on "All". Each decision shows who made it and when, and a rejection shows its reason.

![Review trail](screenshots/09-admin-review-trail.png)

**Resubmit page (CSR).** The applicant sees why the request was rejected and corrects the details.

![Resubmit page](screenshots/11-resubmit-page.png)

**Sent again.** The request is back in the waiting list with a "Sent again" mark, the earlier reason, and a live message. The reason menu starts empty again.

![Sent again](screenshots/12-admin-sent-again.png)

**After approval.** The decision and the earlier rejection stay visible, so the history is not lost.

![Approved after resubmit](screenshots/10-admin-approved-after-resubmit.png)

**Reconnecting.** When the live feed drops, the badge turns amber, and the list is reloaded when the feed is back.

![Reconnecting](screenshots/13-admin-reconnecting.png)

On a phone (390 pixels wide):

| Our staff | Login |
| --- | --- |
| ![Our staff on a phone](screenshots/07-staff-phone.png) | ![Login on a phone](screenshots/08-login-phone.png) |

### Still to add after deployment

- The live website address and the service addresses in section 9.
- Screenshots of the Swagger pages (`/docs`), the gateway `/health` page, the MongoDB Atlas collections (`users_db`, `registration_db`), and the "This parent still has children" message from section 8.
