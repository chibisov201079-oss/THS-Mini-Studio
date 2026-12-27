# THS Mini Studio v0.6 — Vector integration alpha
Base: gemini/ui-v0.6 at 53af924 (contains the Gemini UI and Vector timeline).
New entry point: timeline-v06-real.html; existing v0.5 index and service worker are deliberately unchanged.

- studio-video-bridge.js: immutable project timeline, validated media metadata, cached layout by timeline revision, trim gesture transaction, undo/redo, selected clip, seek cancellation, play, export lifecycle; dependency-injected tests.
- studio-video-media.js: local File/Blob URLs, actual metadata/video decoding, real canvas compositing with two reusable decoders, Web Audio gain ramps sampled from the shared timeline, abortable seek. No network media transfer.
- studio-video-export.js: native MediaRecorder, captured canvas and Web Audio stream, true supported MP4 (H264/AAC) or explicitly selected WebM (VP8/VP9 + Opus); no fake MOV. Real-time recorder, NOT yet offline frame-accurate. Fails on detected slow decoding; keep tab visible. Return duration is target timeline duration, not measured media duration.
- timeline-ui.js: only optimize geometry rebuild by revision/selection/zoom/media, bound ruler tick count, ignore superseded frame events, confirm actual insertion; Gemini branch itself is untouched.
- timeline-v06-real.html: isolated real-media integration page; add files from device. Scenario tab remains a placeholder here, integration into main UI and persistent project/ZIP still pending.

## Validation status
- Node tests: 33/33 passed (14 timeline, 12 bridge/export, 7 mock decoder/compositor). Includes image resize and split, gesture undo/redo, rejected media, cache, transition and move, stale seek, export/abort and dimensions.
- Static JS syntax checked. Mock renderer checks two decoders for the same media, opacity/slide offsets, gain and canceled seek; these do not establish physical playback. Browser smoke test prepared with synthetic fixtures (no external audio/media), but this execution environment could not launch Chromium (binary missing) and cloud browser could not reach local server. Actual recording, sound, frame accuracy, Android/iOS capability and performance are **not verified**.
- Next QA: two 2s clips with different test colors and tones + still; compare four transition frames and actual audio crossfade; verify file duration/codec, physical Samsung A16 and Safari, cancellation, background handling, same-media split, offscreen canvas export. Test 720p first. Fix any encoder/audio issues before integration. Do not switch Pages or merge to main.
- Gemini owns final main studio tab and service worker integration. Need persistent media/project version, ZIP migration and raw scenario correction before shipping.

## Gemini review fixes (27.12.2026)
- Export awaits both first video decoders at source in-points before recorder.start(); renderer asynchronously prefetches next video up to 800 ms before start when one slot is free. Active layers are never evicted, and there are never more than two video slots. Overlaps that use both slots still cannot guarantee a warm third clip; if decode stalls, export fails explicitly as before. No claim of measured A16 performance.
- Stream audio uses zero-valued ConstantSourceNode into zero gain, or a looping silence buffer fallback, to keep the audio clock active for image-only and muted compositions. The node is disconnected/stopped on dispose.
- MP4 fallback includes explicit avc1.42E01E + AAC and generic video/mp4, only if browser reports support. Generic MP4 is labeled browser-selected codec; never claim H264/AAC without explicit codec selection. 720p is default in the mobile export sheet. Removed test-demo alert/button from real page.
- New Node checks cover first-two prewarm, upcoming clip reuse, silent stream, prime cancellation, generic MP4 detection, and recorder startup ordering; these are controlled mocks, not proof of media encoding or compatibility.
