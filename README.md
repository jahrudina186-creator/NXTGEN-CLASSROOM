# NXTGEN Classroom — Live MCQ Arena (Full Project)

Premium teacher/admin + student live MCQ web app, using React 19 + Vite (frontend), FastAPI + SQLAlchemy (backend), SQLite by default, REST + WebSocket live synchronization. Includes YouTube Live Teaching Presentation Mode and the 100-question Python source bank extracted from the provided `python01.js`.

## Features
- Separate Admin and Student views; student phone view exposes answer choices only (no question statement, answer key, or explanation in websocket/API student payload).
- Teacher admin login with password from environment file (no default hardcoded password should be retained).
- Live session setup: subject, timer seconds (default 45), points per correct answer.
- Teacher selects a question, explains it, then explicitly starts timer. Timer does not auto-start when switching questions.
- Student joins once with name/class/roll, submits A/B/C/D; duplicate answer per question prevented.
- Live WebSocket leaderboards (score, correct/wrong, accuracy, average answer time), student counts, results endpoint.
- Subjects list: Python, English Grammar, Computer, Science, Physics, Chemistry, Mathematics, GK. The supplied seed bank contains Python questions; add question JSON records to `question_bank/python_questions.json` for additional subjects.
- Presentation mode, fullscreen toggle, 16:9 style teaching canvas, answer reveal/explanation and top ranks.
- LAN access: Vite binds 0.0.0.0 and API hostname resolves from page hostname.

## Requirements
- macOS / Windows / Linux
- Python 3.10+
- Node.js 18+ and npm
- Admin laptop and students connected to the same Wi-Fi/LAN for LAN mode

## macOS quick start
1. Unzip the project folder.
2. Edit `backend/.env.example` and set a strong `ADMIN_PASSWORD`; save as `backend/.env`. You may start script once to copy example, then edit `.env` and restart.
3. Start backend: double-click `start-backend.command` (or Terminal: `./start-backend.command`). It installs Python requirements and serves `0.0.0.0:8000`.
4. Start frontend: double-click `start-frontend.command` (or Terminal: `./start-frontend.command`). It installs npm dependencies and serves `0.0.0.0:5173`.
5. Admin laptop open `http://localhost:5173` and choose Admin Panel.
6. To let students on phones join, obtain laptop LAN IP (macOS Wi-Fi commonly: `ipconfig getifaddr en0`). Share `http://LAN-IP:5173` with students. Frontend derives API/WebSocket host from the URL hostname. Allow incoming connections in macOS firewall if prompted.
7. Students use their phone browser, join with their name, and keep tab open.

**Important:** `localhost` on a student's phone refers to the phone, not the teacher laptop. Share the laptop's LAN IP. For students joining over the public internet, deploy the frontend/backend to an internet-accessible host and use HTTPS/WSS; this project does not automatically expose your laptop to the internet.

## Admin teaching workflow
1. Login with `ADMIN_PASSWORD`.
2. Choose subject, timer (45 seconds default), points.
3. Start Live Session.
4. Select a question in Question Bank; the question/code and choices show on the teacher preview.
5. Explain on the YouTube stream, then press **Start 45s Timer**.
6. Students select one option and submit.
7. Reveal Answer to show correct option and explanation; Next Question is teacher-controlled.
8. Open **YouTube Teaching Mode** for a clean share layout; Full Screen button can expand it.
9. End Live Session when complete.

## Question bank JSON schema
Each object is compatible with the supplied bank format: `id`, `subject`, `classId`, `section`, `rapidFire`, `text`, `options` (4 values), `correct` (0-based index), `explanation`. Current seed includes 100 Python MCQs from provided source.

## API / diagnostics
- Health: `GET http://localhost:8000/api/health`
- API docs: `http://localhost:8000/docs`
- WebSocket: `/ws`
- Database default: `backend/nxtgen_live.db` (SQLite file; created at first launch)
- PostgreSQL: set `DATABASE_URL=postgresql+psycopg://...` in backend `.env` and install `psycopg[binary]` (not included in default requirements).

## Security notes / scope
- Set a strong `ADMIN_PASSWORD` in `.env`; keep `.env` private and do not commit it.
- Admin token is session-scoped in browser session storage. The admin password/login endpoint and question-management APIs should be exposed only over trusted network/HTTPS for production.
- Student name is used as the identity key in the MVP; use distinct names within a class. For production, add student accounts/unique roll-based identity, stronger auth, TLS, rate limits, and session partitioning.
- SQLite baseline uses one active live session in app memory (single teacher/admin session per server process). Restarting backend resets active live state; persisted student and answer rows remain in SQLite.
