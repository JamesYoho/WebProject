# Blitz Pictionary

Blitz Pictionary is a multiplayer browser game for teams of two. Both teammates draw different prompts against the clock, then swap sketches and guess what their partner drew.

## Features

- Host a room and invite players with a four-letter code.
- Create or switch teams in the lobby.
- Choose easy, medium, or hard prompts and set the drawing timer.
- Review each team's guesses and drawings, then compare scores on the leaderboard.
- Add, edit, and remove prompts by difficulty in the moderator dashboard.

## Quick start

Install Python 3.11 or newer and Node.js 22 with npm. Open two terminals in the project root.

### 1. Start the Flask backend

In the first terminal, run these commands in PowerShell.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

On macOS or Linux, use `python3` to create the environment and `.venv/bin/python` for the last two commands.

Flask creates the SQLite database and loads the starter prompts automatically. Leave it running on port 5000.

### 2. Start the Vite frontend

In the second terminal, run the following commands.

```sh
cd frontend
npm ci
npm run dev
```

Open the local URL printed by Vite, usually [http://localhost:5173](http://localhost:5173). Keep both terminals running while you play.

### 3. Play a test match

1. Enter a player name, host a game, and copy the room code.
2. Open the same URL in a private window or another browser so the second player has a separate session.
3. Enter a different name and join with the room code.
4. Join the same team. Every player must be on a team, and each team needs exactly two players.
5. As the host, choose the difficulty and timer, then start the game.

Press `Ctrl+C` in each terminal to stop the servers.
