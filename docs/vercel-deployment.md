# Vercel deployment setup

Momentum uses two Vercel projects from the same private GitHub repository.

| Project | Root directory | Framework preset |
| --- | --- | --- |
| Momentum API | backend | FastAPI |
| Momentum | frontend | Next.js |

1. Connect a persistent PostgreSQL database (such as a free Neon database) to the API project. Never use the local SQLite database in Vercel, or put database credentials in Git.
2. Set the API project's environment variables:
   - `APP_ENV=production`
   - `DATABASE_URL`: the PostgreSQL connection string supplied by the database provider.
   - `PUBLIC_ORIGIN`: the exact HTTPS production URL of the frontend, with no path.
3. Set the frontend project's `API_URL` to the exact HTTPS base URL of the API project, without a trailing slash. Redeploy after changing it.
4. Verify the migrations completed and the API health check succeeds at `https://<frontend-domain>/api/v1/health`.
5. Test registration, sign-in, creating and editing tasks, subtasks, resources and focus sessions. Confirm persistence after a new deployment.

Use a fresh database; local personal tasks are not uploaded. Keep the deployment access-restricted during testing. The application still needs production authentication hardening (including login throttling and account recovery) before unrestricted public access. A private GitHub repository alone does not make the deployed website private.

For optional Google Calendar import, configure the OAuth redirect and API project variables in [Google Calendar import](google-calendar-import.md).
