# Gemini UI v0.6 — Integration Notes (base: vector/video-timeline-v0.6 @ e08f9d7)

Файлы в ветке `gemini/ui-v0.6` (действующие `index.html`, `ui.js`, `styles.css`, `sw.js` и `main` не изменены):
- `timeline-ui.js` — UMD-модуль `window.ThsTimelineUI.mount(container, bridge, options)` строго по `API-REQUIREMENTS-v0.6.md`.
- `timeline-ui.css` — изолированные стили `.ths-v06-*` в дизайн-системе THS (Graphite / Champagne Gold), mobile-first.
- `timeline-v06-preview.html` — автономная страница проверки, подключающая `./video-timeline.js`, `./timeline-ui.css` и `./timeline-ui.js` с локальным mock `StudioVideoBridge`.

Ключевые точки стыковки для `StudioVideoBridge`:
1. `dispatch({ type: 'trim', id, inMs, outMs, commit })`: во время drag ручек передаётся `commit: false`, на `pointerup` — `commit: true` (1 жест = 1 шаг Undo).
2. `dispatch({ type: 'transition', id, transitionType, durationMs })`: использует `LIMITS.DEFAULT_TRANSITION_MS` (400 мс), в UI отображается и запрошенная, и фактическая (clamped) длительность.
3. `split`: UI вычисляет `sourceMs` строго по `selectedClipId` (`inMs + (playheadMs - startMs)`) и блокирует кнопку ближе `LIMITS.MIN_CLIP_MS` (100 мс) к краям.
4. `kind: 'image'`: передаёт `sourceDurationMs: null`, `muted: true`, `volume: 0`, допускает растягивание до `LIMITS.MAX_IMAGE_CLIP_MS` (600000 мс).
5. `poster` Blob из `importMedia` преобразуется в ObjectURL и освобождается через `URL.revokeObjectURL` при замене и `destroy()`.
