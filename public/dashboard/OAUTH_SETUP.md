# Discord OAuth2 dashboard configuration

The dashboard is served from the same Express origin at `/dashboard/`.

## Local environment

Add the following values to the server's private `.env` file:

```env
DISCORD_OAUTH_CLIENT_ID=your_discord_application_client_id
DISCORD_OAUTH_CLIENT_SECRET=your_discord_application_client_secret
DISCORD_OAUTH_REDIRECT_URI=http://localhost:3000/auth/discord/callback
SESSION_SECRET=replace_with_a_long_random_secret
```

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Do not commit the actual `.env` file or share the Client Secret / SESSION_SECRET.

## Discord Developer Portal

1. Open the application used by the 24th Guard Rifles bot.
2. Go to OAuth2 → General.
3. Add this exact redirect URI: `http://localhost:3000/auth/discord/callback`.
4. Copy the application Client Secret into `DISCORD_OAUTH_CLIENT_SECRET`.
5. The Client ID can be the existing `DISCORD_CLIENT_ID`, or set it explicitly using `DISCORD_OAUTH_CLIENT_ID`.

The implementation requests the `identify` and `guilds.members.read` scopes. Guild membership is checked through Discord's current-user guild-member endpoint against the configured `DISCORD_GUILD_ID`. The bot does not need the privileged Guild Members Gateway intent for this dashboard membership check.

## Login and access rules

- Login: `GET /auth/discord`
- OAuth callback: `GET /auth/discord/callback`
- Current identity: `GET /auth/me`
- Logout: `POST /auth/logout`
- Personal dashboard data: `GET /api/dashboard/me`
- Management overview: `GET /api/dashboard/overview` (requires `statistics.view`)
- Reports archive: `GET /api/dashboard/reports` (requires `reports.view`)

Users must be present in the configured Discord guild and have an ACTIVE linked record in the management database. Permissions are resolved from existing active database role assignments. The frontend never chooses the Discord ID for personal data; the backend derives it from the signed session.

The session is an opaque, HttpOnly, SameSite=Lax cookie with a seven-day expiry. Its SHA-256 token hash and identity snapshot are stored server-side in the `dashboard_sessions` MySQL table; the raw token is not stored in the database, localStorage or exposed to JavaScript. Logout revokes the server-side session, and the existing cleanup job deletes expired sessions. `SESSION_SECRET` signs the short-lived OAuth state cookie. HTTPS is required for secure cookies in production. The existing API-key middleware remains in place for the bot's existing API routes; dashboard routes use Discord session authentication.

## Deployment

For a later deployment, change the redirect URI to the exact HTTPS callback URL, update the Discord Developer Portal redirect list, and set the same value in the server environment. Use a new high-entropy SESSION_SECRET in each environment. Never use the localhost redirect URI in production.
