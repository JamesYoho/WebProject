import { escapeHtml, errorText } from '../ui';
import { apiGetLobby, apiKick, apiStart, apiJoinTeam, apiJoinNewTeam, apiLeaveTeam } from '../api';
import { getCurrentUser } from '../auth';
import { navigateTo, isScreenActive } from '../main';
import { LobbyState, Participant } from '../types';

let lobbyPollTimer: number | null = null;

export function stopLobbyPolling(): void {
    if (lobbyPollTimer !== null) {
        window.clearInterval(lobbyPollTimer);
        lobbyPollTimer = null;
    }
}

export async function renderLobby(container: HTMLElement, matchId: number): Promise<void> {
    stopLobbyPolling();

    const user = getCurrentUser();
    if (!user) {
        navigateTo('home');
        return;
    }

    if (user.role.toLowerCase() === 'moderator') {
        navigateTo('moderator');
        return;
    }

    // Stored outside refreshLobby() so the 2-second poll doesn't wipe the host's selection
    let selectedDifficulty = 1;
    let selectedDrawTime = 10;
    let renderedHostControls: boolean | null = null;
    let lastTeamsHtml = '';
    let refreshSeq = 0;
    let teamActionPending = false;

    function setError(message: string): void {
        const errEl = document.getElementById('lobby-error');
        if (errEl) errEl.textContent = message;
    }

    function renderMemberRow(p: Participant, ownerId: number | undefined, showHostControls: boolean): string {
        const isMe = p.userId === user!.id;
        const canKick = showHostControls && !isMe;
        return `
            <li class="list-group-item bg-dark text-light border-secondary d-flex justify-content-between align-items-center py-2">
                <div>
                    <strong>${escapeHtml(p.username)}</strong>
                    ${isMe ? '<span class="badge bg-info text-dark ms-2">You</span>' : ''}
                    ${p.userId === ownerId ? '<span class="badge bg-warning text-dark ms-2">Host</span>' : ''}
                </div>
                <div class="d-flex align-items-center gap-2">
                    ${p.teamId === null ? '<span class="badge bg-secondary">No Team</span>' : ''}
                    ${canKick ? `<button class="btn btn-sm btn-outline-danger kick-btn" data-user-id="${p.userId}">Kick</button>` : ''}
                </div>
            </li>
        `;
    }

    function buildTeamsHtml(lobby: LobbyState, showHostControls: boolean): string {
        const isLobby = lobby.match.status === 'lobby';
        const teamsMap = new Map<number, Participant[]>();
        const unassigned: Participant[] = [];

        for (const p of lobby.participants) {
            if (p.teamId === null) {
                unassigned.push(p);
            } else {
                const list = teamsMap.get(p.teamId) ?? [];
                list.push(p);
                teamsMap.set(p.teamId, list);
            }
        }

        const sortedTeams = Array.from(teamsMap.entries()).sort((a, b) => a[0] - b[0]);
        const me = lobby.participants.find(p => p.userId === user!.id);
        const myTeamId = me?.teamId ?? null;
        const myTeamSize = myTeamId !== null ? (teamsMap.get(myTeamId)?.length ?? 0) : 0;
        const canCreateNewTeam = isLobby && (myTeamId === null || myTeamSize >= 2);

        const statusBanner = isLobby ? (
            myTeamId === null
                ? `<div class="alert alert-warning py-2 px-3 small mb-3">You are not on a team yet. Pick an open team or start a new one.</div>`
                : `<div class="d-flex justify-content-between align-items-center bg-black bg-opacity-25 border border-secondary rounded px-3 py-2 mb-3 small">
                       <span>Your Team: <strong class="text-info">Team ${myTeamId}</strong> (${myTeamSize}/2)</span>
                       <button class="btn btn-sm btn-outline-warning leave-team-btn">Leave Team</button>
                   </div>`
        ) : '';

        const teamCards = sortedTeams.map(([tid, members]) => {
            const isMyTeam = tid === myTeamId;
            const isOpen = members.length < 2;
            const actionHtml = !isLobby ? '' : isMyTeam
                ? `<button class="btn btn-sm btn-outline-warning leave-team-btn">Leave</button>`
                : isOpen
                    ? `<button class="btn btn-sm btn-outline-info join-team-btn" data-team-id="${tid}">Join</button>`
                    : `<span class="badge bg-secondary">Full</span>`;

            return `
                <div class="border ${isMyTeam ? 'border-info' : 'border-secondary'} rounded mb-2 overflow-hidden">
                    <div class="d-flex justify-content-between align-items-center px-3 py-2 bg-black bg-opacity-25 border-bottom border-secondary">
                        <span class="fw-bold small">
                            Team ${tid} <span class="text-secondary fw-normal">(${members.length}/2)</span>
                        </span>
                        ${actionHtml}
                    </div>
                    <ul class="list-group list-group-flush">
                        ${members.map(m => renderMemberRow(m, lobby.match.ownerId, showHostControls)).join('')}
                    </ul>
                </div>
            `;
        }).join('');

        const unassignedSection = unassigned.length > 0 ? `
            <div class="mt-3">
                <h6 class="text-secondary small text-uppercase fw-bold mb-2">Unassigned (${unassigned.length})</h6>
                <ul class="list-group">
                    ${unassigned.map(p => renderMemberRow(p, lobby.match.ownerId, showHostControls)).join('')}
                </ul>
            </div>
        ` : '';

        return `
            ${statusBanner}
            <div class="d-flex justify-content-between align-items-center mb-2">
                <h6 class="text-secondary m-0">Teams (${sortedTeams.length}) · Players (${lobby.participants.length})</h6>
                ${canCreateNewTeam ? '<button id="new-team-btn" class="btn btn-sm btn-outline-light">+ Join New Team</button>' : ''}
            </div>
            ${teamCards || '<p class="text-secondary small mb-2">No active teams yet. Start a new team to join.</p>'}
            ${unassignedSection}
        `;
    }

    function renderShell(lobby: LobbyState, showHostControls: boolean): void {
        const hostControlsHtml = showHostControls ? `
            <div class="mt-4 pt-3 border-bottom border-secondary">
                <h6 class="text-secondary text-uppercase small fw-bold mb-3">Host Settings</h6>
                <div class="d-flex gap-3 mb-3">
                    <div class="w-50">
                        <label class="form-label small text-secondary mb-1">Clue Difficulty</label>
                        <select id="setting-difficulty" class="form-select bg-dark text-light border-secondary">
                            <option value="1" ${selectedDifficulty === 1 ? 'selected' : ''}>Easy</option>
                            <option value="2" ${selectedDifficulty === 2 ? 'selected' : ''}>Medium</option>
                            <option value="3" ${selectedDifficulty === 3 ? 'selected' : ''}>Hard</option>
                        </select>
                    </div>
                    <div class="w-50">
                        <label class="form-label small text-secondary mb-1">Time per Drawing</label>
                        <select id="setting-time" class="form-select bg-dark text-light border-secondary">
                            <option value="10" ${selectedDrawTime === 10 ? 'selected' : ''}>10 Seconds</option>
                            <option value="15" ${selectedDrawTime === 15 ? 'selected' : ''}>15 Seconds</option>
                            <option value="20" ${selectedDrawTime === 20 ? 'selected' : ''}>20 Seconds</option>
                            <option value="30" ${selectedDrawTime === 30 ? 'selected' : ''}>30 Seconds</option>
                        </select>
                    </div>
                </div>
            </div>
        ` : ``;

        const startDisplay = showHostControls ? `
            <div class="mt-4 pt-3 border-top border-secondary">
                <button id="start-game-btn" class="btn w-100 fw-bold py-2" style="background-color: #dc3545; color: white; border: none;">
                    Start Game
                </button>
                <p id="start-hint" class="text-secondary small text-center mt-2 mb-0"></p>
            </div>
        ` : `
            <p class="text-center text-secondary mt-3 mb-0">Waiting for host to start the game...</p>
        `;

        container.innerHTML = `
            <div class="card bg-dark text-light border-secondary p-4 mx-auto" style="max-width: 520px;">
                <div class="d-flex justify-content-between align-items-center mb-3">
                    <h3 class="m-0">Room Code: <span id="lobby-room-code" class="text-warning fw-bold">${escapeHtml(lobby.match.roomCode)}</span></h3>
                    <button id="leave-lobby-btn" class="btn btn-sm btn-outline-secondary">Leave Lobby</button>
                </div>
                ${hostControlsHtml}
                <p id="lobby-error" class="text-danger small m-0 mb-2"></p>
                <div id="teams-container" class="mb-2"></div>
                ${startDisplay}
            </div>
        `;

        document.getElementById('leave-lobby-btn')?.addEventListener('click', () => {
            stopLobbyPolling();
            navigateTo('home');
        });

        if (showHostControls) {
            const diffSelect = document.getElementById('setting-difficulty') as HTMLSelectElement | null;
            const timeSelect = document.getElementById('setting-time') as HTMLSelectElement | null;

            diffSelect?.addEventListener('change', () => {
                selectedDifficulty = Number(diffSelect.value);
                // Snap to recommended time for that difficulty
                if (selectedDifficulty === 1) selectedDrawTime = 10;
                if (selectedDifficulty === 2) selectedDrawTime = 15;
                if (selectedDifficulty === 3) selectedDrawTime = 20;
                if (timeSelect) timeSelect.value = String(selectedDrawTime);
            });

            timeSelect?.addEventListener('change', () => {
                selectedDrawTime = Number(timeSelect.value);
            });

            document.getElementById('start-game-btn')?.addEventListener('click', async () => {
                setError('');
                try {
                    await apiStart(matchId, selectedDifficulty, selectedDrawTime);
                    stopLobbyPolling();
                    navigateTo('draw');
                } catch (error) {
                    setError(errorText(error));
                }
            });
        }

        document.getElementById('teams-container')?.addEventListener('click', async (event) => {
            const target = event.target as HTMLElement;

            const kickBtn = target.closest('.kick-btn') as HTMLElement | null;
            if (kickBtn) {
                const targetUserId = Number(kickBtn.dataset.userId);
                setError('');
                try {
                    await apiKick(matchId, targetUserId);
                    await refreshLobby();
                } catch (error) {
                    setError(errorText(error));
                }
                return;
            }

            if (teamActionPending) return;

            const joinBtn = target.closest('.join-team-btn') as HTMLElement | null;
            const leaveTeamBtn = target.closest('.leave-team-btn') as HTMLElement | null;
            const newTeamBtn = target.closest('#new-team-btn') as HTMLElement | null;

            if (!joinBtn && !leaveTeamBtn && !newTeamBtn) return;

            teamActionPending = true;
            setError('');
            try {
                let updatedLobby: LobbyState;
                if (joinBtn) {
                    updatedLobby = await apiJoinTeam(matchId, Number(joinBtn.dataset.teamId));
                } else if (newTeamBtn) {
                    updatedLobby = await apiJoinNewTeam(matchId);
                } else {
                    updatedLobby = await apiLeaveTeam(matchId);
                }
                refreshSeq++;
                applyLobbyState(updatedLobby);
            } catch (error) {
                setError(errorText(error));
                void refreshLobby();
            } finally {
                teamActionPending = false;
            }
        });

        renderedHostControls = showHostControls;
        lastTeamsHtml = '';
    }

    function applyLobbyState(lobby: LobbyState): void {
        const phase = lobby.playerState?.phase;

        if (phase === 'drawing') {
            stopLobbyPolling();
            navigateTo('draw');
            return;
        }
        if (phase === 'waiting_draw' || phase === 'guessing' || phase === 'waiting_guess') {
            stopLobbyPolling();
            navigateTo('guess');
            return;
        }
        if (phase === 'results') {
            stopLobbyPolling();
            navigateTo('scorecard');
            return;
        }

        const isHost = lobby.match.ownerId === user!.id;
        const showHostControls = isHost && lobby.match.status === 'lobby';

        // Only build the outer DOM once (or if host/lobby status changes) so polling
        // never destroys open <select> dropdowns or active UI controls.
        if (renderedHostControls !== showHostControls) {
            renderShell(lobby, showHostControls);
        }

        const roomCodeEl = document.getElementById('lobby-room-code');
        if (roomCodeEl && roomCodeEl.textContent !== lobby.match.roomCode) {
            roomCodeEl.textContent = lobby.match.roomCode;
        }

        const teamsHtml = buildTeamsHtml(lobby, showHostControls);
        const teamsContainerEl = document.getElementById('teams-container');
        if (teamsContainerEl && lastTeamsHtml !== teamsHtml) {
            teamsContainerEl.innerHTML = teamsHtml;
            lastTeamsHtml = teamsHtml;
        }

        const startHintEl = document.getElementById('start-hint');
        if (startHintEl) {
            const teamSizes = new Map<number, number>();
            let hasUnassigned = false;
            for (const p of lobby.participants) {
                if (p.teamId === null) {
                    hasUnassigned = true;
                } else {
                    teamSizes.set(p.teamId, (teamSizes.get(p.teamId) ?? 0) + 1);
                }
            }
            const allTeamsFull = teamSizes.size > 0 && Array.from(teamSizes.values()).every(count => count === 2);
            startHintEl.textContent = (!hasUnassigned && allTeamsFull)
                ? ''
                : 'Every player must be on a 2-player team to start.';
        }
    }

    async function refreshLobby(): Promise<void> {
        if (!isScreenActive('lobby') || !document.body.contains(container)) {
            stopLobbyPolling();
            return;
        }

        const seq = ++refreshSeq;

        try {
            const lobby: LobbyState = await apiGetLobby(matchId);

            if (seq !== refreshSeq || !isScreenActive('lobby') || !document.body.contains(container)) {
                return;
            }

            applyLobbyState(lobby);

        } catch (error) {
            if (!isScreenActive('lobby') || !document.body.contains(container)) {
                stopLobbyPolling();
                return;
            }
            stopLobbyPolling();
            alert(errorText(error));
            navigateTo('home');
        }
    }

    await refreshLobby();
    lobbyPollTimer = window.setInterval(refreshLobby, 2000);
}