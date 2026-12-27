/* THS Mini Studio v0.6 — Unified Shell Glue (Montage first + Script v0.5 tab)
 * Mounts ThsTimelineUI over Vector's real StudioVideoBridge without modifying v0.5 ui.js.
 * Exposes window.ThsStudioV06 = { bridge, media, ui, setMode, getMode } for ZIP/project persistence. */
(function () {
  'use strict';

  const montageRoot = document.getElementById('montage-v06-root');
  const scriptApp = document.getElementById('app');
  const btnToMontage = document.getElementById('btn-open-montage-v06');

  if (!montageRoot || !scriptApp || !window.ThsVideoTimeline || !window.ThsVideoMedia || !window.ThsVideoExport || !window.ThsStudioVideoBridge || !window.ThsTimelineUI) {
    // Graceful fallback: if any v0.6 module failed to load, reveal v0.5 studio immediately.
    if (montageRoot) montageRoot.hidden = true;
    if (scriptApp) scriptApp.hidden = false;
    return;
  }

  const V = window.ThsVideoTimeline;
  const M = window.ThsVideoMedia;
  const media = M.createMediaStore();
  const renderer = M.createRenderer({ timelineApi: V, media });
  const exporter = window.ThsVideoExport.create({ timelineApi: V, media, mediaApi: M });
  const bridge = window.ThsStudioVideoBridge.create({ timelineApi: V, media, renderer, exporter });

  let currentMode = 'montage';
  let ui = null;

  function setMode(mode) {
    const next = mode === 'script' ? 'script' : 'montage';
    currentMode = next;
    if (next === 'script') {
      bridge.pause();
      montageRoot.hidden = true;
      scriptApp.hidden = false;
      // Trigger resize so v0.5 canvas recalculates cleanly after becoming visible
      window.dispatchEvent(new Event('resize'));
    } else {
      if (window.Studio && typeof window.Studio.pause === 'function') {
        try { window.Studio.pause(); } catch (_) {}
      }
      scriptApp.hidden = true;
      montageRoot.hidden = false;
      if (ui && typeof ui.setMode === 'function') ui.setMode('montage');
      bridge.seek(bridge.getState().playheadMs).catch(() => {});
    }
  }

  ui = window.ThsTimelineUI.mount(montageRoot, bridge, {
    onAspectChange(aspect, canvas) {
      const d = window.ThsVideoExport.dimensions('720p', aspect);
      canvas.width = d.width;
      canvas.height = d.height;
      bridge.seek(bridge.getState().playheadMs).catch(() => {});
    },
    onModeChange(mode) {
      setMode(mode);
    }
  });

  if (btnToMontage) {
    btnToMontage.addEventListener('click', () => setMode('montage'));
  }

  // Respect optional hash #script for direct deep-link into v0.5 script editor
  if (window.location.hash === '#script') {
    setMode('script');
  } else {
    setMode('montage');
  }

  window.ThsStudioV06 = Object.freeze({
    bridge,
    media,
    ui,
    setMode,
    getMode: () => currentMode
  });

  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      ui.destroy();
      bridge.dispose();
    }
  });
})();
