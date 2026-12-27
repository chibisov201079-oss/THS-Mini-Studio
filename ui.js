/**
 * THS Mini Studio v0.4 — Слой интерфейса (ui.js)
 * Основан строго на vector/core-engine (b20d10d).
 * Не изменяет состояние ядра напрямую; все операции идут через window.Studio API.
 */
(() => {
  'use strict';

  const Studio = window.Studio;
  if (!Studio || typeof Studio.getState !== 'function') {
    console.error('THS Mini Studio: Studio API не найден. Подключите core.js.');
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
    toastTimer: 0,
    fsIdleTimer: 0,
    deferredInstallPrompt: null,
    waitingSw: null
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
      if(result?.then)return result.then(value=>{if(okMessage)showToast(okMessage);return value})
        .catch(err=>{if($('projects-dialog').open)alert(err.message);else showToast(err.message,true)});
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

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} ГБ`;
    if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} МБ`;
    return `${Math.ceil(n / 1024)} КБ`;
  }

  function getAspectInfo(aspect) {
    return (Studio.ASPECTS && Studio.ASPECTS[aspect]) || { width: 1080, height: 1920, label: aspect };
  }

  // =========================================================================
  // PWA, SERVICE WORKER (СТРОГО ./ = /THS-Mini-Studio/) И ОФЛАЙН-СТАТУС
  // =========================================================================
  function initPwaAndSw() {
    const updateOnline = () => {
      $('offline-pill').hidden = navigator.onLine !== false;
    };
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    updateOnline();

    // Кнопка установки PWA на Android / ПК
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      uiState.deferredInstallPrompt = e;
      $('btn-install-pwa').hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      uiState.deferredInstallPrompt = null;
      $('btn-install-pwa').hidden = true;
      showToast('THS Mini Studio установлена на устройство');
    });

    $('btn-install-pwa').onclick = async () => {
      if (!uiState.deferredInstallPrompt) return;
      uiState.deferredInstallPrompt.prompt();
      try {
        await uiState.deferredInstallPrompt.userChoice;
      } catch {}
      uiState.deferredInstallPrompt = null;
      $('btn-install-pwa').hidden = true;
    };

    // Подсказка установки для iPhone Safari (не standalone)
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
    if (isIos && !isStandalone) {
      $('ios-install-tip').hidden = false;
    }

    // Регистрация Service Worker строго в пределах текущего каталога студии (./)
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
        const showUpdate = (worker) => {
          uiState.waitingSw = worker;
          $('sw-update-banner').hidden = false;
        };
        if (reg.waiting) showUpdate(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdate(worker);
            }
          });
        });
      }).catch(() => {});

      $('btn-sw-reload').onclick = () => {
        if (uiState.waitingSw) {
          uiState.waitingSw.postMessage({ type: 'SKIP_WAITING' });
        } else {
          window.location.reload();
        }
      };
      $('btn-sw-dismiss').onclick = () => {
        $('sw-update-banner').hidden = true;
      };
    }
  }

  // =========================================================================
  // ОПТИМИЗАЦИЯ ЭКРАННОЙ КЛАВИАТУРЫ (Android Chrome / iOS Safari)
  // =========================================================================
  function initVirtualKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    let baseHeight = window.innerHeight;

    const syncViewport = () => {
      const vh = Math.round(vv.height);
      document.documentElement.style.setProperty('--vvh', `${vh}px`);
      if (window.innerHeight > baseHeight) baseHeight = window.innerHeight;
      const activeTag = document.activeElement?.tagName;
      const inInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
      const kbOpen = window.innerWidth <= 860 && inInput && vh < baseHeight * 0.78;
      document.body.classList.toggle('keyboard-open', kbOpen);
      if (kbOpen && document.activeElement?.scrollIntoView) {
        requestAnimationFrame(() => document.activeElement.scrollIntoView({ block: 'nearest' }));
      }
    };

    vv.addEventListener('resize', syncViewport);
    window.addEventListener('focusin', syncViewport);
    window.addEventListener('focusout', () => {
      setTimeout(() => {
        const tag = document.activeElement?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          document.body.classList.remove('keyboard-open');
          document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
        }
      }, 120);
    });
    window.addEventListener('orientationchange', () => {
      setTimeout(() => {
        baseHeight = window.innerHeight;
        syncViewport();
      }, 250);
    });
    syncViewport();
  }

  // =========================================================================
  // ИНДИКАТОР ПРОГРЕССА ЭКСПОРТА (работает с export.js v0.3 + хук для v0.4)
  // =========================================================================
  function setExportProgress(percent, label, indeterminate = false) {
    const wrap = $('export-progress-wrap');
    const bar = $('export-progress-bar');
    const pctEl = $('export-progress-pct');
    const lblEl = $('export-stage-label');

    if (percent === null) {
      wrap.hidden = true;
      bar.classList.remove('is-indeterminate');
      bar.style.width = '0%';
      return;
    }

    wrap.hidden = false;
    bar.classList.toggle('is-indeterminate', Boolean(indeterminate));
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    bar.style.width = `${clamped}%`;
    pctEl.textContent = indeterminate ? '…' : `${clamped}%`;
    if (label) lblEl.textContent = label;
  }

  // Публичный хук для будущего export.js v0.4
  window.ThsExportProgress = (percent, label) => setExportProgress(percent, label, false);

  function initExportProgressObserver() {
    const infoEl = $('output-info');
    if (!infoEl || typeof MutationObserver === 'undefined') return;
    const obs = new MutationObserver(() => {
      const text = infoEl.textContent || '';
      const recMatch = text.match(/Запись\s+(\d+)\s*\/\s*(\d+)\s*с/i);
      if (recMatch) {
        const cur = Number(recMatch[1]);
        const tot = Math.max(1, Number(recMatch[2]));
        setExportProgress((cur / tot) * 100, `Запись ролика: ${cur} из ${tot} с`, false);
        return;
      }
      if (/Подготовка файла|Готовим MOV/i.test(text)) {
        setExportProgress(25, text, true);
        return;
      }
      if (/Файл готов|слайды без переходов\. Выберите/i.test(text)) {
        setExportProgress(100, 'Готово к сохранению', false);
        return;
      }
      if (/PNG сохраняет текущий кадр|остановлена|недоступна|Ошибка|Сократите|Пустой/i.test(text)) {
        setExportProgress(null);
      }
    });
    obs.observe(infoEl, { childList: true, characterData: true, subtree: true });
  }

  // =========================================================================
  // ПАМЯТЬ УСТРОЙСТВА И УПРАВЛЕНИЕ ПРОЕКТАМИ
  // =========================================================================
  async function refreshStorageAndProjects() {
    const state = Studio.getState();
    const { project, lastSavedAt } = state;

    // Расчёт объёма медиа текущего проекта (лимит ZIP: 64 МБ)
    const files = Studio.media?.files ? Studio.media.files() : [];
    const mediaBytes = files.reduce((sum, item) => sum + (item.file?.size || 0), 0);
    $('media-zip-usage').textContent = `${formatBytes(mediaBytes)} / 64 МБ`;

    // Оценка свободного места устройства через StorageManager API
    const quotaText = $('storage-quota-text');
    const quotaBar = $('storage-quota-bar');
    if (navigator.storage?.estimate) {
      try {
        const { usage = 0, quota = 0 } = await navigator.storage.estimate();
        if (quota > 0) {
          const pct = Math.min(100, Math.round((usage / quota) * 100));
          quotaText.textContent = `Занято ${formatBytes(usage)} из ${formatBytes(quota)} (${pct}%)`;
          quotaBar.style.width = `${Math.max(2, pct)}%`;
          quotaBar.classList.toggle('is-warn', pct >= 75 && pct < 90);
          quotaBar.classList.toggle('is-danger', pct >= 90);
        } else {
          quotaText.textContent = `Занято ${formatBytes(usage)}`;
          quotaBar.style.width = '4%';
        }
      } catch {
        quotaText.textContent = 'Квота не раскрывается браузером';
        quotaBar.style.width = '0%';
      }
    } else {
      quotaText.textContent = 'Квота не раскрывается браузером';
      quotaBar.style.width = '0%';
    }

    // Карточка активного черновика
    const draftCard = $('active-draft-card');
    draftCard.replaceChildren();
    const titleEl = document.createElement('strong');
    titleEl.textContent = project.meta.name || 'Без названия';
    const metaEl = document.createElement('span');
    metaEl.className = 'helper-text';
    const savedStr = lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : 'ещё не сохранялся';
    metaEl.textContent = `Сцен: ${project.scenes.length} · Медиа: ${files.length} · Формат: ${project.meta.aspect} · Сохранено: ${savedStr}`;
    draftCard.append(titleEl, metaEl);

    // Расширяемый список сохранённых проектов (под будущий storage.js multi-project API)
    const listBox = $('saved-projects-list');
    if (Studio.projects && typeof Studio.projects.list === 'function') {
      $('projects-multi-badge').textContent = 'Библиотека активна';
      $('projects-multi-badge').className = 'badge-ok';
      try {
        const projects = await Studio.projects.list();
        listBox.replaceChildren();
        if (!projects.length) {
          const p = document.createElement('p');
          p.className = 'helper-text';
          p.textContent = 'Сохранённых проектов пока нет.';
          listBox.append(p);
        } else {
          projects.forEach((item) => {
            const row = document.createElement('div');
            row.className = 'draft-card';
            const st = document.createElement('strong');
            st.textContent = item.name || item.id;
            const btns = document.createElement('div');
            btns.className = 'btn-row';
            const openBtn = document.createElement('button');
            openBtn.type = 'button';
            openBtn.className = 'btn btn-glass btn-sm';
            openBtn.textContent = 'Открыть';
            openBtn.onclick=()=>{
              if(!confirm('Заменить текущий черновик, включая закреплённые сцены? Сначала сохраните нужную копию.'))return;
              stopPlayback();
              safeCall(async()=>{await Studio.projects.open(item.id);uiState.time=0;renderPreview(Studio.getState());$('projects-dialog').close()},'Проект открыт');
            };
            const rename=openBtn.cloneNode(false);rename.textContent='Переименовать';
            rename.onclick=()=>{
              const name=prompt('Название копии',item.name);
              if(name)safeCall(async()=>{await Studio.projects.rename(item.id,name);await refreshStorageAndProjects()});
            };
            btns.append(rename);
            btns.append(openBtn);
            if (typeof Studio.projects.remove === 'function') {
              const delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.className = 'btn btn-danger btn-sm';
              delBtn.textContent = 'Удалить';
              delBtn.onclick=()=>{
                if(confirm('Удалить копию «'+item.name+'»?'))safeCall(async()=>{await Studio.projects.remove(item.id);await refreshStorageAndProjects()});
              };
              btns.append(delBtn);
            }
            row.append(st, btns);
            listBox.append(row);
          });
        }
      } catch (err) {
        showToast(err.message, true);
      }
    }
  }

  // =========================================================================
  // МОДУЛИ АУДИО И СУБТИТРОВ (ЧЕСТНОЕ ПОДКЛЮЧЕНИЕ ПО ГОТОВНОСТИ ЯДРА)
  // =========================================================================
  function syncFutureModuleCapabilities() {
    const audioReady = Boolean(Studio.audio && typeof Studio.audio.isAvailable === 'function' && Studio.audio.isAvailable());
    const audioBadge = $('audio-status-badge');
    if (audioReady) {
      audioBadge.textContent = 'audio.js активен';
      audioBadge.className = 'badge-ok';
      document.querySelectorAll('#audio-mixer-drawer input, #audio-mixer-drawer button').forEach((el) => { el.disabled = false; });
    }

    const subReady = Boolean(Studio.subtitles && typeof Studio.subtitles.isAvailable === 'function' && Studio.subtitles.isAvailable());
    const subBadge = $('subtitles-status-badge');
    if (subReady) {
      subBadge.textContent = 'subtitles.js активен';
      subBadge.className = 'badge-ok';
      ['sub-position', 'sub-size', 'sub-backdrop', 'btn-sub-auto', 'btn-sub-srt'].forEach((id) => {
        const el = $(id);
        if (el) el.disabled = false;
      });
    }
  }

  let tracksRevision=-1,lastTracksId;
  function renderSubtitlesList(state) {
    if(state.revision===tracksRevision&&state.project.meta.id===lastTracksId)return;
    tracksRevision=state.revision;lastTracksId=state.project.meta.id;
    const sub=Studio.subtitles,settings=sub.getSettings(),cues=sub.listCues();
    $('sub-position').value=settings.position;
    $('sub-size').value=settings.size;
    $('sub-backdrop').checked=settings.backdrop;
    $('sub-count').textContent='Реплик: '+cues.length;
    const wrap=$('subtitles-list');
    wrap.replaceChildren();
    for(const c of cues){
      const row=document.createElement('div');
      row.className='sub-cue';
      const jump=document.createElement('button');
      jump.type='button';jump.className='btn btn-ghost btn-sm';
      jump.textContent=formatTime(c.start)+' → '+formatTime(c.end);
      jump.onclick=()=>{stopPlayback();uiState.time=c.start;renderPreview(Studio.getState())};
      const edit=document.createElement('textarea');
      edit.rows=2;edit.value=c.text;edit.maxLength=1000;edit.setAttribute('aria-label','Текст реплики');
      edit.onchange=()=>safeCall(()=>sub.updateCue(c.id,{text:edit.value}));
      row.append(jump,edit);wrap.append(row);
    }
    if(!cues.length)wrap.textContent='Добавьте сцены и нажмите «Из сцен».';
    if(!Studio.audio.isAvailable())return;
    const mixer=Studio.audio.getMixer();
    $('audio-ducking').checked=mixer.music.ducking;
    for(const panel of document.querySelectorAll('.mixer-channel')){
      const key=panel.dataset.channel,channel=mixer[key];
      const set=patch=>safeCall(()=>Studio.audio.setChannel(key,patch));
      const vol=panel.querySelector('[data-vol]'),label=panel.querySelector('[data-vol-label]');
      vol.value=channel.volume;label.textContent=vol.value+'%';
      vol.oninput=()=>label.textContent=vol.value+'%';
      vol.onchange=()=>set({volume:Number(vol.value)});
      for(const action of ['mute','solo']){
        const button=panel.querySelector('[data-'+action+']');
        if(!button)continue;
        const prop=action==='mute'?'muted':'solo';
        button.setAttribute('aria-pressed',String(channel[prop]));
        button.onclick=()=>set({[prop]:!channel[prop]});
      }
      let area=panel.querySelector('.clips');
      if(!area){
        area=document.createElement('div');area.className='clips';panel.append(area);
      }
      const previous=area.querySelector('select')?.value;
      const select=document.createElement('select');
      select.setAttribute('aria-label','Аудиофайл');
      for(const item of Studio.media.list().filter(m=>m.type==='audio'))select.add(new Option(item.name,item.id));
      if(previous&&[...select.options].some(o=>o.value===previous))select.value=previous;
      const add=document.createElement('button');add.type='button';add.className='btn btn-glass btn-sm';
      add.textContent='Добавить у курсора';
      add.onclick=()=>safeCall(()=>Studio.audio.attachClip(key,select.value,uiState.time),'Клип добавлен');
      area.replaceChildren();
      if(select.length)area.append(select,add);
      else area.textContent='Загрузите звук в «Медиа»';
      for(const clip of Studio.audio.listClips(key)){
        const remove=document.createElement('button');remove.type='button';remove.className='btn btn-ghost btn-sm';
        remove.textContent='✕ '+formatTime(clip.start)+' · '+clip.name;
        remove.onclick=()=>safeCall(()=>Studio.audio.removeClip(key,clip.id));
        area.append(remove);
      }
    }
  }

  function bindTracks(){
    const sub=Studio.subtitles;
    $('sub-position').onchange=e=>sub.setSettings({position:e.target.value});
    $('sub-size').onchange=e=>sub.setSettings({size:e.target.value});
    $('sub-backdrop').onchange=e=>sub.setSettings({backdrop:e.target.checked});
    $('btn-sub-auto').onclick=()=>{
      if(!sub.listCues().length||confirm('Заменить реплики текстом текущих сцен?'))safeCall(()=>sub.generateFromScenes());
    };
    $('btn-sub-clear').onclick=()=>sub.clear();
    $('btn-sub-srt').onclick=()=>safeCall(()=>{
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([sub.exportSrt()],{type:'application/x-subrip;charset=utf-8'}));
      a.download='THS.srt';document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    });
    $('audio-ducking').onchange=e=>Studio.audio.setChannel('music',{ducking:e.target.checked});
    $('save-copy').onclick=()=>{
      const name=prompt('Название копии',Studio.getState().project.meta.name);
      if(name)safeCall(async()=>{await Studio.projects.saveAsNew(name);await refreshStorageAndProjects()},'Копия сохранена');
    };
  }

  let playbackAudio;
  function stopPlayback() {
    playbackAudio?.close().catch(()=>{});playbackAudio=null;
    if (uiState.frameId) {
      cancelAnimationFrame(uiState.frameId);
      uiState.frameId = 0;
    }
    uiState.playing = false;
    $('btn-play').textContent = '▶ Просмотр';
    $('fs-play').textContent = '▶ Просмотр';
  }

  window.ThsPauseScriptPlayback=stopPlayback;
  async function startPlayback() {
    const { project } = Studio.getState();
    const total = Studio.getDuration(project.scenes);
    if (!total) return;
    if (uiState.time >= total) uiState.time = 0;

    uiState.playing = true;
    $('btn-play').textContent = '⏸ Пауза';
    $('fs-play').textContent = '⏸ Пауза';
    if(project.audio?.clips.length){
      try{
        const ctx=playbackAudio=new AudioContext();
        await ctx.resume();
        const buffer=await Studio.audio.mix(project);
        if(playbackAudio!==ctx)return;
        const source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);source.start(0,uiState.time);
      }catch(err){stopPlayback();showToast(err.message,true);return}
    }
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

  function isFullscreenActive() {
    return Boolean(document.fullscreenElement || $('preview-shell').classList.contains('is-pseudo-fullscreen'));
  }

  function pokeFsHud() {
    const hud = $('fs-hud');
    if (!isFullscreenActive()) {
      hud.hidden = true;
      return;
    }
    hud.hidden = false;
    hud.classList.remove('is-idle');
    clearTimeout(uiState.fsIdleTimer);
    uiState.fsIdleTimer = setTimeout(() => {
      if (isFullscreenActive()) hud.classList.add('is-idle');
    }, 2800);
  }

  function toggleFullscreen() {
    const previewShell = $('preview-shell');
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    if (previewShell.classList.contains('is-pseudo-fullscreen')) {
      previewShell.classList.remove('is-pseudo-fullscreen');
      $('fs-hud').hidden = true;
      return;
    }
    if (previewShell.requestFullscreen) {
      previewShell.requestFullscreen().then(pokeFsHud).catch(() => {
        previewShell.classList.add('is-pseudo-fullscreen');
        pokeFsHud();
      });
    } else {
      previewShell.classList.add('is-pseudo-fullscreen');
      pokeFsHud();
    }
  }

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) {
      pokeFsHud();
    } else {
      $('fs-hud').hidden = true;
    }
  });

  // =========================================================================
  // РЕНДЕР ПРЕДПРОСМОТРА, ИНСПЕКТОРА И ТАЙМЛАЙНА
  // =========================================================================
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

    const bgEl = $('stage-bg');
    const mediaList = Studio.media?.list ? Studio.media.list() : [];
    const bgItem = style.bgMediaId ? mediaList.find((m) => m.id === style.bgMediaId && m.type === 'image') : null;
    bgEl.style.backgroundImage = bgItem ? `url("${bgItem.objectUrl}")` : '';
    $('stage-dim').style.background = `rgba(11, 16, 23, ${bgItem ? style.bgDim : 0.25})`;

    const content = $('stage-content');
    const cue=project.subtitles?.cues.find(c=>c.start<=uiState.time&&uiState.time<c.end&&c.text);
    const overlay=$('stage-sub');
    overlay.hidden=!cue;
    if(cue){
      const cfg=project.subtitles.settings;
      overlay.textContent=cue.text;
      overlay.style.top=({top:19,center:50,bottom:80}[cfg.position])+'%';
      overlay.style.fontSize=Math.max(9,Math.min(frame.clientWidth,frame.clientHeight)*({sm:.032,md:.044,lg:.057}[cfg.size]))+'px';
      overlay.style.background=cfg.backdrop?'rgba(0,0,0,.72)':'transparent';
    }
    const sceneChanged = activeScene && activeScene.id !== uiState.lastSceneId;
    uiState.lastSceneId = activeScene ? activeScene.id : null;

    const headlineEl = $('stage-headline');
    const captionEl = $('stage-caption');
    const badgeEl = $('stage-badge');

    if (activeScene) {
      headlineEl.textContent = activeScene.title || 'Без заголовка';
      captionEl.textContent = cue?.text===activeScene.caption?'':activeScene.caption || '';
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
      if (style.transition && style.transition !== 'none') content.classList.add(`tr-${style.transition}`);
      if (activeScene.animation && activeScene.animation !== 'none') content.classList.add(`anim-${activeScene.animation}`);
    }

    const wm = $('stage-watermark');
    wm.hidden = !uiState.watermark;
    const logoSrc = project.meta.brand === 'custom' && uiState.customLogoUrl ? uiState.customLogoUrl : 'assets/ths-shield.png';
    $('stage-watermark-img').src = logoSrc;
    $('stage-watermark-text').textContent = project.meta.brand === 'ths' ? 'THS' : (project.meta.name.slice(0, 14) || 'BRAND');
    $('brand-logo').src = logoSrc;
    $('brand-label').textContent = project.meta.brand === 'ths' ? 'THS / MINI STUDIO' : 'CUSTOM / MINI STUDIO';

    const tc = `${formatTime(uiState.time)} / ${formatTime(total)}`;
    $('seek-bar').max = total;
    $('seek-bar').value = uiState.time;
    $('timecode').textContent = tc;
    $('fs-time').textContent = tc;
    $('btn-play').disabled = !total;
    $('fs-play').disabled = !total;
    $('btn-prev-scene').disabled = !total;
    $('btn-next-scene').disabled = !total;

    const labelWidth = window.innerWidth <= 860 ? 110 : 148;
    $('timeline-playhead').style.left = `${labelWidth + uiState.time * uiState.pxPerSec}px`;

    document.querySelectorAll('.scene-item').forEach((el) => {
      el.classList.toggle('is-playing', Boolean(activeScene && el.dataset.sceneId === activeScene.id));
    });
  }

  function renderAll(state) {
    if(uiState.playing&&tracksRevision!==state.revision)stopPlayback();
    const { project, selectedId, canUndo, canRedo, dirty, lastSavedAt, engineMode } = state;
    const { meta, scenes } = project;

    if (document.activeElement !== $('project-name')) $('project-name').value = meta.name;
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
    $('engine-badge').textContent = engineMode === 'adapter-v1' ? 'v0.4 UI · adapter' : 'v0.5 · THS Studio';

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
    renderSubtitlesList(state);
    renderTimeline(state);
    renderPreview(state);
    syncFutureModuleCapabilities();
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
          if (nextSec !== startSec) safeCall(() => Studio.updateScene(sc.id, { seconds: nextSec }));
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

  function initTemplateGallery() {
    const wrap = $('template-gallery');
    wrap.replaceChildren();
    VISUAL_TEMPLATES.forEach((tpl) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'template-card';
      btn.innerHTML = '<strong></strong><span></span>';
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
      const h = Math.max(132, Math.min(window.innerHeight * 0.46, window.innerHeight - e.clientY - 8));
      document.documentElement.style.setProperty('--timeline-h', `${h}px`);
    });
  }

  // Импорт JSON / ZIP с diff и защитой locked-сцен (совместим с b20d10d)
  async function handleJsonFile(file) {
    if (!file) return;
    const zip = /\.zip$/i.test(file.name);
    if (!zip && file.size > 5 * 1024 * 1024) {
      return showToast('Размер файла превышает 5 МБ', true);
    }
    try {
      const packed = zip ? await window.ThsFiles.unpack(file) : null;
      const parsed = packed ? packed.project : JSON.parse(await file.text());
      const projectPayload = parsed?.project && parsed?.type === 'ths-ai-task' ? parsed.project : parsed;
      const report = Studio.inspectImport(projectPayload);

      report.media = packed?.media;
      report.script = packed?.script;
      uiState.pendingImport = report;
      const summary = $('import-summary');
      summary.replaceChildren();
      const lines = [
        `Версия файла: v${report.sourceVersion}${report.migrated ? ' (автомиграция в v2)' : ''}`,
        `Сцен в файле: ${report.totalNew}`,
        `Добавлено: ${report.added} · Изменено: ${report.modified} · Удалено: ${report.removed} · Сменили позицию: ${report.moved || 0} · Медиа: ${report.media?.length || 0}`
      ];
      lines.forEach((line) => {
        const div = document.createElement('div');
        div.textContent = line;
        summary.append(div);
      });

      const hasLocked = report.lockedTouched.length > 0 || Boolean(report.media && Studio.getState().project.scenes.some((sc) => sc.locked));
      $('import-locked-box').hidden = !hasLocked;
      $('import-confirm-locked').checked = false;
      const ul = $('import-locked-list');
      ul.replaceChildren();
      report.lockedTouched.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = `Сцена #${item.index + 1} «${item.title}» — ${item.reason}`;
        ul.append(li);
      });
      if (report.media && hasLocked && !report.lockedTouched.length) {
        const li = document.createElement('li');
        li.textContent = 'ZIP заменит медиатеку закреплённых сцен.';
        ul.append(li);
      }
      $('import-dialog').showModal();
    } catch (err) {
      showToast(`Ошибка чтения проекта: ${err.message}`, true);
    }
  }

  function runLocalQa() {
    const { project } = Studio.getState();
    const box = $('ai-qa-report');
    box.replaceChildren();
    const notes = [];

    if (!project.scenes.length) {
      notes.push({ ok: false, text: 'В проекте пока нет ни одной сцены.' });
    } else {
      project.scenes.forEach((sc, i) => {
        if (!sc.title.trim() && !sc.caption.trim()) notes.push({ ok: false, text: `Сцена #${i + 1} пустая.` });
        if ((sc.title.length + sc.caption.length) > 180) notes.push({ ok: false, text: `Сцена #${i + 1}: слишком длинный текст для вертикального кадра.` });
        if (project.meta.category === 'ths-crypto') {
          const text = `${sc.title} ${sc.caption}`;
          if (text.includes('—')) notes.push({ ok: false, text: `Сцена #${i + 1}: найдено длинное тире (по стандарту THS лучше дефис).` });
          if (/100%\s*точност|гарантированн/i.test(text)) notes.push({ ok: false, text: `Сцена #${i + 1}: формулировка с обещанием гарантии/100% точности.` });
        }
      });
    }
    if (!notes.length) notes.push({ ok: true, text: 'Базовая проверка пройдена: пустых и перегруженных сцен нет.' });
    notes.forEach((n) => {
      const div = document.createElement('div');
      div.className = n.ok ? 'qa-ok' : 'qa-warn';
      div.textContent = `${n.ok ? '✓' : '⚠'} ${n.text}`;
      box.append(div);
    });
  }

  function bindEvents() {
    $('project-name').onchange = (e) => safeCall(() => Studio.setMeta({ name: e.target.value.trim() || 'Новый проект' }));
    $('project-category').onchange = (e) => safeCall(() => Studio.setMeta({ category: e.target.value }));
    $('project-fps').onchange = (e) => safeCall(() => Studio.setMeta({ fps: Number(e.target.value) }));
    $('project-resolution').onchange = (e) => safeCall(() => Studio.setMeta({ resolution: e.target.value }));

    $('aspect-switcher').onclick = (e) => {
      const btn = e.target.closest('[data-aspect]');
      if (btn) safeCall(() => Studio.setMeta({ aspect: btn.dataset.aspect }));
    };

    $('brand-switcher').onclick = (e) => {
      const btn = e.target.closest('[data-brand-mode]');
      if (btn) safeCall(() => Studio.setMeta({ brand: btn.dataset.brandMode }));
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

    $('btn-projects').onclick = async () => {
      await refreshStorageAndProjects();
      $('projects-dialog').showModal();
    };
    $('btn-projects-close').onclick = () => $('projects-dialog').close();
    $('btn-proj-open').onclick = () => { $('projects-dialog').close(); $('input-open-json').click(); };
    $('btn-proj-new').onclick = () => { $('projects-dialog').close(); $('btn-new').click(); };
    $('btn-proj-zip').onclick = () => {
      $('projects-dialog').close();
      stopPlayback();
      Studio.export.start({ time: uiState.time });
      setTimeout(() => $('make-zip')?.click(), 60);
    };
    $('btn-proj-json').onclick = () => {
      $('projects-dialog').close();
      stopPlayback();
      Studio.export.start({ time: uiState.time });
      setTimeout(() => $('make-json')?.click(), 60);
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

    $('btn-toggle-left').onclick = () => { shell.classList.remove('workspace-max'); shell.classList.toggle('left-collapsed'); };
    $('btn-toggle-right').onclick = () => { shell.classList.remove('workspace-max'); shell.classList.toggle('right-collapsed'); };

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
      if ((project.scenes.length || Studio.media.list().length || $('script-input').value) && !confirm('Создать новый пустой проект? Несохранённые правки могут быть потеряны.')) return;
      stopPlayback();
      uiState.time = 0;
      $('script-input').value = '';
      if (uiState.customLogoUrl) URL.revokeObjectURL(uiState.customLogoUrl);
      uiState.customLogoUrl = null;
      safeCall(() => Studio.newProject({ category: $('project-category').value, brand: project.meta.brand }), 'Создан новый проект');
    };

    $('btn-open').onclick = () => $('input-open-json').click();
    $('input-open-json').onchange = (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      handleJsonFile(file);
    };

    $('btn-save').onclick = $('btn-export').onclick = () => {
      stopPlayback();
      setExportProgress(null);
      Studio.export.start({ time: uiState.time });
    };

    document.querySelectorAll('[data-left-tab]').forEach((btn) => { btn.onclick = () => switchLeftTab(btn.dataset.leftTab); });
    document.querySelectorAll('[data-right-tab]').forEach((btn) => { btn.onclick = () => switchRightTab(btn.dataset.rightTab); });

    $('btn-load-preset').onclick = () => {
      const cat = $('project-category').value;
      $('script-input').value = CATEGORY_PRESETS[cat] || CATEGORY_PRESETS.free;
      $('script-input').dispatchEvent(new Event('input'));
      showToast('Пресет подставлен в поле сценария');
    };

    $('btn-add-text').onclick = () => {
      const res = safeCall(() => Studio.addScenesFromText($('script-input').value), 'Сцены добавлены');
      if (res) {
        $('script-input').value = '';
        $('script-input').dispatchEvent(new Event('input'));
      }
    };
    $('btn-add-blank').onclick = () => safeCall(() => Studio.addScene({ title: 'Новая сцена', caption: '', seconds: 5 }), 'Добавлена пустая сцена');
    $('btn-tl-add').onclick = () => safeCall(() => Studio.addScene({ title: 'Новая сцена', caption: '', seconds: 5 }), 'Добавлена пустая сцена');

    $('btn-upload-media').onclick = () => $('input-media-file').click();
    $('input-media-file').onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      for (const f of files) {
        try { await Studio.media.add(f); } catch (err) { showToast(err.message, true); }
      }
      if (files.length) showToast(`Загружено файлов в проект: ${files.length}`);
    };

    $('toggle-watermark').onchange = (e) => { uiState.watermark = e.target.checked; renderPreview(Studio.getState()); };

    window.addEventListener('paste', async (e) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((i) => i.type.startsWith('image/'));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      try {
        const added = await Studio.media.add(file);
        showToast(`Скриншот добавлен в Медиа (${added.name})`);
      } catch (err) { showToast(err.message, true); }
    });

    $('preview-zoom').onchange = (e) => {
      const val = e.target.value;
      $('stage-frame').style.setProperty('--preview-scale', val === 'auto' ? '1' : val);
    };
    $('btn-fullscreen').onclick = toggleFullscreen;
    $('mobile-full').onclick = toggleFullscreen;
    $('btn-exit-fullscreen').onclick = toggleFullscreen;
    $('preview-shell').addEventListener('pointermove', pokeFsHud);
    $('preview-shell').addEventListener('click', pokeFsHud);

    $('btn-play').onclick = $('fs-play').onclick = () => (uiState.playing ? stopPlayback() : startPlayback());
    $('btn-loop').onclick = (e) => {
      uiState.loop = !uiState.loop;
      e.currentTarget.setAttribute('aria-pressed', String(uiState.loop));
    };

    $('seek-bar').oninput = (e) => { stopPlayback(); uiState.time = Number(e.target.value); renderPreview(Studio.getState()); };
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

    const updateSelected = (patch) => {
      const sel = Studio.getState().selectedId;
      if (sel) safeCall(() => Studio.updateScene(sel, patch));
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
    $('inp-bg-dim').oninput = (e) => { $('bg-dim-value').textContent = `${Math.round(Number(e.target.value) * 100)}%`; };
    $('inp-bg-dim').onchange = (e) => updateSelected({ style: { bgDim: Number(e.target.value) } });

    $('btn-scene-lock').onclick = () => { const sel = Studio.getState().selectedId; if (sel) safeCall(() => Studio.toggleLock(sel)); };
    $('btn-scene-dup').onclick = () => { const sel = Studio.getState().selectedId; if (sel) safeCall(() => Studio.duplicateScene(sel), 'Сцена продублирована'); };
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
    $('btn-scene-del').onclick = () => { const sel = Studio.getState().selectedId; if (sel) safeCall(() => Studio.removeScene(sel), 'Сцена удалена'); };

    $('timeline-zoom').oninput = (e) => {
      uiState.pxPerSec = Number(e.target.value);
      renderTimeline(Studio.getState());
      renderPreview(Studio.getState());
    };

    $('btn-tl-tracks').onclick = (e) => {
      const expanded = e.currentTarget.getAttribute('aria-expanded') === 'true';
      e.currentTarget.setAttribute('aria-expanded', String(!expanded));
      document.querySelectorAll('[data-future-track]').forEach((row) => { row.hidden = expanded; });
    };

    $('btn-tl-mixer').onclick = (e) => {
      const expanded = e.currentTarget.getAttribute('aria-expanded') === 'true';
      e.currentTarget.setAttribute('aria-expanded', String(!expanded));
      $('audio-mixer-drawer').hidden = expanded;
    };

    $('timeline-ruler').onpointerdown = (e) => {
      stopPlayback();
      const rect = e.currentTarget.getBoundingClientRect();
      const seekAt = (clientX) => {
        uiState.time = Math.max(0, clientX - rect.left) / uiState.pxPerSec;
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
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
      a.download = `THS-AI-Task-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      showToast('Файл задания для ИИ сохранён в JSON');
    };
    $('btn-ai-import').onclick = () => $('input-open-json').click();

    $('btn-import-apply').onclick = () => {
      const report = uiState.pendingImport;
      if (!report) return;
      const hasLocked = report.lockedTouched.length > 0 || Boolean(report.media && Studio.getState().project.scenes.some((sc) => sc.locked));
      const confirmLocked = $('import-confirm-locked').checked;
      if (hasLocked && !confirmLocked) {
        showToast('Подтвердите изменение закреплённых сцен флажком', true);
        return;
      }
      safeCall(() => {
        Studio.applyImport(report.normalizedProject, {
          hasLockedChanges: hasLocked,
          confirmLockedOverwrite: confirmLocked,
          media: report.media
        });
        if(typeof report.script==='string'){const input=$('script-input');input.value=report.script;input.dispatchEvent(new Event('input'))}
        uiState.pendingImport = null;
        uiState.time = 0;
        $('import-dialog').close();
      }, 'Проект успешно импортирован');
    };

    document.querySelectorAll('[data-mobile-target]').forEach((btn) => {
      btn.onclick = () => setMobileTab(btn.dataset.mobileTarget);
    });

    window.addEventListener('keydown', (e) => {
      if($('app').hidden)return;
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
    if (target === 'subtitles') switchRightTab('subtitles');
    if (target === 'ai') switchRightTab('ai');
  }

  // Инициализация (сохранена логика ThsStorage из b20d10d)
  bindTracks();
  initTemplateGallery();
  initResizers();
  bindEvents();
  initPwaAndSw();
  initVirtualKeyboard();
  initExportProgressObserver();
  Studio.subscribe(renderAll);
  renderAll(Studio.getState());

  if (typeof window.ThsStorage === 'function') {
    shell.inert = true;
    const warn = (message) => {
      const banner = document.createElement('div');
      banner.className = 'storage-alert';
      banner.textContent = 'Автосохранение отключено. ' + message;
      shell.prepend(banner);
    };
    window.ThsStorage(Studio, warn)
      .catch(() => warn('Скачайте ZIP перед выходом.'))
      .finally(() => { shell.inert = false;$('save-copy').disabled=!Studio.projects; });
  }
})();
