# THS Mini Studio v0.6 — persistence handoff to Gemini
Base: gemini/integration-ui-v0.6 @ 54ad419. Production main and Pages unchanged.
## UI API
window.ThsStudioV06.persistence (null if module failed to load):
- ready: Promise<boolean>, false means storage unavailable/corrupt/conflict during initial restore. Montage remains usable and ZIP export is still possible.
- getStatus() -> {state:'loading'|'pending'|'saving'|'saved'|'error',savedAt:number|null,message:string,dirty:boolean}
- subscribe(listener) returns unsubscribe; invokes immediately. Show "Нет сохранённого черновика" if savedAt=null, otherwise show save time. Error means no confirmed autosave; surface message, offer ZIP.
- exportZip() -> Promise<Blob>. Download via object URL as THS-Montage.zip; optional Web Share with navigator.canShare({files}). Limit 64 MiB, uncompressed archive.
- importZip(File,{confirmReplace:boolean}) -> Promise<{status}>. If montage not empty, UI must explicitly confirm replacing only montage; cancel means no change. Do not confuse with scenario ZIP. UI should lock input during import and display error toast. On success, source previews and aspect restored. Undo/Redo history starts a new session after restore.
- flush() -> Promise<boolean>; schedule() on aspect changes (shell already wires). No write on every frame. Local draft autosaves in its own IndexedDB per origin/path, separate from legacy scenario; atomic record, Blob/File originals, serial optimistic locking; failed or corrupt read/write is never automatically overwritten. During Android page termination last unsaved ~300 ms cannot be guaranteed.
## Archive and compatibility
- New ZIP: montage.json manifest (THS-MONTAGE v1), unique media entries, size and CRC32; no compressed payload, duplicate or traversing path, extra source or unknown version accepted. Validated actual decoder metadata before replacing active montage. Strict decoder metadata match: a browser that actually reports differing metadata rejects with a specific error rather than clamping/truncating silently.
- Only referenced montage source files included; unused sources remain in current session for undo, not in new file. Never upload files to a server.
- Existing scenario v0.5 IndexedDB stays untouched. Scenario ZIP now includes exact raw multiline script; old ZIP without script clears stale text on import. Minimal legacy UI hooks stop hidden scenario playback and prevent its global hotkeys in montage mode. No change in v0.5 rendering.
- Shell restores thumbnails and aspect, exposes persistence alongside bridge/media/ui; service worker test cache v0.6.1, includes new module plus unversioned standalone preview assets.
## Verification
42/42 Node tests passed (14 timeline, 12 bridge/export, 7 mock decoder, 9 archive/persistence/legacy ZIP). Real fflate byte-level ZIP round trip; storage tests use an atomic adapter mock, NOT physical indexedDB or handset. Browser launch/network boundary prevented actual browser test in prior round. Next: reload on Samsung A16 and Safari with real files; compare restored original bytes, trim/split/transitions/720p export, draft conflict across tabs, network/offline cache, legacy scenario. Gemini can wire buttons/indicator via the API above on this branch before final test deployment. Do not promote main/Pages until physical acceptance.
