// THS Studio 0.3. Preserve the v1 parser and project validator.
(() => {
const baseCore = (() => {
  function validate(project) {
    if (project?.version !== 1 || !Array.isArray(project.scenes) || project.scenes.length > 100)
      throw Error('Нужен проект THS версии 1, до 100 сцен')
    const scenes = project.scenes.map(({title, caption, seconds, locked}, i) => {
      if (typeof title !== 'string' || typeof caption !== 'string' || typeof locked !== 'boolean' ||
          !Number.isInteger(seconds) || seconds < 1 || seconds > 60)
        throw Error('Проверьте сцену ' + (i+1))
      return {title, caption, seconds, locked}
    })
    return {version:1, scenes}
  }
  function parse(text) {
    const scenes = text.split(/\r?\n/).filter(line => line.trim()).map(line => {
      const [title,...rest] = line.split('|')
      return {title, caption:rest.join('|'), seconds:5, locked:false}
    })
    if (!scenes.length) throw Error('Введите хотя бы одну строку')
    return validate({version:1,scenes})
  }
  function at(scenes, time) {
    return scenes.findIndex(scene => (time -= scene.seconds) < 0)
  }
  return {validate, parse, at}
})()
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
      id: typeof overrides.id==='string' && overrides.id || nextId('proj'),
      name: typeof overrides.name === 'string' && overrides.name.trim() ? overrides.name : 'Новый проект THS',
      category: CATEGORIES.some((c) => c.id === overrides.category) ? overrides.category : 'ths-crypto',
      aspect: Object.hasOwn(ASPECTS,overrides.aspect) ? overrides.aspect : '9:16',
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
        ...(raw.audio?{audio:engine.audio.normalize(raw.audio)}:{}),
        ...(raw.subtitles?{subtitles:engine.subtitles.normalize(raw.subtitles)}:{}),
        scenes: raw.scenes.map((sc, i) => normalizeScene(sc, i))
      };
    }
    throw new Error('Поддерживаются только проекты THS версии 1 или 2');
  }

  // Editor state. File objects are shared across undo snapshots.
  let project = { version: 2, meta: makeDefaultMeta(), scenes: [] };
  let selectedId = null;
  let dirty = false;
  let lastSavedAt = null;
  let undoStack = [];
  let redoStack = [];
  const listeners = new Set();
  let sessionMedia = [];
  let revision = 0;
  let storageAvailable = false;
  const urls = new Map();
  function listMedia() {
    return sessionMedia.map(({id,file}) => {
      if (!urls.has(file)) urls.set(file, URL.createObjectURL(file));
      return {id, name:file.name, type:file.type.split('/')[0], size:file.size, objectUrl:urls.get(file)};
    });
  }
  function checkpoint(){return {project:clone(project), selectedId, media:sessionMedia.slice()}}
  function releaseUnused() {
    const keep=new Set([...undoStack,...redoStack,{media:sessionMedia}].flatMap(x=>x.media.map(m=>m.file)));
    for(const [file,url] of urls) if(!keep.has(file)){ URL.revokeObjectURL(url);urls.delete(file) }
  }


  function snapshot() {
    return {
      project: clone(project),
      selectedId,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      dirty,
      lastSavedAt,
      engineMode: 'core', revision,
      storageAvailable
    };
  }

  function emit() {
    releaseUnused();
    const state = snapshot();
    listeners.forEach((fn) => {
      try { fn(state); } catch (err) { console.error(err); }
    });
  }

  function pushUndo() {
    undoStack.push(checkpoint());
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
  }

  function touch() {
    project.meta.updatedAt = Date.now();
    revision++; dirty = true;
  }

  function findIndexById(id) {
    return project.scenes.findIndex((s) => s.id === id);
  }

  const engine = {
    version: '0.5',
    setTrack(key,raw){
      if(!['audio','subtitles'].includes(key))throw Error('Неизвестная дорожка');
      const data=engine[key].normalize(raw);
      pushUndo();project[key]=data;touch();emit();
    },
    ASPECTS,
    CATEGORIES,

    // Совместимость с методами v0.1
    validate(raw) {
      if(raw?.version===2 && !raw.meta) throw Error('Требуется meta');
      if (raw?.version === 1) {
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
      selectedId = null; sessionMedia=[]; lastSavedAt=null; touch();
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
      if(findIndexById(scene.id)>=0)throw Error('Повторяющийся ID');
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
      redoStack.push(checkpoint());
      const prev = undoStack.pop();
      project = prev.project; sessionMedia = prev.media; lastSavedAt=null;
      selectedId = prev.selectedId;
      revision++; dirty = true;
      emit();
    },

    redo() {
      if (!redoStack.length) return;
      undoStack.push(checkpoint());
      const next = redoStack.pop();
      project = next.project; sessionMedia = next.media; lastSavedAt=null;
      selectedId = next.selectedId;
      revision++; dirty = true;
      emit();
    },

    restore(data) {
      project=migrateProject(data.project);
      selectedId=project.scenes.some(s=>s.id===data.selectedId)?data.selectedId:project.scenes[0]?.id||null;
      sessionMedia=data.media||[]; lastSavedAt=data.savedAt;revision++;
      storageAvailable=true; dirty=false; undoStack=[]; redoStack=[]; emit();
    },
    markSaved(seq,time) {
      if(seq!==revision) return;
      storageAvailable=true; lastSavedAt=time; dirty=false; emit();
    },
    serialize() {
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

      const prior=new Set(oldScenes.map(s=>s.id));
      const incoming=new Map(newScenes.map((s,i)=>[s.id,{s,i}]));
      added=newScenes.filter(s=>!prior.has(s.id)).length;
      let moved=0;
      oldScenes.forEach((old,index)=>{
        const entry=incoming.get(old.id);
        const changed=entry && JSON.stringify(old)!==JSON.stringify(entry.s);
        const shifted=entry && index!==entry.i;
        if(!entry) removed++;
        if(changed) modified++;
        if(shifted) moved++;
        if(old.locked && (!entry||shifted||changed))
          lockedTouched.push({index,title:old.title,reason:!entry?'удалена':changed?'изменена':'смена позиции'});
      });

      return {
        ok: true,
        sourceVersion,
        migrated: sourceVersion === 1,
        totalNew: newScenes.length,
        added,
        modified, moved,
        removed,
        lockedTouched,
        normalizedProject
      };
    },

    applyImport(normalizedProject, options = {}) {
      if (!normalizedProject || normalizedProject.version !== 2) {
        throw new Error('Некорректный проект для импорта');
      }
      if (engine.inspectImport(normalizedProject).lockedTouched.length && options.confirmLockedOverwrite !== true) {
        throw new Error('Требуется отдельное подтверждение изменения закреплённых сцен');
      }
      pushUndo();
      if (options.media || project.meta.id!==normalizedProject.meta.id) sessionMedia=options.media||[];
      project = migrateProject(normalizedProject);
      selectedId = project.scenes[0]?.id || null;
      lastSavedAt=null; touch(); emit();
    },

    media: {
      list:listMedia,
      files:()=>sessionMedia.map(x=>({...x})),
      async add(file) {
        if(!file || !/^(audio|video|image)\//.test(file.type)) throw Error('Формат файла не определён');
        pushUndo(); sessionMedia.push({id:nextId('med'),file}); touch(); emit();
        return listMedia().at(-1);
      },
      remove(id){
        if(!sessionMedia.some(x=>x.id===id)) return;
        if(project.scenes.some(s=>s.locked && [s.style.bgMediaId,s.mediaId,s.audioId,s.voiceId].includes(id)))
          throw Error('Файл используется закреплённой сценой');
        if(project.audio?.clips.some(c=>c.mediaId===id))throw Error("Сначала уберите клип из микшера");
        pushUndo(); sessionMedia=sessionMedia.filter(x=>x.id!==id);
        for(const s of project.scenes){
          if(s.style.bgMediaId===id)s.style.bgMediaId=null;
          for(const k of ['mediaId','audioId','voiceId']) if(s[k]===id)s[k]=null;
        }
        touch(); emit();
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

  if(typeof window !== 'undefined') window.Studio = engine;
  if(typeof module !== 'undefined') module.exports = engine;
})();
