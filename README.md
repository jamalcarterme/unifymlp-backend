# UNIFY MLP backend
`npm install`, `cp .env.example .env`, `npm run dev`. Deploy: build `npm install && npm run build`, start `npm start`.
FRONTEND_URL takes a comma-separated list; the first is used for payment redirects.

Plans: log in as admin, open /admin/settings and enter JSON, e.g. [{"id":"a","name":"Name","price":YOUR_PRICE,"credits":YOUR_CREDITS}] with your own numbers.

Music: set EROQ_API_KEY (eroq_sk_...) and keep credits on the Eroq account. Songs are checked when the app polls and saved as MP3 in MongoDB (GridFS), so watch your database size.

Songs are private until the owner shares them to Discover. A 2 minute song costs 2 credits. The free song is 1 minute only.

Not done: refresh tokens, activity logs, tests.

Data is stored in the `unifymlp` database (override with MONGODB_DB). The admin account is created at startup from ADMIN_EMAIL and ADMIN_PASSWORD.
