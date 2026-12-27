# Gemini Shell Integration v0.6 (base: vector/integration-v0.6 @ 2ea80f3)

Изменения для тестовой ветки (main и GitHub Pages не меняются до приёмки на Samsung A16 / iPhone Safari):
- `index.html`: режим **«Монтаж»** (`#montage-v06-root`) открывается первым; действующий редактор v0.5 **«Сценарий»** (`#app`) сохранён целиком без правки `ui.js` и открывается по вкладке «Сценарий v0.5» (возврат кнопкой `🎬 Монтаж` в шапке v0.5). Подключены все модули v0.6 с `?v=0.6`.
- `studio-v06-shell.js`: инициализирует `ThsVideoMedia`, `ThsVideoExport`, `ThsStudioVideoBridge` и `ThsTimelineUI`, синхронизирует переключение вкладок с паузой воспроизведения и экспортирует `window.ThsStudioV06 = { bridge, media, ui, setMode, getMode }` для последующего подключения сохранения проекта и ZIP. При сбое загрузки v0.6 автоматически открывает v0.5.
- `timeline-ui.js`: минимальный хук `options.onModeChange` + метод `setMode()` (все оптимизации Вектора из `790b942` / `2ea80f3` сохранены без изменений).
- `sw.js`: поднят `CACHE_VERSION` до `v0.6.0`, все новые модули v0.6 добавлены в `APP_SHELL`; `CACHE_PREFIX = 'ths-mini-studio-app-'`, изоляция scope и сохранность `IndexedDB` не изменены.
