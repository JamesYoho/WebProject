# Blitz Pictionary — Project Documentation

## 1. Application Summary: Purpose, Audience, and Unique Features

**Purpose:** Blitz Pictionary is a fast-paced, browser-based multiplayer drawing and guessing game designed for teams of two. Players join a shared room using a 4-letter code, pair up into teams, race against a countdown timer to sketch a series of prompts on a responsive canvas, and then try to guess their teammate's drawings before comparing scores on a match-wide leaderboard.

**Audience:** The application is built for casual gamers, friends, classmates, and party groups looking for a lightweight, zero-install multiplayer game that works equally well on mobile phones and desktop browsers.

**Unique Features:**
- **Simultaneous 2-Player Team Rounds:** Instead of taking turns one drawer at a time, both teammates draw different non-overlapping prompt sets concurrently and then swap drawings to guess, keeping every player engaged throughout the match.
- **Flexible Lobby & Team Management:** Joining players enter unassigned and can freely join any open team slot, start a new team, or leave a team without leaving the lobby, while the host configures clue difficulty (Easy, Medium, Hard) and round time limits (10–30 seconds) or kicks disruptive players.
- **Mobile-First Pointer Canvas:** Drawing uses unified Pointer Events with coordinate scaling, `touch-action: none`, and pointer capture so finger, stylus, and mouse strokes render accurately without accidental page scrolling.
- **Gated Progression & Interactive Scorecard:** Players wait cleanly between drawing and guessing phases, unlock team results as soon as their pair finishes, view the full multi-team leaderboard and round-by-round drawings once all teams finish, and launch one-click rematches.
- **Dedicated Moderator Word Bank:** Moderators have a separate dashboard to add, edit, categorize by difficulty, and remove words from the global prompt bank.

---

## 2. Team Member Contributions & AI Assistance

> *Fill in each team member's name, the features they owned, and where AI tools were used to assist development.*

- **[Team Member 1]:** *[List features implemented, e.g., backend models/routes, authentication, game loop. Note which parts used AI assistance.]*
- **[Team Member 2]:** *[List features implemented, e.g., frontend screens, drawing canvas, responsive UI styling. Note which parts used AI assistance.]*
- **[Team Member 3]:** *[List features implemented, e.g., lobby/team management, scorecard, testing, deployment. Note which parts used AI assistance.]*

---

## 3. Weekly Hours Worked

> *Update the week columns and totals with each member's actual hours.*

| Team Member | Oct 11-17 | Oct 18-24 | Oct 25-31 | Nov 1-7 | Nov 8-14 | Nov 15-21 | Nov 22-28 | Nov 29-Dec 5 | Dec 6-12 | Dec 13-14| Total |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| James | 0.5 | 0 | 0 | 4 |  0 | 0 | 0 | 0 | 4 | 2 | **0** |
| Cole | 0.5 | 0 | 0 |  |  0 | 0 | 0 | 0 | 0 | 0 | **0** |
| Tim | 0.5 | 0 | 0 | 0 |  0 | 0 | 0 | 0 | 0 | 0 | **0** |

---

## 4. Implementation Details & Architectural Rationale

The application uses a **Flask + SQLAlchemy (SQLite in WAL mode)** backend with a **TypeScript + Vite** frontend (`frontend/dist` served by Flask). Keeping game rules and progression authoritative on the server ensures consistent state across clients and browsers.

- **Authentication & Roles (`routes_auth.py`, `auth.ts`):** Users register/log in with hashed passwords (`werkzeug.security`), `HttpOnly` cookie sessions, and a custom `X-Pictionary-Request` header guard on mutations. Server-side roles cleanly isolate `player` and `moderator` permissions.
- **Lobby, Team Switching & Host Controls (`routes_game.py`, `renderLobby.ts`):** Hosts create 4-letter room codes starting on Team 1, while joining players enter unassigned and use `POST` / `DELETE /api/match/<id>/team` to join open teams, create new teams, or leave a team. On the client, separating initial shell rendering from 2-second polling updates keeps live player updates from closing the host's difficulty/timer `<select>` dropdowns.
- **Prompt Assignment & Drawing Canvas (`renderDrawPhase.ts`, `canvas.ts`):** Starting a match verifies all players are in 2-player teams, samples prompts by difficulty, and splits `prompt_ids` in half per team so teammates draw distinct words. The canvas scales viewport pointer coordinates to internal canvas pixels for accurate drawing on mobile and desktop.
- **Phase Gating, Guessing & Scorecard (`renderGuessPhase.ts`, `renderScorecard.ts`):** `compute_player_state()` derives each player's phase (`lobby`, `drawing`, `waiting_draw`, `guessing`, `waiting_guess`, `results`) from database records, allowing safe page refreshes. Guess grading runs server-side, and finished matches unlock a leaderboard and one-click rematches (`match_rematches`).
- **Moderator Word Bank (`renderModerator.ts`):** Moderators manage the global prompt pool (`GET`/`PUT /api/words`) with server-side validation, deduplication, and difficulty tiers (`1`–`3`).

---

## 5. Group Appraisal

> *Complete each subsection with your group's reflections before final submission.*

### a. What went well?
- *[Example: Dividing work cleanly between the Flask API and TypeScript screen modules allowed parallel progress, and SQLite + Vite made local testing and deployment straightforward.]*

### b. What unexpected challenges did you encounter?
- *[Example: Handling asynchronous team state transitions and preventing periodic 2-second lobby polling from closing open host settings `<select>` dropdowns or causing race conditions during team switching.]*

### c. What does the application do well?
- *[Example: Smooth simultaneous drawing/guessing flow, responsive mobile touch canvas, flexible lobby team switching, and clear scorecard/rematch loop.]*

### d. What could use more work?
- *[Add honest reflections on UI polish, edge cases, automated test coverage, or real-time responsiveness.]*

### e. What would future versions include?
- *[Example: WebSockets/SSE to replace polling, brush colors/sizes/undo on the canvas, custom room sizes or larger teams, and spectator mode.]*
