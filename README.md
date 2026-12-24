# CS425 Team Project

> Project name: www nursery

## Team

| # | Name | GitHub username | NestJS microservices | Real-time feature |
|---|------|-----------------|----------------------|-------------------|
| 1 | Shahd Eldaly | seldaly | `registration-service` (4011), `notifications-service` (4012); also maintains the shared `users-service` (4002) and `auth-service` (4001) | Live admin alert for new sign-up requests (Server-Sent Events) |
| 2 | Hala Mohammed | H238775 | `children-service` (4003), `attendance-service` (4004) | Live attendance feed (WebSockets) |
| 3 | Ali | Aligaber30 | `meals-service` (4005), `naps-service` (4006) | Live "my child's day" feed for parents (short polling) |
| 4 | Eyad Amgad | eyadamgad25 | `activities-service` (4009), `learning-service` (4010) | Live classroom board with a countdown (HTTP long polling) |
| 5 | Saif | Saif-abubakr | `messaging-service` (4007), `reports-service` (4008) | Webhooks: messaging-service sends signed, retried chat events to reports-service (the parent-teacher chat itself is live in the browser over Socket.IO) |

Shared by the whole team (not counted as anyone's own service): `api-gateway` (4000, the one address the website calls), `auth-service` (4001, login and the token) and `users-service` (4002, every account). Started by Shahd.

## What each member builds

- At least 2 NestJS microservices
- One real-time feature that is different from every teammate's
- Next.js pages using CSR, SSR, SSG and ISR
- All the NestJS building blocks
- Detailed documentation of their own work (in `docs/<your-name>/`)

## Folder structure

```
cs425-team-project/
  services/     one sub-folder per microservice (e.g. services/auth-service)
  frontend/     the Next.js app
  docs/         one sub-folder per member with their documentation
```

## Team rules

1. **Everyone commits their own work** from their own GitHub account. A member with no visible commits cannot get marks.
2. Work on your own branch (`git checkout -b yourname/feature`) and open a pull request into `main`.
3. Never commit `node_modules`, `.env` files, passwords or API keys.
4. Every service and the frontend must be deployed online (for example on Vercel). Put the live URLs below.

## Live URLs

| Part | URL |
|------|-----|
| Frontend | https://wws-nursery.vercel.app |
| API gateway | https://wws-api-gateway.vercel.app |
| auth-service | https://wws-auth-service.vercel.app |
| users-service | https://z-teal-one.vercel.app |
| registration-service | https://wws-registration-service.vercel.app |
| notifications-service | https://wws-notifications-service.vercel.app |
| children-service | https://wws-children-service.vercel.app |
| attendance-service | https://wws-attendance-service.vercel.app |
| meals-service | https://wws-meals-service.vercel.app |
| naps-service | https://wws-naps-service.vercel.app |
| messaging-service | https://wws-messaging-service.vercel.app |
| reports-service | https://wws-reports-service.vercel.app |
| Other services | TBD |

## Also used for CS442

This system is also the one the team tests in the CS442 final project (EP/BVA, Katalon, Selenium, Postman + Jest).
Authentication plus at least two other feature groups are needed for that, so agree early who builds the login service.
