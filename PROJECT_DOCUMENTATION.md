# Blitz Pictionary — Project Documentation

## 1. Application Summary: Purpose, Audience, and Unique Features

**Purpose:** Blitz Pictionary is a fast-paced, browser-based multiplayer drawing and guessing game designed for teams of two. Players join a shared room using a 4-letter code, pair up into teams, race against a countdown timer to sketch a series of prompts on a responsive canvas, and then try to guess their teammate's drawings before comparing scores on a match-wide leaderboard.

**Audience:** The application is built for casual gamers, friends, classmates, and party groups looking for a lightweight, zero-install multiplayer game that works equally well on mobile phones and desktop browsers.

**Unique Features:**
- **Simultaneous 2-Player Team Rounds:** Instead of taking turns one drawer at a time, both teammates draw different non-overlapping prompt sets concurrently and then swap drawings to guess, keeping every player engaged throughout the match.
- **Flexible Lobby & Team Management:** Joining players enter unassigned and can freely join any open team slot, start a new team, or leave a team without leaving the lobby, while the host configures clue difficulty (Easy, Medium, Hard) and round time limits (10–30 seconds). By allowing the host to set both clue difficulty and time limits, they can precisely control the difficulty of gameplay.
- **Gated Progression & Interactive Scorecard:** Players wait cleanly between drawing and guessing phases (which mitigates the effects of latency) andunlock team results as soon as their pair finishes. They can then view the full multi-team leaderboard and round-by-round drawings once all teams finish.
- **Dedicated Moderator Word Bank:** Moderators have a separate dashboard to add, edit, categorize by difficulty, and remove words from the global prompt bank.

---

## 2. Team Member Contributions & AI Assistance


- **James:** *Designed the inital game concept and the codebase structure. Created all the major game functionality (backend and frontend), this includes the screens for the lobby setup, canvas drawing, guessing, and scoring along with all of the backend neccessary to support those pieces of game functionality (this development was done with AI assistance). I also added the ability to replay a lobby and allowed users to switch teams once they are in a lobby. I also made a few bug fixes and quality of life improvements (with AI assistance).*
- **Cole:** *Implemented admin functionality/differentiation between users, implemented database for words, implemented persistence for words, wrote all words for game. AI was used as a part of database implementation and basic admin functionality, and used to figure out how to have working word persistence.*
- **Tim:** *Improved host lobby design. Removed password requirement for regular users. Added login page for admin users. Brainstormed words to add to database. Project submission.*

---

## 3. Weekly Hours Worked

| Team Member | Oct 11-17 | Oct 18-24 | Oct 25-31 | Nov 1-7 | Nov 8-14 | Nov 15-21 | Nov 22-28 | Nov 29-Dec 5 | Dec 6-12 | Dec 13-14| Total |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| James | 0.5 | 0 | 0 | 4 | 0 | 0 | 0 | 0 | 4 | 4.5 | **13** |
| Cole | 0.5 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 2.5 | 2.5 | **8** |
| Tim | 0.5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2 | 2.5 | **5** |

---

## 4. Implementation Details & Architectural Rationale

The application uses a **Flask + SQLAlchemy (SQLite in WAL mode)** backend with a **TypeScript + Vite** frontend (`frontend/dist` served by Flask). Keeping game rules and progression authoritative on the server ensures consistent state across clients and browsers.

- **Authentication & Roles (`routes_auth.py`, `auth.ts`):** Users enter the app simply by typing a username which allows ease-of-access. Since our app is a simple game, we felt ie unneccessary to require user authentication for standard players. Moderators have a separate login system which does require password authentication.
- **Lobby, Team Switching & Host Controls (`routes_game.py`, `renderLobby.ts`):** Hosts create 4-letter room codes starting on Team 1, while joining players enter unassigned and use `POST` / `DELETE /api/match/<id>/team` to join open teams, create new teams, or leave a team. The host then just presses start once the teams are set.
- **Prompt Assignment & Drawing Canvas (`renderDrawPhase.ts`, `canvas.ts`):** Starting a match verifies all players are in 2-player teams, samples prompts by difficulty, and splits `prompt_ids` in half per team so teammates draw distinct words. The canvas scales pointer coordinates to internal canvas pixels for accurate drawing on mobile and desktop.
- **Phase Gating, Guessing & Scorecard (`renderGuessPhase.ts`, `renderScorecard.ts`):** `compute_player_state()` derives each player's phase (`lobby`, `drawing`, `waiting_draw`, `guessing`, `waiting_guess`, `results`) from database records, allowing safe page refreshes. Guess grading runs server-side, and finished matches unlock a leaderboard and rematches (`match_rematches`).
- **Moderator Word Bank (`renderModerator.ts`):** Moderators manage the global prompt pool (`GET`/`PUT /api/words`) with server-side validation, deduplication, and difficulty tiers (`1`–`3`).

## 5. Group Appraisal

### a. What went well?
- The canvas drawing functionality was easier to implement than we expected and it seems to work quite well.
- We also anticipated there being more issues with delay between different devices, but due to the nature of the game, even a couple seconds of delay between two devices does not significnatly impact gameplay.

### b. What unexpected challenges did you encounter?
- It was more complicated than expected to figure out a way to get multiple players playing form different devices. In theory this should have been relatively simple, but because of the schools firewall, we ended up having to run a cloudflare tunnel in order to test the app from multiple devices at once (which was also neccessary for the in class demo).

- We used to allow users to to move on to thr next drawing if they finished any drawing before the timer ran out. This became a problem because users would hit the button after finishing their drawing, but if they pressed the button just as they ran out of time, they would end up skipping an entire drawing. To avoid this issue, we decided to get rid of the ability to skip to the next drawing early. Since the time limit per drawing is always short, we decided it was worth the tradeoff to make users wait a few seconds instead of running the risk that they skipped drawing an entire clue. 

### c. What does the application do well?
- The basic game mechanic of quickly creating a bunch of drawings and then immeadiately getting to guess your teammates drawings is fun and replayable (as long as the word bank is big enough). It is easy and fast to set up a game and the gameplay is straightforward but still fun.

### d. What could use more work?
- We don't have any sort of game history or friend system built into the app. For a game like this, it would be a nice feature to see if your friends are online, or to be able to join a friends lobby just by clicking a button (instead of typing in the code).

- The scoring system could use some improvement because right now there is no tie-breaker when multiple teams get the same number of guesses correct. IF the latency between devices could be reduced, then it may be possible to have a tiebreaker based on guessing speed which would be an upgrade from the current system.

### e. What would future versions include?
- A nice feature to add would be multiple correct answers to some clues, so instead of having to guess the clue exactly, minor variations from the clue would also be acceepted. For example, if the clue was swordfighting, it would be nice if swordplay and swordfight were also considered correct answers. This would either have to be hardcoded in the backend/database or some sort of small AI model would need to included to determine the correctness of an answer as the user makes their guess.

- It would also be nice to have more than one gameplay mode. One twist could be that all players start the game by entering 5 words, and then these words get randomly shuffled around to all the players in the lobby for the following round. This would rely on the idea that players wouldn't choose impossible words because they would risk having those words then assigned to thier own team, but the idea may need to be tweaked if that assumption proves to be false in most cases.
