# attendance-service

Stores each child's daily check-in and check-out. A teacher scans the QR code a child
carries; this service asks children-service who the child is, records the check-in or
check-out, and sends it live to the staff and the child's parent.
It replaces the old Express files `models/attendance.js`, `controllers/attendance.js`
and `routers/attendance.js`.

- **Owner:** Hala Mohammed (Member 2)
- **Port:** 4004
- **Stack:** NestJS 12 (ES modules), Mongoose 9, MongoDB Atlas (its own database, `attendance-service`), socket.io
- **Calls:** children-service `GET /children/code/:code` (the scan) and `GET /children/:id` (a parent's access)
- **Called by:** the frontend pages `teacher/scan` and `parent/attendance`

## Routes and who may call them

Every `/attendance` route except `/attendance/summary` needs a login token from auth-service in the header
`Authorization: Bearer <token>`. The token holds `{ sub, role, name }`, where `sub` is the user's id.

| Method and path | What it does | admin | teacher | parent |
| --- | --- | --- | --- | --- |
| `POST /attendance/scan` | scan a QR code `{ "code": "WWS-0001" }` | yes | yes | no |
| `POST /attendance` | create a record by hand (e.g. mark a child absent) | yes | yes | no |
| `GET /attendance` | all records, newest first | yes | yes | no |
| `GET /attendance?date=2026-12-14` | one day's records (e.g. today's scans) | yes | yes | no |
| `GET /attendance/child/:childId` | one child's records, newest first | yes | yes | own child only |
| `PATCH /attendance/:id` | update a record | yes | yes | no |
| `DELETE /attendance/:id` | delete a record | yes | no | no |
| `GET /attendance/summary` | today's counts for the whole nursery (`atNursery`, `pickedUp`, `absent`, `total`), no names or ids | open, no login | | |
| `GET /health` | `{ "status": "ok" }` when MongoDB answers | open, no login | | |
| `GET /` | `Hello World!` | open, no login | | |

"Own child" is decided by children-service: for a parent, this service asks
`GET /children/:childId` with the parent's own token, and children-service answers 403
when the child's `parentId` is not the parent's `sub`.

### The QR scan

The scan looks up the child with children-service (passing the teacher's token on),
then applies the old app's rules to **today's** record:

| Today's record | What happens | `action` |
| --- | --- | --- |
| none yet | created as `present`, checked in now | `check-in` |
| marked `absent` | becomes `present`, checked in now | `check-in` |
| present, no check-in time | checked in now | `check-in` |
| checked in, not out | checked out now | `check-out` |
| checked in and out | nothing changes | `already-complete` |

```json
{
  "action": "check-in",
  "message": "Mariam checked in successfully.",
  "child": { "_id": "665f...", "code": "WWS-0001", "name": "Mariam", "classroom": "Butterflies" },
  "attendance": { "_id": "6b20...", "childId": "665f...", "date": "...", "status": "present",
                  "checkInTime": "2026-12-14T06:05:00.000Z", "checkOutTime": null }
}
```

"Today" is the nursery's day in Cairo time (`Africa/Cairo`, including summer time), whatever time zone the server runs in. The code reads the Cairo clock itself (`src/common/nursery-day.ts`), so no `TZ` setting is needed. This matters on Vercel, which runs in UTC.

### Answers

- Lists are plain arrays (`[]` when nothing matches); single routes return the record.
- Every error has the same shape:
  `{ "statusCode": 404, "message": "Record not found", "path": "/attendance/...", "timestamp": "..." }`
- Every answer carries an `X-Response-Time` header, e.g. `12ms`.

| Status | When |
| --- | --- |
| 400 | invalid body (messages joined with `; `), a malformed id, or a bad `?date=` |
| 401 | no token, a token signed with another secret, or an expired token |
| 403 | the role may not call the route, or a parent asks for someone else's child |
| 404 | no record with that id, no child with that QR code |
| 502 | children-service answered with an unexpected error |
| 503 | children-service did not answer in time (`CHILDREN_SERVICE_TIMEOUT_MS`); or `/health`: MongoDB is down |

**A record**

`childId` (the child's `_id` in children-service), `date`, `status` (`present` or `absent`),
`checkInTime` and `checkOutTime` (default `null`), plus `createdAt` and `updatedAt`.
`childId`, `date` and `status` are required to create one; `PATCH` accepts any of these fields.

## Live attendance feed (WebSocket)

After every check-in or check-out the service sends an `attendance:update` event with the
same body as the scan answer. Admins and teachers receive every update; a parent receives
only their own child's.

```js
import { io } from 'socket.io-client';

const socket = io('http://localhost:4004', { auth: { token } }); // the login token
socket.on('attendance:update', (update) => {
  console.log(update.action, update.child.name, update.attendance);
});
```

A connection without a valid token is closed straight away.

## Environment variables

Copy `.env.example` to `.env` and fill in real values. `.env` is never committed.

| Name | What it is |
| --- | --- |
| `PORT` | port to listen on (default `4004`) |
| `MONGO_URI` | MongoDB Atlas connection string for this service's own database |
| `CHILDREN_SERVICE_URL` | where children-service runs, e.g. `http://localhost:4003` |
| `CHILDREN_SERVICE_TIMEOUT_MS` | optional, how long a scan waits for children-service (default `5000`; use `60000` on Render's free plan, where a sleeping service takes up to a minute to wake) |
| `JWT_SECRET` | must be exactly the same secret as auth-service's `JWT_SECRET`; the service will not start without it |
| `FRONTEND_ORIGIN` | websites allowed to call this service from a browser (HTTP and the live feed), comma separated (default `http://localhost:3000`) |

## Run it

children-service must be running too, because the scan asks it for the child.

```bash
cd services/attendance-service
npm install
cp .env.example .env        # Windows PowerShell: copy .env.example .env
# edit .env: MONGO_URI, JWT_SECRET (and FRONTEND_ORIGIN when deployed)
npm run start:dev           # http://localhost:4004, restarts on every save
```

Production build:

```bash
npm run build
npm run start:prod          # runs dist/main.js
```

Check it is up: open `http://localhost:4004/health`, which should show `{"status":"ok"}`.

To try the routes by hand, `attendance.http` has ready-made requests for the VS Code
REST Client extension. Paste a token from auth-service's login into its `@token` line.

## Tests

```bash
npm test             # unit tests (Vitest)
npm run test:e2e     # end-to-end tests over HTTP and socket.io
npm run lint         # oxlint
npm run build        # TypeScript compile
```

The end-to-end tests use an in-memory fake database, a test-only JWT secret and a small
fake children-service that answers real HTTP requests (`test/helpers/`), so they need no
`.env`, no MongoDB and no other service running.

## How a request is handled

```
Request
  -> RequestLoggerMiddleware  logs "POST /attendance/scan 200 84ms" once answered
  -> @Role(...)               JwtAuthGuard checks the login token, RolesGuard the role
  -> TimingInterceptor        adds X-Response-Time
  -> ValidationPipe / ParseObjectIdPipe / ParseDayPipe
  -> AttendanceController -> AttendanceService -> MongoDB
                                   |-> ChildrenClient -> children-service (HTTP)
                                   '-> AttendanceGateway -> socket.io clients
Any error -> HttpErrorFilter -> { statusCode, message, path, timestamp }
```

`@Role('admin', 'teacher')` is this service's custom decorator: it applies the login guard
and the roles guard together, so a route cannot get a role list without the login check.
The guards in `src/common/auth/` are copies of the team's shared guards in
`services/_shared-auth`; the only change is that relative imports end in `.js`, which this
ES-module project needs.

## Folder layout

```
src/
  main.ts                    starts the app
  configure-app.ts           validation, CORS from FRONTEND_ORIGIN, live feed CORS
  app.module.ts              config, MongoDB, JWT, modules
  attendance/                controller, service, schema, DTOs, live feed gateway
  children-client/           HTTP calls to children-service
  health/                    GET /health
  common/
    auth/                    JwtAuthGuard, RolesGuard, @Roles, @Role, @CurrentUser
    pipes/                   ParseObjectIdPipe, ParseDayPipe
    filters/                 HttpErrorFilter
    interceptors/            TimingInterceptor
    middleware/              RequestLoggerMiddleware
    cors.ts                  FRONTEND_ORIGIN parsing
test/                        end-to-end tests and their fakes
```
