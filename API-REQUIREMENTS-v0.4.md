# API-REQUIREMENTS v0.4 — Контракты ядра для новых UI-модулей

Документ дополняет базовый контракт `window.Studio` (v0.2/v0.3) интерфейсами для подключаемых модулей: `audio.js`, `subtitles.js`, расширенного `storage.js` (несколько проектов) и расширенного `export.js` (точный прогресс).

Пока соответствующий модуль не подключён, `ui.js` проверяет `isAvailable()` и честно оставляет элементы управления неактивными.

## 1. Аудиодвижок (`audio.js` → `Studio.audio`)

```js
Studio.audio = {
  isAvailable() { return true; },
  getMixer() {
    // { voice: { volume: 100, muted: false, solo: false },
    //   music: { volume: 40, muted: false, ducking: true },
    //   sfx:   { volume: 75, muted: false, solo: false } }
  },
  setChannel(channel, patch) {}, // channel: 'voice' | 'music' | 'sfx', patch: { volume?, muted?, solo?, ducking? }
  listClips(channel) {},         // [{ id, mediaId, start, duration, name }]
  attachClip(channel, mediaId, startSec) {},
  removeClip(channel, clipId) {}
};
```

UI автоматически разблокирует панель `#audio-mixer-drawer` и привяжет ползунки/кнопки Mute/Solo и тумблер `#audio-ducking`, когда `Studio.audio.isAvailable() === true`.

## 2. Редактор субтитров (`subtitles.js` → `Studio.subtitles`)

```js
Studio.subtitles = {
  isAvailable() { return true; },
  getSettings() {
    // { position: 'bottom' | 'center' | 'top', size: 'sm' | 'md' | 'lg', backdrop: true }
  },
  setSettings(patch) {},
  listCues() {},                 // [{ id, start, end, text, sceneId? }]
  updateCue(id, patch) {},
  generateFromScenes() {},       // или из аудиодорожки голоса
  exportSrt() {}                 // возвращает строку .srt
};
```

UI автоматически разблокирует элементы управления на вкладке `Субтитры` (`#sub-position`, `#sub-size`, `#sub-backdrop`, `#btn-sub-auto`, `#btn-sub-srt`), когда `Studio.subtitles.isAvailable() === true`.

## 3. Несколько сохранённых проектов (`storage.js` → `Studio.projects`)

```js
Studio.projects = {
  async list() {},               // [{ id, name, updatedAt, scenesCount, mediaCount, bytes }]
  async open(projectId) {},      // загружает проект в Studio и уведомляет subscribe()
  async saveAsNew(name) {},      // сохраняет текущую копию как отдельный проект
  async rename(projectId, name) {},
  async remove(projectId) {}
};
```

UI в окне `#projects-dialog` уже проверяет `typeof Studio.projects?.list === 'function'`: при появлении метода автоматически переключает бейдж с «Режим 1 черновика» на «Библиотека активна» и рендерит список проектов с кнопками «Открыть» и «Удалить».

## 4. Точный прогресс экспорта (`export.js` → `window.ThsExportProgress`)

`ui.js` v0.4 уже отслеживает текстовый статус `#output-info` из `export.js` v0.3. Для ещё более точного отображения стадий (подготовка кадров, кодирование аудио, финализация MP4/ZIP) `export.js` v0.4 может напрямую вызывать:

```js
window.ThsExportProgress?.(percent, label); // percent: 0..100 или null для скрытия
```

## 5. Требования к Service Worker при обновлении версий

При добавлении новых JS-модулей (`audio.js`, `subtitles.js`, `media.js`, `renderer.js`) или повышении `?v=...`:
1. Добавить новые файлы в массив `APP_SHELL` в `sw.js`.
2. Увеличить `CACHE_VERSION` в `sw.js` (например, `v0.4.1`), сохраняя префикс `CACHE_PREFIX = 'ths-mini-studio-app-'`.
3. Не менять `scope: './'` и не добавлять очистку `IndexedDB` — это гарантирует изоляцию от RADAR LITE / ARGUS PRO и сохранность проектов пользователей.
