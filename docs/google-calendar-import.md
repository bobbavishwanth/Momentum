# Google Calendar import

Import copies timed events from the selected Google account’s primary calendar into the current Momentum account. Each import covers the requested calendar date range, up to 62 days. It copies the event title and times. Events crossing the range boundary keep their original times. All-day, cancelled, malformed, and over-24-hour events count as skipped. Existing copies also count as skipped, and retain any changes you made in Momentum. Deleting a copy allows you to import it again. Repeating Google events are imported as individual occurrences. An import is a one-time copy.

## Server configuration

1. Enable the Google Calendar API in your Google Cloud project. Set up the OAuth consent screen and add the Google account as a test user if the project is in testing.
2. Create a **Web application** OAuth client. Register `PUBLIC_ORIGIN/api/v1/google-calendar/callback` as an authorized redirect URI, substituting the exact frontend origin. For example, use `http://localhost:3000/api/v1/google-calendar/callback` for the default local setup.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the backend environment. Docker Compose reads them from the local, untracked `.env`. On Vercel, set both on the API project. Keep the client secret out of frontend configuration and version control.

The OAuth client requests [read-only access to events on owned calendars](https://developers.google.com/workspace/calendar/api/auth), and the import fetches the primary calendar only. The [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) subject lets Momentum detect repeat imports across changes to an account’s email address. The OAuth flow requests online access. Momentum uses the access token only in memory during the import. The callback authorization code is delivered in a query parameter. Configure request logging at the application host and any proxy to redact or omit callback query strings.

## API

| Method and path | Contract |
| --- | --- |
| `GET /api/v1/google-calendar/status` | The signed-in workspace receives `{"configured":true}` or `{"configured":false}` depending on backend settings. |
| `POST /api/v1/google-calendar/start` | A signed-in same-origin request with `{"start_at":"…","end_at":"…"}` receives `{"authorization_url":"…"}`. Both inputs are ISO timestamps with offsets. Keep the browser cookie issued by the response and navigate to the URL. |
| `GET /api/v1/google-calendar/callback` | Google returns the browser to this endpoint. Google must return within the 10-minute authorization window. The original Momentum session must still be valid. The callback redirects to `/calendar?google_import=success&imported=N&skipped=N` or `/calendar?google_import=error`. |
| `GET /api/v1/time-blocks/conflicts` | The signed-in workspace supplies `start_at` and `end_at` with offsets and an optional `exclude_id`. The response lists its overlapping blocks. Adjacent blocks are allowed. Saves remain allowed when overlaps exist. |

Time-block responses include a nullable `color` field. Set it to a six-digit hex color such as `#1A56DB`, or send `null` to clear a custom color.
