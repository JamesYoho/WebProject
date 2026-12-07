import { escapeHtml, errorText } from '../ui';
import { apiGetDrawings, apiGetLobby, apiSubmitGuesses } from '../api';
import { navigateTo, onScreenLeave, isScreenActive } from '../main';

export async function renderGuessPhase(container: HTMLElement, matchId: number): Promise<void> {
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

    function showWaiting(title: string, subtitle: string): void {
        container.innerHTML = `
            <div class="card bg-dark text-light border-secondary p-4 mx-auto text-center" style="max-width: 500px;">
                <div class="spinner-border text-danger mx-auto mb-3" role="status"></div>
                <h4 class="mb-2">${escapeHtml(title)}</h4>
                <p class="text-secondary mb-0">${escapeHtml(subtitle)}</p>
            </div>
        `;
    }

    function waitForTeammateGuesses(teammateName: string): void {
        showWaiting(
            'Guesses Submitted!',
            `Waiting for ${teammateName} to finish guessing your drawings...`
        );
        stopPolling();
        pollTimer = window.setInterval(async () => {
            if (disposed || !isScreenActive('guess')) {
                stopPolling();
                return;
            }
            try {
                const lobby = await apiGetLobby(matchId);
                if (lobby.playerState?.phase === 'results') {
                    stopPolling();
                    navigateTo('scorecard');
                }
            } catch {
                // Keep polling on transient network blips
            }
        }, 1500);
    }

    function renderGuessForm(drawerUsername: string, drawings: { drawingId: number; imageB64: string }[]): void {
        const cardsHtml = drawings.map((d, idx) => `
            <div class="card bg-dark text-light border-secondary p-3 mb-3">
                <p class="small text-secondary mb-2">Drawing ${idx + 1} of ${drawings.length} by <strong>${escapeHtml(drawerUsername)}</strong></p>
                <img
                    src="${d.imageB64}"
                    alt="Teammate drawing ${idx + 1}"
                    class="img-fluid rounded border border-secondary bg-white mx-auto d-block mb-3"
                />
                <input
                    type="text"
                    class="form-control bg-dark text-light border-secondary guess-input"
                    data-drawing-id="${d.drawingId}"
                    placeholder="Type your guess..."
                    autocomplete="off"
                    required
                />
            </div>
        `).join('');

        container.innerHTML = `
            <div class="mx-auto" style="max-width: 560px;">
                <h3 class="text-center mb-1">Guess ${escapeHtml(drawerUsername)}’s Drawings</h3>
                <p class="text-center text-secondary small mb-3">Enter your guess for each drawing, then submit.</p>
                <form id="guess-form">
                    ${cardsHtml}
                    <p id="guess-error" class="text-danger small text-center mb-2"></p>
                    <button id="submit-guesses-btn" type="submit" class="btn btn-danger w-100 fw-bold py-2">
                        Submit Guesses
                    </button>
                </form>
            </div>
        `;

        document.getElementById('guess-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('.guess-input'));
            const guesses = inputs.map(inp => ({
                drawingId: Number(inp.dataset.drawingId),
                guessText: inp.value.trim()
            }));

            const btn = document.getElementById('submit-guesses-btn') as HTMLButtonElement | null;
            if (btn) btn.disabled = true;

            try {
                await apiSubmitGuesses({ matchId, guesses });
                if (disposed) return;

                // Check whether teammate has already finished guessing
                const lobby = await apiGetLobby(matchId);
                if (disposed) return;

                if (lobby.playerState?.phase === 'results') {
                    navigateTo('scorecard');
                } else {
                    waitForTeammateGuesses(lobby.playerState?.waitingFor ?? drawerUsername);
                }
            } catch (error) {
                if (btn) btn.disabled = false;
                const errEl = document.getElementById('guess-error');
                if (errEl) errEl.textContent = errorText(error);
            }
        });
    }

    async function checkAndLoad(): Promise<void> {
        if (disposed || !isScreenActive('guess')) {
            stopPolling();
            return;
        }
        try {
            const lobby = await apiGetLobby(matchId);
            if (disposed) return;

            const phase = lobby.playerState?.phase;
            if (phase === 'results') {
                stopPolling();
                navigateTo('scorecard');
                return;
            }
            if (phase === 'waiting_guess') {
                waitForTeammateGuesses(lobby.playerState?.waitingFor ?? 'your teammate');
                return;
            }

            const res = await apiGetDrawings(matchId);
            if (disposed) return;

            if (!res.ready) {
                showWaiting(
                    'Drawings Submitted!',
                    `Waiting for ${res.waitingFor ?? 'your teammate'} to finish drawing...`
                );
                if (pollTimer === null) {
                    pollTimer = window.setInterval(checkAndLoad, 1500);
                }
                return;
            }

            stopPolling();
            renderGuessForm(res.drawerUsername ?? 'your teammate', res.drawings);
        } catch (error) {
            stopPolling();
            container.innerHTML = `<div class="alert alert-danger">${escapeHtml(errorText(error))}</div>`;
        }
    }

    await checkAndLoad();
}