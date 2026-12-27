# API-REQUIREMENTS — Контракт `window.Studio` (v0.2)

Документ описывает интерфейс, который слой `ui.js` ожидает от ядра (`core.js`, `storage.js` и последующих модулей `media.js`, `audio.js`, `renderer.js`, `export.js`, `ai-bridge.js`).

После реализации этого контракта в `core.js` (ветка `vector/core-engine`) файл `adapter-v1.js` можно полностью удалить из репозитория и убрать строку `<script src="adapter-v1.js?v=0.2"></script>` из `index.html` без правки `ui.js`.

## 1. Общие правила

- Единая точка входа: `window.Studio`.
- `ui.js` **не мутирует** состояние напрямую — все изменения выполняются через методы `Studio.*`.
- Индексы сцен начинаются с `0`.
- Все временные значения передаются в **секундах**.
- Ошибки валидации и защищённых операций (`locked`) выбрасываются как `Error` с понятным текстом на русском языке — `ui.js` перехватывает их и показывает пользователю в toast.
- История Undo/Redo хранит до `50` операций.

## 2. Константы ядра

```js
Studio.ASPECTS = {
  '9:16': { width: 1080, height: 1920, label: '9:16 Reels / Shorts' },
  '4:5':  { width: 1080, height: 1350, label: '4:5 Лента / Telegram' },
  '1:1':  { width: 1080, height: 1080, label: '1:1 Квадрат' },
  '16:9': { width: 1920, height: 1080, label: '16:9 YouTube / ПК' }
};

Studio.CATEGORIES = [
  { id: 'ths-crypto', label: 'THS / Криптоаналитика' },
  { id: 'ads', label: 'Реклама' },
  { id: 'education', label: 'Образование' },
  { id: 'personal-brand', label: 'Личный бренд' },
  { id: 'presentation', label: 'Презентация' },
  { id: 'greeting', label: 'Поздравление' },
  { id: 'free', label: 'Свободный проект' }
];
```

## 3. Структура Project v2

```js
{
  version: 2,
  meta: {
    id: 'proj_...',
    name: 'Новый проект THS',
    category: 'ths-crypto',       // один из CATEGORIES[].id
    aspect: '9:16',               // '9:16' | '4:5' | '1:1' | '16:9'
    fps: 30,                      // 24 | 30 | 60
    resolution: '1080p',          // '720p' | '1080p'
    brand: 'ths',                 // 'ths' | 'custom'
    createdAt: 1766826000000,
    updatedAt: 1766826000000
  },
  scenes: [
    {
      id: 'sc_...',
      title: 'Заголовок',
      caption: 'Подпись',
      seconds: 5,                 // целое 1..60
      locked: false,
      animation: 'soft-rise',     // 'none' | 'soft-rise' | 'pulse-glow'
      transitionDuration: 0.4,    // 0.2..1.5
      mediaId: null,              // резерв под media.js
      audioId: null,              // резерв под audio.js
      voiceId: null,              // резерв под audio.js
      style: {
        template: 'graphite-gold',// 'graphite-gold' | 'signal' | 'fact' | 'quote' | 'outro'
        accent: 'gold',           // 'gold' | 'bull' | 'bear' | 'warn'
        align: 'center',          // 'left' | 'center'
        transition: 'fade',       // 'none' | 'fade' | 'slide-up' | 'zoom-soft'
        bgMediaId: null,
        bgDim: 0.55               // 0..0.9
      }
    }
  ]
}
```

## 4. Обязательные методы ядра (`core.js` + `storage.js`)

| Метод | Назначение и возвращаемое значение |
| :--- | :--- |
| `Studio.getState()` | Возвращает иммутабельный снимок `{ project, selectedId, canUndo, canRedo, dirty, lastSavedAt, engineMode, storageAvailable }`. |
| `Studio.subscribe(listener)` | Подписывает UI на изменения; вызывает `listener(state)` и возвращает функцию `unsubscribe()`. |
| `Studio.setMeta(patch)` | Обновляет поля `project.meta` (`name`, `category`, `aspect`, `fps`, `resolution`, `brand`), обновляет `updatedAt`, пишет шаг в Undo. |
| `Studio.newProject(options?)` | Создаёт чистый проект v2 с сохранением опциональных `category`/`brand`. |
| `Studio.addScenesFromText(text)` | Парсит строки `Заголовок \| Подпись`, добавляет сцены (лимит 100), возвращает массив `id`. |
| `Studio.addScene(partial?, index?)` | Добавляет сцену в конец или на позицию `index` (0-based), выделяет её и возвращает `id`. |
| `Studio.updateScene(id, patch)` | Обновляет поля сцены, **объединяя вложенный объект `style`** без затирания остальных полей. Если `scene.locked === true` — выбрасывает `Error`. |
| `Studio.toggleLock(id)` | Переключает `locked` для сцены `id`. |
| `Studio.duplicateScene(id)` | Создаёт копию сцены после исходной (с `locked: false` и новым `id`). |
| `Studio.moveScene(id, toIndex)` | Перемещает сцену на позицию `toIndex`. Запрещает перемещение закреплённой сцены и сдвиг закреплённой целевой сцены (`Error`). |
| `Studio.removeScene(id)` | Удаляет сцену. Если `scene.locked === true` — выбрасывает `Error`. |
| `Studio.selectScene(id)` | Устанавливает `selectedId` (`string \| null`). |
| `Studio.undo()` / `Studio.redo()` | Откат/повтор до 50 операций. |
| `Studio.at(scenes, time)` | Возвращает индекс активной сцены на секунде `time` или `-1` за пределами длительности. |
| `Studio.getDuration(scenes)` | Суммарная длительность сцен в секундах. |
| `Studio.getSceneStart(scenes, id)` | Время начала сцены `id` в секундах. |
| `Studio.serialize()` | Возвращает JSON-строку проекта версии `2` и обновляет `dirty = false`, `lastSavedAt`. |
| `Studio.inspectImport(rawInput)` | Принимает строку или объект JSON (v1 или v2), мигрирует v1 → v2 и возвращает `{ ok, sourceVersion, migrated, totalNew, added, modified, removed, lockedTouched, normalizedProject }`, где `lockedTouched` — массив `{ index, title, reason }`. |
| `Studio.applyImport(normalizedProject, options)` | Применяет импорт. При `options.hasLockedChanges === true` и `!options.confirmLockedOverwrite` обязан выбросить `Error`. |

## 5. Интерфейсы подключаемых модулей (v0.3+)

- **`Studio.media` (`media.js`):**
  - `isPersistent: boolean`
  - `list()` → `[{ id, name, type: 'image' | 'audio' | 'video', size, objectUrl }]`
  - `add(file)` → `Promise<mediaItem>`
  - `remove(id)` → удаляет ресурс и очищает ссылки `bgMediaId` / `mediaId`.
- **`Studio.audio` (`audio.js`, планируется):**
  - независимая громкость дорожек (`voice`, `music`, `sfx`) и флаг `autoDucking` (автоприглушение музыки во время речи).
- **`Studio.export` (`export.js`):**
  - `isAvailable()` → `boolean`
  - `start(options)` → запуск рендера PNG/видео (через `renderer.js`).
- **`Studio.aiBridge` (`ai-bridge.js`):**
  - `isAvailable()` → `boolean`
  - стандартизованный импорт/экспорт пакетов `ths-ai-task`.
