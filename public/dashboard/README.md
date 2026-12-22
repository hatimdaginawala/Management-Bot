# 24th Guard Rifles Command Dashboard

A single-page, responsive analytics viewer built with HTML, CSS and vanilla JavaScript. Chart.js is loaded from jsDelivr for charts.

## Open it

Start the existing management bot/server, then visit:

`http://localhost:3000/dashboard/`

The dashboard is served by the existing Express application. No separate frontend build step is required.

## Connect securely

On first open, enter:
- **API base URL**: the origin where the management API is running, for example `http://localhost:3000`.
- **API key**: the value configured as `API_KEY` on the server.

The key is stored in `sessionStorage` for the current browser tab/session only. It is not hard-coded into the frontend, committed to the repository, or written to local storage. Use HTTPS when connecting to a remote server. The browser must be able to reach the API origin and the server's existing CORS policy must allow the dashboard origin.

## Data sources

The viewer reads existing endpoints only:
- `GET /api/statistics/daily`
- `GET /api/statistics/weekly`
- `GET /api/statistics/monthly`
- `GET /api/statistics/members`
- `GET /api/attendance/stats`
- `GET /api/reports?page=1&pageSize=8`

The selected period and date are passed to the corresponding statistics endpoint. The page does not create, update, or delete records. Report generation remains in the existing API and is intentionally not triggered by the viewer.

## Included views

- Period selector and as-of date.
- KPI cards for approved events, attendance, quota outcomes, strikes, leaves and removal requests.
- Event composition and quota outcome charts.
- Top event hosts and attendees.
- Member status, quota category and Roblox rank distributions.
- Recent report archive.
- Responsive navigation and print-friendly export.

## Security notes

The API key is a privileged bearer secret. Do not deploy the dashboard on a public, untrusted origin or share an authenticated browser session. For a public-facing deployment, put the dashboard behind an authenticated server-side session/proxy rather than exposing a shared API key to browsers.

## Discord login

The dashboard now uses Discord OAuth2 instead of asking the browser for an API key or API base URL. See [OAUTH_SETUP.md](./OAUTH_SETUP.md) for the Discord Developer Portal redirect URI and server environment configuration. Sessions are stored server-side in MySQL and expire after seven days.