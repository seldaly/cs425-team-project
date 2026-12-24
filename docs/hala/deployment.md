# Deploying children-service and attendance-service on Render

Both services run on Render's free plan, like the rest of the team's services (see `render.yaml`).
Deploy **children-service first**, because attendance-service needs its address.

## Before you start
1. **MongoDB Atlas, Network Access:** Render's free plan has no fixed IP address, so Atlas must
   accept connections from anywhere: *Network Access → Add IP Address → Allow access from anywhere
   (0.0.0.0/0)*. The database user and password still protect the data.
2. **JWT_SECRET:** the same value for every service (auth, users, registration, gateway, children,
   attendance). The value used so far was shown in a chat, so the team should pick a new one for
   the deployed services and all use it.
3. Have your two `MONGO_URI` values ready (database names `children-service` and
   `attendance-service`). Never put them in a file in the repository.

## 1. children-service
Render → **New → Web Service** → connect `seldaly/cs425-team-project`, then:

| Setting | Value |
| --- | --- |
| Name | `wws-children-service` |
| Region | Frankfurt (same as the team) |
| Branch | `main` |
| Root Directory | `services/children-service` |
| Runtime | Node |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm run start:prod` |
| Instance type | Free |
| Health Check Path (Advanced) | `/health` |

Environment variables (Render sets `PORT` by itself):

| Key | Value |
| --- | --- |
| `NODE_VERSION` | `22` |
| `MONGO_URI` | your Atlas URI for the `children-service` database |
| `JWT_SECRET` | the team's shared secret |
| `FRONTEND_ORIGIN` | the live website address, e.g. `https://wws-nursery.vercel.app` (comma separated if more than one) |
| `USERS_SERVICE_URL` | Shahd's users-service address. Switches on the parent check (README section 8) |
| `USERS_SERVICE_TIMEOUT_MS` | `60000` (a sleeping free service needs up to a minute to wake up) |

Wait for **Live**, then open `https://<children-service-url>/health`: it should show `{"status":"ok"}`.

## 2. attendance-service
Same steps, with:

| Setting | Value |
| --- | --- |
| Name | `wws-attendance-service` |
| Root Directory | `services/attendance-service` |

| Key | Value |
| --- | --- |
| `NODE_VERSION` | `22` |
| `MONGO_URI` | your Atlas URI for the `attendance-service` database |
| `JWT_SECRET` | the team's shared secret |
| `FRONTEND_ORIGIN` | the live website address (also used for the live feed) |
| `CHILDREN_SERVICE_URL` | the children-service address from step 1, e.g. `https://wws-children-service.onrender.com` |
| `CHILDREN_SERVICE_TIMEOUT_MS` | `60000` (a sleeping free service needs up to a minute to wake up) |
| `TZ` | not needed any more: the code reads the Cairo clock itself (`src/common/nursery-day.ts`) |

Check `https://<attendance-service-url>/health` → `{"status":"ok"}` and
`https://<attendance-service-url>/attendance/summary` → today's counts.

## 3. Tell Shahd (API Gateway, users-service, frontend)
Send her both addresses. She sets:

| Service | Key | Value |
| --- | --- | --- |
| api-gateway | `CHILDREN_SERVICE_URL` | children-service address |
| api-gateway | `ATTENDANCE_SERVICE_URL` | attendance-service address (not in `render.yaml` yet) |
| users-service | `CHILDREN_SERVICE_URL` | children-service address (users-service asks it before deleting a parent; not in `render.yaml` yet) |
| frontend | `NEXT_PUBLIC_API_URL` | the gateway address; the live feed then also goes through the gateway (`/socket.io`) |

If the team prefers one Blueprint, these two entries can be added to `render.yaml` (the secrets
stay `sync: false`, so Render asks for them and nothing secret is stored in the repository):

```yaml
  - type: web
    name: wws-children-service
    runtime: node
    region: frankfurt
    plan: free
    rootDir: services/children-service
    buildCommand: npm ci --include=dev && npm run build
    startCommand: npm run start:prod
    healthCheckPath: /health
    autoDeploy: true
    envVars:
      - key: NODE_VERSION
        value: "22"
      - key: USERS_SERVICE_TIMEOUT_MS
        value: "60000"
      - key: MONGO_URI
        sync: false
      - key: JWT_SECRET
        sync: false
      - key: FRONTEND_ORIGIN
        sync: false
      - key: USERS_SERVICE_URL
        sync: false

  - type: web
    name: wws-attendance-service
    runtime: node
    region: frankfurt
    plan: free
    rootDir: services/attendance-service
    buildCommand: npm ci --include=dev && npm run build
    startCommand: npm run start:prod
    healthCheckPath: /health
    autoDeploy: true
    envVars:
      - key: NODE_VERSION
        value: "22"
      - key: CHILDREN_SERVICE_TIMEOUT_MS
        value: "60000"
      - key: TZ
        value: Africa/Cairo
      - key: MONGO_URI
        sync: false
      - key: JWT_SECRET
        sync: false
      - key: FRONTEND_ORIGIN
        sync: false
      - key: CHILDREN_SERVICE_URL
        sync: false
```

## 4. Check it works online
1. Log in on the live website as an admin → **Children** → add a child → open its QR card.
2. Log in as a teacher → **QR attendance** → type the child's code → "checked in".
3. Log in as that child's parent (another browser or a private window) → **Attendance**: scan again
   as the teacher, and "picked up at …" appears on the parent's page without a refresh.
4. Delete the test child afterwards.

The first request after about 15 minutes without visitors takes up to a minute (free services
sleep). That is normal on the free plan.

## 5. Fill in the live URLs
Put both addresses in section 9 of [README.md](README.md) and send them to Shahd for the main
`README.md`.
