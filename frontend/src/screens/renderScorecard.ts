import { escapeHtml, errorText } from '../ui';
import { apiGetResults, apiRematch } from '../api';
import { MatchResultsResponse, RoundResult, TeamStanding } from '../types';
import { navigateTo, enterMatch, onScreenLeave, isScreenActive } from '../main';

export async function renderScorecard(container: HTMLElement, matchId: number): Promise<void> {
    let pollTimer: number | null = null;
    let disposed = false;
    let renderedFinal = false;
    let waitingForRematch = false;
    let selectedTeamId: number | null = null;
    let latestData: MatchResultsResponse | null = null;

    const stopPolling = () => {
        if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
        }
    };

    onScreenLeave(() => {
        disposed = true;
        stopPolling();
    });

    function getTeamTabs(data: MatchResultsResponse): TeamStanding[] {
        if (data.allTeamsFinished && data.leaderboard && data.leaderboard.length > 0) {
            return data.leaderboard;
        }
        return [{
            teamId: data.myTeamId ?? 1,
            members: data.myTeamMembers ?? [],
            score: data.myTeamScore ?? 0,
            total: data.myTeamTotal ?? 0,
            rounds: data.rounds ?? []
        }];
    }

    function renderRoundsGrid(rounds: RoundResult[]): string {
        if (rounds.length === 0) {
            return `<p class="text-secondary text-center my-4">No drawings recorded for this team.</p>`;
        }
        return `
            <div class="row g-3">
                ${rounds.map(r => `
                    <div class="col-12 col-md-6">
                        <div class="card bg-black text-light border-secondary h-100 p-3">
                            <img
                                src="${r.imageB64}"
                                alt="${escapeHtml(r.promptWord)}"
                                class="img-fluid rounded border border-secondary bg-white mb-2"
                            />
                            <div class="small">
                                <div><strong>Word:</strong> ${escapeHtml(r.promptWord)}</div>
                                <div><strong>Drawer:</strong> ${escapeHtml(r.drawerUsername)}</div>
                                <div>
                                    <strong>${escapeHtml(r.guesserUsername)} guessed:</strong>
                                    <span class="${r.isCorrect ? 'text-success fw-bold' : 'text-danger'}">
                                        ${escapeHtml(r.guessText)} ${r.isCorrect ? '✓' : '✗'}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }

    function renderSelectedTeamPanel(data: MatchResultsResponse): void {
        const tabs = getTeamTabs(data);
        const activeTeam = tabs.find(t => t.teamId === selectedTeamId) ?? tabs[0];
        if (!activeTeam) return;
        selectedTeamId = activeTeam.teamId;

        container.querySelectorAll<HTMLButtonElement>('.team-tab-btn').forEach(btn => {
            const tid = Number(btn.dataset.teamId);
            const isActive = tid === activeTeam.teamId;
            btn.classList.toggle('btn-danger', isActive);
            btn.classList.toggle('btn-outline-secondary', !isActive);
            btn.classList.toggle('text-light', !isActive);
        });

        const headerEl = document.getElementById('active-team-header');
        const bodyEl = document.getElementById('team-rounds-scroll');
        if (headerEl) {
            const isMine = activeTeam.teamId === data.myTeamId;
            headerEl.innerHTML = `
                <div>
                    <h5 class="m-0">
                        Team ${activeTeam.teamId}${isMine ? ' <span class="badge bg-info text-dark ms-1">You</span>' : ''}
                        <span class="text-danger ms-2">${activeTeam.score} / ${activeTeam.total}</span>
                    </h5>
                    <div class="small text-secondary">${escapeHtml(activeTeam.members.join(' & '))}</div>
                </div>
            `;
        }
        if (bodyEl) {
            bodyEl.innerHTML = renderRoundsGrid(activeTeam.rounds);
            bodyEl.scrollTop = 0;
        }
    }

    function renderView(data: MatchResultsResponse): void {
        latestData = data;
        if (selectedTeamId === null) {
            selectedTeamId = data.myTeamId ?? 1;
        }

        let crossTeamHtml = '';
        if (!data.allTeamsFinished) {
            const waitingList = (data.waitingOnTeams ?? [])
                .map(t => `Team ${t.teamId} (${t.members.join(' & ')})`)
                .join(', ');
            crossTeamHtml = `
                <div class="alert alert-secondary bg-dark text-light border-warning d-flex align-items-center gap-3 mb-4">
                    <div class="spinner-border spinner-border-sm text-warning flex-shrink-0" role="status"></div>
                    <div>
                        <strong>Waiting for other teams to finish (${data.completedTeams}/${data.totalTeams} done)</strong>
                        <div class="small text-secondary">Still playing: ${escapeHtml(waitingList)}</div>
                    </div>
                </div>
            `;
        } else {
            const winners = new Set(data.winningTeamIds ?? []);
            const rowsHtml = (data.leaderboard ?? []).map((team, idx) => {
                const isWinner = winners.has(team.teamId);
                const isMyTeam = team.teamId === data.myTeamId;
                return `
                    <tr class="${isMyTeam ? 'table-active' : ''}">
                        <td class="fw-bold">#${idx + 1}</td>
                        <td>
                            Team ${team.teamId} (${escapeHtml(team.members.join(' & '))})
                            ${isWinner ? '<span class="badge bg-warning text-dark ms-2">Winner</span>' : ''}
                            ${isMyTeam ? '<span class="badge bg-info text-dark ms-1">You</span>' : ''}
                        </td>
                        <td class="text-end fw-bold">${team.score} / ${team.total}</td>
                    </tr>
                `;
            }).join('');

            crossTeamHtml = `
                <div class="card bg-dark text-light border-warning p-3 mb-4">
                    <h4 class="text-warning mb-3 text-center">Final Match Leaderboard</h4>
                    <div class="table-responsive">
                        <table class="table table-dark table-sm align-middle mb-0">
                            <thead>
                                <tr>
                                    <th>Rank</th>
                                    <th>Team</th>
                                    <th class="text-end">Score</th>
                                </tr>
                            </thead>
                            <tbody>${rowsHtml}</tbody>
                        </table>
                    </div>
                </div>
            `;
        }

        const unlockedTabs = getTeamTabs(data);
        const unlockedIds = new Set(unlockedTabs.map(t => t.teamId));

        const unlockedButtonsHtml = unlockedTabs.map(team => {
            const isMine = team.teamId === data.myTeamId;
            return `
                <button
                    type="button"
                    class="btn btn-sm flex-shrink-0 team-tab-btn"
                    data-team-id="${team.teamId}"
                >
                    Team ${team.teamId}${isMine ? ' (You)' : ''} · ${team.score}/${team.total}
                </button>
            `;
        }).join('');

        const lockedButtonsHtml = !data.allTeamsFinished
            ? (data.waitingOnTeams ?? [])
                .filter(t => !unlockedIds.has(t.teamId))
                .map(t => `
                    <button
                        type="button"
                        class="btn btn-sm btn-outline-secondary text-secondary flex-shrink-0"
                        disabled
                        title="Unlocks once all teams finish"
                    >
                        Team ${t.teamId} (Playing…)
                    </button>
                `).join('')
            : '';

        const playAgainBtnHtml = data.allTeamsFinished
            ? `<button id="play-again-btn" class="btn btn-sm ${waitingForRematch ? 'btn-secondary' : 'btn-danger fw-bold'}" ${waitingForRematch ? 'disabled' : ''}>${waitingForRematch ? 'Waiting' : 'Play Again'}</button>`
            : '';

        container.innerHTML = `
            <div class="mx-auto" style="max-width: 820px;">
                ${crossTeamHtml}
                <div class="card bg-dark text-light border-secondary overflow-hidden mb-4">
                    <div class="card-header bg-dark border-secondary p-3">
                        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                            <h4 class="m-0">Drawing Results</h4>
                            <div class="d-flex gap-2">
                                ${playAgainBtnHtml}
                                <button id="back-home-btn" class="btn btn-sm btn-outline-light">Back to Home</button>
                            </div>
                        </div>
                        <p id="rematch-error" class="text-danger small mb-2 d-none"></p>
                        <div class="d-flex flex-nowrap gap-2 overflow-auto pb-1">
                            ${unlockedButtonsHtml}
                            ${lockedButtonsHtml}
                        </div>
                    </div>
                    <div class="px-3 pt-3 pb-2 border-bottom border-secondary" id="active-team-header"></div>
                    <div
                        id="team-rounds-scroll"
                        class="card-body p-3"
                        style="max-height: 460px; overflow-y: auto;"
                    ></div>
                </div>
            </div>
        `;

        container.querySelectorAll<HTMLButtonElement>('.team-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedTeamId = Number(btn.dataset.teamId);
                if (latestData) renderSelectedTeamPanel(latestData);
            });
        });

        document.getElementById('play-again-btn')?.addEventListener('click', async () => {
            const btn = document.getElementById('play-again-btn') as HTMLButtonElement | null;
            const errEl = document.getElementById('rematch-error');

            if (latestData?.isHost) {
                if (btn) btn.disabled = true;
                try {
                    const lobby = await apiRematch(matchId);
                    if (disposed) return;
                    stopPolling();
                    enterMatch(lobby.match.id);
                } catch (error) {
                    if (btn) btn.disabled = false;
                    if (errEl) {
                        errEl.textContent = errorText(error);
                        errEl.classList.remove('d-none');
                    }
                }
                return;
            }

            waitingForRematch = true;
            if (btn) {
                btn.disabled = true;
                btn.textContent = 'Waiting';
                btn.classList.remove('btn-danger', 'fw-bold');
                btn.classList.add('btn-secondary');
            }

            if (latestData?.rematchMatchId) {
                stopPolling();
                enterMatch(latestData.rematchMatchId);
                return;
            }

            try {
                const fresh = await apiGetResults(matchId);
                if (disposed) return;
                latestData = fresh;
                if (fresh.rematchMatchId) {
                    stopPolling();
                    enterMatch(fresh.rematchMatchId);
                }
            } catch {
                // Background poll will continue checking for the rematch
            }
        });

        document.getElementById('back-home-btn')?.addEventListener('click', () => {
            stopPolling();
            navigateTo('home');
        });

        renderSelectedTeamPanel(data);
    }

    async function loadResults(): Promise<void> {
        if (disposed || !isScreenActive('scorecard')) {
            stopPolling();
            return;
        }

        try {
            const data = await apiGetResults(matchId);
            if (disposed) return;

            if (!data.teamReady) {
                container.innerHTML = `
                    <div class="card bg-dark text-light border-secondary p-4 mx-auto text-center" style="max-width: 500px;">
                        <div class="spinner-border text-danger mx-auto mb-3" role="status"></div>
                        <h4>Waiting for ${escapeHtml(data.waitingForTeammate ?? 'your teammate')}</h4>
                        <p class="text-secondary mb-0">Your team's score will appear as soon as both players finish guessing.</p>
                    </div>
                `;
                if (pollTimer === null) pollTimer = window.setInterval(loadResults, 2000);
                return;
            }

            if (data.allTeamsFinished) {
                latestData = data;
                if (!renderedFinal) {
                    renderedFinal = true;
                    renderView(data);
                }

                if (data.rematchMatchId && waitingForRematch) {
                    stopPolling();
                    enterMatch(data.rematchMatchId);
                    return;
                }

                if (data.rematchMatchId || data.isHost) {
                    stopPolling();
                } else if (pollTimer === null) {
                    pollTimer = window.setInterval(loadResults, 2000);
                }
                return;
            }

            if (pollTimer === null) pollTimer = window.setInterval(loadResults, 2000);
            renderView(data);
        } catch (error) {
            stopPolling();
            container.innerHTML = `<div class="alert alert-danger">${escapeHtml(errorText(error))}</div>`;
        }
    }

    await loadResults();
}