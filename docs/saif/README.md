# Documentation: Saif (Member 5)

CS425 Service-Oriented Computing, MSA University. Team project: the **WWS Nursery** website.
This document covers my part, in the ten points the project brief asks for.

My part is two NestJS microservices (`messaging-service` and `reports-service`), **webhooks** as the real-time
method between them, a live parent-teacher chat, and eight website pages: `parent/chat`, `teacher/chat`,
`teacher/reports`, `parent/reports`, `announcements`, `admin/announcements`, `admin/webhooks` and `help`.

| # | Point |
| --- | --- |
| 1 | [Overview of the services](#1-overview-of-the-services) |
| 2 | [Architecture diagram](#2-architecture-diagram) |
| 3 | [Endpoints, with request and response examples](#3-endpoints) |
| 4 | [Database schemas](#4-database-schemas) |
| 5 | [The real-time feature: webhooks](#5-the-real-time-feature-webhooks) |
| 6 | [Next.js pages and how each is rendered](#6-nextjs-pages) |
| 7 | [Where each NestJS building block is used](#7-nestjs-building-blocks-and-where-they-are-used) |
| 8 | [Integration with teammates' services](#8-integration-with-teammates-services) |
| 9 | [Deployment](#9-deployment) |
| 10 | [How to run and test locally](#10-how-to-run-and-test-locally) |

---

## 1. Overview of the services

| Service | Port | Database | What it does |
| --- | --- | --- | --- |
| `messaging-service` | 4007 | `messaging_db` | The parent-teacher chat. One conversation per child: the child's parent on one side, the teachers of the child's class on the other. Messages reach open pages at once (Socket.IO). Every chat event is also sent to **webhook** subscribers, signed and retried. Admins manage the webhooks. |
| `reports-service` | 4008 | `reports_db` | Daily reports and announcements. A teacher writes each child's day (mood, a note, something to bring); the family reads it. It **receives** messaging-service's webhooks and shows the day's chat activity in each report, and it adds what the child ate and how they slept from Ali's services. Admins write announcements for everyone. |

The folders are `services/messaging-service` and `services/reports-service`; each has its own README with every
route. My page code is in `frontend/src/app/{parent,teacher}/{chat,reports}`, `frontend/src/app/{announcements,help}`,
`frontend/src/app/admin/{announcements,webhooks}` and `frontend/src/features/{messaging,reports}`.

**Why two services.** Chat and reports change for different reasons and at different rates: chat is many small
writes all day that must arrive at once; a report is written once a day per child and read many times. Kept apart,
a busy chat never slows the reports, either one can be restarted alone, and **reports-service keeps working when
messaging-service is down** (it only misses new counts until the webhooks are retried).

**No shared database.** Neither service reads the other's database. reports-service learns about chat messages only
through webhooks, and stores only counts, never the text of a message. Both store only a child's id and ask
children-service who the child is.

A **login token** is the team's JWT with `{ sub, role, name }`, made by auth-service. Both services check it with the
shared `JWT_SECRET`, so they never call auth-service to know who a person is.

---

## 2. Architecture diagram

```mermaid
flowchart LR
  subgraph Browser["Browser (Next.js website)"]
    CH["parent/chat, teacher/chat<br/>CSR + live"]
    TR["teacher/reports<br/>CSR"]
    PR["parent/reports<br/>SSR"]
    AN["announcements<br/>ISR"]
    AD["admin/announcements, admin/webhooks<br/>CSR"]
    HP["help<br/>SSG"]
  end
  G["api-gateway :4000"]
  M["messaging-service :4007<br/>Saif"]
  R["reports-service :4008<br/>Saif"]
  C["children-service :4003<br/>Hala"]
  U["users-service :4002<br/>Shahd"]
  ME["meals-service :4005<br/>Ali"]
  NA["naps-service :4006<br/>Ali"]
  MDB[("messaging_db")]
  RDB[("reports_db")]

  CH & TR & PR & AN & AD -->|"HTTP + login token"| G
  CH <-.->|"Socket.IO /messages/socket.io<br/>message:new"| G
  G -->|"/messages"| M
  G -->|"/reports, /announcements"| R
  M ==>|"WEBHOOK (signed, retried)<br/>POST /webhooks/messaging"| R
  M -->|"whose child? which class?"| C
  M -->|"a teacher's class"| U
  R -->|"whose child? which class?"| C
  R -->|"a teacher's class"| U
  R -.->|"meals and naps of the day<br/>(fail soft)"| ME & NA
  M --- MDB
  R --- RDB
```

**A message, from the parent's keyboard to the teacher's report page:**

```mermaid
sequenceDiagram
  actor P as Parent
  participant W as parent/chat
  participant G as api-gateway
  participant M as messaging-service
  participant C as children-service
  participant T as teacher/chat
  participant R as reports-service

  P->>W: types "Did Omar eat?"
  W->>G: POST /messages/child/:childId + parent token
  G->>M: forwarded
  M->>C: GET /children/:childId + parent token
  C-->>M: the child (or 403 for another family's child)
  M->>M: save the message, add a delivery to the queue
  M-->>W: 201 the saved message
  M-)T: Socket.IO message:new (room "class:Butterflies")
  M->>R: POST /webhooks/messaging, signed (background sender)
  R->>R: check the signature, count it once
  R-->>M: 200 {"counted": true}
  Note over M,R: no answer? try again after 5 s, 30 s, 2 min, then "failed"
```

---

## 3. Endpoints

Every route needs `Authorization: Bearer <token>` unless it says "open". All errors have one shape:
`{ "statusCode": 403, "message": "You can only see your own children" }`. Full tables, with every error status,
are in `services/messaging-service/README.md` and `services/reports-service/README.md`. Swagger is on `/docs` of
each service.

### 3.1 messaging-service (port 4007)

| Method and path | Purpose | Who |
| --- | --- | --- |
| `GET /messages/threads` | my conversations, newest first, with unread counts | parent, teacher, admin |
| `GET /messages/unread` | how many messages I have not read | parent, teacher |
| `GET /messages/child/:childId?before=&limit=` | a page of one child's messages | parent (own child), teacher (own class), admin |
| `POST /messages/child/:childId` | send a message | parent (own child), teacher (own class) |
| `PATCH /messages/child/:childId/read` | mark the conversation as read | parent, teacher |
| `GET /messages/webhooks` | list webhooks | admin |
| `POST /messages/webhooks` | add a webhook (its secret is shown once) | admin |
| `PATCH /messages/webhooks/:id` | change url, events, description, on/off | admin |
| `DELETE /messages/webhooks/:id` | delete a webhook and its deliveries | admin |
| `POST /messages/webhooks/:id/ping` | send a test event | admin |
| `GET /messages/webhooks/:id/deliveries` | the last deliveries, with every try | admin |
| `POST /messages/webhooks/deliveries/:deliveryId/redeliver` | send a failed delivery again | admin |
| `GET /health` | MongoDB is reachable | open |

Example: `POST /messages/child/6b24618b7da18dd95ffcbe49` with `{ "text": "Good morning, did Omar eat his breakfast?" }`

```json
{
  "_id": "6b2498c1d0f3b7a3c4e1a001",
  "childId": "6b24618b7da18dd95ffcbe49",
  "senderId": "6b2460e7c2c59ff22207e011",
  "senderName": "Salma ahmed",
  "senderRole": "parent",
  "text": "Good morning, did Omar eat his breakfast?",
  "createdAt": "2026-12-18T07:15:02.410Z",
  "updatedAt": "2026-12-18T07:15:02.410Z"
}
```

Example: `GET /messages/threads` (parent)

```json
[
  {
    "childId": "6b24618b7da18dd95ffcbe49",
    "childName": "omar ahmed",
    "classroom": "Butterflies",
    "lastMessageAt": "2026-12-18T07:15:02.410Z",
    "lastMessageText": "Good morning, did Omar eat his breakfast?",
    "lastSenderName": "Salma ahmed",
    "unread": 0
  }
]
```

### 3.2 reports-service (port 4008)

| Method and path | Purpose | Who |
| --- | --- | --- |
| `PUT /reports/child/:childId/:day` | write or replace a child's report for a day | teacher (own class) |
| `GET /reports/classroom?day=&classroom=` | a class's day: every child with their report or `null` | teacher (own class), admin |
| `GET /reports/my-children?days=` | each of my children with their recent reports | parent |
| `GET /reports/child/:childId?days=` | one child's recent reports | parent (own child), teacher (own class), admin |
| `DELETE /reports/:id` | delete a report | teacher (own class), admin |
| `GET /announcements?limit=` | announcements, pinned first | open |
| `GET /announcements/:id` | one announcement | open |
| `POST /announcements`, `PATCH /announcements/:id`, `DELETE /announcements/:id` | write, change, delete | admin |
| `POST /webhooks/messaging` | receives messaging-service's webhooks (checked by HMAC, not by login) | messaging-service |
| `GET /health` | MongoDB is reachable | open |

Example: `PUT /reports/child/6b24618b7da18dd95ffcbe49/2026-12-18` (teacher)

```json
{ "mood": "calm", "note": "Omar painted a big sun and napped well.", "needs": "Spare socks please" }
```

```json
{
  "_id": "6b2484656f7b917e327ffbe2",
  "childId": "6b24618b7da18dd95ffcbe49",
  "day": "2026-12-18",
  "childName": "omar ahmed",
  "classroom": "Butterflies",
  "mood": "calm",
  "note": "Omar painted a big sun and napped well.",
  "needs": "Spare socks please",
  "teacherId": "6b2460e7c2c59ff22207e029",
  "teacherName": "soha hassan",
  "createdAt": "2026-12-18T00:55:00.525Z",
  "updatedAt": "2026-12-18T02:15:48.329Z"
}
```

Example: `GET /reports/classroom?day=2026-12-18` (teacher). Each row has the report, the chat counts from the
webhooks, and the meals and naps from Ali's services:

```json
{
  "classroom": "Butterflies",
  "day": "2026-12-18",
  "children": [
    {
      "childId": "6b24618b7da18dd95ffcbe49",
      "childName": "omar ahmed",
      "report": { "mood": "calm", "note": "Omar painted a big sun and napped well.", "...": "..." },
      "messages": { "fromFamily": 4, "fromStaff": 1, "lastMessageAt": "2026-12-18T03:06:00.497Z" },
      "mealsAndNaps": {
        "meals": [{ "mealType": "breakfast", "food": "Cheese sandwich", "amount": "all", "eatenAt": "2026-12-18T06:08:57.349Z" }],
        "naps": [{ "startedAt": "2026-12-18T10:28:57.783Z", "endedAt": "2026-12-18T11:48:58.116Z", "minutes": 80, "quality": "restful" }],
        "sleptMinutes": 80
      }
    }
  ]
}
```

Example: `POST /announcements` (admin) with `{ "title": "Winter party on 24 December (10:00)", "body": "Families are welcome from 10:00.", "pinned": true }`
answers `201` with the saved announcement (`_id`, `title`, `body`, `pinned`, `authorId`, `authorName`, `createdAt`, `updatedAt`).

---

## 4. Database schemas

Each service has its own database in the team's MongoDB Atlas cluster. Collections are created on first use.

### 4.1 `messaging_db`

**`conversations`** (`src/messages/schemas/conversation.schema.ts`): one per child, a summary for the conversation list.

| Field | Type | Notes |
| --- | --- | --- |
| `childId` | string | unique; the child's `_id` in children-service |
| `childName`, `classroom`, `parentId` | string | copied from children-service on every write, so the list shows when it is slow |
| `lastMessageAt` | Date or null | for "newest first" |
| `lastMessageText`, `lastSenderName` | string | the start of the last message |
| `unreadForParent`, `unreadForStaff` | number ≥ 0 | unread counts for each side |
| `createdAt`, `updatedAt` | Date | automatic |

Indexes: `{ parentId, lastMessageAt }`, `{ classroom, lastMessageAt }`.

**`messages`** (`src/messages/schemas/message.schema.ts`)

| Field | Type | Notes |
| --- | --- | --- |
| `childId` | string | which conversation |
| `senderId`, `senderName` | string | from the login token, never from the body |
| `senderRole` | `parent` or `teacher` | |
| `text` | string | 1 to 1000 characters, trimmed |
| `createdAt`, `updatedAt` | Date | automatic |

Index: `{ childId, createdAt }` (the newest page and "older" pages).

**`webhooks`** (`src/webhooks/schemas/webhook.schema.ts`)

| Field | Type | Notes |
| --- | --- | --- |
| `url` | string | http or https |
| `events` | string[] | `message.created`, `conversation.read` |
| `secret` | string | `whsec_` + 48 hex characters; shown once, then only its last 4 characters |
| `active` | boolean | switched off = nothing is sent |
| `description`, `createdBy` | string | |

**`deliveries`** (`src/webhooks/schemas/delivery.schema.ts`): the webhook queue, one per event and subscriber.

| Field | Type | Notes |
| --- | --- | --- |
| `webhookId`, `eventId`, `event` | string | `eventId` is `evt_<24 hex>` and stays the same on every try |
| `payload` | object | the exact body that is signed and sent |
| `status` | `pending`, `delivered`, `failed` | |
| `attempts`, `nextAttemptAt`, `deliveredAt` | number, Date | when the sender should try next |
| `log` | array | one entry per try: `attempt`, `at`, `ok`, `statusCode`, `error`, `response` (first 200 characters), `ms` |

Indexes: `{ status, nextAttemptAt }` for the sender, `{ webhookId, createdAt }` for the admin page, and a TTL index
that deletes deliveries after 30 days.

### 4.2 `reports_db`

**`reports`** (`src/reports/schemas/report.schema.ts`)

| Field | Type | Notes |
| --- | --- | --- |
| `childId`, `day` | string | `day` is `YYYY-MM-DD` (the nursery's day in Cairo); unique together |
| `childName`, `classroom` | string | copied from children-service |
| `mood` | `happy`, `calm`, `tired`, `upset`, `unwell` | |
| `note` | string | 1 to 1000 characters |
| `needs` | string | up to 300 characters, optional |
| `teacherId`, `teacherName` | string | from the token |

Indexes: `{ childId, day }` unique, `{ classroom, day }`.

**`announcements`** (`src/announcements/schemas/announcement.schema.ts`): `title` (3 to 120), `body` (up to 2000),
`pinned`, `authorId`, `authorName`, timestamps. Index `{ pinned, createdAt }`.

**`messageactivities`** (`src/activity/message-activity.schema.ts`): the chat counts built from the webhooks.

| Field | Type | Notes |
| --- | --- | --- |
| `childId`, `day` | string | unique together |
| `childName`, `classroom` | string | from the event |
| `fromFamily`, `fromStaff` | number | messages that day from each side |
| `lastMessageAt` | Date | |
| `eventIds` | string[] | the webhook ids already counted, so a repeated event is not counted twice |

---

## 5. The real-time feature: webhooks

**The method.** messaging-service is the webhook **provider**: when something happens in the chat it sends an HTTP
`POST` to every subscriber's URL. reports-service is the **consumer**: it receives the event and updates the day's
chat counts that teachers and parents see in the reports. Nobody polls: the event is pushed the moment it happens.

**Why webhooks.** The four teammates already use SSE, WebSockets, short polling and long polling, so webhooks are
the one method left that is different. They also fit the job: this is **service to service**, not browser to server.
The provider does not need to know what the consumer does with an event, and new subscribers are added by an admin
from a page, without changing code. Webhooks are what real services (GitHub, Stripe) use for exactly this.

**Making it reliable.** A plain `POST` that is lost when the subscriber is down is not enough, so:

| Problem | What I did | Where |
| --- | --- | --- |
| The subscriber is down or slow | each event is first saved as a **delivery** in MongoDB, then a background sender tries it; no 2xx within 5 s means try again after **5 s, 30 s and 2 min** (4 tries), then `failed` | `webhook-sender.ts` |
| messaging-service restarts | the queue is in MongoDB, not in memory, so due tries are sent after the restart | `delivery.schema.ts` |
| Two copies of the sender | a delivery is claimed with one atomic `findOneAndUpdate`, so one try is never sent twice at once | `webhook-sender.ts` |
| Someone else posts fake events | every request is signed: `X-Webhook-Signature: sha256=HMAC(secret, "<timestamp>.<raw body>")`; reports-service checks it in constant time | `signature.ts`, `webhook-signature.guard.ts` |
| An old request is replayed | the signed timestamp must be within 5 minutes | `webhook-signature.guard.ts` |
| The same event arrives twice (a retry after a timeout that actually got through) | the event id is stored with the count in **one** atomic upsert; a repeated id is answered `counted: false` and not counted | `message-activity.service.ts` |
| An event fails for good | the admin sees it as `Failed` with every try, and can press **Send again** | `admin/webhooks` page |
| Privacy | the message text is **never** sent, only who wrote to which child and when | `messages.service.ts` |

The browser chat itself is live too (Socket.IO through the gateway on `/messages/socket.io`), so the chat pages show
new messages at once. The server picks each connection's room from the token (`parent:<id>`, `class:<class>`,
`admins`), so a browser cannot listen to another family's conversation.

**Event flow.** See the sequence diagram in section 2. The headers are `X-Webhook-Id`, `X-Webhook-Event`,
`X-Webhook-Timestamp`, `X-Webhook-Signature` and `X-Webhook-Attempt`; the body is

```json
{
  "id": "evt_ec4ec9fa512e8735b1eed1b9",
  "type": "message.created",
  "createdAt": "2026-12-18T03:06:00.497Z",
  "data": {
    "messageId": "6b249d48d0f3b7a3c4e1a1c2",
    "childId": "6b24618b7da18dd95ffcbe49",
    "childName": "omar ahmed",
    "classroom": "Butterflies",
    "senderRole": "parent",
    "sentAt": "2026-12-18T03:06:00.497Z"
  }
}
```

**How to test it** (everything running as in section 10):

1. Log in as the admin, open **Webhooks**, add `http://localhost:4008/webhooks/messaging` with `message.created`,
   and copy the secret it shows into `MESSAGING_WEBHOOK_SECRET` in `services/reports-service/.env`, then restart
   reports-service.
2. Press **Send a test**: a `ping` appears as `Delivered` with `200 OK`.
3. As a parent, send a chat message. Within about a second the teacher's **Daily reports** page shows
   "1 chat message: 1 from the family", and the delivery is `Delivered`.
4. Stop reports-service and send another message. The delivery shows `Not reachable (ECONNREFUSED)` tries at
   about 0 s, 5 s and 35 s. Start reports-service again before the 4th try: it becomes `Delivered` and the count
   goes up by one.
5. Leave reports-service off for all 4 tries: the delivery becomes `Failed`. Start it and press **Send again**:
   `Delivered`, and the tries list ends with "— sent again".
6. Send the same event twice (for example with Postman, copying the headers and body): the second answer is
   `{"counted": false}` and the count does not change. Change one character of the body: `401 Invalid webhook signature`.

I ran these steps on 18 December 2026 with real MongoDB. In step 4 messaging-service was even restarted between
tries: the 3rd try was sent right after the restart and the 4th was delivered (screenshots 11 and 12).

---

## 6. Next.js pages

| Page | Who | Rendering | Why |
| --- | --- | --- | --- |
| `parent/chat`, `teacher/chat` | parent, teacher | **CSR** (`'use client'`) | The page keeps a live Socket.IO connection and changes with every message, so it runs in the browser with the user's login. |
| `teacher/reports` | teacher | **CSR** | The teacher switches days and opens forms; each change loads data from reports-service in the browser. Search engines never need it. |
| `parent/reports` | parent | **SSR** (`dynamic = 'force-dynamic'`) | Built on the server for every request with the parent's own token from the login cookie, so it arrives filled in and always shows today's report. Works with JavaScript off. |
| `announcements` | everyone, no login | **ISR** (`revalidate = 60`) | Every visitor sees the same news, so one saved copy serves everyone and reports-service is asked at most once a minute; a new announcement appears within a minute without rebuilding the site. |
| `help` | everyone, no login | **SSG** (`dynamic = 'force-static'`) | Fixed questions and answers that load nothing from a service, so the page is built once with the site. |
| `admin/announcements`, `admin/webhooks` | admin | **CSR** | Forms and lists that change as the admin works; the deliveries list refreshes itself every 3 seconds. |

**Proof of each mode.** `npm run build` in `frontend` prints `○ /help` (static), `○ /announcements  1m` (ISR with a
1-minute revalidate) and `ƒ /parent/reports` (dynamic, built per request). For SSR, open `parent/reports` with
JavaScript switched off, or **View source**: the report text is in the HTML the server sent. For ISR, run
`npm run build && npm run start`, open `/announcements`, add an announcement as admin, and reload: the old list (and
its "List updated at" time) is served for up to a minute, then the new one appears.

### Screenshots

| | |
| --- | --- |
| ![Parent chat](screenshots/01-parent-chat-csr-live.png) **1.** `parent/chat` (CSR, live) | ![Teacher chat](screenshots/02-teacher-chat-csr-live.png) **2.** `teacher/chat` (CSR, live) |
| ![Teacher reports](screenshots/04-teacher-reports-csr.png) **4.** `teacher/reports` (CSR) with meals, naps and chat counts | ![Report form](screenshots/05-teacher-report-form.png) **5.** writing a report |
| ![Parent reports](screenshots/06-parent-reports-ssr.png) **6.** `parent/reports` (SSR) | ![Meals down](screenshots/07-parent-reports-meals-down.png) **7.** the same page while meals-service is stopped |
| ![Announcements](screenshots/08-announcements-isr.png) **8.** `announcements` (ISR) | ![Admin announcements](screenshots/09-admin-announcements-csr.png) **9.** `admin/announcements` (CSR) |
| ![Help](screenshots/10-help-ssg.png) **10.** `help` (SSG) | ![Webhooks](screenshots/11-admin-webhooks-retries.png) **11.** `admin/webhooks`: tries, retries and "sent again" |
| ![Failed](screenshots/12-webhook-failed-after-4-tries.png) **12.** a delivery `Failed` after 4 tries | ![Phone](screenshots/13-parent-reports-phone.png) **13.** `parent/reports` on a phone |
| ![Chat on a phone](screenshots/03-chat-phone.png) **3.** the chat on a phone | |

---

## 7. NestJS building blocks and where they are used

Both services use the same set; the files have the same names in each service (`services/<service>/src/...`).

| Building block | messaging-service | reports-service |
| --- | --- | --- |
| **Module** | `app.module.ts`, `common/common.module.ts`, `messages/messages.module.ts`, `webhooks/webhooks.module.ts`, `health/health.module.ts` | `app.module.ts`, `common/common.module.ts`, `reports/reports.module.ts`, `announcements/announcements.module.ts`, `activity/activity.module.ts`, `health/health.module.ts` |
| **Controller** | `messages/messages.controller.ts`, `webhooks/webhooks.controller.ts`, `health/health.controller.ts` | `reports/reports.controller.ts`, `announcements/announcements.controller.ts`, `activity/webhooks.controller.ts`, `health/health.controller.ts` |
| **Service (provider)** | `messages/messages.service.ts`, `messages/conversation-access.ts`, `webhooks/webhooks.service.ts`, `webhooks/webhook-sender.ts`, `clients/children.client.ts`, `clients/users.client.ts` | `reports/reports.service.ts`, `reports/report-access.ts`, `announcements/announcements.service.ts`, `activity/message-activity.service.ts`, `day-summary/day-summary.service.ts`, `day-summary/care.client.ts`, `clients/*.client.ts` |
| **DTO** | `messages/dto/send-message.dto.ts`, `messages/dto/list-messages.query.ts`, `webhooks/dto/webhook.dto.ts` | `reports/dto/save-report.dto.ts`, `reports/dto/list-reports.query.ts`, `announcements/dto/announcement.dto.ts`, `activity/dto/webhook-event.dto.ts` |
| **Pipe** | global `ValidationPipe({ whitelist, transform })` in `common/common.module.ts`; `common/pipes/parse-object-id.pipe.ts` on every `:id` | the same two, plus `ParseDayPipe` in `reports/day.ts` on `:day` (YYYY-MM-DD, not in the future) |
| **Guard** | `common/auth/jwt-auth.guard.ts` (the token), `common/auth/roles.guard.ts` with `@Roles(...)` | the same two, plus `activity/webhook-signature.guard.ts` (HMAC signature and timestamp) |
| **Interceptor** | `common/interceptors/logging.interceptor.ts`: one log line per request with status, time and request id | the same |
| **Exception filter** | `common/filters/all-exceptions.filter.ts`: every error as `{ statusCode, message }` | the same |
| **Middleware** | `common/middleware/request-id.middleware.ts`: an `X-Request-Id` on every request and answer | the same |
| **Gateway (WebSocket)** | `messages/chat.gateway.ts` (Socket.IO rooms) | none |
| **Custom decorators** | `@CurrentUser()`, `@Roles()`, `@AuthHeader()`, `@Trim()` in `common/` | the same |

The order of a request: `RequestIdMiddleware` → guards → `LoggingInterceptor` → pipes → controller → service →
MongoDB → `LoggingInterceptor` logs → `AllExceptionsFilter` if anything failed.

---

## 8. Integration with teammates' services

| Teammate's service | What I call | Why | When it is down |
| --- | --- | --- | --- |
| children-service (Hala) | `GET /children/:id`, `/children/parent/:parentId`, `/children/classroom/:classroom` | whose child it is and in which class; the parent's children; a class's children | **fail closed**: 503 (no answer) or 502 (an error), nothing is shown or saved |
| users-service (Shahd) | `GET /users/:id` | a teacher's class | **fail closed**: 502/503 |
| meals-service (Ali) | `GET /meals?date=`, `GET /meals/child/:childId` | what each child ate, shown in the report | **fail soft**: the report still opens and says "Meals: not available right now" |
| naps-service (Ali) | `GET /naps?date=`, `GET /naps/child/:childId` | how long each child slept | **fail soft**: "Naps: not available right now" |
| api-gateway (Shahd) | routes `/messages` (also the Socket.IO path `/messages/socket.io`), `/reports`, `/announcements` | the one address the website calls | |

**The caller's own token is passed on** to every teammate service, so each one applies its own rules. For example,
children-service itself answers 403 when a parent asks for another family's child, and my service then refuses too.
As defence in depth my services check again that the child's `parentId` is the caller, or that a teacher's class
matches the child's class.

**Fail closed or fail soft.** Without children-service I cannot know whose child it is, so showing anything would
risk showing a child to the wrong family: the request is refused. Meals and naps are only extra detail, so when Ali's
services are down or take more than 3 seconds, the report opens without them and a warning goes to the log
(screenshot 7). A class's day costs one call to each of Ali's services, not one per child.

**Between my own two services**, the integration is the webhook from section 5.

Tested in `test/*.e2e-spec.ts` with small fake team services (`test/helpers/fake-team-services.ts`), and live with
all services running: the meals and naps a teacher records in Ali's pages appear in the daily report, and with
meals-service stopped the report still opens with "not available right now".

---

## 9. Deployment

Both services are deployed on Vercel (NestJS preset).

| Part | Platform | Address |
| --- | --- | --- |
| messaging-service | Vercel | https://wws-messaging-service.vercel.app |
| reports-service | Vercel | https://wws-reports-service.vercel.app |
| Databases | MongoDB Atlas (`messaging_db`, `reports_db`) | not public |

Each project uses root directory `services/<name>`. Vercel sets the port, so `PORT` is not set there.

On Vercel:

- The services listen without waiting for MongoDB, and retry a failed first connection.
- messaging-service finishes sending a webhook before it answers, because a function is frozen once it has
  answered. A retry that is due while the service sleeps is sent when the next request wakes it.
- The live chat uses WebSockets. A connection is closed when the function reaches its time limit, and a message
  is only pushed to the pages connected to the same instance.

**Environment variables (names only; the values are kept out of the repository)**

| Service | Variables |
| --- | --- |
| messaging-service | `PORT`, `MONGO_URI`, `JWT_SECRET`, `FRONTEND_ORIGIN`, `CHILDREN_SERVICE_URL`, `USERS_SERVICE_URL`, `CHILDREN_SERVICE_TIMEOUT_MS`, `USERS_SERVICE_TIMEOUT_MS`, `WEBHOOK_RETRY_DELAYS_MS`, `WEBHOOK_TIMEOUT_MS`, `WEBHOOK_POLL_MS` |
| reports-service | `PORT`, `MONGO_URI`, `JWT_SECRET`, `FRONTEND_ORIGIN`, `CHILDREN_SERVICE_URL`, `USERS_SERVICE_URL`, `CHILDREN_SERVICE_TIMEOUT_MS`, `USERS_SERVICE_TIMEOUT_MS`, `MESSAGING_WEBHOOK_SECRET`, `MEALS_SERVICE_URL`, `NAPS_SERVICE_URL`, `MEALS_SERVICE_TIMEOUT_MS`, `NAPS_SERVICE_TIMEOUT_MS` |
| api-gateway (Shahd) | `MESSAGING_SERVICE_URL`, `REPORTS_SERVICE_URL` |
| frontend | `NEXT_PUBLIC_API_URL` (the gateway) |

`JWT_SECRET` must be the **same value in every service**. After deploying, the admin adds the webhook again with
reports-service's online address (`https://<reports-service>/webhooks/messaging`) and puts its secret in
reports-service's `MESSAGING_WEBHOOK_SECRET`. On a free plan that sleeps, a longer `WEBHOOK_TIMEOUT_MS` and
`*_TIMEOUT_MS` (for example `60000`) avoid false failures while a service wakes; a failed delivery can always be
sent again.

---

## 10. How to run and test locally

**Needs:** Node.js 22 or newer, and the team's MongoDB Atlas cluster (setup in `services/README.md`).

**1. Settings.** In `services/messaging-service` and `services/reports-service`: copy `.env.example` to `.env` and
fill in `MONGO_URI` (databases `messaging_db` and `reports_db`) and the team's `JWT_SECRET`. The service addresses
already point at the local ports. `MESSAGING_WEBHOOK_SECRET` comes in step 3. In `frontend/.env.local`:
`NEXT_PUBLIC_API_URL=http://localhost:4000`.

**2. Start** (one terminal each; users-service, auth-service, children-service and the gateway as in their own
guides; meals-service and naps-service are optional):

```
cd services\messaging-service && npm install && npm run start:dev    (port 4007)
cd services\reports-service && npm install && npm run start:dev      (port 4008)
cd services\api-gateway && npm install && npm run start:dev          (port 4000)
cd frontend && npm install && npm run dev                            (port 3000)
```

`http://localhost:4000/health` should show messaging-service and reports-service as `up`. Swagger is on
`http://localhost:4007/docs` and `http://localhost:4008/docs`.

**3. Try it:**

1. As admin, open **Webhooks** and add `http://localhost:4008/webhooks/messaging` (section 5, step 1). Put the
   secret in reports-service's `.env` and restart reports-service (it reads `.env` when it starts).
2. Log in as a parent in one window and as their child's teacher in another. Open **Messages** in both and write:
   each message appears in the other window at once.
3. As the teacher, open **Daily reports**, write a report for the child, and see the chat count on the row.
   If meals-service and naps-service run, record a meal and a nap in Ali's pages: they appear on the row too.
4. As the parent, open **Daily reports** (SSR): the report, the chat count, and the meals and naps.
5. As admin, write an announcement in **Announcements**; open `http://localhost:3000/announcements` (ISR), no login.
6. Open `http://localhost:3000/help` (SSG).
7. The webhook retries: section 5, steps 4 to 6.

**4. Automated tests** (no database or other services needed; an in-memory stand-in and small fake team services):

| Folder | Command | Tests |
| --- | --- | --- |
| `services/messaging-service` | `npm test` | 55 (the chat, the access rules, Socket.IO, the webhooks: signature, retries, failure, redeliver) |
| `services/reports-service` | `npm test` | 51 (reports, announcements, the webhook receiver: signature, replay, duplicates; meals and naps fail soft; Swagger) |
| `services/api-gateway` | `npm run test:e2e` | the gateway routes, including `/messages/socket.io` |
| `frontend` | `npm run build` | all pages build (`/help` static, `/announcements` ISR 1m, `/parent/reports` dynamic) |

`npm run lint` and `npx tsc --noEmit` also pass in both services.

### Known limits

- The chat has text only: no photos or files.
- Chat counts start from the moment the webhook is added; messages sent before that are not counted.
- A parent with several children gets one call to each of Ali's services per child.

### Still to add after deployment

- The two service addresses in section 9.
