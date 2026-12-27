# Gemini Persistence UI v0.6 (base: vector/persistence-v0.6 @ 54163b4)

Подключение UI-кнопок и индикатора к `window.ThsStudioV06.persistence` по `VECTOR-v0.6-PERSISTENCE.md` (без изменений `index.html`, `sw.js`, `main` и v0.5):
- `timeline-ui.js`:
  - `ui.attachPersistence(persistence)` подписывается на `persistence.subscribe()` и снимает подписку в `destroy()`.
  - Индикатор автосохранения в шапке (`Нет черновика` при `savedAt === null`, `Сохранено HH:MM`, `Сохранение…`, `⚠ Ошибка`).
  - Кнопка `ZIP` (и клик по индикатору) открывает шторку **«Проект и ZIP (монтаж)»**: `flush()`, `exportZip()` → `THS-Montage.zip` (+ `navigator.canShare({files})`), `importZip(file, { confirmReplace })` с явным внутристраничным подтверждением замены при непустом монтаже, блокировкой кнопок на время импорта и честным выводом ошибок.
- `timeline-ui.css`: стили `.ths-v06-save-pill` (`.is-saving`, `.is-saved`, `.is-error`) и `.ths-v06-confirm-box`.
- `studio-v06-shell.js`: вызов `ui.attachPersistence(persistence)` сразу после инициализации.
