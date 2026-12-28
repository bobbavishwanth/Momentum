# Upgrade an existing Momentum Phase 2–5 folder to Phase 6

This archive contains source code and tests, not your SQLite database, session data, environment secrets, virtual environment or node_modules. The additive database migrations run when FastAPI starts.

1. Stop both development servers using Ctrl+C.
2. Back up your existing source and data (including any SQLite WAL files), before extracting the archive.
3. Download the Phase 6 archive and extract it over the project parent folder, not inside the existing momentum folder. If you have edited source files yourself, review the diff or keep a separate copy before overwriting.
4. Start the backend and then the frontend.

For the original local project path:

```bash
cd ~/Documents/Codex/2026-12-25/new-chat-2
tar --exclude='momentum/frontend/node_modules' --exclude='momentum/frontend/.next' --exclude='momentum/backend/.venv' --exclude='momentum/backend/**/__pycache__' -czf "momentum-backup-$(date +%Y%m%d-%H%M%S).tar.gz" momentum
unzip -o ~/Downloads/momentum-phase-6.zip -d .
cd momentum
./scripts/dev-backend.sh
```

In a second terminal:

```bash
cd ~/Documents/Codex/2026-12-25/new-chat-2/momentum
./scripts/dev-frontend.sh
```

Open http://localhost:3000. If dependencies are missing, follow README.md's fresh-install commands. If the original project's database path differs, preserve its DATABASE_URL and configuration.

If migrating a PostgreSQL deployment, make an appropriate database backup first; PostgreSQL execution has not been tested in this phase.
