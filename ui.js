/**
 * THS Mini Studio v0.2 — Слой интерфейса (ui.js)
 * Не изменяет состояние напрямую; все операции идут через window.Studio API.
 */
(() => {
  'use strict';

  const Studio = window.Studio;
  if (!Studio || typeof Studio.getState !== 'function') {
    console.error('THS Mini Studio: Studio API не найден. Подключите core.js и/или adapter-v1.js.');
    return;
  }

  const $ = (id) => document.getElementById(id);

  // Пресеты сценариев для всех 7 универсальных категорий
  const CATEGORY_PRESETS = {
    'ths-crypto': [
      'РЫНОК · КОНТЕКСТ | Ключевой уровень и текущая структура цены',
      'ПОДТВЕРЖДЕНИЕ THS | Что фиксирует система без домыслов и обещаний',
      'СЦЕНАРИЙ И РИСК | Зона отмены сценария · СИГНАЛ ≠ СДЕЛКА',
      'THE HARMONY SYSTEMS | @TheHarmony_Systems · Главное, не упусти главное.'
    ].join('\n'),
    'ads': [
      'ХУК ЗА 2 СЕКУНДЫ | Главная боль или сильное предложение',
      'РЕШЕНИЕ | Что получает клиент и чем вы отличаетесь',
      'ДОКАЗАТЕЛЬСТВО | Факт, кейс или наглядный результат',
      'ПРИЗЫВ К ДЕЙСТВИЮ | Куда перейти и что сделать прямо сейчас'
    ].join('\n'),
    'education': [
      'ТЕМА УРОКА | Короткий вопрос, на который дадим ответ',
      'ГЛАВНЫЙ ПРИНЦИП | Одно правило простыми словами',
      'ПРИМЕР НА ПРАКТИКЕ | Как это работает в реальной задаче',
      'ИТОГ | Что запомнить и применить сегодня'
    ].join('\n'),
    'personal-brand': [
      'ЛИЧНОЕ НАБЛЮДЕНИЕ | Тезис, который цепляет с первого кадра',
      'ОПЫТ И ВЫВОД | Что сработало на практике, а что нет',
      'ПОЛЬЗА ДЛЯ ЗРИТЕЛЯ | Конкретный совет в 1–2 строки',
      'ПОДПИСКА | Продолжение и разборы в профиле'
    ].join('\n'),
    'presentation': [
      'НАЗВАНИЕ ПРОЕКТА | Краткий подзаголовок и контекст',
      'ПРОБЛЕМА | Почему текущее решение не устраивает',
      'ПРЕДЛОЖЕНИЕ | Архитектура, этапы и ключевая ценность',
      'СЛЕДУЮЩИЙ ШАГ | Контакты и план запуска'
    ].join('\n'),
    'greeting': [
      'С ПРАЗДНИКОМ! | Тёплое приветствие в первом кадре',
      'ГЛАВНОЕ ПОЖЕЛАНИЕ | Энергии, ясности и новых побед',
      'ОСОБЫЕ СЛОВА | Личная строчка для близких или коллег',
      'ДО ВСТРЕЧИ! | С наилучшими пожеланиями'
    ].join('\n'),
    'free': [
      'СЦЕНА 1 | Короткий заголовок и подпись',
      'СЦЕНА 2 | Основная мысль кадра',
      'ФИНАЛ | Завершающий акцент'
    ].join('\n')
  };

  const VISUAL_TEMPLATES = [
    { id: 'graphite-gold', name: 'Graphite Gold', desc: 'Базовый графит, золотой заголовок, мягкий свет', accent: 'gold', align: 'center' },
    { id: 'signal', name: 'Сигнал / Карточка', desc: 'Стеклянная карточка по центру, чёткий контраст', accent: 'bull', align: 'left' },
    { id: 'fact', name: 'Факт / Тезис', desc: 'Акцентная линия под заголовком, деловой ритм', accent: 'gold', align: 'left' },
    { id: 'quote', name: 'Стекло / Цитата', desc: 'Полупрозрачная плашка 3D-стекла для мыслей и цитат', accent: 'warn', align: 'center' },
    { id: 'outro', name: 'Финальный кадр', desc: 'Чистый пэкшот с акцентом на бренд и подпись', accent: 'gold', align: 'center' }
  ];

  // Локальное состояние UI (не данные проекта)
  const uiState = {
    time: 0,
    playing: false,
    loop: false,
    frameId: 0,
    lastSceneId: null,
    pxPerSec: 32,
    safeZones: false,
    animations: true,
    watermark: true,
    customLogoUrl: null,
    pendingImport: null,
    toastTimer: 0
  };

  const shell = $('app');

  function showToast(message, isError = false) {
    const el = $('toast');
    el.textContent = message;
    el.classList.toggle('is-error', isError);
    el.classList.add('is-visible');
    clearTimeout(uiState.toastTimer);
    uiState.toastTimer = setTimeout(() => el.classList.remove('is-visible'), 3200);
  }

  function safeCall(fn, okMessage) {
    try {
      const result = fn();
      if (okMessage) showToast(okMessage);
      return result;
    } catch (err) {
      showToast(err?.message || 'Не удалось выполнить действие', true);
      return null;
    }
  }

  function formatTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    return `${String(mins).padStart(2, '0')}:${rem < 10 ? '0' : ''}${rem.toFixed(1)}`;
  }

  function getAspectInfo(aspect) {
    return (Studio.ASPECTS && Studio.ASPECTS[aspect]) || { width: 1080, height: 1920, label: aspect };
  }

  // Воспроизведение
  function stopPlayback() {
    if (uiState.frameId) {
      cancelAnimationFrame(uiState.frameId);
      uiState.frameId = 0;
    }
    uiState.playing = false;
    $('btn-play').textContent = '▶ Просмотр';
  }

  function startPlayback() {
    const { project } = Studio.getState();
    const total = Studio.getDuration(project.scenes);
    if (!total) return;
    if (uiState.time >= total) uiState.time = 0;

    uiState.playing = true;
    $('btn-play').textContent = '⏸ Пауза';
    const begin = performance.now() - uiState.time * 1000;

    const tick = (now) => {
      const currentTotal = Studio.getDuration(Studio.getState().project.scenes);
      uiState.time = (now - begin) / 1000;
      if (uiState.time >= currentTotal) {
        if (uiState.loop && currentTotal > 0) {
          uiState.time = 0;
          stopPlayback();
          startPlayback();
          return;
        }
        uiState.time = currentTotal;
        renderPreview(Studio.getState());
        stopPlayback();
        return;
      }
      renderPreview(Studio.getState());
      uiState.frameId = requestAnimationFrame(tick);
    };
    uiState.frameId = requestAnimationFrame(tick);
  }

  // Рендер предпросмотра и положения playhead
  function renderPreview(state) {
    const { project } = state;
    const scenes = project.scenes;
    const total = Studio.getDuration(scenes);
    uiState.time = Math.min(uiState.time, total);

    const activeIdx = scenes.length ? Studio.at(scenes, uiState.time) : -1;
    const activeScene = scenes.length ? (activeIdx < 0 ? scenes[scenes.length - 1] : scenes[activeIdx]) : null;

    const frame = $('stage-frame');
    const aspectClass = `aspect-${project.meta.aspect.replace(':', '-')}`;
    const style = activeScene?.style || { template: 'graphite-gold', accent: 'gold', align: 'center', transition: 'fade', bgMediaId: null, bgDim: 0.55 };

    frame.className = `stage-frame ${aspectClass} tpl-${style.template} accent-${style.accent} align-${style.align}`;

    // Фон сцены из медиабиблиотеки
    const bgEl = $('stage-bg');
    const mediaList = Studio.media?.list ? Studio.media.list() : [];
    const bgItem = style.bgMediaId ? mediaList.find((m) => m.id === style.bgMediaId && m.type === 'image') : null;
    bgEl.style.backgroundImage = bgItem ? `url("${bgItem.objectUrl}")` : '';
    $('stage-dim').style.background = `rgba(11, 16, 23, ${bgItem ? style.bgDim : 0.25})`;

    // Текст и анимация при смене сцены
    const content = $('stage-content');
    const sceneChanged = activeScene && activeScene.id !== uiState.lastSceneId;
    uiState.lastSceneId = activeScene ? activeScene.id : null;

    const headlineEl = $('stage-headline');
    const captionEl = $('stage-caption');
    const badgeEl = $('stage-badge');

    if (activeScene) {
      headlineEl.textContent = activeScene.title || 'Без заголовка';
      captionEl.textContent = activeScene.caption || '';
      if (style.template === 'signal') {
        badgeEl.hidden = false;
        badgeEl.textContent = style.accent === 'bull' ? 'BULL · СЦЕНАРИЙ' : style.accent === 'bear' ? 'BEAR · СЦЕНАРИЙ' : 'THS · КАРТОЧКА';
      } else {
        badgeEl.hidden = true;
      }
    } else {
      headlineEl.textContent = project.meta.brand === 'ths' ? 'THS MINI STUDIO' : project.meta.name;
      captionEl.textContent = 'Добавьте сцены слева или загрузите пресет категории';
      badgeEl.hidden = true;
    }

    if (sceneChanged && uiState.animations) {
      content.className = 'stage-content';
      content.style.setProperty('--tr-dur', `${activeScene.transitionDuration || 0.4}s`);
      void content.offsetWidth;
      if (style.transition && style.transition !== 'none') {
        content.classList.add(`tr-${style.transition}`);
      }
      if (activeScene.animation && activeScene.animation !== 'none') {
        content.classList.add(`anim-${activeScene.animation}`);
      }
    }

    // Водяной знак / бренд
    const wm = $('stage-watermark');
    wm.hidden = !uiState.watermark;
    const logoSrc = project.meta.brand === 'custom' && uiState.customLogoUrl ? uiState.customLogoUrl : 'assets/ths-shield.png';
    $('stage-watermark-img').src = logoSrc;
    $('stage-watermark-text').textContent = project.meta.brand === 'ths' ? 'THS' : (project.meta.name.slice(0, 14) || 'BRAND');
    $('brand-logo').src = logoSrc;
    $('brand-label').textContent = project.meta.brand === 'ths' ? 'THS / MINI STUDIO' : 'CUSTOM / MINI STUDIO';

    // Транспорт и бегунок
    $('seek-bar').max = total;
    $('seek-bar').value = uiState.time;
    $('timecode').textContent = `${formatTime(uiState.time)} / ${formatTime(total)}`;
    $('btn-play').disabled = !total;
    $('btn-prev-scene').disabled = !total;
    $('btn-next-scene').disabled = !total;

    // Playhead на таймлайне
    const labelWidth = window.innerWidth <= 860 ? 112 : 148;
    $('timeline-playhead').style.left = `${labelWidth + uiState.time * uiState.pxPerSec}px`;

    // Подсветка активной сцены в списке
    document.querySelectorAll('.scene-item').forEach((el) => {
      el.classList.toggle('is-playing', Boolean(activeScene && el.dataset.sceneId === activeScene.id));
    });
  }

  // Полный рендер по снимку состояния Studio
  function renderAll(state) {
    const { project, selectedId, canUndo, canRedo, dirty, lastSavedAt, engineMode } = state;
    const { meta, scenes } = project;

    // Верхняя панель
    if (document.activeElement !== $('project-name')) {
      $('project-name').value = meta.name;
    }
    $('project-category').value = meta.category || 'ths-crypto';
    $('project-fps').value = String(meta.fps || 30);
    $('project-resolution').value = meta.resolution || '1080p';
    document.body.dataset.brand = meta.brand || 'ths';
    $('btn-custom-logo').hidden = meta.brand !== 'custom';

    document.querySelectorAll('#aspect-switcher .seg-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.aspect === meta.aspect);
    });
    document.querySelectorAll('#brand-switcher .seg-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.brandMode === (meta.brand || 'ths'));
    });

    const aspectInfo = getAspectInfo(meta.aspect);
    $('stage-aspect-badge').textContent = `${meta.aspect} · ${aspectInfo.width}×${aspectInfo.height}`;
    $('stage-fps-badge').textContent = `${meta.fps || 30} fps · ${meta.resolution || '1080p'}`;
    $('engine-badge').textContent = engineMode === 'adapter-v1' ? 'v0.2 UI · adapter-v1' : 'v0.3 · core';

    const savePill = $('save-indicator');
    if (dirty) {
      savePill.textContent = 'Не сохранено';
      savePill.className = 'status-pill is-dirty';
    } else if (lastSavedAt) {
      savePill.textContent = 'На устройстве';
      savePill.className = 'status-pill is-saved';
    } else {
      savePill.textContent = 'Черновик';
      savePill.className = 'status-pill';
    }

    $('btn-undo').disabled = !canUndo;
    $('btn-redo').disabled = !canRedo;
    $('btn-save').disabled = false;

    // Список сцен слева
    $('scenes-count').textContent = `${scenes.length} / 100`;
    const listEl = $('scene-list');
    listEl.replaceChildren();
    scenes.forEach((sc, idx) => {
      const item = document.createElement('div');
      item.className = `scene-item${sc.id === selectedId ? ' is-selected' : ''}`;
      item.dataset.sceneId = sc.id;
      item.innerHTML = `
        <span class="scene-accent-bar accent-${sc.style?.accent || 'gold'}"></span>
        <div class="scene-item-info">
          <div class="scene-item-title"></div>
          <div class="scene-item-sub"></div>
        </div>
        <div class="scene-item-meta"></div>
      `;
      item.querySelector('.scene-item-title').textContent = `${idx + 1}. ${sc.title || 'Без заголовка'}`;
      item.querySelector('.scene-item-sub').textContent = sc.caption || '—';
      item.querySelector('.scene-item-meta').textContent = `${sc.locked ? '🔒 ' : ''}${sc.seconds}с`;
      item.onclick = () => {
        stopPlayback();
        Studio.selectScene(sc.id);
        uiState.time = Studio.getSceneStart(scenes, sc.id);
        renderPreview(Studio.getState());
      };
      listEl.append(item);
    });

    renderMediaLibrary(state);
    renderInspector(state);
    renderTimeline(state);
    renderPreview(state);
  }

  function renderMediaLibrary(state) {
    const mediaList = Studio.media?.list ? Studio.media.list() : [];
    const grid = $('media-list');
    grid.replaceChildren();

    const bgSelect = $('inp-bg-media');
    const prevVal = bgSelect.value;
    bgSelect.replaceChildren();
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = 'Без изображения (графит)';
    bgSelect.append(noneOpt);

    mediaList.forEach((item) => {
      if (item.type === 'image') {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = item.name;
        bgSelect.append(opt);
      }

      const card = document.createElement('div');
      card.className = 'media-card';
      if (item.type === 'image') {
        const img = document.createElement('img');
        img.className = 'media-preview';
        img.src = item.objectUrl;
        img.alt = item.name;
        card.append(img);
      } else {
        const box = document.createElement('div');
        box.className = 'media-preview';
        box.textContent = item.type === 'audio' ? '♪' : '▶';
        card.append(box);
      }
      const nameEl = document.createElement('div');
      nameEl.className = 'media-name';
      nameEl.textContent = item.name;
      card.append(nameEl);

      const row = document.createElement('div');
      row.className = 'btn-row';
      if (item.type === 'image') {
        const useBtn = document.createElement('button');
        useBtn.type = 'button';
        useBtn.className = 'btn btn-glass btn-sm';
        useBtn.textContent = 'На фон';
        useBtn.onclick = () => {
          const sel = Studio.getState().selectedId;
          if (!sel) return showToast('Сначала выберите сцену', true);
          safeCall(() => Studio.updateScene(sel, { style: { bgMediaId: item.id } }), 'Фон применён к сцене');
        };
        row.append(useBtn);
      }
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-sm';
      delBtn.textContent = '✕';
      delBtn.title = 'Удалить из проекта';
      delBtn.onclick = () => safeCall(() => Studio.media.remove(item.id), 'Медиафайл удалён из проекта');
      row.append(delBtn);

      card.append(row);
      grid.append(card);
    });

    const selected = state.project.scenes.find((s) => s.id === state.selectedId);
    bgSelect.value = selected?.style?.bgMediaId || prevVal || '';
  }

  function renderInspector(state) {
    const { project, selectedId } = state;
    const idx = project.scenes.findIndex((s) => s.id === selectedId);
    const sc = idx >= 0 ? project.scenes[idx] : null;

    $('inspector-empty').hidden = Boolean(sc);
    $('inspector-form').hidden = !sc;
    if (!sc) return;

    const locked = Boolean(sc.locked);
    $('locked-banner').hidden = !locked;

    const setField = (id, val) => {
      const el = $(id);
      el.disabled = locked;
      if (document.activeElement !== el) el.value = val;
    };

    setField('inp-title', sc.title);
    setField('inp-caption', sc.caption);
    setField('inp-seconds', sc.seconds);
    setField('inp-align', sc.style?.align || 'center');
    setField('inp-template', sc.style?.template || 'graphite-gold');
    setField('inp-accent', sc.style?.accent || 'gold');
    setField('inp-transition', sc.style?.transition || 'fade');
    setField('inp-transition-dur', sc.transitionDuration ?? 0.4);
    setField('inp-animation', sc.animation || 'soft-rise');
    setField('inp-bg-media', sc.style?.bgMediaId || '');
    setField('inp-bg-dim', sc.style?.bgDim ?? 0.55);
    $('bg-dim-value').textContent = `${Math.round((sc.style?.bgDim ?? 0.55) * 100)}%`;

    $('btn-scene-lock').textContent = locked ? '🔓 Открепить' : '🔒 Закрепить';
    $('btn-scene-left').disabled = locked || idx <= 0;
    $('btn-scene-right').disabled = locked || idx >= project.scenes.length - 1;
    $('btn-scene-del').disabled = locked;
  }

  function renderTimeline(state) {
    const { project, selectedId } = state;
    const scenes = project.scenes;
    const total = Studio.getDuration(scenes);
    const px = uiState.pxPerSec;

    $('timeline-total').textContent = `${total} с`;

    // Линейка времени
    const ruler = $('timeline-ruler');
    ruler.replaceChildren();
    const rulerMax = Math.max(20, total + 10);
    const laneWidth = rulerMax * px;
    ruler.style.width = `${laneWidth}px`;
    const step = px >= 40 ? 2 : 5;
    for (let s = 0; s <= rulerMax; s += step) {
      const tick = document.createElement('span');
      tick.className = 'ruler-tick';
      tick.style.left = `${s * px}px`;
      tick.textContent = `${s}с`;
      ruler.append(tick);
    }

    // Дорожка сцен
    const track = $('track-scenes');
    track.replaceChildren();
    track.style.width = `${laneWidth}px`;

    scenes.forEach((sc) => {
      const clip = document.createElement('div');
      clip.className = `tl-clip accent-${sc.style?.accent || 'gold'}${sc.id === selectedId ? ' is-selected' : ''}${sc.locked ? ' is-locked' : ''}`;
      clip.style.width = `${Math.max(28, sc.seconds * px - 2)}px`;
      clip.title = `${sc.title || 'Без заголовка'} (${sc.seconds} с)${sc.locked ? ' · закреплена' : ''}`;

      const title = document.createElement('span');
      title.className = 'tl-clip-title';
      title.textContent = `${sc.locked ? '🔒 ' : ''}${sc.title || 'Без заголовка'}`;

      const dur = document.createElement('span');
      dur.className = 'tl-clip-dur';
      dur.textContent = `${sc.seconds}с`;

      const handle = document.createElement('span');
      handle.className = 'tl-resize-handle';
      handle.title = 'Потяните для изменения длительности';

      handle.onpointerdown = (e) => {
        if (sc.locked) return;
        e.stopPropagation();
        const startX = e.clientX;
        const startSec = sc.seconds;
        handle.setPointerCapture(e.pointerId);
        const onMove = (ev) => {
          const deltaSec = Math.round((ev.clientX - startX) / uiState.pxPerSec);
          const nextSec = Math.max(1, Math.min(60, startSec + deltaSec));
          clip.style.width = `${Math.max(28, nextSec * uiState.pxPerSec - 2)}px`;
          dur.textContent = `${nextSec}с`;
        };
        const onUp = (ev) => {
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onUp);
          const deltaSec = Math.round((ev.clientX - startX) / uiState.pxPerSec);
          const nextSec = Math.max(1, Math.min(60, startSec + deltaSec));
          if (nextSec !== startSec) {
            safeCall(() => Studio.updateScene(sc.id, { seconds: nextSec }));
          }
        };
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
      };

      clip.onclick = () => {
        stopPlayback();
        Studio.selectScene(sc.id);
        uiState.time = Studio.getSceneStart(scenes, sc.id);
        renderPreview(Studio.getState());
      };

      clip.append(title, dur, handle);
      track.append(clip);
    });
  }

  // Галерея шаблонов
  function initTemplateGallery() {
    const wrap = $('template-gallery');
    wrap.replaceChildren();
    VISUAL_TEMPLATES.forEach((tpl) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'template-card';
      btn.innerHTML = `<strong></strong><span></span>`;
      btn.querySelector('strong').textContent = tpl.name;
      btn.querySelector('span').textContent = tpl.desc;
      btn.onclick = () => {
        const sel = Studio.getState().selectedId;
        if (!sel) return showToast('Сначала выберите сцену', true);
        safeCall(
          () => Studio.updateScene(sel, { style: { template: tpl.id, accent: tpl.accent, align: tpl.align } }),
          `Шаблон «${tpl.name}» применён`
        );
      };
      wrap.append(btn);
    });
  }

  // Перетаскиваемые разделители панелей
  function initResizers() {
    const bindDrag = (el, onDrag) => {
      if (!el) return;
      el.onpointerdown = (e) => {
        el.classList.add('is-dragging');
        el.setPointerCapture(e.pointerId);
        const onMove = (ev) => onDrag(ev);
        const onUp = () => {
          el.classList.remove('is-dragging');
          el.removeEventListener('pointermove', onMove);
          el.removeEventListener('pointerup', onUp);
        };
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
      };
    };

    bindDrag($('resize-left'), (e) => {
      const w = Math.max(220, Math.min(440, e.clientX - 8));
      document.documentElement.style.setProperty('--left-w', `${w}px`);
    });
    bindDrag($('resize-right'), (e) => {
      const w = Math.max(240, Math.min(460, window.innerWidth - e.clientX - 8));
      document.documentElement.style.setProperty('--right-w', `${w}px`);
    });
    bindDrag($('resize-timeline'), (e) => {
      const h = Math.max(130, Math.min(window.innerHeight * 0.45, window.innerHeight - e.clientY - 8));
      document.documentElement.style.setProperty('--timeline-h', `${h}px`);
    });
  }

  // Полноэкранный режим с фолбэком для iOS Safari
  function toggleFullscreen() {
    const previewShell = $('preview-shell');
    const exitBtn = $('btn-exit-fullscreen');

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    if (previewShell.classList.contains('is-pseudo-fullscreen')) {
      previewShell.classList.remove('is-pseudo-fullscreen');
      exitBtn.hidden = true;
      return;
    }

    if (previewShell.requestFullscreen) {
      previewShell.requestFullscreen().catch(() => {
        previewShell.classList.add('is-pseudo-fullscreen');
        exitBtn.hidden = false;
      });
    } else {
      previewShell.classList.add('is-pseudo-fullscreen');
      exitBtn.hidden = false;
    }
  }

  document.addEventListener('fullscreenchange', () => {
    $('btn-exit-fullscreen').hidden = !document.fullscreenElement;
  });

  // Импорт JSON с диалогом diff и отдельной защитой locked-сцен
  async function handleJsonFile(file) {
    if (!file) return;
    const zip=/\.zip$/i.test(file.name);
    if (!zip && file.size > 5 * 1024 * 1024) {
      return showToast('Размер файла превышает 5 МБ', true);
    }
    try {
      const packed=zip?await ThsFiles.unpack(file):null;
      const parsed=packed?packed.project:JSON.parse(await file.text());
      const projectPayload = parsed?.project && parsed?.type === 'ths-ai-task' ? parsed.project : parsed;
      const report = Studio.inspectImport(projectPayload);

      report.media=packed?.media;
      uiState.pendingImport = report;
      const summary = $('import-summary');
      summary.replaceChildren();
      const lines = [
        `Версия файла: v${report.sourceVersion}${report.migrated ? ' (автомиграция в v2)' : ''}`,
        `Сцен в файле: ${report.totalNew}`,
        `Добавлено: ${report.added} · Изменено: ${report.modified} · Удалено: ${report.removed} · Сменили позицию: ${report.moved} · Медиа: ${report.media?.length||0}`
      ];
      lines.forEach((line) => {
        const div = document.createElement('div');
        div.textContent = line;
        summary.append(div);
      });

      const hasLocked = report.lockedTouched.length > 0 || (report.media && Studio.getState().project.scenes.some(sc=>sc.locked));
      $('import-locked-box').hidden = !hasLocked;
      $('import-confirm-locked').checked = false;
      const ul = $('import-locked-list');
      ul.replaceChildren();
      report.lockedTouched.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = `Сцена #${item.index + 1} «${item.title}» — ${item.reason}`;
        ul.append(li);
      });

      if(report.media && hasLocked && !report.lockedTouched.length){
        const li=document.createElement('li');li.textContent='ZIP заменит медиатеку закреплённых сцен.';ul.append(li);
      }
      $('import-dialog').showModal();
    } catch (err) {
      showToast(`Ошибка чтения проекта: ${err.message}`, true);
    }
  }

  // Локальная проверка качества сцен (AI Studio раздел 7)
  function runLocalQa() {
    const { project } = Studio.getState();
    const box = $('ai-qa-report');
    box.replaceChildren();
    const notes = [];

    if (!project.scenes.length) {
      notes.push({ ok: false, text: 'В проекте пока нет ни одной сцены.' });
    } else {
      project.scenes.forEach((sc, i) => {
        if (!sc.title.trim() && !sc.caption.trim()) {
          notes.push({ ok: false, text: `Сцена #${i + 1} пустая.` });
        }
        if ((sc.title.length + sc.caption.length) > 180) {
          notes.push({ ok: false, text: `Сцена #${i + 1}: слишком длинный текст для экрана 9:16.` });
        }
        if (project.meta.category === 'ths-crypto') {
          const text = `${sc.title} ${sc.caption}`;
          if (text.includes('—')) {
            notes.push({ ok: false, text: `Сцена #${i + 1}: найдено длинное тире (по стандарту THS лучше дефис).` });
          }
          if (/100%\s*точност|гарантированн/i.test(text)) {
            notes.push({ ok: false, text: `Сцена #${i + 1}: формулировка с обещанием гарантии/100% точности.` });
          }
        }
      });
    }

    if (!notes.length) {
      notes.push({ ok: true, text: 'Базовая проверка пройдена: пустых и перегруженных сцен нет.' });
    }
    notes.forEach((n) => {
      const div = document.createElement('div');
      div.className = n.ok ? 'qa-ok' : 'qa-warn';
      div.textContent = `${n.ok ? '✓' : '⚠'} ${n.text}`;
      box.append(div);
    });
  }

  // Привязка всех событий интерфейса
  function bindEvents() {
    // Верхняя панель
    $('project-name').onchange = (e) => safeCall(() => Studio.setMeta({ name: e.target.value.trim() || 'Новый проект' }));
    $('project-category').onchange = (e) => safeCall(() => Studio.setMeta({ category: e.target.value }));
    $('project-fps').onchange = (e) => safeCall(() => Studio.setMeta({ fps: Number(e.target.value) }));
    $('project-resolution').onchange = (e) => safeCall(() => Studio.setMeta({ resolution: e.target.value }));

    $('aspect-switcher').onclick = (e) => {
      const btn = e.target.closest('[data-aspect]');
      if (!btn) return;
      safeCall(() => Studio.setMeta({ aspect: btn.dataset.aspect }));
    };

    $('brand-switcher').onclick = (e) => {
      const btn = e.target.closest('[data-brand-mode]');
      if (!btn) return;
      safeCall(() => Studio.setMeta({ brand: btn.dataset.brandMode }));
    };

    $('btn-custom-logo').onclick = () => $('input-custom-logo').click();
    $('input-custom-logo').onchange = (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (uiState.customLogoUrl) URL.revokeObjectURL(uiState.customLogoUrl);
      uiState.customLogoUrl = URL.createObjectURL(f);
      renderPreview(Studio.getState());
      showToast('Свой логотип загружен на текущую сессию');
    };

    $('btn-undo').onclick = () => { stopPlayback(); safeCall(() => Studio.undo()); };
    $('btn-redo').onclick = () => { stopPlayback(); safeCall(() => Studio.redo()); };

    $('btn-safe-zones').onclick = (e) => {
      uiState.safeZones = !uiState.safeZones;
      e.currentTarget.setAttribute('aria-pressed', String(uiState.safeZones));
      $('stage-safe-overlay').hidden = !uiState.safeZones;
    };

    $('btn-toggle-anim').onclick = (e) => {
      uiState.animations = !uiState.animations;
      e.currentTarget.setAttribute('aria-pressed', String(uiState.animations));
      document.body.classList.toggle('no-animations', !uiState.animations);
      showToast(uiState.animations ? 'Анимации включены' : 'Анимации отключены');
    };

    $('btn-max-workspace').onclick = (e) => {
      const active = shell.classList.toggle('workspace-max');
      e.currentTarget.setAttribute('aria-pressed', String(active));
    };

    $('btn-toggle-left').onclick = () => {
      shell.classList.remove('workspace-max');
      shell.classList.toggle('left-collapsed');
    };
    $('btn-toggle-right').onclick = () => {
      shell.classList.remove('workspace-max');
      shell.classList.toggle('right-collapsed');
    };

    $('btn-ai-toggle').onclick = (e) => {
      shell.classList.remove('workspace-max', 'right-collapsed');
      const isAi = document.querySelector('[data-right-tab="ai"]').classList.contains('is-active');
      const target = isAi ? 'inspector' : 'ai';
      switchRightTab(target);
      e.currentTarget.setAttribute('aria-pressed', String(target === 'ai'));
      if (window.innerWidth <= 860) setMobileTab(target === 'ai' ? 'ai' : 'inspector');
    };

    $('btn-new').onclick = () => {
      const { project } = Studio.getState();
      if ((project.scenes.length||Studio.media.list().length||$('script-input').value) && !confirm('Создать новый пустой проект? Несохранённые правки могут быть потеряны.')) return;
      stopPlayback();
      uiState.time = 0;
      $('script-input').value='';
      if(uiState.customLogoUrl) URL.revokeObjectURL(uiState.customLogoUrl);
      uiState.customLogoUrl=null;
      safeCall(() => Studio.newProject({ category: $('project-category').value, brand: project.meta.brand }), 'Создан новый проект');
    };

    $('btn-open').onclick = () => $('input-open-json').click();
    $('input-open-json').onchange = (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      handleJsonFile(file);
    };

    $('btn-save').onclick = $('btn-export').onclick = () => {
      stopPlayback(); Studio.export.start({time:uiState.time});
    };
    // Левая панель: вкладки и сценарий
    document.querySelectorAll('[data-left-tab]').forEach((btn) => {
      btn.onclick = () => switchLeftTab(btn.dataset.leftTab);
    });
    document.querySelectorAll('[data-right-tab]').forEach((btn) => {
      btn.onclick = () => switchRightTab(btn.dataset.rightTab);
    });

    $('btn-load-preset').onclick = () => {
      const cat = $('project-category').value;
      $('script-input').value = CATEGORY_PRESETS[cat] || CATEGORY_PRESETS.free;
      $('script-input').dispatchEvent(new Event('input'));
      showToast('Пресет подставлен в поле сценария');
    };

    $('btn-add-text').onclick = () => {
      const res = safeCall(() => Studio.addScenesFromText($('script-input').value), 'Сцены добавлены');
      if (res) $('script-input').value = '';
    };
    $('btn-add-blank').onclick = () => safeCall(() => Studio.addScene({ title: 'Новая сцена', caption: '', seconds: 5 }), 'Добавлена пустая сцена');
    $('btn-tl-add').onclick = () => safeCall(() => Studio.addScene({ title: 'Новая сцена', caption: '', seconds: 5 }), 'Добавлена пустая сцена');

    // Медиабиблиотека
    $('btn-upload-media').onclick = () => $('input-media-file').click();
    $('input-media-file').onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      for (const f of files) {
        try {
          await Studio.media.add(f);
        } catch (err) {
          showToast(err.message, true);
        }
      }
      if (files.length) showToast(`Загружено файлов в проект: ${files.length}`);
    };

    $('toggle-watermark').onchange = (e) => {
      uiState.watermark = e.target.checked;
      renderPreview(Studio.getState());
    };

    // Вставка скриншотов Ctrl+V
    window.addEventListener('paste', async (e) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((i) => i.type.startsWith('image/'));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      try {
        const added = await Studio.media.add(file);
        showToast(`Скриншот добавлен в Медиа (${added.name})`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Предпросмотр и транспорт
    $('preview-zoom').onchange = (e) => {
      const val = e.target.value;
      $('stage-frame').style.setProperty('--preview-scale', val === 'auto' ? '1' : val);
    };
    $('btn-fullscreen').onclick = toggleFullscreen;
    document.getElementById('mobile-full').onclick = toggleFullscreen;
    $('btn-exit-fullscreen').onclick = toggleFullscreen;

    $('btn-play').onclick = () => (uiState.playing ? stopPlayback() : startPlayback());
    $('btn-loop').onclick = (e) => {
      uiState.loop = !uiState.loop;
      e.currentTarget.setAttribute('aria-pressed', String(uiState.loop));
    };

    $('seek-bar').oninput = (e) => {
      stopPlayback();
      uiState.time = Number(e.target.value);
      renderPreview(Studio.getState());
    };

    $('btn-prev-scene').onclick = () => {
      stopPlayback();
      const { scenes } = Studio.getState().project;
      if (!scenes.length) return;
      const idx = Studio.at(scenes, Math.max(0, uiState.time - 0.2));
      const target = scenes[Math.max(0, idx - 1)] || scenes[0];
      Studio.selectScene(target.id);
      uiState.time = Studio.getSceneStart(scenes, target.id);
      renderPreview(Studio.getState());
    };

    $('btn-next-scene').onclick = () => {
      stopPlayback();
      const { scenes } = Studio.getState().project;
      if (!scenes.length) return;
      const idx = Studio.at(scenes, uiState.time);
      const target = scenes[Math.min(scenes.length - 1, (idx < 0 ? scenes.length - 1 : idx) + 1)];
      Studio.selectScene(target.id);
      uiState.time = Studio.getSceneStart(scenes, target.id);
      renderPreview(Studio.getState());
    };

    // Инспектор сцены
    const updateSelected = (patch) => {
      const sel = Studio.getState().selectedId;
      if (!sel) return;
      safeCall(() => Studio.updateScene(sel, patch));
    };

    $('inp-title').onchange = (e) => updateSelected({ title: e.target.value });
    $('inp-caption').onchange = (e) => updateSelected({ caption: e.target.value });
    $('inp-seconds').onchange = (e) => {
      const val = parseInt(e.target.value, 10);
      if (!Number.isInteger(val) || val < 1 || val > 60) {
        showToast('Длительность должна быть от 1 до 60 сек.', true);
        renderInspector(Studio.getState());
        return;
      }
      updateSelected({ seconds: val });
    };
    $('inp-align').onchange = (e) => updateSelected({ style: { align: e.target.value } });
    $('inp-template').onchange = (e) => updateSelected({ style: { template: e.target.value } });
    $('inp-accent').onchange = (e) => updateSelected({ style: { accent: e.target.value } });
    $('inp-transition').onchange = (e) => updateSelected({ style: { transition: e.target.value } });
    $('inp-transition-dur').onchange = (e) => updateSelected({ transitionDuration: Number(e.target.value) });
    $('inp-animation').onchange = (e) => updateSelected({ animation: e.target.value });
    $('inp-bg-media').onchange = (e) => updateSelected({ style: { bgMediaId: e.target.value || null } });
    $('inp-bg-dim').oninput = (e) => {
      $('bg-dim-value').textContent = `${Math.round(Number(e.target.value) * 100)}%`;
    };
    $('inp-bg-dim').onchange = (e) => updateSelected({ style: { bgDim: Number(e.target.value) } });

    $('btn-scene-lock').onclick = () => {
      const sel = Studio.getState().selectedId;
      if (sel) safeCall(() => Studio.toggleLock(sel));
    };
    $('btn-scene-dup').onclick = () => {
      const sel = Studio.getState().selectedId;
      if (sel) safeCall(() => Studio.duplicateScene(sel), 'Сцена продублирована');
    };
    $('btn-scene-left').onclick = () => {
      const { project, selectedId } = Studio.getState();
      const idx = project.scenes.findIndex((s) => s.id === selectedId);
      if (idx > 0) safeCall(() => Studio.moveScene(selectedId, idx - 1));
    };
    $('btn-scene-right').onclick = () => {
      const { project, selectedId } = Studio.getState();
      const idx = project.scenes.findIndex((s) => s.id === selectedId);
      if (idx >= 0 && idx < project.scenes.length - 1) safeCall(() => Studio.moveScene(selectedId, idx + 1));
    };
    $('btn-scene-del').onclick = () => {
      const sel = Studio.getState().selectedId;
      if (sel) safeCall(() => Studio.removeScene(sel), 'Сцена удалена');
    };

    // Таймлайн
    $('timeline-zoom').oninput = (e) => {
      uiState.pxPerSec = Number(e.target.value);
      renderTimeline(Studio.getState());
      renderPreview(Studio.getState());
    };

    $('btn-tl-tracks').onclick = (e) => {
      const expanded = e.currentTarget.getAttribute('aria-expanded') === 'true';
      e.currentTarget.setAttribute('aria-expanded', String(!expanded));
      document.querySelectorAll('[data-future-track]').forEach((row) => {
        row.hidden = expanded;
      });
    };

    $('timeline-ruler').onpointerdown = (e) => {
      stopPlayback();
      const rect = e.currentTarget.getBoundingClientRect();
      const seekAt = (clientX) => {
        const x = Math.max(0, clientX - rect.left);
        uiState.time = x / uiState.pxPerSec;
        renderPreview(Studio.getState());
      };
      seekAt(e.clientX);
      e.currentTarget.setPointerCapture(e.pointerId);
      const onMove = (ev) => seekAt(ev.clientX);
      const onUp = () => {
        e.currentTarget.removeEventListener('pointermove', onMove);
        e.currentTarget.removeEventListener('pointerup', onUp);
      };
      e.currentTarget.addEventListener('pointermove', onMove);
      e.currentTarget.addEventListener('pointerup', onUp);
    };

    // AI Studio (обмен JSON-заданиями без API)
    $('btn-run-qa').onclick = runLocalQa;
    $('btn-ai-export').onclick = () => {
      const { project } = Studio.getState();
      const payload = {
        type: 'ths-ai-task',
        version: 1,
        exportedAt: new Date().toISOString(),
        rules: 'Сохрани version 2 и не изменяй сцены с locked=true без прямого запроса. Верни обновлённый JSON проекта.',
        brief: {
          task: $('ai-task').value.trim(),
          scriptNotes: $('ai-script-notes').value.trim(),
          direction: $('ai-direction').value.trim(),
          visualBrief: $('ai-visual-brief').value.trim(),
          voiceBrief: $('ai-voice-brief').value.trim()
        },
        project
      };
      Studio.export.start({time:uiState.time});
      ThsFiles.offer(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),'THS-AI-'+Date.now()+'.json');
    };
    $('btn-ai-import').onclick = () => $('input-open-json').click();

    // Подтверждение импорта
    $('btn-import-apply').onclick = () => {
      const report = uiState.pendingImport;
      if (!report) return;
      const hasLocked = report.lockedTouched.length > 0 || (report.media && Studio.getState().project.scenes.some(sc=>sc.locked));
      const confirmLocked = $('import-confirm-locked').checked;
      if (hasLocked && !confirmLocked) {
        showToast('Подтвердите изменение закреплённых сцен флажком', true);
        return;
      }
      safeCall(() => {
        Studio.applyImport(report.normalizedProject, {
          media: report.media, hasLockedChanges: hasLocked,
          confirmLockedOverwrite: confirmLocked
        });
        uiState.pendingImport = null;
        uiState.time = 0;
        $('import-dialog').close();
      }, 'Проект успешно импортирован');
    };

    // Мобильная навигация
    document.querySelectorAll('[data-mobile-target]').forEach((btn) => {
      btn.onclick = () => setMobileTab(btn.dataset.mobileTarget);
    });

    // Горячие клавиши
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inField) {
        e.preventDefault();
        if (e.shiftKey) Studio.redo(); else Studio.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inField) {
        e.preventDefault();
        Studio.redo();
      } else if (e.code === 'Space' && !inField) {
        e.preventDefault();
        if (uiState.playing) stopPlayback(); else startPlayback();
      }
    });
  }

  function switchLeftTab(tab) {
    document.querySelectorAll('[data-left-tab]').forEach((b) => {
      const active = b.dataset.leftTab === tab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('[data-left-pane]').forEach((p) => {
      p.classList.toggle('is-active', p.dataset.leftPane === tab);
    });
  }

  function switchRightTab(tab) {
    document.querySelectorAll('[data-right-tab]').forEach((b) => {
      const active = b.dataset.rightTab === tab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('[data-right-pane]').forEach((p) => {
      p.classList.toggle('is-active', p.dataset.rightPane === tab);
    });
  }

  function setMobileTab(target) {
    document.body.dataset.mobileTab = target;
    document.querySelectorAll('[data-mobile-target]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mobileTarget === target);
    });
    if (target === 'scenes') switchLeftTab('script');
    if (target === 'media') switchLeftTab('media');
    if (target === 'inspector') switchRightTab('inspector');
    if (target === 'ai') switchRightTab('ai');
  }

  // Инициализация
  initTemplateGallery();
  initResizers();
  bindEvents();
  Studio.subscribe(renderAll);
  renderAll(Studio.getState());
  shell.inert=true;
  const warn=message=>{
    const banner=document.createElement('div');
    banner.className='storage-alert';banner.textContent='Автосохранение отключено. '+message;
    shell.prepend(banner);
  };
  ThsStorage(Studio,warn).catch(()=>warn('Скачайте ZIP перед выходом.')).finally(()=>shell.inert=false);
})();
