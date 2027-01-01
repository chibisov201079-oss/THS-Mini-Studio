'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const V = require('./video-timeline.js');
const UI = require('./timeline-ui.js');
const Bridge = require('./studio-video-bridge.js');

test('all v1.4 transition types have Russian labels and short timeline icons', () => {
  for (const type of V.TYPES) {
    assert.equal(typeof UI.TRANSITION_LABELS[type], 'string', `Missing label for ${type}`);
    assert.ok(UI.TRANSITION_LABELS[type].length > 0, `Empty label for ${type}`);
    assert.equal(typeof UI.TRANSITION_SHORT[type], 'string', `Missing short icon for ${type}`);
    assert.ok(UI.TRANSITION_SHORT[type].length > 0, `Empty short icon for ${type}`);
  }
});

test('all KEYFRAME_PRESETS pass ThsVideoTimeline validation and produce finite motion samples', () => {
  assert.ok(Array.isArray(UI.KEYFRAME_PRESETS) && UI.KEYFRAME_PRESETS.length >= 6);
  let tl = V.empty();
  tl = V.insert(tl, {
    id: 'c1', mediaId: 'm1', kind: 'image', sourceDurationMs: 3000,
    inMs: 0, outMs: 3000, transition: { type: 'cut', durationMs: 0 }, volume: 1, muted: false
  });
  for (const preset of UI.KEYFRAME_PRESETS) {
    assert.ok(preset.id && preset.label, 'Preset must have id and label');
    const updated = V.setVisual(tl, 'c1', { fit: 'contain', motion: 'none', background: 'cinematic', keyframes: preset.frames });
    const kfs = updated.clips[0].visual.keyframes;
    assert.equal(kfs[0].at, 0);
    assert.equal(kfs[kfs.length - 1].at, 1);
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const m = V.motionAt(kfs, p);
      for (const key of ['x', 'y', 'scale', 'rotation', 'opacity']) {
        assert.ok(Number.isFinite(m[key]), `${preset.id} non-finite ${key} at ${p}`);
      }
    }
  }
});

test('batch transition across multiple clips is atomic via replaceTimeline and reverts with single Undo', async () => {
  const media = { async importMedia(f) { return f; }, files() { return []; } };
  const renderer = { attach() {}, renderFrame: async () => {}, stopPlayback() {}, dispose() {} };
  const exporter = { capabilities: () => ({ mp4Supported: true, webmSupported: true, socialSupported: true }), exportVideo: async () => ({}) };
  const b = Bridge.create({ timelineApi: V, media, renderer, exporter });
  await b.importMedia({ mediaId: 'm1', kind: 'image', durationMs: null, width: 720, height: 1280 });
  for (const id of ['c1', 'c2', 'c3']) {
    b.dispatch({
      type: 'insert',
      clip: { id, mediaId: 'm1', kind: 'image', inMs: 0, outMs: 3000, transition: { type: 'cut', durationMs: 0 }, volume: 1, muted: false }
    });
  }
  let next = b.getState().timeline;
  for (let i = 1; i < next.clips.length; i++) {
    next = V.transition(next, next.clips[i].id, 'zoom-punch', 400);
  }
  b.replaceTimeline(next);
  assert.equal(b.getState().timeline.clips[1].transition.type, 'zoom-punch');
  assert.equal(b.getState().timeline.clips[2].transition.type, 'zoom-punch');

  b.dispatch({ type: 'undo' });
  assert.equal(b.getState().timeline.clips[1].transition.type, 'cut');
  assert.equal(b.getState().timeline.clips[2].transition.type, 'cut');
  b.dispose();
});

test('sw.js precache list matches index.html versioned timeline-ui assets and preserves scope isolation', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  assert.ok(html.includes('timeline-ui.css?v=1.4.2'), 'index.html should reference timeline-ui.css?v=1.4.2');
  assert.ok(html.includes('timeline-ui.js?v=1.4.2'), 'index.html should reference timeline-ui.js?v=1.4.2');
  assert.ok(sw.includes("'./timeline-ui.css?v=1.4.2'"), 'sw.js should precache timeline-ui.css?v=1.4.2');
  assert.ok(sw.includes("'./timeline-ui.js?v=1.4.2'"), 'sw.js should precache timeline-ui.js?v=1.4.2');
  assert.ok(sw.includes("CACHE_PREFIX = 'ths-mini-studio-app-'"), 'sw.js must keep isolated THS cache prefix');
});

test('timeline-ui.css contains viewport-safe scrollable sheet rules and safe-area insets', () => {
  const css = fs.readFileSync(path.join(__dirname, 'timeline-ui.css'), 'utf8');
  assert.ok(css.includes('max-height: calc(100dvh - 20px)'), 'sheet must constrain max-height for mobile viewports');
  assert.ok(css.includes('overflow-y: auto'), 'sheet body must scroll vertically');
  assert.ok(css.includes('env(safe-area-inset-bottom)'), 'shell/sheet must respect mobile safe-area-inset-bottom');
});
