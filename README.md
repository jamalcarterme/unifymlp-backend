# UNIFY MLP backend
`npm install`, `cp .env.example .env`, `npm run dev`. Deploy: build `npm install && npm run build`, start `npm start`.
FRONTEND_URL takes a comma-separated list; the first is used for payment redirects.

Plans: log in as admin, open /admin/settings and enter JSON, e.g. [{"id":"a","name":"Name","price":YOUR_PRICE,"credits":YOUR_CREDITS}] with your own numbers.

Not done: EROQ generation and webhook (src/services/music.ts needs EROQ's API docs), file/audio storage (only extracted text is kept),
refresh tokens, Redis queues/cache, subscriptions with expiry, activity and audit logs, university management, playlist editing, tests, OpenAPI.
The free song is not consumed while music is unconnected. Uploads are processed inside the request.

Data is stored in the `unifymlp` database (override with MONGODB_DB). The admin account is created at startup from ADMIN_EMAIL and ADMIN_PASSWORD.
