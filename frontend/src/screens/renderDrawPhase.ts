import { escapeHtml, errorText } from '../ui';
import { apiGetLobby, apiGetPrompts, apiSubmitDrawings } from '../api';
import { getCurrentUser } from '../auth';
import { setupCanvas, clearCanvas, extractBase64 } from '../canvas';
import { navigateTo, onScreenLeave, isScreenActive } from '../main';
import { DrawingSubmission } from '../types';

export async function renderDrawPhase(container: HTMLElement, matchId: number): Promise<void> {
    const prompts = await apiGetPrompts(matchId);
    const lobby = await apiGetLobby(matchId);
    if (!isScreenActive('draw')) return;
    const user = getCurrentUser();
    const submissions: DrawingSubmission[] = [];

    let currentIndex = 0;
    const secondsPerRound = lobby.match.drawTime ?? 10;
    let timeLeft = secondsPerRound;

    container.innerHTML = `
        <div class="mx-auto text-center px-2" style="max-width: 560px;">
            <h3 id="prompt-header" class="mb-2">Prompt: <span class="text-danger">${escapeHtml(prompts[0]?.word ?? "")}</span></h3>
            <p id="timer-display" class="fs-5 mb-3">Time left: ${secondsPerRound}s (Round 1 of ${prompts.length})</p>
            <div class="mx-auto mb-3 w-100">
                <canvas
                    id="draw-canvas"
                    width="450"
                    height="320"
                    class="w-100 h-auto d-block rounded border border-secondary bg-white shadow-sm"
                    style="aspect-ratio: 450 / 320; touch-action: none; user-select: none; -webkit-user-select: none; cursor: crosshair;"
                ></canvas>
            </div>
            <div class="d-flex flex-wrap justify-content-center gap-2">
                <button id="clear-btn" class="btn btn-secondary flex-fill">Clear Canvas</button>
                <button id="next-btn" class="btn btn-danger flex-fill">Save & Next Prompt</button>
            </div>
        </div>
    `;

    const canvasEl = document.getElementById('draw-canvas') as HTMLCanvasElement;
    setupCanvas(canvasEl);

    let submitting = false;
    let disposed = false;
    onScreenLeave(() => { disposed = true; });
    
    const advanceRound = async () => {
        if (submitting || disposed) return;
        submissions.push({
            promptId: prompts[currentIndex].id,
            imageB64: extractBase64()
        });

        currentIndex++;
        if (currentIndex >= prompts.length) {
            clearInterval(timer);
            submitting = true;
            try {
                await apiSubmitDrawings({
                    matchId,
                    drawerId: user?.id ?? 1,
                    drawings: submissions
                });
                if (!disposed) navigateTo('guess');
            } catch (error) {
                if (!disposed) {
                    alert(errorText(error));
                    navigateTo('lobby');
                }
            }
            return;
        }

        clearCanvas();
        timeLeft = secondsPerRound; // Fixed reset
        const promptHeader = document.getElementById('prompt-header');
        if (promptHeader) {
            promptHeader.innerHTML = `Prompt: <span class="text-danger">${escapeHtml(prompts[currentIndex].word)}</span>`;
        }
    };

    const timer = window.setInterval(() => {
        timeLeft--;
        const timerEl = document.getElementById('timer-display');
        if (timerEl) {
            timerEl.textContent = `Time left: ${timeLeft}s (Round ${currentIndex + 1} of ${prompts.length})`;
        }
        if (timeLeft <= 0) {
            advanceRound();
        }
    }, 1000);

    onScreenLeave(() => clearInterval(timer));
    document.getElementById('clear-btn')?.addEventListener('click', clearCanvas);
    document.getElementById('next-btn')?.addEventListener('click', advanceRound);
}