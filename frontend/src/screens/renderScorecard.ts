import { escapeHtml, errorText } from '../ui';
import { apiGetResults } from '../api';
import { navigateTo, onScreenLeave, isScreenActive } from '../main';

export async function renderScorecard(container: HTMLElement, matchId: number): Promise<void> {
    let pollTimer: number | null = null;
    let disposed = false;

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

    async function loadResults(): Promise<void> {
        if (disposed || !isScreenActive('scorecard')) {
            stopPolling();
            return;
        }

        try {
            const data = await apiGetResults(matchId);
            if (disposed) return;

            // Safety fallback if navigated here before teammate finished guessing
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

            // Cross-team section: either Waiting Banner OR Final Leaderboard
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
                if (pollTimer === null) pollTimer = window.setInterval(loadResults, 2000);
            } else {
                stopPolling();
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

            // Your Team's Round-by-Round Recap
            const roundsHtml = (data.rounds ?? []).map(r => `
                <div class="col-12 col-md-6">
                    <div class="card bg-dark text-light border-secondary h-100 p-3">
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
            `).join('');

            container.innerHTML = `
                <div class="mx-auto" style="max-width: 780px;">
                    ${crossTeamHtml}
                    <div class="card bg-dark text-light border-secondary p-4 mb-4">
                        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                            <div>
                                <h3 class="m-0">Team ${data.myTeamId} Score: <span class="text-danger">${data.myTeamScore} / ${data.myTeamTotal}</span></h3>
                                <p class="small text-secondary m-0">${escapeHtml((data.myTeamMembers ?? []).join(' & '))}</p>
                            </div>
                            <button id="back-home-btn" class="btn btn-outline-light">Back to Home</button>
                        </div>
                        <div class="row g-3">
                            ${roundsHtml}
                        </div>
                    </div>
                </div>
            `;

            document.getElementById('back-home-btn')?.addEventListener('click', () => {
                stopPolling();
                navigateTo('home');
            });
        } catch (error) {
            stopPolling();
            container.innerHTML = `<div class="alert alert-danger">${escapeHtml(errorText(error))}</div>`;
        }
    }

    await loadResults();
}