/* THS Mini Studio v0.6 — Touch Timeline UI Module (Gemini)
 * Strict consumer of API-REQUIREMENTS-v0.6.md (StudioVideoBridge + ThsVideoTimeline).
 * Zero CDN, zero external deps, Pointer Events touch trim & playhead scrubbing.
 * Mount with: const ui = window.ThsTimelineUI.mount(containerEl, bridge, options);
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ThsTimelineUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TRANSITION_LABELS = Object.freeze({
    'cut': 'Cut (без перехода)',
    'dissolve': 'Растворение',
    'dip-black': 'Затемнение',
    'slide-left': 'Сдвиг влево', 'slide-up':'Вылет вверх', 'flip-x':'Переворот X', 'flip-y':'Переворот Y', 'fold':'Складка', 'zoom-punch':'Зум-удар'
  });

  const TRANSITION_SHORT = Object.freeze({
    'cut': '|',
    'dissolve': '◐',
    'dip-black': '◑',
    'slide-left': '⇄', 'slide-up':'⇧','flip-x':'↔','flip-y':'↕','fold':'◧','zoom-punch':'⤢'
  });

  const KEYFRAME_PRESETS = Object.freeze([
    {
      id: 'zoom-hook',
      label: '⚡ Зум-хук',
      frames: [
        { at: 0, x: 0, y: 0, scale: 0.86, rotation: -4, opacity: 1, easing: 'smooth' },
        { at: 0.24, x: 0, y: 0, scale: 1.05, rotation: 0, opacity: 1, easing: 'ease-out' },
        { at: 1, x: 0, y: 0, scale: 1.12, rotation: 0, opacity: 1, easing: 'smooth' }
      ]
    },
    {
      id: 'push-in',
      label: '🔍 Наезд',
      frames: [
        { at: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, easing: 'smooth' },
        { at: 1, x: 0, y: 0, scale: 1.22, rotation: 0, opacity: 1, easing: 'ease-out' }
      ]
    },
    {
      id: 'pull-out',
      label: '🔭 Отъезд',
      frames: [
        { at: 0, x: 0, y: 0, scale: 1.22, rotation: 0, opacity: 1, easing: 'smooth' },
        { at: 1, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, easing: 'ease-out' }
      ]
    },
    {
      id: 'fly-left',
      label: '➡ Влёт слева',
      frames: [
        { at: 0, x: -0.22, y: 0, scale: 0.96, rotation: -2, opacity: 0.2, easing: 'smooth' },
        { at: 0.25, x: 0, y: 0, scale: 1.02, rotation: 0, opacity: 1, easing: 'ease-out' },
        { at: 1, x: 0.03, y: 0, scale: 1.06, rotation: 0, opacity: 1, easing: 'smooth' }
      ]
    },
    {
      id: 'fly-up',
      label: '⬆ Влёт снизу',
      frames: [
        { at: 0, x: 0, y: 0.22, scale: 0.94, rotation: 0, opacity: 0.2, easing: 'smooth' },
        { at: 0.25, x: 0, y: 0, scale: 1.02, rotation: 0, opacity: 1, easing: 'ease-out' },
        { at: 1, x: 0, y: -0.02, scale: 1.06, rotation: 0, opacity: 1, easing: 'smooth' }
      ]
    },
    {
      id: 'tilt-zoom',
      label: '🌀 Поворот + зум',
      frames: [
        { at: 0, x: -0.03, y: -0.02, scale: 0.92, rotation: -6, opacity: 1, easing: 'smooth' },
        { at: 0.5, x: 0, y: 0, scale: 1.08, rotation: 2, opacity: 1, easing: 'smooth' },
        { at: 1, x: 0.03, y: 0.02, scale: 1.16, rotation: 0, opacity: 1, easing: 'ease-out' }
      ]
    },
    {
      id: 'soft-fade',
      label: '✨ Плавный вход',
      frames: [
        { at: 0, x: 0, y: 0.04, scale: 0.97, rotation: 0, opacity: 0, easing: 'smooth' },
        { at: 0.22, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, easing: 'ease-out' },
        { at: 1, x: 0, y: 0, scale: 1.05, rotation: 0, opacity: 1, easing: 'smooth' }
      ]
    }
  ]);

  // The original audio timing/trim defines the validity of a computed beat grid.
  function beatSourceKey(state,trackId){
    const a=(state.timeline.audioClips||[]).find(c=>c.id===trackId&&c.role==='audio'&&!c.muted&&c.volume>0);
    if(!a)return null;
    const limit=Math.min(a.outMs,a.inMs+Math.max(0,state.layout.durationMs-a.startMs));
    return JSON.stringify([a.id,a.mediaId,a.startMs,a.inMs,a.outMs,limit]);
  }
  function transitionPreviewLayout(V,previous,next,type,durationMs){
    if(!previous||!next)throw Error('Для перехода нужны два клипа');
    return V.layout(V.normalize({version:1,clips:[previous,{...next,transition:{type,durationMs:type==='cut'?0:durationMs}}]}));
  }
  function transitionPreviewFrame(V,L,elapsedMs,holdMs=550){
    const incoming=L.items[1],d=incoming.transitionDurationMs,boundary=incoming.startMs;
    const cycle=holdMs*2+d,elapsed=((elapsedMs%cycle)+cycle)%cycle;
    const t=elapsed<holdMs?Math.max(0,boundary-1):elapsed<holdMs+d?boundary+Math.floor(elapsed-holdMs):Math.min(L.durationMs-1,boundary+d);
    return V.sampleLayoutAt(L,Math.min(L.durationMs-1,t));
  }
  // Preserve all positions if possible by changing only still-image lengths.
  // Never extend or trim video sources automatically. Otherwise return a plan
  // which requires an explicit confirmation when timestamps would change.
  function planBatchTransitions(V,raw,type,durationMs){
    const original=V.normalize(raw),before=V.layout(original);
    let next=original;
    for(let i=1;i<next.clips.length;i++)next=V.transition(next,next.clips[i].id,type,durationMs);
    const after=V.layout(next),sameTiming=(L)=>L.durationMs===before.durationMs&&L.items.every((it,i)=>it.startMs===before.items[i].startMs);
    let preserved= sameTiming(after)?next:null;
    if(!preserved){
      try{
        let candidate=next,following=before.items.at(-1).endMs-before.items.at(-1).startMs;
        for(let i=candidate.clips.length-2;i>=0;i--){
          const clip=candidate.clips[i],item=before.items[i],delta=before.items[i+1].startMs-item.startMs;
          const cap=type==='cut'?0:Math.min(durationMs,Math.floor(following/2));
          const target=delta+Math.min(cap,delta);
          const existing=item.endMs-item.startMs;
          if(target!==existing){
            if(clip.kind!=='image')throw Error('Требуется изменение видео');
            candidate=V.trim(candidate,clip.id,clip.inMs,clip.inMs+target);
          }
          following=target;
        }
        if(sameTiming(V.layout(candidate)))preserved=candidate;
      }catch(_){} // One of the real clips cannot be changed safely.
    }
    const newEnd=after.durationMs,oldEnd=before.durationMs;
    const tails=(items,end)=>items.filter(c=>Math.min(oldEnd,end(c))>Math.min(newEnd,end(c))&&c.startMs<oldEnd).length;
    return {next,preserved,oldEnd,newEnd,changedTiming:!sameTiming(after),tails:{
      titles:tails(original.titleClips||[],c=>c.endMs),
      audio:tails(original.audioClips||[],c=>c.startMs+c.outMs-c.inMs),
      marks:tails(original.markClips||[],c=>c.endMs),
      overlays:tails(original.overlayClips||[],c=>c.startMs+c.outMs-c.inMs)
    }};
  }

  const DEFAULT_IMAGE_MS = 3000;

  function fmtTime(ms) {
    const s = Math.max(0, ms) / 1000;
    const mins = Math.floor(s / 60);
    const secs = (s % 60).toFixed(2).padStart(5, '0');
    return `${String(mins).padStart(2, '0')}:${secs}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function mount(container, bridge, options = {}) {
    if (!container) throw new Error('ThsTimelineUI: container is required');
    if (!bridge || typeof bridge.getState !== 'function' || typeof bridge.dispatch !== 'function') {
      throw new Error('ThsTimelineUI: valid StudioVideoBridge is required');
    }

    const timelineApi = options.timelineApi || rootGlobal().ThsVideoTimeline;
    const LIMITS = timelineApi?.LIMITS || {
      MIN_CLIP_MS: 100,
      MAX_CLIPS: 100,
      MAX_TRANSITION_MS: 2000,
      DEFAULT_TRANSITION_MS: 400,
      MAX_IMAGE_CLIP_MS: 600000
    };
    const TYPES = timelineApi?.TYPES || ['cut', 'dissolve', 'dip-black', 'slide-left'];

    const uiState = {
      pxPerSec: options.initialPxPerSec || 64,
      aspect: options.initialAspect || '9:16',
      mode: 'montage', // 'montage' | 'script'
      frameStatus: 'ready', // 'ready' | 'loading' | 'error'
      frameMessage: '',
      exportJob: null,
      lastExport: null,
      mediaMeta: new Map(), // mediaId -> { name, kind, posterUrl }
      dragPreviewClip: null, // { id, inMs, outMs } during active handle drag
      beatGrid: null, // { bpm, beats, trackId, sourceKey }
      beatRevision: 0
    };
    let sheetCleanup = null;

    const posterUrls = new Map();
    let toastTimer = null;
    let exportAbort = null;
    let uid = 1;
    let geometryKey = null, mediaRev = 0, latestFrameId = -1;
    let persistenceApi = null, unsubscribePersistence = null, lastSaveStatus = null, zipBusy = false;
    let voiceAbort=null,voiceSession=null,voiceTimer=null;const audioClips=st=>st.timeline.audioClips||[],titleClips=st=>st.timeline.titleClips||[],overlays=st=>st.timeline.overlayClips||[],marks=st=>st.timeline.markClips||[];
    const nextClipId = () => `clip-${Date.now().toString(36)}-${uid++}`;

    // Build DOM skeleton
    container.innerHTML = `
      <div class="ths-v06-shell">
        <header class="ths-v06-topbar">
          <div class="ths-v06-brand-group">
            <div class="ths-v06-brand">
              <span class="ths-v06-dot"></span>
              <span>THS Studio v1.4.2</span>
            </div>
            <div class="ths-v06-tabs" role="tablist">
              <button class="ths-v06-tab active" data-tab="montage" type="button">Монтаж</button>
              <button class="ths-v06-tab" data-tab="script" type="button">Сценарий v0.5</button>
            </div>
            <button class="ths-v06-save-pill" data-act="open-project" data-el="save-pill" type="button" hidden title="Статус автосохранения и ZIP монтажа">Нет черновика</button>
          </div>
          <div class="ths-v06-top-actions">
            <select class="ths-v06-select" data-el="aspect" aria-label="Формат кадра">
              <option value="9:16" selected>9:16</option>
              <option value="4:5">4:5</option>
              <option value="1:1">1:1</option>
              <option value="16:9">16:9</option>
            </select>
            <button class="ths-v06-btn ths-v06-icon" data-act="undo" type="button" title="Отменить">↶</button>
            <button class="ths-v06-btn ths-v06-icon" data-act="redo" type="button" title="Повторить">↷</button>
            <button class="ths-v06-btn" data-act="new-montage" type="button">Новый</button>
            <button class="ths-v06-btn" data-act="open-project" data-el="btn-zip" type="button" hidden title="Сохранить или открыть ZIP монтажа">ZIP</button>
            <button class="ths-v06-btn ths-v06-gold" data-act="open-export" type="button">Экспорт</button>
          </div>
        </header>

        <main class="ths-v06-stage" data-view="montage">
          <section class="ths-v06-preview-card">
            <div class="ths-v06-hud" data-el="hud">
              <span class="ths-v06-pill" data-el="hud-mode">Single</span>
              <span class="ths-v06-pill ths-v06-pill-gain" data-el="hud-gain">Звук: —</span>
              <button class="ths-v06-pill" data-act="toggle-safe" type="button" title="Показать безопасные зоны Reels/TikTok">⊞ Зоны</button>
            </div>
            <div class="ths-v06-canvas-wrap" data-el="canvas-wrap">
              <canvas class="ths-v06-canvas" data-el="canvas" width="360" height="640"></canvas>
              <div class="ths-v06-frame-overlay" data-el="frame-overlay" hidden>Загрузка кадра…</div>
            </div>
            <div class="ths-v06-empty" data-el="empty" hidden>
              <h2>Новый монтаж THS Mini Studio</h2>
              <p>Добавьте видео или фото с устройства прямо на сенсорный таймлайн — без сценария и JSON.</p>
              <div class="ths-v06-empty-actions">
                <button class="ths-v06-btn ths-v06-gold" data-act="add-media" type="button">+ Добавить видео / фото</button>
                ${options.onLoadDemo ? '<button class="ths-v06-btn" data-act="load-demo" type="button">Загрузить тестовые клипы</button>' : ''}
              </div>
            </div>
          </section>

          <section class="ths-v06-transport">
            <div class="ths-v06-transport-group">
              <button class="ths-v06-btn ths-v06-gold ths-v06-icon" data-act="play-toggle" type="button" title="Старт / Пауза">▶</button>
              <button class="ths-v06-btn ths-v06-icon" data-act="to-start" type="button" title="В начало">⏮</button>
              <div class="ths-v06-timecode" data-el="timecode">00:00.00 <span>/ 00:00.00</span></div>
            </div>
            <div class="ths-v06-transport-group">
              <button class="ths-v06-btn ths-v06-icon" data-act="zoom-out" type="button" title="Уменьшить">−</button>
              <button class="ths-v06-btn ths-v06-icon" data-act="zoom-in" type="button" title="Увеличить">+</button>
              <button class="ths-v06-btn" data-act="add-media" type="button">+ Медиа</button>
              <button class="ths-v06-btn ths-v06-gold" data-act="pro-tools" type="button">Ещё</button>
              <input data-el="overlay-file-input" type="file" accept="video/*,image/*" hidden>
              <input data-el="file-input" type="file" accept="video/*,image/*" multiple hidden>
            </div>
          </section>

          <section class="ths-v06-timeline-card">
            <div class="ths-v06-audio-tools">
              <button class="ths-v06-btn ths-v06-gold" data-act="add-audio" type="button">♪ Добавить звук</button>
              <button class="ths-v06-btn" data-act="record-voice" type="button">🎙 Записать голос</button>
              <button class="ths-v06-btn" data-act="audio-list" type="button">Дорожки <span data-el="audio-count">0</span></button>
              <button class="ths-v06-btn" data-act="beat-sync" type="button" title="Синхронизация склеек с ударами музыки">♫ Под бит</button>
              <button class="ths-v06-btn ths-v14-beat-pill" data-act="clear-beats" data-el="beat-pill" type="button" hidden title="Скрыть сетку битов на таймлайне"></button>
              <button class="ths-v06-btn" data-act="fit-voice" type="button" title="Подогнать длительность слайдов под голосовые дорожки">⏱ Под голос</button>
              <button class="ths-v06-btn ths-v06-gold" data-act="title-list" type="button">＋ Текст</button><button class="ths-v06-btn ths-v06-gold" data-act="mark-list" type="button">🎯 Выделение</button>
              <input data-el="audio-file-input" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac,.webm" hidden>
            </div>
            <div class="ths-v06-timeline-scroll" data-el="timeline-scroll">
              <div class="ths-v06-timeline-canvas" data-el="timeline-canvas">
                <div class="ths-v06-ruler" data-el="ruler"></div>
                <div class="ths-v06-track" data-el="track"></div>
                <div class="ths-v06-audio-lane" data-el="audio-lane" hidden></div>
                <div class="ths-v06-title-lane" data-el="title-lane" hidden></div>
                <div class="ths-v06-overlay-lane" data-el="overlay-lane" hidden></div><div class="ths-v06-mark-lane" data-el="mark-lane" hidden></div>
                <div class="ths-v06-playhead" data-el="playhead">
                  <div class="ths-v06-playhead-knob" data-el="playhead-knob">▼</div>
                </div>
              </div>
            </div>
          </section>

          <section class="ths-v06-action-bar">
            <button class="ths-v06-btn" data-act="split" type="button">✂ Разделить</button>
            <button class="ths-v06-btn" data-act="trim" type="button">↔ Обрезать</button>
            <button class="ths-v06-btn ths-v06-gold" data-act="visual" type="button">🎬 Эффекты</button>
            <button class="ths-v06-btn" data-act="insert-before" type="button">＋ До</button>
            <button class="ths-v06-btn" data-act="insert-after" type="button">＋ После</button>
            <button class="ths-v06-btn" data-act="move-left" type="button">← Влево</button>
            <button class="ths-v06-btn" data-act="move-right" type="button">→ Вправо</button>
            <button class="ths-v06-btn" data-act="audio" type="button">🔊 Звук клипа</button>
            <button class="ths-v06-btn ths-v06-danger" data-act="remove" type="button">✕ Удалить</button>
          </section>
        </main>

        <section class="ths-v06-script-slot" data-view="script" hidden>
          <h2>Режим «Сценарий» (v0.5)</h2>
          <p>Действующий сценарный редактор v0.5 сохраняется без изменений и подключается в эту вкладку.</p>
          <button class="ths-v06-btn ths-v06-gold" data-act="back-montage" type="button">Вернуться в «Монтаж»</button>
        </section>
      </div>

      <div class="ths-v06-sheet-backdrop" data-el="sheet-backdrop" hidden>
        <div class="ths-v06-sheet">
          <div class="ths-v06-sheet-head">
            <div class="ths-v06-sheet-title" data-el="sheet-title"></div>
            <button class="ths-v06-btn ths-v06-icon" data-act="sheet-close" type="button">✕</button>
          </div>
          <div class="ths-v06-sheet-body" data-el="sheet-body"></div>
        </div>
      </div>

      <div class="ths-v14-drop-overlay" data-el="drop-overlay" hidden>
        <div class="ths-v14-drop-card">
          <strong>Перетащите медиа в THS Mini Studio</strong>
          <span>Видео, фото или музыка будут добавлены локально</span>
        </div>
      </div>

      <div class="ths-v06-toast" data-el="toast" hidden></div>
    `;

    const q = (sel) => container.querySelector(sel);
    const canvasEl = q('[data-el="canvas"]');
    if (typeof bridge.attachCanvas === 'function') {
      bridge.attachCanvas(canvasEl);
    }

    let pendingInsertMode = 'end'; // 'end' | 'before' | 'after'

    function showToast(msg) {
      const el = q('[data-el="toast"]');
      el.textContent = msg;
      el.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
    }

    function cancelVoice(){voiceAbort?.abort();voiceAbort=null;voiceSession=null;clearInterval(voiceTimer);voiceTimer=null}
    function openSheet(title, html) {
      if (typeof sheetCleanup === 'function') { try { sheetCleanup(); } catch (_) {} sheetCleanup = null; }
      if(voiceAbort)cancelVoice();
      q('[data-el="sheet-title"]').textContent = title;
      q('[data-el="sheet-body"]').innerHTML = html;
      q('[data-el="sheet-backdrop"]').hidden = false;
      const bodyEl = q('[data-el="sheet-body"]');
      if (bodyEl) bodyEl.scrollTop = 0;
    }

    function closeSheet() {
      if (typeof sheetCleanup === 'function') { try { sheetCleanup(); } catch (_) {} sheetCleanup = null; }
      if(voiceAbort)cancelVoice();
      q('[data-el="sheet-backdrop"]').hidden = true;
    }

    function registerMediaMeta(media, fallbackName) {
      if (!media || !media.mediaId) return;
      if (posterUrls.has(media.mediaId)) {
        URL.revokeObjectURL(posterUrls.get(media.mediaId));
        posterUrls.delete(media.mediaId);
      }
      let posterUrl = null;
      if (media.poster instanceof Blob) {
        posterUrl = URL.createObjectURL(media.poster);
        posterUrls.set(media.mediaId, posterUrl);
      }
      mediaRev++;
      uiState.mediaMeta.set(media.mediaId, {
        name: media.name || fallbackName || media.mediaId,
        kind: media.kind,
        posterUrl
      });
    }

    function getSelectedLayoutItem(st) {
      if (!st.selectedClipId) return null;
      return st.layout.items.find(it => it.clip.id === st.selectedClipId) || null;
    }

    function computeSplitTarget(st) {
      const item = getSelectedLayoutItem(st);
      if (!item) return null;
      const t = Math.round(st.playheadMs);
      if (t < item.startMs || t >= item.endMs) return null;
      const speed=item.clip.speed||1,sourceMs=item.clip.inMs+Math.floor((t-item.startMs)*speed),minSource=Math.max(LIMITS.MIN_CLIP_MS,Math.ceil(LIMITS.MIN_CLIP_MS*speed));
      if (sourceMs - item.clip.inMs < minSource || item.clip.outMs - sourceMs < minSource) {
        return null;
      }
      return { id: item.clip.id, sourceMs };
    }

    function render(st) {
      const clips = st.timeline.clips;
      const isEmpty = clips.length === 0;

      q('[data-el="empty"]').hidden = !isEmpty;
      q('[data-el="canvas-wrap"]').hidden = isEmpty;
      q('[data-el="hud"]').hidden = isEmpty;

      // Frame status overlay
      const overlay = q('[data-el="frame-overlay"]');
      if (st.status === 'seeking' || uiState.frameStatus === 'loading') {
        overlay.textContent = 'Загрузка кадра…';
        overlay.hidden = false;
      } else if (uiState.frameStatus === 'error') {
        overlay.textContent = uiState.frameMessage || 'Ошибка декодирования кадра';
        overlay.hidden = false;
      } else {
        overlay.hidden = true;
      }

      // HUD readout via cached layout
      if (!isEmpty && timelineApi && typeof timelineApi.sampleLayoutAt === 'function') {
        const sampleTime = st.layout.durationMs > 0
          ? Math.min(Math.round(st.playheadMs), st.layout.durationMs - 1)
          : 0;
        const frame = timelineApi.sampleLayoutAt(st.layout, sampleTime);
        if (frame.kind === 'single') {
          const l = frame.layers[0];
          const clipMeta = uiState.mediaMeta.get(l.mediaId);
          const rawName = clipMeta?.name || l.id;
          const shortName = rawName.length > 22 ? rawName.slice(0, 20) + '…' : rawName;
          q('[data-el="hud-mode"]').textContent = `${shortName} · ${(l.sourceMs / 1000).toFixed(2)}с`;
          q('[data-el="hud-gain"]').textContent = `Звук: ${Math.round(l.gain * 100)}%`;
        } else if (frame.kind === 'end') {
          q('[data-el="hud-mode"]').textContent = 'Конец';
          q('[data-el="hud-gain"]').textContent = 'Звук: 0%';
        } else {
          const pct = Math.round((frame.progress || 0) * 100);
          q('[data-el="hud-mode"]').textContent = `${TRANSITION_LABELS[frame.kind] || frame.kind} ${pct}%`;
          const gA = Math.round(frame.layers[0].gain * 100);
          const gB = Math.round(frame.layers[1].gain * 100);
          q('[data-el="hud-gain"]').textContent = `Микс: ${gA}% / ${gB}%`;
        }
      }

      // External track audio is independent of the original clip volume.
      if(!isEmpty){const playingAudio=audioClips(st).filter(a=>!a.muted&&a.volume>0&&st.playheadMs>=a.startMs&&st.playheadMs<a.startMs+a.outMs-a.inMs);
        if(playingAudio.length)q('[data-el="hud-gain"]').textContent+=' + дорожек: '+playingAudio.length;}
      // Timeline geometry
      const tlCanvas = q('[data-el="timeline-canvas"]');
      const ruler = q('[data-el="ruler"]');
      const track = q('[data-el="track"]');
      const audio=audioClips(st),titles=titleClips(st),over=overlays(st),mark=marks(st),markEnd=mark.reduce((end,t)=>Math.max(end,t.endMs),0),overEnd=over.reduce((end,t)=>Math.max(end,t.startMs+t.outMs-t.inMs),0),audioEnd=audio.reduce((end,a)=>Math.max(end,a.startMs+a.outMs-a.inMs),0),titleEnd=titles.reduce((end,t)=>Math.max(end,t.endMs),0);
      const durMs = Math.max(st.layout.durationMs, Math.min(Math.max(audioEnd,titleEnd,overEnd,markEnd),Math.max(st.layout.durationMs+300000,300000)),4000);
      q('[data-el="audio-count"]').textContent=audio.length;
      const widthPx = Math.max(320, Math.ceil((durMs / 1000) * uiState.pxPerSec) + 80);
      tlCanvas.style.width = `${widthPx}px`;

      if(uiState.beatGrid&&uiState.beatGrid.sourceKey!==beatSourceKey(st,uiState.beatGrid.trackId)){
        uiState.beatGrid=null;uiState.beatRevision++;
      }
      const beatKey = uiState.beatGrid ? String(uiState.beatRevision) : '';
      const newGeometryKey = [st.timelineRevision, st.selectedClipId, uiState.pxPerSec, mediaRev, beatKey].join('|');
      const beatPill = q('[data-el="beat-pill"]');
      if (beatPill) {
        if (uiState.beatGrid) {
          beatPill.hidden = false;
          beatPill.textContent = `♫ ${uiState.beatGrid.bpm} BPM ✕`;
        } else {
          beatPill.hidden = true;
        }
      }
      if (geometryKey !== newGeometryKey) {
      geometryKey = newGeometryKey;
      // Ruler ticks: adaptive interval prevents thousands of elements.
      ruler.innerHTML = '';
      const totalSec = Math.ceil(durMs / 1000) + 1;
      const tickStep = Math.max(1, Math.ceil(totalSec / 300));
      for (let s = 0; s <= totalSec; s += tickStep) {
        const tick = document.createElement('div');
        tick.className = 'ths-v06-tick';
        tick.style.left = `${s * uiState.pxPerSec}px`;
        tick.textContent = `${s}s`;
        ruler.appendChild(tick);
      }
      if (uiState.beatGrid?.beats?.length) {
        for (const bMs of uiState.beatGrid.beats) {
          if (bMs < 0 || bMs > durMs) continue;
          const bt = document.createElement('div');
          bt.className = 'ths-v14-beat-tick';
          bt.style.left = `${(bMs / 1000) * uiState.pxPerSec}px`;
          ruler.appendChild(bt);
        }
      }

      // Clips & Transition pills
      track.innerHTML = '';
      st.layout.items.forEach((item, idx) => {
        const c = item.clip;
        const meta = uiState.mediaMeta.get(c.mediaId);
        const leftPx = (item.startMs / 1000) * uiState.pxPerSec;
        const wPx = Math.max(38, ((item.endMs - item.startMs) / 1000) * uiState.pxPerSec);

        const el = document.createElement('div');
        el.className = `ths-v06-clip ${c.kind === 'image' ? 'kind-image' : ''} ${c.id === st.selectedClipId ? 'selected' : ''}`;
        el.style.left = `${leftPx}px`;
        el.style.width = `${wPx}px`;
        el.dataset.clipId = c.id;

        if (meta?.posterUrl) {
          el.style.backgroundImage = `linear-gradient(rgba(15,23,42,0.72), rgba(15,23,42,0.86)), url("${meta.posterUrl}")`;
          el.style.backgroundSize = 'cover';
          el.style.backgroundPosition = 'center';
        }

        const lenSec = ((item.endMs-item.startMs) / 1000).toFixed(1);
        const muteTag = c.kind === 'image' ? 'Фото' : (c.muted ? '🔇' : `🔊${Math.round(c.volume * 100)}%`);
        const rangeLabel = c.kind === 'image'
          ? `0.0–${lenSec}с`
          : `${(c.inMs / 1000).toFixed(1)}–${(c.outMs / 1000).toFixed(1)}с`;

        const kfs = c.visual?.keyframes;
        const kfBadge = kfs?.length ? ` · ◆${kfs.length}` : '';
        const kfBar = kfs?.length
          ? `<div class="ths-v14-clip-kf-bar" title="Ключевые кадры: ${kfs.length}">${kfs.map(f => `<span class="ths-v14-kf-dot" style="left:${Math.max(4, Math.min(96, f.at * 100))}%"></span>`).join('')}</div>`
          : '';
        el.innerHTML = `
          <div class="ths-v06-handle left" data-edge="in" title="Обрезать начало">‹</div>
          <div class="ths-v06-clip-head">
            <span class="ths-v06-clip-title">${escapeHtml(meta?.name || c.id)}</span>
            <span class="ths-v06-clip-badge">${lenSec}с${c.speed?' · '+c.speed+'×':''}${kfBadge}</span>
          </div>
          <div class="ths-v06-clip-meta">
            <span>${rangeLabel}</span>
            <span>${muteTag}</span>
          </div>
          ${kfBar}
          <div class="ths-v06-handle right" data-edge="out" title="Обрезать конец">›</div>
        `;

        el.addEventListener('pointerdown', (e) => {
          if (e.target.classList.contains('ths-v06-handle')) return;
          bridge.select(c.id);
        });

        el.querySelectorAll('.ths-v06-handle').forEach(handle => {
          handle.addEventListener('pointerdown', (e) => startTrimDrag(e, c, handle.dataset.edge));
        });

        track.appendChild(el);

        // Transition pill (never before index 0)
        if (idx > 0) {
          const pill = document.createElement('button');
          pill.type = 'button';
          const isCut = c.transition.type === 'cut';
          const clamped = !isCut && item.transitionDurationMs < c.transition.durationMs;
          pill.className = `ths-v06-tr-pill ${isCut ? 'is-cut' : ''} ${clamped ? 'is-clamped' : ''}`;
          const centerMs = item.startMs + item.transitionDurationMs / 2;
          pill.style.left = `${(centerMs / 1000) * uiState.pxPerSec}px`;
          pill.title = clamped
            ? `Переход ограничен: запрос ${(c.transition.durationMs / 1000).toFixed(2)}с → факт ${(item.transitionDurationMs / 1000).toFixed(2)}с`
            : 'Настроить переход';
          pill.textContent = isCut
            ? '|'
            : `${TRANSITION_SHORT[c.transition.type]} ${(item.transitionDurationMs / 1000).toFixed(1)}с`;
          pill.addEventListener('click', (e) => {
            e.stopPropagation();
            openTransitionSheet(c.id);
          });
          track.appendChild(pill);
        }
      });

      const lane=q('[data-el="audio-lane"]');lane.replaceChildren();lane.hidden=!audio.length;tlCanvas.classList.toggle('has-audio',audio.length>0);
      for(const a of audio){const el=document.createElement('button');el.type='button';el.className='ths-v06-audio-clip '+(a.role==='voice'?'voice':'file');
        el.style.left=(a.startMs/1000*uiState.pxPerSec)+'px';el.style.width=Math.max(38,(a.outMs-a.inMs)/1000*uiState.pxPerSec)+'px';
        const peaks=typeof bridge?.waveformPeaks==='function'?bridge.waveformPeaks(a.mediaId,28):null;
        const label=document.createElement('span');label.style.position='relative';label.style.zIndex='1';
        label.textContent=(a.role==='voice'?'🎙 ':'♪ ')+(uiState.mediaMeta.get(a.mediaId)?.name||'Аудио')+(a.muted?' 🔇':'');
        if(peaks?.length){const wf=document.createElement('span');wf.style.cssText='position:absolute;inset:2px 4px;display:flex;align-items:center;gap:1px;opacity:.34;pointer-events:none';
         for(const p of peaks){const b=document.createElement('i');b.style.cssText='flex:1;background:currentColor;border-radius:1px;height:'+Math.round(p*90)+'%';wf.append(b)}el.append(wf)}
        el.append(label);
        el.title='Настроить аудио';el.addEventListener('click',()=>openExternalAudioEdit(a.id));lane.append(el);
      }
      const titleLane=q('[data-el="title-lane"]');titleLane.replaceChildren();titleLane.hidden=!titles.length;tlCanvas.classList.toggle('has-titles',titles.length>0);
      for(const t of titles){const el=document.createElement('button');el.type='button';el.className='ths-v06-title-clip';
        el.style.left=(t.startMs/1000*uiState.pxPerSec)+'px';el.style.width=Math.max(38,(t.endMs-t.startMs)/1000*uiState.pxPerSec)+'px';
        el.textContent='T · '+t.text;el.title='Изменить титр';el.onclick=()=>openTitleEdit(t.id);titleLane.append(el)}
      const overlayLane=q('[data-el="overlay-lane"]');overlayLane.replaceChildren();overlayLane.hidden=!over.length;tlCanvas.classList.toggle('has-overlay',over.length>0);
      for(const a of over){const el=document.createElement('button');el.type='button';el.className='ths-v06-overlay-clip';el.style.left=(a.startMs/1000*uiState.pxPerSec)+'px';el.style.width=Math.max(38,(a.outMs-a.inMs)/1000*uiState.pxPerSec)+'px';el.textContent=(a.role==='logo'?'THS':'PIP')+' · '+(uiState.mediaMeta.get(a.mediaId)?.name||a.kind);el.onclick=()=>openOverlayEdit(a.id);overlayLane.append(el)}
      const markLane=q('[data-el="mark-lane"]');markLane.replaceChildren();markLane.hidden=!mark.length;tlCanvas.classList.toggle('has-marks',mark.length>0);
      for(const m of mark){const el=document.createElement('button');el.type='button';el.className='ths-v06-mark-clip';el.style.left=(m.startMs/1000*uiState.pxPerSec)+'px';el.style.width=Math.max(38,(m.endMs-m.startMs)/1000*uiState.pxPerSec)+'px';el.textContent=markName(m.kind);el.onclick=()=>openMarkEdit(m.id);markLane.append(el)}
      }
      // Playhead & timecode
      const playheadPx = (st.playheadMs / 1000) * uiState.pxPerSec;
      q('[data-el="playhead"]').style.left = `${playheadPx}px`;
      q('[data-el="timecode"]').innerHTML = `${fmtTime(st.playheadMs)} <span>/ ${fmtTime(st.layout.durationMs)}</span>`;
      if (st.status === 'playing') {
        const scroller = q('[data-el="timeline-scroll"]');
        if (scroller && scroller.clientWidth > 0) {
          const margin = Math.min(60, scroller.clientWidth * 0.2);
          if (playheadPx > scroller.scrollLeft + scroller.clientWidth - margin || playheadPx < scroller.scrollLeft + 10) {
            scroller.scrollLeft = Math.max(0, playheadPx - scroller.clientWidth * 0.35);
          }
        }
      }

      // Controls enable/disable
      const selItem = getSelectedLayoutItem(st);
      const selIdx = selItem ? clips.findIndex(c => c.id === selItem.clip.id) : -1;
      q('[data-act="undo"]').disabled = !st.canUndo;
      q('[data-act="redo"]').disabled = !st.canRedo;
      q('[data-act="play-toggle"]').textContent = st.status === 'playing' ? '⏸' : '▶';
      q('[data-act="play-toggle"]').disabled = st.layout.durationMs === 0;
      q('[data-act="split"]').disabled = !computeSplitTarget(st);
      q('[data-act="trim"]').disabled = !selItem;
      q('[data-act="visual"]').disabled=!selItem;
      q('[data-act="move-left"]').disabled = selIdx <= 0;
      q('[data-act="move-right"]').disabled = selIdx < 0 || selIdx >= clips.length - 1;
      q('[data-act="audio"]').disabled = !selItem;
      q('[data-act="remove"]').disabled = !selItem;
    }

    function startTrimDrag(e, clip, edge) {
      e.stopPropagation();
      e.preventDefault();
      bridge.pause();
      const startX = e.clientX;
      const origIn = clip.inMs;
      const origOut = clip.outMs;
      const speed=clip.speed||1,minSource=Math.max(LIMITS.MIN_CLIP_MS,Math.ceil(LIMITS.MIN_CLIP_MS*speed));
      const maxOut = clip.kind === 'image' ? origIn + LIMITS.MAX_IMAGE_CLIP_MS : clip.sourceDurationMs;
      let lastIn = origIn;
      let lastOut = origOut;
      const target = e.currentTarget;
      try { target.setPointerCapture(e.pointerId); } catch (_) {}

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const deltaMs = Math.round((dx / uiState.pxPerSec) * 1000 * speed);
        let nextIn = origIn;
        let nextOut = origOut;
        if (edge === 'in') {
          const minIn = clip.kind === 'image' ? Math.max(0, origOut - LIMITS.MAX_IMAGE_CLIP_MS) : 0;
          nextIn = Math.max(minIn, Math.min(origOut - minSource, origIn + deltaMs));
        } else {
          nextOut = Math.max(origIn + minSource, Math.min(maxOut, origOut + deltaMs));
        }
        if (nextIn !== lastIn || nextOut !== lastOut) {
          lastIn = nextIn;
          lastOut = nextOut;
          bridge.dispatch({ type: 'trim', id: clip.id, inMs: nextIn, outMs: nextOut, commit: false });
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (lastIn !== origIn || lastOut !== origOut) {
          bridge.dispatch({ type: 'trim', id: clip.id, inMs: lastIn, outMs: lastOut, commit: true });
          showToast(`Обрезка: ${(lastIn / 1000).toFixed(2)}с – ${(lastOut / 1000).toFixed(2)}с`);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }

    function scrubFromClientX(clientX) {
      const st = bridge.getState();
      const rect = q('[data-el="timeline-canvas"]').getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      const ms = Math.max(0, Math.min(st.layout.durationMs, Math.round((x / uiState.pxPerSec) * 1000)));
      bridge.seek(ms);
    }

    ['[data-el="ruler"]', '[data-el="playhead-knob"]'].forEach(sel => {
      q(sel).addEventListener('pointerdown', (e) => {
        e.preventDefault();
        bridge.pause();
        scrubFromClientX(e.clientX);
        const onMove = (ev) => scrubFromClientX(ev.clientX);
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });
    });

    function openTransitionSheet(clipId) {
      bridge.pause();
      const st = bridge.getState(),idx=st.layout.items.findIndex(x=>x.clip.id===clipId);
      const item=st.layout.items[idx],prevItem=st.layout.items[idx-1];
      if(!item||!prevItem)return;
      let curType=item.clip.transition.type,curDur=curType==='cut'?LIMITS.DEFAULT_TRANSITION_MS:item.clip.transition.durationMs;
      const ratio=canvasEl.width/canvasEl.height,pw=ratio>=1?280:Math.round(280*ratio),ph=ratio>=1?Math.round(280/ratio):280;
      openSheet('Переход между клипами', `
        <div class="ths-v14-tr-preview-wrap">
          <canvas class="ths-v14-tr-canvas" data-el="tr-preview" width="${pw}" height="${ph}"></canvas>
          <div class="ths-v14-tr-preview-meta"><span data-el="tr-preview-label"></span><span class="ths-v06-mono" data-el="tr-preview-dur"></span></div>
          <div class="ths-v06-info">Предпросмотр на миниатюрах A/B: общий композитор, настоящий формат и эффективная длительность. Без воспроизведения видео, звука и титров.</div>
        </div>
        <div class="ths-v06-pill-grid ths-v14-tr-grid" data-el="tr-types">
          ${TYPES.map(t=>`<button type="button" class="ths-v06-choice ${t===curType?'active':''}" data-type="${t}"><span class="ths-v14-tr-ico">${TRANSITION_SHORT[t]||'•'}</span> ${TRANSITION_LABELS[t]||t}</button>`).join('')}
        </div>
        <div class="ths-v06-field-row"><label>Длительность</label><input type="range" data-el="tr-dur" min="${LIMITS.MIN_CLIP_MS}" max="${LIMITS.MAX_TRANSITION_MS}" step="50" value="${curDur}" ${curType==='cut'?'disabled':''}><span data-el="tr-dur-val" class="ths-v06-mono">${(curDur/1000).toFixed(2)}с</span></div>
        <div class="ths-v06-info" data-el="tr-info"></div>
        <div class="ths-v06-field-row"><button type="button" class="ths-v06-btn ths-v06-gold" data-act="tr-apply" style="flex:1">Применить</button>${st.timeline.clips.length>2?'<button type="button" class="ths-v06-btn" data-act="tr-apply-all">Ко всем склейкам</button>':''}</div>
        <div class="ths-v06-info ths-v14-batch-warning" data-el="tr-batch-warning" hidden role="alert"><div data-el="tr-batch-message"></div><div class="ths-v06-field-row"><button type="button" class="ths-v06-btn ths-v06-gold" data-el="tr-confirm-all">Изменить тайминг</button><button type="button" class="ths-v06-btn" data-el="tr-cancel-all">Отмена</button></div></div>
      `);
      const previewCanvas=q('[data-el="tr-preview"]'),pCtx=previewCanvas.getContext('2d'),mediaApi=rootGlobal().ThsVideoMedia;
      const posters=new Map();
      for(const c of [prevItem.clip,item.clip]){
        const url=uiState.mediaMeta.get(c.mediaId)?.posterUrl,img=url?new Image():null;
        if(img)img.src=url;
        const placeholder=document.createElement('canvas');placeholder.width=pw;placeholder.height=ph;const x=placeholder.getContext('2d');
        const g=x.createLinearGradient(0,0,pw,ph);g.addColorStop(0,c.id===prevItem.clip.id?'#1e293b':'#3b2c17');g.addColorStop(1,'#0b1017');x.fillStyle=g;x.fillRect(0,0,pw,ph);x.fillStyle='#f5dfa7';x.font='600 14px system-ui';x.fillText(c.id===prevItem.clip.id?'Кадр A':'Кадр B',10,ph-16);
        posters.set(c.id,{img,placeholder});
      }
      let previewLayout,cycleStart=performance.now(),rafId=0,batch=null,closed=false;
      const durInput=q('[data-el="tr-dur"]'),durVal=q('[data-el="tr-dur-val"]'),pLabel=q('[data-el="tr-preview-label"]'),pDur=q('[data-el="tr-preview-dur"]'),warning=q('[data-el="tr-batch-warning"]');
      const invalidateBatch=()=>{batch=null;warning.hidden=true};
      function rebuild(){
        invalidateBatch();
        previewLayout=transitionPreviewLayout(timelineApi,prevItem.clip,item.clip,curType,curDur);cycleStart=performance.now();
        const d=previewLayout.items[1].transitionDurationMs;
        pLabel.textContent=TRANSITION_LABELS[curType]||curType;pDur.textContent=(d/1000).toFixed(2)+'с';
        q('[data-el="tr-info"]').textContent=curType==='cut'?'Без перекрытия кадров.':`Запрос: ${(curDur/1000).toFixed(2)}с, фактическое перекрытие: ${(d/1000).toFixed(2)}с. Ограничение — половина каждого клипа.`;
      }
      function renderTransitionFrame(now){
        if(closed)return;
        const frame=transitionPreviewFrame(timelineApi,previewLayout,now-cycleStart);
        pCtx.globalAlpha=1;pCtx.fillStyle='#000';pCtx.fillRect(0,0,pw,ph);
        for(const layer of frame.layers){
          const entry=posters.get(layer.id);if(!entry)continue;
          const source=entry.img?.complete&&entry.img.naturalWidth?entry.img:entry.placeholder;
          // The real editor uses the same compositor as native export. The
          // standalone adapter preview lacks Media and falls back to posters.
          if(mediaApi?.drawFrameLayer)mediaApi.drawFrameLayer(timelineApi,pCtx,source,pw,ph,layer);
          else {pCtx.save();try{pCtx.globalAlpha=layer.opacity;pCtx.translate(layer.translateX*pw,(layer.translateY||0)*ph);pCtx.translate(pw/2,ph/2);if(layer.skewY)pCtx.transform(1,layer.skewY,0,1,0,0);pCtx.scale(layer.scaleX??1,layer.scaleY??1);pCtx.translate(-pw/2,-ph/2);pCtx.drawImage(source,0,0,pw,ph)}finally{pCtx.restore()}}
        }
        rafId=requestAnimationFrame(renderTransitionFrame);
      }
      rebuild();rafId=requestAnimationFrame(renderTransitionFrame);
      sheetCleanup=()=>{closed=true;cancelAnimationFrame(rafId)};
      container.querySelectorAll('[data-el="tr-types"] .ths-v06-choice').forEach(btn=>btn.addEventListener('click',()=>{
        curType=btn.dataset.type;container.querySelectorAll('[data-el="tr-types"] .ths-v06-choice').forEach(b=>b.classList.toggle('active',b===btn));
        durInput.disabled=curType==='cut';rebuild();
      }));
      durInput.addEventListener('input',()=>{curDur=Number(durInput.value);durVal.textContent=(curDur/1000).toFixed(2)+'с';rebuild()});
      q('[data-act="tr-apply"]').addEventListener('click',()=>{
        bridge.dispatch({type:'transition',id:clipId,transitionType:curType,durationMs:curType==='cut'?0:curDur});
        closeSheet();showToast('Переход: '+TRANSITION_LABELS[curType]);
      });
      const applyBatch=(next,keptTiming=false)=>{bridge.replaceTimeline(next);closeSheet();showToast(keptTiming?'Переходы применены · тайминг сохранён · Undo':'Переходы применены · Undo доступен')};
      const applyAllBtn=q('[data-act="tr-apply-all"]');
      if(applyAllBtn)applyAllBtn.addEventListener('click',()=>{
        try{
          const raw=bridge.getState().timeline,plan=planBatchTransitions(timelineApi,raw,curType,curType==='cut'?0:curDur);
          if(plan.preserved){applyBatch(plan.preserved,true);return}
          if(!plan.changedTiming){applyBatch(plan.next);return}
          batch={plan,base:JSON.stringify(raw)};
          const {oldEnd,newEnd,tails}=plan,details=Object.entries({titles:'титры',audio:'аудио',marks:'выделения',overlays:'наложения'}).filter(([k])=>tails[k]).map(([k,l])=>l+': '+tails[k]);
          q('[data-el="tr-batch-message"]').textContent=`Сохранить все склейки без изменения исходных видео невозможно. Длительность: ${fmtTime(oldEnd)} → ${fmtTime(newEnd)}. Позиции склеек изменятся, звук и титры останутся на прежних абсолютных позициях.${details.length?' Дополнительно обрежется конец: '+details.join(', ')+'.':''} Продолжить?`;
          warning.hidden=false;warning.scrollIntoView({block:'nearest'});
        }catch(e){showToast(e.message||'Не удалось рассчитать переходы')}
      });
      q('[data-el="tr-cancel-all"]').onclick=invalidateBatch;
      q('[data-el="tr-confirm-all"]').onclick=()=>{
        try{if(!batch||batch.base!==JSON.stringify(bridge.getState().timeline))throw Error('Монтаж изменился; рассчитайте повторно');applyBatch(batch.plan.next)}catch(e){invalidateBatch();showToast(e.message)}
      };
    }

    function openTrimSheet() {
      const st = bridge.getState();
      const item = getSelectedLayoutItem(st);
      if (!item) return;
      const c = item.clip;
      const maxSec = c.kind === 'image'
        ? ((c.inMs + LIMITS.MAX_IMAGE_CLIP_MS) / 1000).toFixed(2)
        : (c.sourceDurationMs / 1000).toFixed(2);
      const srcInfo = c.kind === 'image'
        ? `Фото · виртуальный диапазон до ${(LIMITS.MAX_IMAGE_CLIP_MS / 1000).toFixed(0)}с`
        : `Исходное видео: ${(c.sourceDurationMs / 1000).toFixed(2)}с`;

      openSheet(`Точная обрезка (${c.id})`, `
        <div class="ths-v06-field-row">
          <label>Начало (сек)</label>
          <input type="number" data-el="trim-in" step="0.1" min="0" max="${maxSec}" value="${(c.inMs / 1000).toFixed(2)}">
        </div>
        <div class="ths-v06-field-row">
          <label>Конец (сек)</label>
          <input type="number" data-el="trim-out" step="0.1" min="0.1" max="${maxSec}" value="${(c.outMs / 1000).toFixed(2)}">
        </div>
        <div class="ths-v06-info">${srcInfo} · мин. сегмент ${(LIMITS.MIN_CLIP_MS / 1000).toFixed(2)}с</div>
        <button type="button" class="ths-v06-btn ths-v06-gold" data-act="trim-apply">Применить обрезку</button>
      `);

      q('[data-act="trim-apply"]').addEventListener('click', () => {
        const inMs = Math.round(Number(q('[data-el="trim-in"]').value) * 1000);
        const outMs = Math.round(Number(q('[data-el="trim-out"]').value) * 1000);
        try {
          bridge.dispatch({ type: 'trim', id: c.id, inMs, outMs, commit: true });
          closeSheet();
          showToast('Обрезка применена');
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    function openAudioSheet() {
      const st = bridge.getState();
      const item = getSelectedLayoutItem(st);
      if (!item) return;
      const c = item.clip;
      const isImg = c.kind === 'image';
      openSheet(`Звук клипа (${c.id})`, `
        <div class="ths-v06-field-row">
          <label>Громкость</label>
          <input type="range" data-el="aud-vol" min="0" max="100" value="${Math.round(c.volume * 100)}" ${isImg ? 'disabled' : ''}>
          <span data-el="aud-vol-val" class="ths-v06-mono">${Math.round(c.volume * 100)}%</span>
        </div>
        <div class="ths-v06-field-row">
          <label>Без звука (Mute)</label>
          <input type="checkbox" data-el="aud-mute" ${c.muted ? 'checked' : ''} ${isImg ? 'disabled' : ''}>
        </div>
        ${isImg ? '<div class="ths-v06-info">По контракту v0.6 фото на таймлайне принудительно без звука.</div>' : ''}
        <button type="button" class="ths-v06-btn ths-v06-gold" data-act="aud-apply" ${isImg ? 'disabled' : ''}>Сохранить звук</button>
      `);

      const vol = q('[data-el="aud-vol"]');
      const volVal = q('[data-el="aud-vol-val"]');
      vol.addEventListener('input', () => { volVal.textContent = `${vol.value}%`; });
      q('[data-act="aud-apply"]').addEventListener('click', () => {
        const v = Number(vol.value) / 100;
        const m = q('[data-el="aud-mute"]').checked;
        bridge.dispatch({ type: 'audio', id: c.id, volume: v, muted: m });
        closeSheet();
        showToast(m ? 'Звук клипа выключен' : `Громкость: ${Math.round(v * 100)}%`);
      });
    }

    function fmtSaveClock(ts, withSec = false) {
      try {
        const d = new Date(ts);
        return d.toLocaleTimeString('ru-RU', withSec
          ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
          : { hour: '2-digit', minute: '2-digit' });
      } catch {
        return '';
      }
    }

    function describeSaveStatus(st) {
      if (!st) return { short: 'Нет черновика', full: 'Нет сохранённого черновика', cls: '' };
      if (st.state === 'loading') return { short: 'Загрузка…', full: 'Восстановление локального черновика…', cls: 'is-saving' };
      if (st.state === 'pending' || st.state === 'saving') return { short: 'Сохранение…', full: 'Сохранение черновика в браузере…', cls: 'is-saving' };
      if (st.state === 'error') {
        const msg = st.message || 'Автосохранение недоступно';
        return { short: '⚠ Ошибка', full: `Ошибка сохранения: ${msg}. Рекомендуем сохранить ZIP.`, cls: 'is-error' };
      }
      if (st.savedAt === null || st.savedAt === undefined) {
        return { short: 'Нет черновика', full: 'Нет сохранённого черновика', cls: '' };
      }
      return {
        short: `Сохранено ${fmtSaveClock(st.savedAt, false)}`,
        full: `Локальный черновик сохранён в ${fmtSaveClock(st.savedAt, true)}`,
        cls: 'is-saved'
      };
    }

    function updateSaveIndicators(st) {
      lastSaveStatus = st;
      const pill = q('[data-el="save-pill"]');
      if (!pill) return;
      const info = describeSaveStatus(st);
      pill.textContent = info.short;
      pill.title = info.full;
      pill.className = `ths-v06-save-pill ${info.cls}`.trim();
      const sheetStatus = q('[data-el="proj-status-text"]');
      if (sheetStatus) {
        sheetStatus.textContent = info.full;
        sheetStatus.className = `ths-v06-info ${info.cls}`.trim();
      }
    }


    function audioStart(st){return st.layout.durationMs>100&&st.playheadMs<st.layout.durationMs-100?st.playheadMs:0}
    async function addExternalAudio(file,role='audio',startMs=audioStart(bridge.getState())){
      bridge.pause();
      const m=await bridge.importMedia(file,{forceKind:'audio'});registerMediaMeta(m,file.name);
      const id=nextClipId(),clip={id,mediaId:m.mediaId,sourceDurationMs:m.durationMs,startMs,inMs:0,outMs:m.durationMs,volume:role==='voice'?1:.65,muted:false,role};
      const result=bridge.dispatch({type:'insertAudio',clip});
      if(!audioClips(result).some(a=>a.id===id))throw Error('Звуковая дорожка не добавлена');
      showToast('Добавлен звук: '+file.name);
      openExternalAudioEdit(id);
    }

    const motionLabels={'none':'Без движения','zoom-in':'Плавное приближение','zoom-out':'Плавное отдаление','pan-left':'Панорама влево','pan-right':'Панорама вправо','pan-up':'Панорама вверх','pan-down':'Панорама вниз'};
    function keyframePanel(frames, withPreview = false){
      const presetsHtml = KEYFRAME_PRESETS.map(p =>
        `<button type="button" class="ths-v14-preset-chip" data-kf-preset="${p.id}">${p.label}</button>`
      ).join('');
      const previewHtml = withPreview ? `
        <div class="ths-v14-kf-stage" data-el="kf-stage">
          <canvas class="ths-v14-kf-canvas" data-el="kf-canvas" width="216" height="270"></canvas>
          <div class="ths-v14-kf-scrubber">
            <button type="button" class="ths-v06-btn ths-v06-icon" data-el="kf-play" title="Предпросмотр анимации">▶</button>
            <input type="range" data-el="kf-scrub" min="0" max="100" step="1" value="0">
            <span class="ths-v06-mono" data-el="kf-pct">0%</span>
          </div>
          <div class="ths-v14-kf-hint">Тяните кадр пальцем/мышью, чтобы сдвинуть X/Y выбранного ключевого кадра</div>
        </div>` : '';
      return `<details class="ths-v06-keyframes" ${frames?'open':''}><summary>◆ Ключевые кадры · анимация</summary>
        <label class="ths-v14-check-row"><input type="checkbox" data-el="kf-enabled" ${frames?'checked':''}> Включить свою анимацию (видна в экспорте)</label>
        <div class="ths-v14-kf-preset-row" data-el="kf-presets">${presetsHtml}</div>
        ${previewHtml}
        <div class="ths-v14-kf-tabs" data-el="kf-tabs"></div>
        <div data-el="kf-rows"></div>
        <button type="button" class="ths-v06-btn" data-el="kf-add" style="width:100%;">＋ Промежуточный кадр</button></details>`;
    }
    function initKeyframes(initial, previewOpts = null){
      const host=q('[data-el="kf-rows"]'),tabs=q('[data-el="kf-tabs"]'),enable=q('[data-el="kf-enabled"]'),add=q('[data-el="kf-add"]');
      const presetsWrap=q('[data-el="kf-presets"]');
      const defaults=[{at:0,x:0,y:0,scale:1,rotation:0,opacity:1,easing:'smooth'},{at:1,x:0,y:0,scale:1.15,rotation:0,opacity:1,easing:'smooth'}];
      let frames=(initial||defaults).map(f=>({easing:'smooth',...f}));
      let activeIdx=0;
      let previewProgress=0;
      let playingLoop=false;
      let rafId=0, loopStart=0;

      const kfCanvas=q('[data-el="kf-canvas"]'),kfScrub=q('[data-el="kf-scrub"]'),kfPct=q('[data-el="kf-pct"]'),kfPlay=q('[data-el="kf-play"]');
      let posterImg=null;
      if(previewOpts?.posterUrl && typeof Image!=='undefined'){
        posterImg=new Image();
        posterImg.onload=()=>drawKfPreview();
        posterImg.src=previewOpts.posterUrl;
      }

      function read(){
        return [...host.children].map(row=>{
          const n=k=>{const v=row.querySelector('[data-k="'+k+'"]').value;return v.trim()===''?NaN:Number(v)};
          return {at:n('at')/100,x:n('x')/100,y:n('y')/100,scale:n('scale')/100,rotation:n('rotation'),opacity:n('opacity')/100,easing:row.querySelector('[data-k="easing"]').value};
        });
      }

      function drawKfPreview(){
        if(!kfCanvas)return;
        const ctx=kfCanvas.getContext?.('2d');if(!ctx)return;
        const w=kfCanvas.width,h=kfCanvas.height;
        ctx.save();
        const grad=ctx.createLinearGradient(0,0,w,h);
        grad.addColorStop(0,'#1e292e');grad.addColorStop(.5,'#0b1117');grad.addColorStop(1,'#241e18');
        ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
        // Subtle rule-of-thirds guides
        ctx.strokeStyle='rgba(212,175,106,0.14)';ctx.lineWidth=1;
        ctx.beginPath();ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();

        let safeFrames=frames;
        try{
          const live=read();
          if(live.length>=2&&live.every((f,idx)=>Number.isFinite(f.at)&&(!idx||f.at>live[idx-1].at)))safeFrames=live;
        }catch(_){}
        const m=enable.checked?timelineApi.motionAt(safeFrames,previewProgress):{x:0,y:0,scale:1,rotation:0,opacity:1};
        ctx.save();
        ctx.globalAlpha=Math.max(0,Math.min(1,m.opacity));
        ctx.translate(w/2+m.x*w,h/2+m.y*h);
        ctx.rotate((m.rotation||0)*Math.PI/180);
        ctx.scale(m.scale||1,m.scale||1);
        ctx.translate(-w/2,-h/2);
        if(posterImg&&posterImg.complete&&posterImg.naturalWidth>0){
          const k=Math.min((w*0.84)/posterImg.naturalWidth,(h*0.84)/posterImg.naturalHeight);
          const dw=posterImg.naturalWidth*k,dh=posterImg.naturalHeight*k;
          ctx.drawImage(posterImg,(w-dw)/2,(h-dh)/2,dw,dh);
          ctx.strokeStyle='rgba(212,175,106,0.7)';ctx.lineWidth=1.5;ctx.strokeRect((w-dw)/2,(h-dh)/2,dw,dh);
        }else{
          const bw=w*0.72,bh=h*0.64,bx=(w-bw)/2,by=(h-bh)/2;
          ctx.fillStyle='#172030';ctx.fillRect(bx,by,bw,bh);
          ctx.strokeStyle='#D4AF6A';ctx.lineWidth=2;ctx.strokeRect(bx,by,bw,bh);
          ctx.fillStyle='#F5DFA7';ctx.font='700 13px Inter, system-ui, sans-serif';ctx.textAlign='center';
          ctx.fillText('THS FRAME',w/2,h/2+4);
        }
        ctx.restore();
        ctx.restore();
      }

      function stopLoop(){
        playingLoop=false;
        if(rafId){cancelAnimationFrame(rafId);rafId=0}
        if(kfPlay)kfPlay.textContent='▶';
      }

      function tickLoop(now){
        if(!playingLoop)return;
        const p=((now-loopStart)%2200)/2200;
        previewProgress=p;
        if(kfScrub)kfScrub.value=String(Math.round(p*100));
        if(kfPct)kfPct.textContent=`${Math.round(p*100)}%`;
        drawKfPreview();
        rafId=requestAnimationFrame(tickLoop);
      }

      if(kfPlay){
        kfPlay.onclick=()=>{
          if(playingLoop){stopLoop();return}
          enable.checked=true;
          playingLoop=true;
          loopStart=(typeof performance!=='undefined'?performance.now():Date.now())-previewProgress*2200;
          kfPlay.textContent='⏸';
          rafId=requestAnimationFrame(tickLoop);
        };
      }
      if(kfScrub){
        kfScrub.oninput=()=>{
          stopLoop();
          previewProgress=Number(kfScrub.value)/100;
          if(kfPct)kfPct.textContent=`${Math.round(previewProgress*100)}%`;
          drawKfPreview();
        };
      }
      if(kfCanvas){
        kfCanvas.addEventListener('pointerdown',(e)=>{
          e.preventDefault();stopLoop();enable.checked=true;
          const rect=kfCanvas.getBoundingClientRect();
          const startX=e.clientX,startY=e.clientY;
          const cur=read();
          const baseF=cur[activeIdx]||frames[activeIdx];
          if(!baseF)return;
          const origX=baseF.x||0,origY=baseF.y||0;
          previewProgress=baseF.at;
          if(kfScrub)kfScrub.value=String(Math.round(baseF.at*100));
          if(kfPct)kfPct.textContent=`${Math.round(baseF.at*100)}%`;
          const onMove=(ev)=>{
            const dx=(ev.clientX-startX)/rect.width;
            const dy=(ev.clientY-startY)/rect.height;
            const nx=Math.max(-1,Math.min(1,origX+dx));
            const ny=Math.max(-1,Math.min(1,origY+dy));
            const row=host.children[activeIdx];
            if(row){
              const ix=row.querySelector('[data-k="x"]'),iy=row.querySelector('[data-k="y"]');
              if(ix)ix.value=String(Math.round(nx*100));
              if(iy)iy.value=String(Math.round(ny*100));
            }
            drawKfPreview();
          };
          const onUp=()=>{
            window.removeEventListener('pointermove',onMove);
            window.removeEventListener('pointerup',onUp);
            window.removeEventListener('pointercancel',onUp);
          };
          window.addEventListener('pointermove',onMove);
          window.addEventListener('pointerup',onUp);
          window.addEventListener('pointercancel',onUp);
        });
      }

      const prevCleanup=sheetCleanup;
      sheetCleanup=()=>{stopLoop();if(typeof prevCleanup==='function')prevCleanup()};

      function syncVisibleRow(){
        [...host.children].forEach((row,idx)=>{row.classList.toggle('is-active',idx===activeIdx)});
        if(tabs){
          [...tabs.children].forEach((btn,idx)=>{btn.classList.toggle('active',idx===activeIdx)});
        }
        const f=frames[activeIdx];
        if(f&&!playingLoop){
          previewProgress=f.at;
          if(kfScrub)kfScrub.value=String(Math.round(f.at*100));
          if(kfPct)kfPct.textContent=`${Math.round(f.at*100)}%`;
          drawKfPreview();
        }
      }

      function render(){
        if(activeIdx>=frames.length)activeIdx=frames.length-1;
        if(tabs){
          tabs.innerHTML=frames.map((f,i)=>`<button type="button" class="ths-v14-kf-tab ${i===activeIdx?'active':''}" data-kf-tab="${i}">◆ ${i+1} <span>${Math.round(f.at*100)}%</span></button>`).join('');
          tabs.querySelectorAll('[data-kf-tab]').forEach(btn=>btn.onclick=()=>{frames=read();activeIdx=Number(btn.dataset.kfTab);syncVisibleRow()});
        }
        host.innerHTML=frames.map((f,i)=>{
          const field=(k,label,val,min,max,step=1,locked=false)=>`<label>${label}<input data-k="${k}" type="number" min="${min}" max="${max}" step="${step}" value="${+val.toFixed(3)}" ${locked?'readonly':''}></label>`;
          return `<div class="ths-v06-keyframe-row ${i===activeIdx?'is-active':''}"><strong>Кадр ${i+1} · ${Math.round(f.at*100)}%</strong>
            ${field('at','Время %',f.at*100,0,100,.1,i===0||i===frames.length-1)}${field('x','X %',f.x*100,-100,100)}${field('y','Y %',f.y*100,-100,100)}
            ${field('scale','Масштаб %',f.scale*100,10,300)}${field('rotation','Поворот °',f.rotation,-360,360)}${field('opacity','Видимость %',f.opacity*100,0,100)}
            <label>Плавность<select data-k="easing">${Object.entries({smooth:'Плавно',linear:'Линейно','ease-in':'Разгон','ease-out':'Замедление'}).map(([v,l])=>`<option value="${v}" ${(f.easing||'smooth')===v?'selected':''}>${l}</option>`).join('')}</select></label>
            ${i>0&&i<frames.length-1?`<button type="button" class="ths-v06-btn ths-v06-danger" data-k-remove="${i}">Удалить кадр</button>`:''}</div>`;
        }).join('');
        host.querySelectorAll('input,select').forEach(inp=>inp.addEventListener('input',()=>{enable.checked=true;drawKfPreview()}));
        host.querySelectorAll('[data-k-remove]').forEach(btn=>btn.onclick=()=>{frames=read();const idx=Number(btn.dataset.kRemove);frames.splice(idx,1);activeIdx=Math.max(0,idx-1);render()});
        add.disabled=frames.length>=8;
        drawKfPreview();
      }

      if(presetsWrap){
        presetsWrap.querySelectorAll('[data-kf-preset]').forEach(btn=>btn.onclick=()=>{
          const preset=KEYFRAME_PRESETS.find(p=>p.id===btn.dataset.kfPreset);
          if(!preset)return;
          frames=preset.frames.map(f=>({...f}));
          activeIdx=0;enable.checked=true;
          render();
          if(kfPlay&&!playingLoop)kfPlay.click();
          showToast(`Пресет: ${preset.label}`);
        });
      }

      add.onclick=()=>{try{frames=read();let i=1;for(let j=2;j<frames.length;j++)if(frames[j].at-frames[j-1].at>frames[i].at-frames[i-1].at)i=j;
        const at=(frames[i-1].at+frames[i].at)/2;if(!Number.isFinite(at))throw Error('Проверьте время ключевых кадров');
        const f=timelineApi.motionAt(frames,at);frames.splice(i,0,{...f,at,easing:'smooth'});activeIdx=i;enable.checked=true;render();
      }catch(e){showToast(e.message)}};
      enable.onchange=()=>drawKfPreview();
      render();return ()=>enable.checked?read():undefined;
    }
    function openVisualSheet(){
      bridge.pause();const item=getSelectedLayoutItem(bridge.getState());if(!item){showToast('Выберите фото или видео');return}
      const c=item.clip,current=c.visual||{fit:'cover',motion:'none'},filterSupport=typeof canvasEl.getContext('2d').filter==='string';
      const opts=(values,selected,labels)=>values.map(v=>`<option value="${v}" ${v===selected?'selected':''}>${labels[v]}</option>`).join('');
      openSheet('Эффекты, скорость и цвет',`
        <div class="ths-v06-info">Эффект будет виден в просмотре и в готовом видео. Исходник не изменяется.</div>
        <label class="ths-v06-label">Масштаб кадра <select class="ths-v06-select" data-el="visual-fit">${opts(['cover','contain'],current.fit,{cover:'Заполнить экран (с обрезкой)',contain:'Вписать полностью'})}</select></label>
        <label class="ths-v06-label">Фон <select class="ths-v06-select" data-el="visual-bg">${opts(['black','cinematic'],current.background||'black',{black:'Чёрный',cinematic:'Градиент THS'})}</select></label>
        <label class="ths-v06-label">Движение <select class="ths-v06-select" data-el="visual-motion">${opts(Object.keys(motionLabels),current.motion,motionLabels)}</select></label>
        <label class="ths-v06-label">Цвет <select class="ths-v06-select" data-el="visual-filter" ${filterSupport?'':'disabled'}>${opts(['none','warm','cool','mono','vivid'],current.filter||'none',{none:'Оригинал',warm:'Тёплый',cool:'Холодный',mono:'Чёрно-белый',vivid:'Контраст и насыщенность'})}</select></label>
        ${c.kind==='video'?`<label class="ths-v06-label">Скорость <select class="ths-v06-select" data-el="visual-speed">${[.5,.75,1,1.25,1.5,2].map(v=>`<option value="${v}" ${v===(c.speed||1)?'selected':''}>${v}×</option>`).join('')}</select></label>`:''}
        ${keyframePanel(current.keyframes, true)}
        <div class="ths-v06-field-row"><button class="ths-v06-btn ths-v06-gold" type="button" data-act="visual-apply">Применить</button><button class="ths-v06-btn" type="button" data-act="visual-reset">Сбросить</button></div>
      `);
      const collectKeyframes=initKeyframes(current.keyframes, { posterUrl: uiState.mediaMeta.get(c.mediaId)?.posterUrl });
      q('[data-act="visual-apply"]').onclick=()=>{try{const visual={fit:q('[data-el="visual-fit"]').value,motion:q('[data-el="visual-motion"]').value,filter:filterSupport?q('[data-el="visual-filter"]').value:'none',background:q('[data-el="visual-bg"]').value,keyframes:collectKeyframes()},speed=c.kind==='video'?Number(q('[data-el="visual-speed"]').value):undefined;
       let t=timelineApi.setVisual(bridge.getState().timeline,c.id,visual);if(speed!==undefined)t=timelineApi.setSpeed(t,c.id,speed);
       const st=bridge.dispatch({type:'clipSettings',id:c.id,visual,speed});const current=st.layout.items.find(x=>x.clip.id===c.id);closeSheet();bridge.seek(Math.min(current.endMs-1,current.startMs+Math.floor((current.endMs-current.startMs)/2)));showToast('Настройки кадра применены')}catch(e){showToast(e.message)}};
      q('[data-act="visual-reset"]').onclick=()=>{bridge.dispatch({type:'clipSettings',id:c.id,visual:null,speed:c.kind==='video'?1:undefined});closeSheet();showToast('Эффект сброшен')};
    }
    function openTitleList(){
      bridge.pause();const st=bridge.getState();if(!st.layout.durationMs){showToast('Сначала добавьте фото или видео');return}
      const list=titleClips(st);if(!list.length){openTitleEdit(null);return}
      openSheet('Текст и титры',`<div class="ths-v06-info">Титры печатаются в самом видео, отдельно от звука и фото.</div><div data-el="title-list-host"></div><button type="button" class="ths-v06-btn ths-v06-gold" data-act="title-add">＋ Новый титр</button>`);
      const host=q('[data-el="title-list-host"]');
      for(const t of list){const el=document.createElement('button');el.type='button';el.className='ths-v06-btn ths-v06-audio-list-item';el.textContent=t.text+' · '+(t.startMs/1000).toFixed(2)+'–'+(t.endMs/1000).toFixed(2)+'с';el.onclick=()=>openTitleEdit(t.id);host.append(el)}
      q('[data-act="title-add"]').onclick=()=>openTitleEdit(null);
    }
    function openTitleEdit(id){
      bridge.pause();const st=bridge.getState(),existing=titleClips(st).find(t=>t.id===id),duration=st.layout.durationMs;
      if(!duration&&!existing){showToast('Нет видеоряда');return}
      const start=st.playheadMs<duration-100?st.playheadMs:0,t=existing||{id:nextClipId(),text:'',startMs:start,endMs:Math.min(duration,start+3000),position:'bottom',style:'ths',size:'medium',fade:true};
      const opts=(labels,selected)=>Object.entries(labels).map(([v,l])=>`<option value="${v}" ${v===selected?'selected':''}>${l}</option>`).join('');
      openSheet(existing?'Редактировать титр':'Добавить титр',`
       <label class="ths-v06-label">Текст (до 240 символов)<textarea class="ths-v06-title-input" data-el="title-text" maxlength="240" rows="3">${escapeHtml(t.text)}</textarea></label>
       <div class="ths-v06-field-row"><label class="ths-v06-label">Начало, с<input type="number" min="0" step="0.01" data-el="title-start" value="${t.startMs/1000}"></label><label class="ths-v06-label">Конец, с<input type="number" min="0.1" step="0.01" data-el="title-end" value="${t.endMs/1000}"></label></div>
       <label class="ths-v06-label">Положение <select class="ths-v06-select" data-el="title-position">${opts({top:'Сверху',center:'В центре',bottom:'Снизу'},t.position)}</select></label>
       <label class="ths-v06-label">Стиль <select class="ths-v06-select" data-el="title-style">${opts({ths:'THS — золото',white:'Белый титр',subtitle:'Субтитры на тёмном фоне'},t.style)}</select></label>
       <label class="ths-v06-label">Размер <select class="ths-v06-select" data-el="title-size">${opts({compact:'Компактный (субтитры)',small:'Малый',medium:'Средний',large:'Крупный'},t.size)}</select></label>
       <label><input type="checkbox" data-el="title-fade" ${t.fade?'checked':''}> Плавное появление и исчезновение</label>
       <div class="ths-v06-field-row"><button class="ths-v06-btn ths-v06-gold" type="button" data-act="title-apply">Применить</button>${existing?'<button class="ths-v06-btn ths-v06-danger" type="button" data-act="title-remove">Удалить</button>':''}</div>
      `);
      q('[data-act="title-apply"]').onclick=()=>{
       try{const value=s=>q(s).value.trim()===''?NaN:Math.round(Number(q(s).value)*1000);
        const data={id:t.id,text:q('[data-el="title-text"]').value,startMs:value('[data-el="title-start"]'),endMs:value('[data-el="title-end"]'),position:q('[data-el="title-position"]').value,style:q('[data-el="title-style"]').value,size:q('[data-el="title-size"]').value,fade:q('[data-el="title-fade"]').checked};
        const current=bridge.getState();if(data.endMs>current.layout.durationMs)throw Error('Конец титра должен быть внутри видеоряда');
        if(existing){timelineApi.updateTitle(current.timeline,t.id,data);bridge.dispatch({type:'updateTitle',id:t.id,patch:data})}
        else{timelineApi.insertTitle(current.timeline,data);bridge.dispatch({type:'insertTitle',title:data})}
        closeSheet();bridge.seek(Math.floor((data.startMs+data.endMs)/2));showToast('Титр добавлен');
       }catch(e){showToast(e.message)}
      };
      if(existing)q('[data-act="title-remove"]').onclick=()=>{bridge.dispatch({type:'removeTitle',id:t.id});closeSheet();showToast('Титр удалён')};
    }

    function openExternalAudioList(){
      bridge.pause();const list=audioClips(bridge.getState());
      openSheet('Аудиодорожки',`
        <div class="ths-v06-info">Музыка и голос звучат вместе с видео. Звук за пределами видеоряда не экспортируется.</div>
        <div data-el="external-audio-list"></div>
        <div class="ths-v06-field-row"><button class="ths-v06-btn ths-v06-gold" data-act="add-audio" type="button">♪ Загрузить аудио</button><button class="ths-v06-btn" data-act="record-voice" type="button">🎙 Запись</button></div>
      `);
      const host=q('[data-el="external-audio-list"]');
      if(!list.length)host.textContent='Нет аудиодорожек.';
      for(const a of list){const b=document.createElement('button');b.type='button';b.className='ths-v06-btn ths-v06-audio-list-item';b.textContent=(a.role==='voice'?'🎙 ':'♪ ')+(uiState.mediaMeta.get(a.mediaId)?.name||a.id)+' · '+(a.startMs/1000).toFixed(2)+'с · '+Math.round(a.volume*100)+'%';b.onclick=()=>openExternalAudioEdit(a.id);host.append(b)}
    }
    function openExternalAudioEdit(id){
      bridge.pause();const st=bridge.getState(),a=audioClips(st).find(x=>x.id===id);if(!a)return;
      const name=uiState.mediaMeta.get(a.mediaId)?.name||'Аудио',limit=(a.sourceDurationMs/1000).toFixed(3);
      openSheet('Настройка звука',`
        <div class="ths-v06-info">${escapeHtml(name)} · источник ${limit} с. Если звук длиннее видео, хвост не попадёт в экспорт.</div>
        <label class="ths-v06-label">Начало на монтаже, с <input class="ths-v06-input" type="number" min="0" step="0.01" data-el="ext-start" value="${a.startMs/1000}"></label>
        <label class="ths-v06-label">Обрезать начало источника, с <input class="ths-v06-input" type="number" min="0" max="${limit}" step="0.01" data-el="ext-in" value="${a.inMs/1000}"></label>
        <label class="ths-v06-label">Обрезать конец источника, с <input class="ths-v06-input" type="number" min="0.1" max="${limit}" step="0.01" data-el="ext-out" value="${a.outMs/1000}"></label>
        <label class="ths-v06-label">Громкость <input type="range" min="0" max="100" data-el="ext-volume" value="${Math.round(a.volume*100)}"><span data-el="ext-vol-label">${Math.round(a.volume*100)}%</span></label>
        <div class="ths-v06-field-row"><label class="ths-v06-label">Появление звука, с<input type="number" min="0" step="0.1" data-el="fade-in" value="${(a.fadeInMs||0)/1000}"></label><label class="ths-v06-label">Затухание, с<input type="number" min="0" step="0.1" data-el="fade-out" value="${(a.fadeOutMs||0)/1000}"></label></div>
        ${a.role==='audio'?'<label><input type="checkbox" data-el="ext-duck" '+(a.ducking!==false?'checked':'')+'> Приглушать под голос</label>':''}
        <label><input type="checkbox" data-el="ext-muted" ${a.muted?'checked':''}> Выключить звук</label>
        <div class="ths-v06-field-row"><button type="button" class="ths-v06-btn ths-v06-gold" data-act="ext-apply">Применить</button><button type="button" class="ths-v06-btn ths-v06-danger" data-act="ext-remove">Удалить дорожку</button></div>
      `);
      q('[data-el="ext-volume"]').oninput=e=>q('[data-el="ext-vol-label"]').textContent=e.target.value+'%';
      q('[data-act="ext-apply"]').onclick=()=>{
        try{const val=s=>q(s).value.trim()===''?NaN:Math.round(Number(q(s).value)*1000);
          const patch={startMs:val('[data-el="ext-start"]'),inMs:val('[data-el="ext-in"]'),outMs:val('[data-el="ext-out"]'),volume:Number(q('[data-el="ext-volume"]').value)/100,muted:q('[data-el="ext-muted"]').checked,fadeInMs:val('[data-el="fade-in"]'),fadeOutMs:val('[data-el="fade-out"]'),...(a.role==='audio'?{ducking:q('[data-el="ext-duck"]').checked}:{})};
          const timeline=bridge.getState().timeline;timelineApi.updateAudio(timeline,id,patch);bridge.dispatch({type:'updateAudio',id,patch});closeSheet();showToast('Аудиодорожка обновлена');
        }catch(e){showToast(e.message)}
      };
      q('[data-act="ext-remove"]').onclick=()=>{bridge.dispatch({type:'removeAudio',id});closeSheet();showToast('Аудиодорожка удалена')};
    }
    function openVoiceSheet(){
      bridge.pause();const at=audioStart(bridge.getState());
      openSheet('Записать свой голос',`
        <div class="ths-v06-info">Запись с микрофона остаётся на устройстве. Начало дорожки: ${(at/1000).toFixed(2)} с. До 5 минут. После записи можно обрезать и сдвинуть звук.</div>
        <div class="ths-v06-info" data-el="voice-status">Нажмите «Начать запись» и разрешите микрофон.</div>
        <div class="ths-v06-field-row"><button type="button" class="ths-v06-btn ths-v06-gold" data-act="voice-start">● Начать запись</button><button type="button" class="ths-v06-btn" data-act="voice-stop" disabled>■ Стоп</button><button type="button" class="ths-v06-btn" data-act="voice-cancel">Отмена</button></div>
      `);
      q('[data-act="voice-start"]').onclick=async()=>{
        const controller=new AbortController();voiceAbort=controller;
        const status=q('[data-el="voice-status"]'),start=q('[data-act="voice-start"]'),stop=q('[data-act="voice-stop"]');start.disabled=true;
        status.textContent='Ожидание разрешения микрофона…';
        try{
          if(!globalThis.ThsVoiceRecorder)throw Error('Модуль микрофона недоступен');
          const session=await globalThis.ThsVoiceRecorder.start({signal:controller.signal});
          if(controller.signal.aborted){await session.cancel().catch(()=>{});return}
          voiceSession=session;stop.disabled=false;status.textContent='Запись 00:00';voiceTimer=setInterval(()=>{status.textContent='Запись '+fmtTime(Date.now()-session.startedAt)},250);
          const file=await session.done;
          if(controller.signal.aborted)return;
          clearInterval(voiceTimer);voiceTimer=null;voiceSession=null;voiceAbort=null;stop.disabled=true;status.textContent='Обработка записи…';
          await addExternalAudio(file,'voice',at);
        }catch(e){if(!controller.signal.aborted){status.textContent=e?.message||'Ошибка микрофона';start.disabled=false;stop.disabled=true;showToast(status.textContent)}}
        finally{if(voiceAbort===controller){voiceAbort=null;voiceSession=null;clearInterval(voiceTimer);voiceTimer=null}}
      };
      q('[data-act="voice-stop"]').onclick=()=>{if(voiceSession)void voiceSession.stop().catch(()=>{})};
      q('[data-act="voice-cancel"]').onclick=()=>{cancelVoice();closeSheet()};
    }


    const markName=kind=>({spotlight:'◉ Прожектор',pointer:'✦ Волшебная указка',frame:'▣ Рамка'})[kind]||'Выделение';
    function openMarkList(){
      bridge.pause();const st=bridge.getState();
      if(!st.layout.durationMs){showToast('Сначала добавьте фото или видео');return}
      openSheet('Выделение графика',`
       <div class="ths-v06-info">Прожектор затемняет фон, указка ведёт взгляд к цели, рамка обводит зону. Все эффекты попадут в ролик. Для движения задайте начальную и конечную точки.</div>
       <div class="ths-v06-pro-grid"><button class="ths-v06-btn ths-v06-gold" data-act="mark-spotlight">◉ Прожектор</button><button class="ths-v06-btn" data-act="mark-pointer">✦ Волшебная указка</button><button class="ths-v06-btn" data-act="mark-frame">▣ Рамка</button></div><div data-el="mark-list"></div>`);
      const list=q('[data-el="mark-list"]');for(const m of marks(st)){const b=document.createElement('button');b.type='button';b.className='ths-v06-btn';b.textContent=markName(m.kind)+' · '+(m.startMs/1000).toFixed(2)+' с';b.onclick=()=>openMarkEdit(m.id);list.append(b)}
    }
    function openMarkEdit(id,kind='spotlight'){
      bridge.pause();const st=bridge.getState(),L=st.layout.durationMs,old=marks(st).find(m=>m.id===id);
      if(!L){showToast('Добавьте кадр');return}
      const start=Math.max(0,Math.min(st.playheadMs,L-100)),m=old||{id:nextClipId(),kind,startMs:start,endMs:Math.min(L,start+2000),x:.5,y:.5,x2:.5,y2:.5,size:.18,color:'gold',opacity:.75};
      let x=m.x,y=m.y,x2=m.x2,y2=m.y2,moving=x!==x2||y!==y2;
      const source=q('[data-el="canvas"]'),thumb=document.createElement('canvas');thumb.width=source.width;thumb.height=source.height;thumb.getContext('2d').drawImage(source,0,0);
      openSheet(markName(m.kind),`
       <div class="ths-v06-info">Коснитесь мини-кадра, чтобы выбрать точку. Для точного движения включите конечную точку и коснитесь её. Мини-кадр соответствует текущей позиции воспроизведения.</div>
       <canvas data-el="mark-preview" class="ths-v12-mark-preview" aria-label="Предпросмотр выделения"></canvas>
       <label><input data-el="mark-move" type="checkbox" ${moving?'checked':''}> Движение от начала к концу</label>
       <label class="ths-v06-label">Какую точку выбрать <select data-el="mark-point"><option value="start">Начальную</option><option value="end">Конечную</option></select></label>
       <div class="ths-v06-field-row"><label class="ths-v06-label">Начало, с<input type="number" min="0" step=".01" data-el="mark-start" value="${m.startMs/1000}"></label><label class="ths-v06-label">Конец, с<input type="number" min=".1" step=".01" data-el="mark-end" value="${m.endMs/1000}"></label></div>
       <label class="ths-v06-label">Размер <input type="range" data-el="mark-size" min="6" max="45" value="${Math.round(m.size*100)}"></label>
       <label class="ths-v06-label">${m.kind==='spotlight'?'Затемнение':'Непрозрачность'} <input type="range" data-el="mark-opacity" min="10" max="100" value="${Math.round(m.opacity*100)}"></label>
       <label class="ths-v06-label">Цвет <select data-el="mark-color">${Object.entries({gold:'Золото THS',white:'Белый',green:'Зелёный',red:'Красный'}).map(([v,l])=>'<option value="'+v+'" '+(v===m.color?'selected':'')+'>'+l+'</option>').join('')}</select></label>
       <div class="ths-v06-field-row"><button type="button" class="ths-v06-btn ths-v06-gold" data-act="mark-apply">Применить</button>${old?'<button type="button" class="ths-v06-btn ths-v06-danger" data-act="mark-remove">Удалить</button>':''}</div>`);
      const canvas=q('[data-el="mark-preview"]');canvas.width=thumb.width;canvas.height=thumb.height;
      const point=q('[data-el="mark-point"]'),move=q('[data-el="mark-move"]');
      function params(){return {...m,x,y,x2:moving?x2:x,y2:moving?y2:y,size:Number(q('[data-el="mark-size"]').value)/100,opacity:Number(q('[data-el="mark-opacity"]').value)/100,color:q('[data-el="mark-color"]').value}}
      function preview(){const ctx=canvas.getContext('2d');ctx.drawImage(thumb,0,0);const a=params(),end=moving&&point.value==='end';globalThis.ThsVideoMedia.drawMarks(ctx,[{...a,x:end?a.x2:a.x,y:end?a.y2:a.y,alpha:1,pulse:1}],canvas.width,canvas.height)}
      function select(e){const rect=canvas.getBoundingClientRect(),px=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width)),py=Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height));if(moving&&point.value==='end'){x2=px;y2=py}else{x=px;y=py;if(!moving){x2=x;y2=y}}preview()}
      canvas.addEventListener('pointerdown',select);move.onchange=()=>{moving=move.checked;if(!moving){point.value='start';x2=x;y2=y}point.disabled=!moving;preview()};point.disabled=!moving;point.onchange=preview;
      for(const key of ['mark-size','mark-opacity','mark-color'])q('[data-el="'+key+'"]').oninput=preview;preview();
      q('[data-act="mark-apply"]').onclick=()=>{try{
       const val=key=>q('[data-el="'+key+'"]').value.trim()===''?NaN:Math.round(Number(q('[data-el="'+key+'"]').value)*1000);
       const a={...params(),startMs:val('mark-start'),endMs:val('mark-end')};if(a.endMs>L)throw Error('Выделение выходит за видеоряд');
       const raw=bridge.getState().timeline;if(old)timelineApi.updateMark(raw,m.id,a);else timelineApi.insertMark(raw,a);
       bridge.dispatch(old?{type:'updateMark',id:m.id,patch:a}:{type:'insertMark',mark:a});closeSheet();bridge.seek(Math.min(L-1,a.startMs+Math.floor((a.endMs-a.startMs)/2)));showToast('Выделение сохранено');
      }catch(e){showToast(e.message)}};
      if(old)q('[data-act="mark-remove"]').onclick=()=>{bridge.dispatch({type:'removeMark',id:m.id});closeSheet()};
    }
    function openProTools(){
      bridge.pause();openSheet('Инструменты монтажа',`
       <div class="ths-v06-info">Дополнительные локальные инструменты. Файлы остаются на устройстве.</div>
       <div class="ths-v06-pro-grid">
        <button type="button" class="ths-v06-btn ths-v06-gold" data-act="overlay-pick">＋ Фото / видео поверх кадра</button>
        <button type="button" class="ths-v06-btn" data-act="overlay-logo">🛡 Логотип THS</button>
        <button type="button" class="ths-v06-btn" data-act="overlay-list">Слои и наложения</button><button type="button" class="ths-v06-btn" data-act="mark-list">Прожектор и указка</button>
        <button type="button" class="ths-v06-btn" data-act="captions">Субтитры SRT / текст</button>
        <button type="button" class="ths-v06-btn" data-act="templates">Шаблоны Reels / TikTok</button>
        <button type="button" class="ths-v06-btn" data-act="shortcuts-help">⌨ Горячие клавиши</button>
       </div>`);
    }
    async function addOverlay(file,role='pip'){
      bridge.pause();const st=bridge.getState();if(!st.layout.durationMs)throw Error('Сначала добавьте основной видеоряд');
      const m=await bridge.importMedia(file);if(!['image','video'].includes(m.kind))throw Error('Наложение должно быть фото или видео');registerMediaMeta(m,file.name);
      const startMs=role==='logo'?0:audioStart(st),remain=st.layout.durationMs-startMs;
      const id=nextClipId(),outMs=Math.min(remain,m.kind==='video'?m.durationMs:role==='logo'?600000:3000);
      if(outMs<100)throw Error('Недостаточно времени для наложения');
      const clip={id,mediaId:m.mediaId,kind:m.kind,sourceDurationMs:m.durationMs,startMs,inMs:0,outMs,scale:role==='logo'?.17:.35,opacity:1,anchor:'top-right',role};
      const result=bridge.dispatch({type:'insertOverlay',clip});if(!overlays(result).some(x=>x.id===id))throw Error('Не удалось добавить слой');
      openOverlayEdit(id);showToast('Слой добавлен');
    }
    function openOverlayList(){
      bridge.pause();const all=overlays(bridge.getState());openSheet('Слои поверх видеоряда',`<div class="ths-v06-info">Фото, график, логотип или PIP-видео. Одновременно максимум одно видео поверх основного кадра; его звук отключён.</div><div data-el="over-list"></div><div class="ths-v06-field-row"><button class="ths-v06-btn" data-act="overlay-pick" type="button">＋ Слой</button><button class="ths-v06-btn" data-act="overlay-logo" type="button">Логотип THS</button></div>`);
      const host=q('[data-el="over-list"]');if(!all.length)host.textContent='Слоёв пока нет';
      for(const a of all){const el=document.createElement('button');el.className='ths-v06-btn ths-v06-audio-list-item';el.textContent=(a.role==='logo'?'🛡 ':a.kind==='video'?'PIP ':'🖼 ')+(uiState.mediaMeta.get(a.mediaId)?.name||a.id);el.onclick=()=>openOverlayEdit(a.id);host.append(el)}
    }
    function openOverlayEdit(id){
      bridge.pause();const st=bridge.getState(),a=overlays(st).find(x=>x.id===id);if(!a)return;
      const opts=Object.entries({'top-left':'Вверху слева','top-right':'Вверху справа','bottom-left':'Внизу слева','bottom-right':'Внизу справа','center':'По центру'}).map(([v,l])=>`<option value="${v}" ${v===a.anchor?'selected':''}>${l}</option>`).join('');
      openSheet('Настройка наложения',`
       <div class="ths-v06-info">${escapeHtml(uiState.mediaMeta.get(a.mediaId)?.name||'Слой')} · исходник не меняется.</div>
       <label class="ths-v06-label">Начало в ролике, с<input type="number" data-el="ov-start" min="0" step="0.01" value="${a.startMs/1000}"></label>
       <div class="ths-v06-field-row"><label class="ths-v06-label">Начало исходника, с<input type="number" data-el="ov-in" min="0" step="0.01" value="${a.inMs/1000}"></label><label class="ths-v06-label">Конец исходника, с<input type="number" data-el="ov-out" min="0.1" step="0.01" value="${a.outMs/1000}"></label></div>
       <label class="ths-v06-label">Положение<select class="ths-v06-select" data-el="ov-anchor">${opts}</select></label>
       <label class="ths-v06-label">Размер, % <input type="range" data-el="ov-scale" min="10" max="90" value="${Math.round(a.scale*100)}"></label>
       <label class="ths-v06-label">Непрозрачность, % <input type="range" data-el="ov-alpha" min="0" max="100" value="${Math.round(a.opacity*100)}"></label>
       <div class="ths-v06-field-row"><label class="ths-v06-label">Появление слоя, с<input type="number" min="0" step=".1" data-el="ov-fade-in" value="${(a.fadeInMs||0)/1000}"></label><label class="ths-v06-label">Исчезновение, с<input type="number" min="0" step=".1" data-el="ov-fade-out" value="${(a.fadeOutMs||0)/1000}"></label></div>
       ${keyframePanel(a.keyframes)}
       <div class="ths-v06-field-row"><button class="ths-v06-btn ths-v06-gold" type="button" data-act="ov-apply">Применить</button><button class="ths-v06-btn ths-v06-danger" type="button" data-act="ov-remove">Удалить</button></div>`);
      const collectKeyframes=initKeyframes(a.keyframes);
      q('[data-act="ov-apply"]').onclick=()=>{try{const val=s=>q(s).value.trim()===''?NaN:Math.round(Number(q(s).value)*1000);
       const patch={startMs:val('[data-el="ov-start"]'),inMs:val('[data-el="ov-in"]'),outMs:val('[data-el="ov-out"]'),anchor:q('[data-el="ov-anchor"]').value,scale:Number(q('[data-el="ov-scale"]').value)/100,opacity:Number(q('[data-el="ov-alpha"]').value)/100,fadeInMs:val('[data-el="ov-fade-in"]'),fadeOutMs:val('[data-el="ov-fade-out"]'),keyframes:collectKeyframes()};
       timelineApi.updateOverlay(bridge.getState().timeline,id,patch);bridge.dispatch({type:'updateOverlay',id,patch});closeSheet();bridge.seek(Math.min(st.layout.durationMs-1,patch.startMs+Math.floor((patch.outMs-patch.inMs)/2)));showToast('Слой обновлён')}catch(e){showToast(e.message)}};
      q('[data-act="ov-remove"]').onclick=()=>{bridge.dispatch({type:'removeOverlay',id});closeSheet();showToast('Слой удалён')};
    }
    function openTemplates(){
      bridge.pause();if(!bridge.getState().layout.durationMs){showToast('Добавьте фото или видео');return}
      openSheet('Шаблоны соцсетей',`
       <label class="ths-v06-label">Формат<select class="ths-v06-select" data-el="template-aspect"><option value="9:16">Reels / TikTok / Shorts · 9:16</option><option value="4:5">Instagram · 4:5</option><option value="1:1">Квадрат · 1:1</option><option value="16:9">YouTube · 16:9</option></select></label>
       <label class="ths-v06-label">Стиль монтажа<select data-el="template-motion" class="ths-v06-select"><option value="pulse">THS Pulse · динамичный хук, перевороты, зум</option><option value="clean">THS Clean · плавные движения и склейки</option><option value="original">Только формат и титры</option></select></label>
       <label class="ths-v06-label">Текст хука (первые секунды)<input type="text" maxlength="100" data-el="template-hook" placeholder="Терминал в одном касании"></label>
       <label><input type="checkbox" data-el="template-titles" checked> Фирменный заголовок + финал THS (если нет титров)</label>
       <div class="ths-v06-info">Динамика применяется к кадрам без ручных настроек. Переходы добавляются там, где хватает исходника; тайминг, звук и существующие титры сохраняются.</div>
       <button type="button" class="ths-v06-btn ths-v06-gold" data-act="template-apply">Применить шаблон</button>`);
      q('[data-act="template-apply"]').onclick=()=>{try{const st=bridge.getState(),L=st.layout.durationMs,aspect=q('[data-el="template-aspect"]').value,titles=[];
       if(q('[data-el="template-titles"]').checked&&!titleClips(st).length){
        titles.push({id:nextClipId(),text:q('[data-el="template-hook"]').value.trim()||'THE HARMONY SYSTEMS',startMs:0,endMs:Math.min(L,2200),position:'top',style:'ths',size:'medium',fade:true});
        if(L>=2000)titles.push({id:nextClipId(),text:'Главное, не упусти главное',startMs:Math.max(0,L-2000),endMs:L,position:'bottom',style:'ths',size:'medium',fade:true});
       }
       const style=q('[data-el="template-motion"]').value;let next=style==='original'?st.timeline:timelineApi.applyMotionTemplate(st.timeline,style);if(titles.length)next=timelineApi.insertTitles(next,titles);bridge.replaceTimeline(next);
       uiState.aspect=aspect;q('[data-el="aspect"]').value=aspect;options.onAspectChange?.(aspect,canvasEl);closeSheet();showToast('Шаблон применён')
      }catch(e){showToast(e.message)}};
    }
    function openBeatSync(){
      bridge.pause();const st=bridge.getState(),tracks=audioClips(st).filter(a=>a.role==='audio'&&!a.muted&&a.volume>0);
      if(st.timeline.clips.length<2||!tracks.length){showToast('Добавьте минимум два клипа и музыкальную дорожку');return}
      openSheet('Монтаж под музыку',`
       <label class="ths-v06-label">Музыка<select class="ths-v06-select" data-el="beat-track">${tracks.map(a=>`<option value="${escapeHtml(a.id)}">${escapeHtml(uiState.mediaMeta.get(a.mediaId)?.name||'Звуковая дорожка')}</option>`).join('')}</select></label>
       <div class="ths-v06-info">Анализ до 120 секунд выполняется на устройстве. Начала переходов сдвигаются к ближайшим ударам (до 0,35 с). Общая длительность не меняется. Звук и титры остаются на своих местах. Видео без запаса исходника может быть пропущено.</div>
       <div class="ths-v06-field-row"><label>Ручной BPM (необязательно)<input data-el="beat-bpm" type="number" min="40" max="240" placeholder="120"></label><label>Сдвиг сетки, мс<input data-el="beat-phase" type="number" min="0" max="1500" value="0"></label></div>
       <div class="ths-v06-info" data-el="beat-result" role="status">Сначала проанализируйте музыку или задайте BPM.</div>
       <div class="ths-v06-field-row"><button class="ths-v06-btn" type="button" data-el="beat-analyse">Рассчитать</button><button class="ths-v06-btn ths-v06-gold" type="button" data-el="beat-apply" disabled>Применить</button></div>`);
      const status=q('[data-el="beat-result"]'),analyse=q('[data-el="beat-analyse"]'),apply=q('[data-el="beat-apply"]');let plan=null,base=null;
      const invalidate=()=>{plan=null;apply.disabled=true;status.textContent='Рассчитайте новую сетку.'};
      const track=q('[data-el="beat-track"]'),manual=q('[data-el="beat-bpm"]'),phase=q('[data-el="beat-phase"]');
      [track,manual,phase].forEach(el=>el.oninput=invalidate);
      analyse.onclick=async()=>{plan=null;apply.disabled=true;analyse.disabled=true;track.disabled=manual.disabled=phase.disabled=true;status.textContent='Анализ ритма…';
        try{const state=bridge.getState();base=JSON.stringify(state.timeline);const a=tracks.find(x=>x.id===track.value);if(!a)throw Error('Выберите музыку');
         const limit=Math.min(a.outMs,a.inMs+Math.max(0,state.layout.durationMs-a.startMs));if(limit-a.inMs<3000)throw Error('В ролике должно звучать минимум 3 секунды выбранной музыки');
         let result;if(manual.value.trim()){
          const bpm=Number(manual.value),offset=Number(phase.value);if(!Number.isFinite(bpm)||bpm<40||bpm>240||!Number.isFinite(offset)||offset<0||offset>1500)throw Error('Проверьте BPM и сдвиг');
          const beats=[];for(let m=offset;m<=limit-a.inMs;m+=60000/bpm)beats.push(Math.round(m));
          result={bpm,beats,analysedMs:limit-a.inMs};
         }else result=await bridge.beatGrid(a.mediaId,a.inMs,limit);
         if(q('[data-el="beat-result"]')!==status||q('[data-el="sheet-backdrop"]').hidden)return;
         if(JSON.stringify(bridge.getState().timeline)!==base)throw Error('Монтаж изменился; рассчитайте повторно');
         const beats=[...new Set(result.beats.map(x=>x+a.startMs))].sort((a,b)=>a-b);
         uiState.beatGrid={bpm:result.bpm,beats,trackId:a.id,sourceKey:beatSourceKey(state,a.id)};uiState.beatRevision++;
         render(bridge.getState());
         plan=timelineApi.snapToBeats(state.timeline,beats);
         status.textContent=`≈ ${result.bpm} BPM · сдвигов: ${plan.moved}, уже в ритме: ${plan.matched}, пропущено: ${plan.skipped}. Анализ: ${Math.round(result.analysedMs/1000)} с.`;
         apply.disabled=plan.moved===0;
        }catch(e){status.textContent=e.message||String(e)}finally{analyse.disabled=false;track.disabled=manual.disabled=phase.disabled=false}};
      apply.onclick=()=>{try{if(!plan||JSON.stringify(bridge.getState().timeline)!==base)throw Error('Монтаж изменился; рассчитайте повторно');bridge.replaceTimeline(plan.timeline);closeSheet();showToast('Склейки подогнаны под музыку. Можно отменить одним Undo.')}catch(e){showToast(e.message)}};
    }
    function openCaptionTools(){
      bridge.pause();const st=bridge.getState(),L=st.layout.durationMs;if(!L){showToast('Сначала добавьте видеоряд');return}
      openSheet('Субтитры без облачного ИИ',`
       <div class="ths-v06-info">Вставьте текст по одной фразе в строку. Студия равномерно распределит их по выбранному интервалу. Либо импортируйте SRT с готовыми таймкодами. Авторасшифровка голоса пока не используется.</div>
       <textarea class="ths-v06-title-input" data-el="captions-text" rows="5" placeholder="Первая фраза
Вторая фраза"></textarea>
       <div class="ths-v06-field-row"><label class="ths-v06-label">Начало, с<input type="number" data-el="cap-start" min="0" step=".01" value="0"></label><label class="ths-v06-label">Конец, с<input type="number" data-el="cap-end" min=".1" step=".01" value="${L/1000}"></label></div>
       <div class="ths-v06-field-row"><button class="ths-v06-btn ths-v06-gold" data-act="cap-generate" type="button">Создать субтитры</button><button class="ths-v06-btn" data-act="cap-srt" type="button">Открыть SRT</button><button class="ths-v06-btn" data-act="cap-save" type="button">Скачать SRT</button><input type="file" data-el="cap-file" accept=".srt" hidden></div>`);
      const C=globalThis.ThsLocalCaptions;
      const apply=cues=>{const current=bridge.getState(),titles=cues.map(c=>({...c,id:nextClipId(),position:'bottom',style:'subtitle',size:'compact',fade:false}));if(cues.some(c=>c.endMs>current.layout.durationMs))throw Error('Субтитры выходят за видеоряд');timelineApi.insertTitles(current.timeline,titles);bridge.dispatch({type:'insertTitles',titles});closeSheet();showToast('Добавлено субтитров: '+titles.length)};
      q('[data-act="cap-generate"]').onclick=()=>{try{if(!C)throw Error('Модуль субтитров недоступен');const start=Math.round(Number(q('[data-el="cap-start"]').value)*1000),end=Math.round(Number(q('[data-el="cap-end"]').value)*1000);apply(C.fromLines(q('[data-el="captions-text"]').value,start,end))}catch(e){showToast(e.message)}};
      q('[data-act="cap-srt"]').onclick=()=>q('[data-el="cap-file"]').click();
      q('[data-el="cap-file"]').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;try{if(!C||file.size>65536)throw Error('Недоступный или большой SRT');apply(C.parseSrt(await file.text(),bridge.getState().layout.durationMs))}catch(err){showToast(err.message)}};
      q('[data-act="cap-save"]').onclick=()=>{try{const cues=titleClips(bridge.getState()).filter(x=>x.style==='subtitle');if(!C||!cues.length)throw Error('Нет субтитров');const url=URL.createObjectURL(new Blob([C.toSrt(cues)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='THS-subtitles.srt';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)}catch(e){showToast(e.message)}};
    }

    function openProjectSheet() {
      if (!persistenceApi) {
        showToast('Модуль сохранения недоступен');
        return;
      }
      const info = describeSaveStatus(lastSaveStatus || persistenceApi.getStatus?.());
      const canShareApi = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
      const hasClips = bridge.getState().timeline.clips.length > 0 || audioClips(bridge.getState()).length>0 || titleClips(bridge.getState()).length>0 || overlays(bridge.getState()).length>0 || marks(bridge.getState()).length>0;

      openSheet('Проект и ZIP (монтаж)', `
        <div class="ths-v06-info ${info.cls}" data-el="proj-status-text">${escapeHtml(info.full)}</div>
        <div class="ths-v06-field-row">
          <button type="button" class="ths-v06-btn" data-act="proj-flush" style="flex:1;">Сохранить сейчас</button>
          <button type="button" class="ths-v06-btn ths-v06-gold" data-act="proj-export-zip" style="flex:1;" ${!hasClips ? 'disabled' : ''}>Скачать ZIP</button>
        </div>
        <div class="ths-v06-field-row">
          <button type="button" class="ths-v06-btn" data-act="proj-import-pick" style="flex:1;">Открыть ZIP монтажа</button>
          <button type="button" class="ths-v06-btn" data-act="proj-share-zip" ${!canShareApi || !hasClips ? 'disabled' : ''}>Поделиться ZIP</button>
          <input type="file" data-el="zip-file-input" accept=".zip,application/zip" hidden>
        </div>
        <div class="ths-v06-confirm-box" data-el="zip-confirm-box" hidden>
          <div data-el="zip-confirm-text"></div>
          <div class="ths-v06-field-row" style="margin-top:8px;">
            <button type="button" class="ths-v06-btn ths-v06-danger" data-act="zip-confirm-yes" style="flex:1;">Заменить монтаж</button>
            <button type="button" class="ths-v06-btn" data-act="zip-confirm-no">Отмена</button>
          </div>
        </div>
        <div class="ths-v06-info" data-el="zip-feedback">
          Архив <strong>THS-Montage.zip</strong> (до 64 МБ) содержит только клипы и медиа монтажа. Сценарий v0.5 сохраняется отдельно и не затрагивается.
        </div>
      `);

      let pendingZipFile = null;
      const setSheetBusy = (busy, msg) => {
        zipBusy = busy;
        container.querySelectorAll('[data-el="sheet-body"] button').forEach(b => {
          if (b.dataset.act === 'proj-export-zip' || b.dataset.act === 'proj-share-zip') {
            const empty = bridge.getState().timeline.clips.length === 0 && audioClips(bridge.getState()).length===0 && titleClips(bridge.getState()).length===0 && overlays(bridge.getState()).length===0 && marks(bridge.getState()).length===0;
            b.disabled = busy || empty || (b.dataset.act === 'proj-share-zip' && !canShareApi);
          } else {
            b.disabled = busy;
          }
        });
        if (msg) {
          const fb = q('[data-el="zip-feedback"]');
          if (fb) fb.textContent = msg;
        }
      };

      const runImport = async (file, confirmReplace) => {
        setSheetBusy(true, `Проверка и импорт ${file.name}…`);
        try {
          await persistenceApi.importZip(file, { confirmReplace });
          pendingZipFile = null;
          closeSheet();
          showToast(`Монтаж восстановлен из ${file.name}`);
        } catch (err) {
          const msg = err?.message || 'Не удалось открыть ZIP монтажа';
          setSheetBusy(false, `Ошибка импорта: ${msg}`);
          showToast(msg);
        } finally {
          zipBusy = false;
        }
      };

      q('[data-act="proj-flush"]').addEventListener('click', async () => {
        if (zipBusy) return;
        setSheetBusy(true, 'Сохранение черновика…');
        try {
          const ok = await persistenceApi.flush();
          setSheetBusy(false, ok ? 'Локальный черновик сохранён.' : 'Черновик не сохранён — проверьте статус выше.');
          if (ok) showToast('Черновик сохранён');
        } catch (err) {
          const msg = err?.message || 'Ошибка сохранения';
          setSheetBusy(false, msg);
          showToast(msg);
        }
      });

      q('[data-act="proj-export-zip"]').addEventListener('click', async () => {
        if (zipBusy) return;
        setSheetBusy(true, 'Сборка THS-Montage.zip…');
        try {
          const blob = await persistenceApi.exportZip();
          if (!blob || !blob.size) throw new Error('Архив пуст');
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'THS-Montage.zip';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          setSheetBusy(false, `Готово: THS-Montage.zip (${(blob.size / (1024 * 1024)).toFixed(2)} МБ).`);
        } catch (err) {
          const msg = err?.message || 'Ошибка сборки ZIP';
          setSheetBusy(false, msg);
          showToast(msg);
        }
      });

      q('[data-act="proj-share-zip"]').addEventListener('click', async () => {
        if (zipBusy || !canShareApi) return;
        setSheetBusy(true, 'Подготовка THS-Montage.zip для отправки…');
        try {
          const blob = await persistenceApi.exportZip();
          const file = new File([blob], 'THS-Montage.zip', { type: 'application/zip' });
          if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
            setSheetBusy(false, 'Браузер не поддерживает отправку ZIP-файлов — используйте «Скачать ZIP».');
            return;
          }
          await navigator.share({ files: [file], title: 'THS-Montage.zip' });
          setSheetBusy(false, 'Меню «Поделиться» открыто.');
        } catch (err) {
          const msg = err?.name === 'AbortError' ? 'Отправка отменена.' : (err?.message || 'Не удалось поделиться ZIP');
          setSheetBusy(false, msg);
        }
      });

      const zipInput = q('[data-el="zip-file-input"]');
      q('[data-act="proj-import-pick"]').addEventListener('click', () => {
        if (!zipBusy) zipInput.click();
      });

      zipInput.addEventListener('change', (ev) => {
        const file = ev.target.files?.[0];
        zipInput.value = '';
        if (!file) return;
        const nonEmpty = bridge.getState().timeline.clips.length > 0 || audioClips(bridge.getState()).length>0 || titleClips(bridge.getState()).length>0 || overlays(bridge.getState()).length>0 || marks(bridge.getState()).length>0;
        if (nonEmpty) {
          pendingZipFile = file;
          const box = q('[data-el="zip-confirm-box"]');
          q('[data-el="zip-confirm-text"]').textContent =
            `Заменить текущий монтаж архивом «${file.name}»? Сценарий v0.5 не будет затронут.`;
          box.hidden = false;
        } else {
          void runImport(file, false);
        }
      });

      q('[data-act="zip-confirm-yes"]').addEventListener('click', () => {
        if (!pendingZipFile || zipBusy) return;
        q('[data-el="zip-confirm-box"]').hidden = true;
        void runImport(pendingZipFile, true);
      });

      q('[data-act="zip-confirm-no"]').addEventListener('click', () => {
        pendingZipFile = null;
        q('[data-el="zip-confirm-box"]').hidden = true;
        const fb = q('[data-el="zip-feedback"]');
        if (fb) fb.textContent = 'Импорт отменён. Текущий монтаж не изменён.';
      });
    }

    function openExportSheet() {
      const st = bridge.getState();
      const caps = bridge.exportCapabilities();
      let resolution = '720p';
      let fps = 30;
      const formatLabel = caps.mp4Supported
        ? 'MP4 (кодек выбирает браузер; не проверен)'
        : (caps.webmSupported ? 'WebM (альтернативный кодек браузера)' : 'Честный видеоэкспорт не поддерживается в этом браузере');

      openSheet('Экспорт видео (v1.4 тест)', `
        <div class="ths-v06-pill-grid" data-el="exp-res">
          <button type="button" class="ths-v06-choice active" data-res="720p">720p (быстрее)</button>
          <button type="button" class="ths-v06-choice" data-res="1080p">1080p (Full HD)</button>
        </div>
        <label class="ths-v06-label">Режим экспорта <select data-el="exp-mode">
          <option value="social" ${caps.socialSupported?'selected':'disabled'}>Для соцсетей — H.264/AAC</option>
          <option value="fast" ${caps.socialSupported?'':'selected'}>Быстрый — кодек браузера</option>
        </select></label>
        <div class="ths-v06-info" data-el="exp-help">Режим соцсетей проверяет кодеки. При необходимости загрузит 32 МБ бесплатного кодека и перекодирует на устройстве (до 120 с / 64 МБ). Медиа не отправляются в сеть.</div>
        <div class="ths-v06-info">
          <div>Формат: <strong>${uiState.aspect}</strong> · Длина: <strong>${fmtTime(st.layout.durationMs)}</strong></div>
          <div style="margin-top:4px;">Кодек: <strong data-el="exp-codec">${caps.socialSupported?'H.264 + AAC (проверка файла)':formatLabel}</strong></div>
          <div class="ths-v14-progress-track" data-el="exp-progress-track" hidden><div class="ths-v14-progress-fill" data-el="exp-progress-fill" style="width:0%"></div></div>
          <div data-el="exp-progress-line" style="margin-top:6px;color:var(--gold-light);" hidden></div>
        </div>
        <div class="ths-v06-field-row">
          <button type="button" class="ths-v06-btn ths-v06-gold" data-act="exp-start" style="flex:1;" ${!caps.preferredMime || st.layout.durationMs === 0 ? 'disabled' : ''}>
            Собрать ${caps.socialSupported||caps.mp4Supported ? 'MP4' : (caps.webmSupported ? 'WebM' : 'видео')}
          </button>
          <button type="button" class="ths-v06-btn" data-act="exp-cancel" hidden>Отмена</button>
        </div>
        <div class="ths-v06-field-row" data-el="exp-result-row" hidden>
          <button type="button" class="ths-v06-btn ths-v06-gold" data-act="exp-download" style="flex:1;">Скачать файл</button>
          <button type="button" class="ths-v06-btn" data-act="exp-share" ${!caps.shareSupported ? 'disabled' : ''}>Поделиться</button>
        </div>
      `);

      container.querySelectorAll('[data-el="exp-res"] .ths-v06-choice').forEach(btn => {
        btn.addEventListener('click', () => {
          resolution = btn.dataset.res;
          container.querySelectorAll('[data-el="exp-res"] .ths-v06-choice').forEach(b => b.classList.toggle('active', b === btn));
        });
      });

      const mode=q('[data-el="exp-mode"]');mode.onchange=()=>{const social=mode.value==='social';q('[data-el="exp-codec"]').textContent=social?'H.264 + AAC (проверка файла)':formatLabel;q('[data-act="exp-start"]').textContent=social||caps.mp4Supported?'Собрать MP4':'Собрать WebM';q('[data-el="exp-help"]').hidden=!social};
      q('[data-act="exp-start"]').addEventListener('click', async () => {
        const startBtn = q('[data-act="exp-start"]');
        const cancelBtn = q('[data-act="exp-cancel"]');
        const progLine = q('[data-el="exp-progress-line"]');
        const resRow = q('[data-el="exp-result-row"]');
        exportAbort = new AbortController();
        startBtn.disabled = true;mode.disabled=true;
        cancelBtn.hidden = false;
        resRow.hidden = true;
        progLine.hidden = false;
        progLine.textContent = 'Подготовка экспорта…';
        const pTrack = q('[data-el="exp-progress-track"]');
        const pFill = q('[data-el="exp-progress-fill"]');
        if (pTrack) pTrack.hidden = false;
        if (pFill) pFill.style.width = '4%';

        try {
          const result = await bridge.exportVideo({
            resolution,
            aspect: uiState.aspect,
            fps,
            mime: caps.preferredMime || undefined,
            social: mode.value==='social',
            signal: exportAbort.signal
          });
          if (!result || !result.blob || result.blob.size === 0) {
            throw new Error('Экспорт вернул пустой файл');
          }
          uiState.lastExport = result;
          if (pFill) pFill.style.width = '100%';
          progLine.textContent = `✅ Готово: ${result.filename} (${(result.blob.size / (1024 * 1024)).toFixed(2)} МБ)${result.verifiedCodec?' · '+result.verifiedCodec+' подтверждены':''}`;
          resRow.hidden = false;
        } catch (err) {
          progLine.textContent = err?.name === 'AbortError' ? 'Экспорт отменён' : (err?.message || 'Ошибка экспорта');
        } finally {
          startBtn.disabled = false;mode.disabled=false;
          cancelBtn.hidden = true;
          exportAbort = null;
        }
      });

      q('[data-act="exp-cancel"]').addEventListener('click', () => {
        if (exportAbort) exportAbort.abort();
      });

      q('[data-act="exp-download"]').addEventListener('click', () => {
        const res = uiState.lastExport;
        if (!res?.blob) return;
        const url = URL.createObjectURL(res.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename || 'ths-video.mp4';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      });

      q('[data-act="exp-share"]').addEventListener('click', async () => {
        const res = uiState.lastExport;
        if (!res?.blob || typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
        try {
          const file = new File([res.blob], res.filename || 'ths-video.mp4', { type: res.mime });
          if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
            showToast('Браузер не поддерживает отправку этого файла');
            return;
          }
          await navigator.share({ files: [file], title: res.filename || 'THS Mini Studio' });
        } catch (err) {
          if (err?.name !== 'AbortError') showToast('Не удалось открыть меню «Поделиться»');
        }
      });
    }

    async function handleFileImport(fileList) {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      const st = bridge.getState();
      let insertIndex = st.timeline.clips.length;
      const selIdx = st.timeline.clips.findIndex(c => c.id === st.selectedClipId);
      if (pendingInsertMode === 'before' && selIdx >= 0) insertIndex = selIdx;
      else if (pendingInsertMode === 'after' && selIdx >= 0) insertIndex = selIdx + 1;
      pendingInsertMode = 'end';

      for (const file of files) {
        try {
          const media = await bridge.importMedia(file);
          registerMediaMeta(media, file.name);
          const clipId = nextClipId();
          const clip = media.kind === 'image'
            ? {
                id: clipId,
                mediaId: media.mediaId,
                kind: 'image',
                sourceDurationMs: null,
                inMs: 0,
                outMs: DEFAULT_IMAGE_MS,
                transition: { type: 'cut', durationMs: 0 },
                volume: 0,
                muted: true
              }
            : {
                id: clipId,
                mediaId: media.mediaId,
                kind: 'video',
                sourceDurationMs: media.durationMs,
                inMs: 0,
                outMs: media.durationMs,
                transition: { type: 'cut', durationMs: 0 },
                volume: 1,
                muted: false
              };
          const result=bridge.dispatch({ type: 'insert', clip, index: insertIndex });
          if (!result.timeline.clips.some(c => c.id === clipId)) throw new Error('Клип не добавлен');
          bridge.select(clipId);
          insertIndex++;
          showToast(`Добавлено: ${file.name}`);
        } catch (err) {
          showToast(err?.message || `Не удалось добавить ${file.name}`);
        }
      }
    }

    // Event delegation
    container.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]');
      if (tab) {
        uiState.mode = tab.dataset.tab;
        if (uiState.mode === 'script') bridge.pause();
        container.querySelectorAll('[data-tab]').forEach(t => t.classList.toggle('active', t === tab));
        if (typeof options.onModeChange === 'function') {
          options.onModeChange(uiState.mode);
          return;
        }
        q('[data-view="montage"]').hidden = uiState.mode !== 'montage';
        q('[data-view="script"]').hidden = uiState.mode !== 'script';
        return;
      }

      const btn = e.target.closest('[data-act]');
      if (!btn || btn.disabled) return;
      const act = btn.dataset.act;
      const st = bridge.getState();

      if (act === 'back-montage') {
        q('[data-tab="montage"]').click();
      } else if (act === 'sheet-close') {
        closeSheet();
      } else if (act === 'undo') {
        bridge.pause();
        bridge.dispatch({ type: 'undo' });
      } else if (act === 'redo') {
        bridge.pause();
        bridge.dispatch({ type: 'redo' });
      } else if (act === 'play-toggle') {
        if (st.status === 'playing') bridge.pause();
        else bridge.play();
      } else if (act === 'to-start') {
        bridge.pause();
        bridge.seek(0);
      } else if (act === 'zoom-in') {
        uiState.pxPerSec = Math.min(180, uiState.pxPerSec + 20);
        render(st);
      } else if (act === 'zoom-out') {
        uiState.pxPerSec = Math.max(28, uiState.pxPerSec - 20);
        render(st);
      } else if (act === 'add-media') {
        pendingInsertMode = 'end';
        q('[data-el="file-input"]').click();
      } else if (act === 'insert-before') {
        pendingInsertMode = 'before';
        q('[data-el="file-input"]').click();
      } else if (act === 'insert-after') {
        pendingInsertMode = 'after';
        q('[data-el="file-input"]').click();
      } else if (act === 'load-demo' && typeof options.onLoadDemo === 'function') {
        options.onLoadDemo();
      } else if(act==='add-audio'){
        q('[data-el="audio-file-input"]').click();
      } else if(act==='record-voice'){
        openVoiceSheet();
      } else if(act==='audio-list'){
        openExternalAudioList();
      } else if(act==='pro-tools'){
        openProTools();
      } else if(act==='overlay-pick'){
        q('[data-el="overlay-file-input"]').click();
      } else if(act==='overlay-logo'){
        (async()=>{try{const r=await fetch('./assets/ths-shield.png');if(!r.ok)throw Error('Логотип не загружен');const blob=await r.blob();await addOverlay(new File([blob],'THS-щит.png',{type:'image/png'}),'logo')}catch(e){showToast(e.message)}})();
      } else if(act==='mark-list'){
        openMarkList();
      } else if(['mark-spotlight','mark-pointer','mark-frame'].includes(act)){
        openMarkEdit(null,act.slice(5));
      } else if(act==='overlay-list'){
        openOverlayList();
      } else if(act==='captions'){
        openCaptionTools();
      } else if(act==='templates'){
        openTemplates();
      } else if(act==='title-list'){
        openTitleList();
      } else if(act==='toggle-safe'){
        const btn=q('[data-act="toggle-safe"]'),next=btn?.getAttribute('aria-pressed')!=='true';
        if(btn){btn.setAttribute('aria-pressed',String(next));btn.classList.toggle('is-active',next)}
        bridge.setSafeArea?.(next);
        showToast(next?'Безопасные зоны Reels/TikTok: ВКЛ':'Безопасные зоны: ВЫКЛ');
      } else if(act==='beat-sync'){
        openBeatSync();
      } else if(act==='clear-beats'){
        uiState.beatGrid=null;uiState.beatRevision++;
        render(bridge.getState());
        showToast('Сетка битов скрыта');
      } else if(act==='shortcuts-help'){
        openSheet('Горячие клавиши (ПК / ноутбук)', `
          <div class="ths-v14-shortcuts-grid">
            <div><kbd>Space</kbd><span>Старт / Пауза</span></div>
            <div><kbd>←</kbd> / <kbd>→</kbd><span>Кадр ±0.1с (с Shift ±1с)</span></div>
            <div><kbd>S</kbd><span>Разделить клип в точке ползунка</span></div>
            <div><kbd>Ctrl+Z</kbd><span>Отменить действие</span></div>
            <div><kbd>Ctrl+Shift+Z</kbd><span>Повторить действие</span></div>
            <div><kbd>Delete</kbd><span>Удалить выбранный клип</span></div>
            <div><kbd>Home</kbd> / <kbd>0</kbd><span>Перейти в начало</span></div>
            <div><kbd>Ctrl + Колесо</kbd><span>Масштаб таймлайна</span></div>
            <div><kbd>Esc</kbd><span>Закрыть окно</span></div>
          </div>
          <div class="ths-v06-info">Также можно перетаскивать видео, фото и MP3/WAV прямо в окно студии.</div>
        `);
      } else if(act==='fit-voice'){
        try{
          const st=bridge.getState();
          const fitted=timelineApi.fitClipsToVoice(st.timeline,{gapMs:350,tailMs:600});
          if(typeof bridge.replaceTimeline==='function')bridge.replaceTimeline(fitted);
          else if(typeof bridge.restoreSnapshot==='function')bridge.restoreSnapshot({...st,timeline:fitted});
          else throw Error('Обновите studio-video-bridge.js до v1.1 для применения автоподгона');
          showToast('Слайды подогнаны под голос');
        }catch(e){showToast(e.message)}
      } else if(act==='visual'){
        openVisualSheet();
      } else if (act === 'new-montage') {
        if((st.timeline.clips.length||audioClips(st).length||titleClips(st).length||overlays(st).length||marks(st).length)&&!confirm('Создать новый пустой монтаж? Сохраните ZIP, если хотите оставить копию.'))return;
        bridge.pause();
        uiState.beatGrid=null;uiState.beatRevision++;
        if (typeof options.onNewMontage === 'function') options.onNewMontage();
        else {
          for(const m of [...marks(st)])bridge.dispatch({type:'removeMark',id:m.id});
          for(const o of [...overlays(st)])bridge.dispatch({type:'removeOverlay',id:o.id});
          for(const t of [...titleClips(st)])bridge.dispatch({type:'removeTitle',id:t.id});
          for(const a of [...audioClips(st)])bridge.dispatch({type:'removeAudio',id:a.id});
          for (const c of [...st.timeline.clips]) {
            bridge.dispatch({ type: 'remove', id: c.id });
          }
        }
        render(bridge.getState());
        showToast('Создан новый монтаж');
      } else if (act === 'split') {
        const sp = computeSplitTarget(st);
        if (!sp) return;
        const newId = nextClipId();
        bridge.dispatch({ type: 'split', id: sp.id, sourceMs: sp.sourceMs, newId });
        bridge.select(newId);
        showToast(`Разделено на ${(sp.sourceMs / 1000).toFixed(2)}с`);
      } else if (act === 'trim') {
        openTrimSheet();
      } else if (act === 'audio') {
        openAudioSheet();
      } else if (act === 'move-left') {
        const idx = st.timeline.clips.findIndex(c => c.id === st.selectedClipId);
        if (idx > 0) bridge.dispatch({ type: 'move', id: st.selectedClipId, toIndex: idx - 1 });
      } else if (act === 'move-right') {
        const idx = st.timeline.clips.findIndex(c => c.id === st.selectedClipId);
        if (idx >= 0 && idx < st.timeline.clips.length - 1) {
          bridge.dispatch({ type: 'move', id: st.selectedClipId, toIndex: idx + 1 });
        }
      } else if (act === 'remove') {
        if (st.selectedClipId) {
          bridge.dispatch({ type: 'remove', id: st.selectedClipId });
          showToast('Клип удалён с таймлайна (исходник сохранён)');
        }
      } else if (act === 'open-export') {
        openExportSheet();
      } else if (act === 'open-project') {
        openProjectSheet();
      }
    });

    q('[data-el="sheet-backdrop"]').addEventListener('click', (e) => {
      if (e.target === q('[data-el="sheet-backdrop"]')) closeSheet();
    });

    q('[data-el="overlay-file-input"]').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(file)try{await addOverlay(file)}catch(err){showToast(err.message)}});
    q('[data-el="audio-file-input"]').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{await addExternalAudio(file)}catch(err){showToast(err?.message||'Не удалось добавить звук')}});
    const cancelHiddenVoice=()=>{if(document.hidden&&voiceAbort){cancelVoice();closeSheet();showToast('Запись остановлена при сворачивании')}};
    document.addEventListener('visibilitychange',cancelHiddenVoice);
    q('[data-el="file-input"]').addEventListener('change', (e) => {
      handleFileImport(e.target.files);
      e.target.value = '';
    });

    q('[data-el="aspect"]').addEventListener('change', (e) => {
      uiState.aspect = e.target.value;
      if (typeof options.onAspectChange === 'function') options.onAspectChange(uiState.aspect, canvasEl);
    });

    // Subscribe to StudioVideoBridge events
    const unsubscribe = bridge.subscribe((event) => {
      if (!event) return;
      if (event.type === 'state') {
        render(event.state);
      } else if (event.type === 'frame') {
        if (event.status === 'superseded' || event.requestId < latestFrameId) return;
        latestFrameId = event.requestId;
        uiState.frameStatus = event.status === 'error' ? 'error' : (event.status === 'ready' ? 'ready' : 'loading');
        uiState.frameMessage = event.message || '';
        render(bridge.getState());
      } else if (event.type === 'export-progress') {
        const pct = Math.max(0, Math.min(100, Math.round((event.progress || 0) * 100)));
        const line = q('[data-el="exp-progress-line"]');
        const fill = q('[data-el="exp-progress-fill"]');
        if (fill) fill.style.width = `${pct}%`;
        if (line && !line.hidden) {
          line.textContent = `${event.stage || 'Экспорт'}: ${pct}%`;
        }
      } else if (event.type === 'error') {
        showToast(event.message || 'Ошибка операции');
      }
    });

    // Tap on main preview canvas toggles Play / Pause
    canvasEl.addEventListener('click', () => {
      const st = bridge.getState();
      if (!st.layout.durationMs) return;
      if (st.status === 'playing') bridge.pause();
      else bridge.play();
    });

    // Ctrl/Meta + Wheel zoom on timeline
    const tlScrollEl = q('[data-el="timeline-scroll"]');
    const onTimelineWheel = (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 16 : -16;
        uiState.pxPerSec = Math.max(28, Math.min(180, uiState.pxPerSec + delta));
        render(bridge.getState());
      }
    };
    tlScrollEl?.addEventListener('wheel', onTimelineWheel, { passive: false });

    // Drag-and-drop media import directly onto the montage stage
    let dragDepth = 0;
    const dropOverlay = q('[data-el="drop-overlay"]');
    const isFileDrag = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    const onDragEnter = (e) => {
      if (uiState.mode !== 'montage' || !isFileDrag(e)) return;
      e.preventDefault();
      dragDepth++;
      if (dropOverlay) dropOverlay.hidden = false;
    };
    const onDragOver = (e) => {
      if (uiState.mode !== 'montage' || !isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (e) => {
      if (!isFileDrag(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0 && dropOverlay) dropOverlay.hidden = true;
    };
    const onDrop = async (e) => {
      if (uiState.mode !== 'montage' || !isFileDrag(e)) return;
      e.preventDefault();
      dragDepth = 0;
      if (dropOverlay) dropOverlay.hidden = true;
      const files = Array.from(e.dataTransfer?.files || []);
      if (!files.length) return;
      const visualFiles = files.filter(f => f.type.startsWith('video/') || f.type.startsWith('image/'));
      const audioFiles = files.filter(f => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i.test(f.name));
      if (visualFiles.length) {
        pendingInsertMode = 'end';
        await handleFileImport(visualFiles);
      }
      for (const af of audioFiles) {
        try { await addExternalAudio(af); } catch (err) { showToast(err?.message || `Не удалось добавить ${af.name}`); }
      }
    };
    container.addEventListener('dragenter', onDragEnter);
    container.addEventListener('dragover', onDragOver);
    container.addEventListener('dragleave', onDragLeave);
    container.addEventListener('drop', onDrop);

    // Desktop keyboard shortcuts (safely ignored in form fields & script mode)
    const onKeyDown = (e) => {
      if (uiState.mode !== 'montage') return;
      const tag = e.target?.tagName;
      const sheetOpen = !q('[data-el="sheet-backdrop"]').hidden;
      if (e.key === 'Escape' && sheetOpen) {
        e.preventDefault();
        closeSheet();
        return;
      }
      if (sheetOpen||tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||e.target?.isContentEditable) return;
      const st = bridge.getState();
      if (e.code === 'Space') {
        if (!st.layout.durationMs) return;
        e.preventDefault();
        if (st.status === 'playing') bridge.pause();
        else bridge.play();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        bridge.pause();
        bridge.dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        bridge.pause();
        bridge.dispatch({ type: 'redo' });
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!st.layout.durationMs) return;
        e.preventDefault();
        bridge.pause();
        const step = e.shiftKey ? 1000 : 100;
        const delta = e.key === 'ArrowRight' ? step : -step;
        bridge.seek(Math.max(0, Math.min(st.layout.durationMs, Math.round(st.playheadMs + delta))));
      } else if (e.key === 'Home' || e.key === '0') {
        if (!st.layout.durationMs) return;
        e.preventDefault();
        bridge.pause();
        bridge.seek(0);
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const sp = computeSplitTarget(st);
        if (!sp) return;
        e.preventDefault();
        const newId = nextClipId();
        bridge.dispatch({ type: 'split', id: sp.id, sourceMs: sp.sourceMs, newId });
        bridge.select(newId);
        showToast(`Разделено на ${(sp.sourceMs / 1000).toFixed(2)}с`);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && st.selectedClipId) {
        e.preventDefault();
        bridge.dispatch({ type: 'remove', id: st.selectedClipId });
        showToast('Клип удалён с таймлайна (исходник сохранён)');
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // Initial render
    render(bridge.getState());

    return {
      registerMediaMeta,
      replaceMediaMeta(items){uiState.beatGrid=null;uiState.beatRevision++;for(const url of posterUrls.values())URL.revokeObjectURL(url);posterUrls.clear();uiState.mediaMeta.clear();mediaRev++;for(const item of items)registerMediaMeta(item,item.name);render(bridge.getState())},
      getAspect:()=>uiState.aspect,
      getCanvas: () => canvasEl,
      setAspect: (aspect) => {
        uiState.aspect = aspect;
        q('[data-el="aspect"]').value = aspect;
      },
      setMode: (mode) => {
        if(mode==='script'&&voiceAbort)cancelVoice();
        uiState.mode = mode === 'script' ? 'script' : 'montage';
        container.querySelectorAll('[data-tab]').forEach(t => t.classList.toggle('active', t.dataset.tab === uiState.mode));
        if (typeof options.onModeChange !== 'function') {
          q('[data-view="montage"]').hidden = uiState.mode !== 'montage';
          q('[data-view="script"]').hidden = uiState.mode !== 'script';
        }
      },
      attachPersistence(api) {
        unsubscribePersistence?.();
        unsubscribePersistence = null;
        persistenceApi = api || null;
        const pill = q('[data-el="save-pill"]');
        const btnZip = q('[data-el="btn-zip"]');
        if (!persistenceApi) {
          if (pill) pill.hidden = true;
          if (btnZip) btnZip.hidden = true;
          return;
        }
        if (pill) pill.hidden = false;
        if (btnZip) btnZip.hidden = false;
        if (typeof persistenceApi.subscribe === 'function') {
          unsubscribePersistence = persistenceApi.subscribe((st) => updateSaveIndicators(st));
        } else if (typeof persistenceApi.getStatus === 'function') {
          updateSaveIndicators(persistenceApi.getStatus());
        }
      },
      destroy() {
        if (typeof sheetCleanup === 'function') { try { sheetCleanup(); } catch (_) {} sheetCleanup = null; }
        window.removeEventListener('keydown', onKeyDown);
        tlScrollEl?.removeEventListener('wheel', onTimelineWheel);
        container.removeEventListener('dragenter', onDragEnter);
        container.removeEventListener('dragover', onDragOver);
        container.removeEventListener('dragleave', onDragLeave);
        container.removeEventListener('drop', onDrop);
        cancelVoice();document.removeEventListener('visibilitychange',cancelHiddenVoice);
        unsubscribePersistence?.();
        unsubscribePersistence = null;
        unsubscribe?.();
        clearTimeout(toastTimer);
        if (exportAbort) exportAbort.abort();
        for (const url of posterUrls.values()) URL.revokeObjectURL(url);
        posterUrls.clear();
        container.innerHTML = '';
      }
    };
  }

  function rootGlobal() {
    return typeof globalThis !== 'undefined' ? globalThis : window;
  }

  return Object.freeze({ mount, fmtTime, TRANSITION_LABELS, TRANSITION_SHORT, KEYFRAME_PRESETS, beatSourceKey, planBatchTransitions, transitionPreviewLayout, transitionPreviewFrame });
});
