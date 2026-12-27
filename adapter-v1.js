/**
 * THS Mini Studio — Временный адаптер совместимости v1 -> v0.2 API.
 * Используется ТОЛЬКО если загружен старый core.js v0.1 без полноценного Studio API v0.2.
 * После подключения нового core.js (ветка vector/core-engine) этот файл можно безопасно удалить.
 */
(() => {
  'use strict';

  const baseCore = window.Studio || (typeof Studio !== 'undefined' ? Studio : null);
  if (baseCore && typeof baseCore.getState === 'function' && typeof baseCore.subscribe === 'function') {
    return;
  }

  const ASPECTS = Object.freeze({
    '9:16': { width: 1080, height: 1920, label: '9:16 Reels / Shorts' },
    '4:5':  { width: 1080, height: 1350, label: '4:5 Лента / Telegram' },
    '1:1':  { width: 1080, height: 1080, label: '1:1 Квадрат' },
    '16:9': { width: 1920, height: 1080, label: '16:9 YouTube / ПК' }
  });

  const CATEGORIES = Object.freeze([
    { id: 'ths-crypto', label: 'THS / Криптоаналитика' },
    { id: 'ads', label: 'Реклама' },
    { id: 'education', label: 'Образование' },
    { id: 'personal-brand', label: 'Личный бренд' },
    { id: 'presentation', label: 'Презентация' },
    { id: 'greeting', label: 'Поздравление' },
    { id: 'free', label: 'Свободный проект' }
  ]);

  const DEFAULT_STYLE = Object.freeze({
    template: 'graphite-gold',
    accent: 'gold',
    align: 'center',
    transition: 'fade',
    bgMediaId: null,
    bgDim: 0.55
  });

  const MAX_SCENES = 100;
  const MAX_HISTORY = 50;

  let seq = 1;
  const nextId = (prefix) => `${prefix}_${Date.now().toString(36)}_${seq++}`;
  const clone = (obj) => JSON.parse(JSON.stringify(obj));

  function makeDefaultMeta(overrides = {}) {
    const now = Date.now();
    return {
      id: overrides.id || nextId('proj'),
      name: typeof overrides.name === 'string' && overrides.name.trim() ? overrides.name : 'Новый проект THS',
      category: CATEGORIES.some((c) => c.id === overrides.category) ? overrides.category : 'ths-crypto',
      aspect: ASPECTS[overrides.aspect] ? overrides.aspect : '9:16',
      fps: [24, 30, 60].includes(overrides.fps) ? overrides.fps : 30,
      resolution: ['720p', '1080p'].includes(overrides.resolution) ? overrides.resolution : '1080p',
      brand: overrides.brand === 'custom' ? 'custom' : 'ths',
      createdAt: Number.isFinite(overrides.createdAt) ? overrides.createdAt : now,
      updatedAt: Number.isFinite(overrides.updatedAt) ? overrides.updatedAt : now
    };
  }

  function normalizeStyle(style = {}) {
    const s = style && typeof style === 'object' ? style : {};
    const dim = Number(s.bgDim);
    return {
      template: typeof s.template === 'string' ? s.template : DEFAULT_STYLE.template,
      accent: ['gold', 'bull', 'bear', 'warn'].includes(s.accent) ? s.accent : DEFAULT_STYLE.accent,
      align: ['left', 'center'].includes(s.align) ? s.align : DEFAULT_STYLE.align,
      transition: ['none', 'fade', 'slide-up', 'zoom-soft'].includes(s.transition) ? s.transition : DEFAULT_STYLE.transition,
      bgMediaId: typeof s.bgMediaId === 'string' && s.bgMediaId ? s.bgMediaId : null,
      bgDim: Number.isFinite(dim) ? Math.min(0.9, Math.max(0, dim)) : DEFAULT_STYLE.bgDim
    };
  }

  function normalizeScene(raw, index) {
    if (!raw || typeof raw !== 'object') throw new Error(`Проверьте сцену ${index + 1}`);
    const title = typeof raw.title === 'string' ? raw.title : '';
    const caption = typeof raw.caption === 'string' ? raw.caption : '';
    const locked = Boolean(raw.locked);
    const seconds = Number(raw.seconds);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) {
      throw new Error(`Длительность сцены ${index + 1} должна быть целым числом от 1 до 60 сек.`);
    }
    const td = Number(raw.transitionDuration);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : nextId('sc'),
      title,
      caption,
      seconds,
      locked,
      animation: typeof raw.animation === 'string' ? raw.animation : 'soft-rise',
      transitionDuration: Number.isFinite(td) ? Math.min(1.5, Math.max(0.2, td)) : 0.4,
      mediaId: typeof raw.mediaId === 'string' ? raw.mediaId : null,
      audioId: typeof raw.audioId === 'string' ? raw.audioId : null,
      voiceId: typeof raw.voiceId === 'string' ? raw.voiceId : null,
      style: normalizeStyle(raw.style)
    };
  }

  function migrateProject(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Некорректный JSON проекта');
    if (raw.version === 1) {
      if (baseCore && typeof baseCore.validate === 'function') {
        raw = baseCore.validate(raw);
      }
      if (!Array.isArray(raw.scenes) || raw.scenes.length > MAX_SCENES) {
        throw new Error('Нужен проект THS версии 1, до 100 сцен');
      }
      return {
        version: 2,
        meta: makeDefaultMeta(),
        scenes: raw.scenes.map((sc, i) => normalizeScene(sc, i))
      };
    }
    if (raw.version === 2) {
      const ids = new Set();
      for (const scene of Array.isArray(raw.scenes) ? raw.scenes : []) {
        if (!scene || typeof scene.title !== 'string' || typeof scene.caption !== 'string' ||
            typeof scene.locked !== 'boolean' || !Number.isInteger(scene.seconds))
          throw new Error('Проверьте поля сцены');
        if (scene.id && ids.has(scene.id)) throw new Error('Повторяющийся ID сцены');
        ids.add(scene.id);
      }
      if (!Array.isArray(raw.scenes) || raw.scenes.length > MAX_SCENES) {
        throw new Error('Проект версии 2 должен содержать массив scenes (до 100 сцен)');
      }
      return {
        version: 2,
        meta: makeDefaultMeta(raw.meta || {}),
        scenes: raw.scenes.map((sc, i) => normalizeScene(sc, i))
      };
    }
    throw new Error('Поддерживаются только проекты THS версии 1 или 2');
  }

  // Состояние в памяти (adapter-v1 не подменяет полноценный storage.js)
  let project = { version: 2, meta: makeDefaultMeta(), scenes: [] };
  let selectedId = null;
  let dirty = false;
  let lastSavedAt = null;
  let undoStack = [];
  let redoStack = [];
  const listeners = new Set();
  const sessionMedia = [];

  function snapshot() {
    return {
      project: clone(project),
      selectedId,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      dirty,
      lastSavedAt,
      engineMode: 'adapter-v1',
      storageAvailable: false
    };
  }

  function emit() {
    const state = snapshot();
    listeners.forEach((fn) => {
      try { fn(state); } catch (err) { console.error(err); }
    });
  }

  function pushUndo() {
    undoStack.push({ project: clone(project), selectedId });
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
  }

  function touch() {
    project.meta.updatedAt = Date.now();
    dirty = true;
  }

  function findIndexById(id) {
    return project.scenes.findIndex((s) => s.id === id);
  }

  const StudioV2Adapter = {
    __isAdapterV1: true,
    ASPECTS,
    CATEGORIES,

    // Совместимость с методами v0.1
    validate(raw) {
      if (baseCore && typeof baseCore.validate === 'function' && raw?.version === 1) {
        return baseCore.validate(raw);
      }
      return migrateProject(raw);
    },
    parse(text) {
      if (baseCore && typeof baseCore.parse === 'function') {
        return baseCore.parse(text);
      }
      const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
      if (!lines.length) throw new Error('Введите хотя бы одну строку');
      return {
        version: 1,
        scenes: lines.map((line) => {
          const [title, ...rest] = line.split('|');
          return { title: title.trim(), caption: rest.join('|').trim(), seconds: 5, locked: false };
        })
      };
    },
    at(scenes, time) {
      if (baseCore && typeof baseCore.at === 'function') {
        return baseCore.at(scenes, time);
      }
      let t = time;
      return scenes.findIndex((s) => (t -= s.seconds) < 0);
    },

    getDuration(scenes = project.scenes) {
      return scenes.reduce((sum, s) => sum + s.seconds, 0);
    },
    getSceneStart(scenes = project.scenes, id) {
      let sum = 0;
      for (const s of scenes) {
        if (s.id === id) return sum;
        sum += s.seconds;
      }
      return 0;
    },

    getState() {
      return snapshot();
    },
    subscribe(listener) {
      if (typeof listener !== 'function') throw new Error('listener должен быть функцией');
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setMeta(patch = {}) {
      pushUndo();
      project.meta = makeDefaultMeta({ ...project.meta, ...patch, id: project.meta.id, createdAt: project.meta.createdAt });
      touch();
      emit();
    },

    newProject(options = {}) {
      pushUndo();
      project = { version: 2, meta: makeDefaultMeta(options), scenes: [] };
      selectedId = null;
      dirty = false;
      emit();
    },

    addScenesFromText(text) {
      const parsed = this.parse(text);
      if (project.scenes.length + parsed.scenes.length > MAX_SCENES) {
        throw new Error(`Превышен лимит в ${MAX_SCENES} сцен`);
      }
      pushUndo();
      const added = parsed.scenes.map((sc, i) => normalizeScene({
        ...sc,
        title: sc.title.trim(),
        caption: sc.caption.trim()
      }, project.scenes.length + i));
      project.scenes.push(...added);
      selectedId = added[0]?.id || selectedId;
      touch();
      emit();
      return added.map((s) => s.id);
    },

    addScene(partial = {}, index) {
      if (project.scenes.length >= MAX_SCENES) {
        throw new Error(`Достигнут лимит в ${MAX_SCENES} сцен`);
      }
      pushUndo();
      const scene = normalizeScene({
        title: '',
        caption: '',
        seconds: 5,
        locked: false,
        ...partial
      }, project.scenes.length);
      const pos = Number.isInteger(index) ? Math.max(0, Math.min(index, project.scenes.length)) : project.scenes.length;
      project.scenes.splice(pos, 0, scene);
      selectedId = scene.id;
      touch();
      emit();
      return scene.id;
    },

    updateScene(id, patch = {}) {
      const idx = findIndexById(id);
      if (idx < 0) throw new Error('Сцена не найдена');
      const current = project.scenes[idx];
      if (current.locked) {
        throw new Error('Закреплённая сцена защищена от изменений. Сначала открепите её.');
      }
      const merged = {
        ...current,
        ...patch,
        id: current.id,
        locked: current.locked,
        style: patch.style ? normalizeStyle({ ...current.style, ...patch.style }) : current.style
      };
      const normalized = normalizeScene(merged, idx);
      pushUndo();
      project.scenes[idx] = normalized;
      touch();
      emit();
    },

    toggleLock(id) {
      const idx = findIndexById(id);
      if (idx < 0) throw new Error('Сцена не найдена');
      pushUndo();
      project.scenes[idx].locked = !project.scenes[idx].locked;
      touch();
      emit();
    },

    duplicateScene(id) {
      const idx = findIndexById(id);
      if (idx < 0) throw new Error('Сцена не найдена');
      if (project.scenes.length >= MAX_SCENES) {
        throw new Error(`Достигнут лимит в ${MAX_SCENES} сцен`);
      }
      pushUndo();
      const copy = clone(project.scenes[idx]);
      copy.id = nextId('sc');
      copy.locked = false;
      project.scenes.splice(idx + 1, 0, copy);
      selectedId = copy.id;
      touch();
      emit();
      return copy.id;
    },

    moveScene(id, toIndex) {
      const fromIndex = findIndexById(id);
      if (fromIndex < 0) throw new Error('Сцена не найдена');
      if (project.scenes[fromIndex].locked) {
        throw new Error('Закреплённую сцену нельзя перемещать.');
      }
      const target = Math.max(0, Math.min(project.scenes.length - 1, toIndex));
      if (target === fromIndex) return;
      if (!Number.isInteger(target) || project.scenes.slice(Math.min(target,fromIndex),Math.max(target,fromIndex)+1).some(s=>s.locked)) {
        throw new Error('Нельзя сдвинуть закреплённую сцену.');
      }
      pushUndo();
      const [item] = project.scenes.splice(fromIndex, 1);
      project.scenes.splice(target, 0, item);
      touch();
      emit();
    },

    removeScene(id) {
      const idx = findIndexById(id);
      if (idx < 0) throw new Error('Сцена не найдена');
      if (project.scenes[idx].locked) {
        throw new Error('Закреплённую сцену нельзя удалить.');
      }
      pushUndo();
      project.scenes.splice(idx, 1);
      if (selectedId === id) {
        selectedId = project.scenes[Math.min(idx, project.scenes.length - 1)]?.id || null;
      }
      touch();
      emit();
    },

    selectScene(id) {
      if (id !== null && findIndexById(id) < 0) return;
      selectedId = id;
      emit();
    },

    undo() {
      if (!undoStack.length) return;
      redoStack.push({ project: clone(project), selectedId });
      const prev = undoStack.pop();
      project = prev.project;
      selectedId = prev.selectedId;
      dirty = true;
      emit();
    },

    redo() {
      if (!redoStack.length) return;
      undoStack.push({ project: clone(project), selectedId });
      const next = redoStack.pop();
      project = next.project;
      selectedId = next.selectedId;
      dirty = true;
      emit();
    },

    serialize() {
      dirty = false;
      lastSavedAt = Date.now();
      emit();
      return JSON.stringify(project, null, 2);
    },

    inspectImport(rawInput) {
      const parsed = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
      const sourceVersion = parsed?.version;
      const normalizedProject = migrateProject(parsed);

      const oldScenes = project.scenes;
      const newScenes = normalizedProject.scenes;
      let added = 0;
      let modified = 0;
      let removed = 0;
      const lockedTouched = [];

      const maxLen = Math.max(oldScenes.length, newScenes.length);
      for (let i = 0; i < maxLen; i++) {
        const a = oldScenes[i];
        const b = newScenes[i];
        if (!a && b) {
          added++;
        } else if (a && !b) {
          removed++;
          if (a.locked) lockedTouched.push({ index: i, title: a.title || `Сцена ${i + 1}`, reason: 'удалена' });
        } else if (a && b) {
          const changed = JSON.stringify(a) !== JSON.stringify(b);
          if (changed) {
            modified++;
            if (a.locked) lockedTouched.push({ index: i, title: a.title || `Сцена ${i + 1}`, reason: 'изменена' });
          }
        }
      }

      return {
        ok: true,
        sourceVersion,
        migrated: sourceVersion === 1,
        totalNew: newScenes.length,
        added,
        modified,
        removed,
        lockedTouched,
        normalizedProject
      };
    },

    applyImport(normalizedProject, options = {}) {
      if (!normalizedProject || normalizedProject.version !== 2) {
        throw new Error('Некорректный проект для импорта');
      }
      if (StudioV2Adapter.inspectImport(normalizedProject).lockedTouched.length && options.confirmLockedOverwrite !== true) {
        throw new Error('Требуется отдельное подтверждение изменения закреплённых сцен');
      }
      pushUndo();
      project = migrateProject(normalizedProject);
      selectedId = project.scenes[0]?.id || null;
      dirty = false;
      lastSavedAt = Date.now();
      emit();
    },

    // Локальная сессионная заглушка медиа (без имитации IndexedDB/media.js)
    media: {
      isPersistent: false,
      list() {
        return sessionMedia.map((m) => ({ ...m }));
      },
      async add(file) {
        if (!file) throw new Error('Файл не выбран');
        const type = file.type.startsWith('audio/') ? 'audio' : file.type.startsWith('video/') ? 'video' : 'image';
        const item = {
          id: nextId('med'),
          name: file.name || 'clipboard-image.png',
          type,
          size: file.size || 0,
          objectUrl: URL.createObjectURL(file)
        };
        sessionMedia.push(item);
        emit();
        return { ...item };
      },
      remove(id) {
        const idx = sessionMedia.findIndex((m) => m.id === id);
        if (idx < 0) return;
        const [removed] = sessionMedia.splice(idx, 1);
        if (removed?.objectUrl) URL.revokeObjectURL(removed.objectUrl);
        project.scenes.forEach((s) => {
          if (s.style?.bgMediaId === id) s.style.bgMediaId = null;
        });
        emit();
      }
    },

    export: {
      isAvailable() {
        return false;
      },
      start() {
        throw new Error('Модуль экспорта (export.js) находится в разработке');
      }
    },

    aiBridge: {
      isAvailable() {
        return false;
      }
    }
  };

  window.Studio = StudioV2Adapter;
})();
