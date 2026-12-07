let canvasEl: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let activePointerId: number | null = null;
let lastX = 0;
let lastY = 0;

function getScaledCoords(e: PointerEvent): { x: number; y: number } {
    if (!canvasEl) return { x: 0, y: 0 };
    const rect = canvasEl.getBoundingClientRect();
    const scaleX = canvasEl.width / rect.width;
    const scaleY = canvasEl.height / rect.height;
    return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY,
    };
}

function resetBackground(): void {
    if (!canvasEl || !ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
}

export function setupCanvas(canvas: HTMLCanvasElement): void {
    canvasEl = canvas;
    ctx = canvas.getContext('2d');
    activePointerId = null;

    if (!ctx) return;

    // Prevent browser scrolling, pull-to-refresh, and text selection while drawing
    canvas.style.touchAction = 'none';
    canvas.style.userSelect = 'none';

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#111111';
    resetBackground();

    canvas.addEventListener('pointerdown', (e: PointerEvent) => {
        if (!ctx || activePointerId !== null) return;
        // Ignore right-click on desktop mice
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        e.preventDefault();
        activePointerId = e.pointerId;
        canvas.setPointerCapture(e.pointerId);

        const { x, y } = getScaledCoords(e);
        lastX = x;
        lastY = y;

        // Draw a dot immediately so single taps register
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 0.01, y + 0.01);
        ctx.stroke();
    });

    canvas.addEventListener('pointermove', (e: PointerEvent) => {
        if (!ctx || activePointerId !== e.pointerId) return;
        e.preventDefault();

        const { x, y } = getScaledCoords(e);
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(x, y);
        ctx.stroke();

        lastX = x;
        lastY = y;
    });

    const endStroke = (e: PointerEvent) => {
        if (activePointerId !== e.pointerId) return;
        if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
        }
        activePointerId = null;
    };

    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);
}

export function clearCanvas(): void {
    resetBackground();
}

export function extractBase64(): string {
    if (!canvasEl) return '';
    return canvasEl.toDataURL('image/png');
}