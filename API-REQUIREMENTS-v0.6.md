# API REQUIREMENTS v0.6 — THS Mini Studio
Согласование Vektor ↔ Gemini. 27.12.2026. Ветка vector/video-timeline-v0.6.
Это контракт интеграции, не обещание готового рендера. Часть 1 реализована в video-timeline.js; части 2–5 относятся к следующим модулям. UI можно писать параллельно с mock-адаптером строго по интерфейсу.

## 1. Реальный контракт ядра — готов
Глобальный объект `ThsVideoTimeline` (Node: require).
- TYPES = ['cut','dissolve','dip-black','slide-left'].
- LIMITS = {MIN_CLIP_MS:100, MAX_CLIPS:100, MAX_TRANSITION_MS:2000, DEFAULT_TRANSITION_MS:400, MAX_IMAGE_CLIP_MS:600000}. Константы неизменяемы.
- Timeline: {version:1, clips:[{id,mediaId,kind:'video'|'image',sourceDurationMs:number|null,inMs,outMs,transition:{type,durationMs},volume,muted}]}. Для прежнего клипа без kind — video. Для видео sourceDurationMs берётся из metadata и обязателен. Для фото sourceDurationMs=null, виртуальный диапазон [inMs,outMs) можно увеличивать до 600000 мс на клип, исходная картинка не обрезается по времени. Фото принудительно без звука.
- Все позиции, времена и длительности — целые мс. Минимальный сегмент 100 мс; переход по умолчанию 400 мс, cut всегда 0.
- empty(), normalize(t), insert(t,clip,index?), trim(t,id,inMs,outMs), split(t,id,sourceMs,newId), remove(t,id), move(t,id,toIndex), transition(t,id,type,durationMs?), audio(t,id,volume,muted). Возвращают новый Timeline; оригинал не меняется. При split исходные медиа сохраняются, вторая часть получает cut. Для фото sourceMs — виртуальная координата, не позиция в медиафайле.
- layout(t) → неизменяемый {durationMs,items:[{clip,startMs,endMs,transitionDurationMs}]}. Перекрытие ограничено половиной обеих соседних длительностей. Первый клип не имеет входящего перехода. Отображать реальную и запрошенную длительность перехода, если отличаются.
- sampleLayoutAt(cachedLayout,timeMs) → {kind,progress?,durationMs,layers:[{id,mediaId,kind,sourceMs,mediaTimeMs,opacity,translateX,gain}]}. Бинарный поиск, без повторной нормализации. На фото mediaTimeMs=0, sourceMs сохраняет виртуальную координату для trim/split. На видео mediaTimeMs=sourceMs. При timeMs>=durationMs: kind='end', layers=[]; для стоп-кадра UI запрашивает durationMs-1. sampleAt(t,timeMs) — удобный некэшированный вариант. Кэш пересчитывается только на новой ревизии таймлайна, не при selection/time change.
- Рендер слоёв снизу вверх над чёрным фоном. dissolve: нижний слой полностью непрозрачен, входящий с opacity=p. dip-black: обе alpha=0 в середине. slide-left: translateX — доля ширины. gain — линейный crossfade. Три слоя недопустимы.

## 2. Предлагаемый мост UI ↔ state/media (реализация впереди)
```ts
type Media = {
  mediaId:string; kind:'video'|'image'; durationMs:number|null;
  width:number; height:number; poster:Blob|null;
}
type EditorState = {
  revision:number; timelineRevision:number; timeline:Timeline;
  selectedClipId:string|null; playheadMs:number;
  layout:Layout; canUndo:boolean; canRedo:boolean;
  status:'idle'|'loading'|'seeking'|'playing'|'exporting'|'error';
}
interface StudioVideoBridge {
  importMedia(file:File, options?:{signal?:AbortSignal}):Promise<Media>;
  getState():EditorState;
  subscribe(listener:(event:EditorEvent)=>void):()=>void;
  dispatch(command:Command):EditorState;
  select(clipId:string|null):void;
  seek(timeMs:number):Promise<FrameResult>;
  play():Promise<void>;
  pause():void;
  exportCapabilities():ExportCapabilities;
  exportVideo(options:ExportOptions):Promise<ExportResult>;
}
```
`importMedia`: проверяет реальное декодирование metadata, не только MIME/расширение; для фото durationMs=null; для видео конечная положительная длительность целыми мс (floor, не округлять выше источника). poster локальный Blob; URL создаёт UI и освобождает при удалении/замене миниатюры. Исходники остаются в частном локальном хранилище. Не отправлять на внешние серверы. При ошибке/отмене не добавлять неполный ресурс.
`dispatch`: команды {type:'insert'|'trim'|'split'|'move'|'remove'|'transition'|'audio'|'undo'|'redo', ...аргументы одноимённой функции ядра}; UI передаёт clipId, а не индекс идентичности. Изменения атомарны; undo/redo единый для проекта/медиа/таймлайна. Удаление клипа не удаляет исходник. Указанный mediaId должен существовать и соответствовать фактическому kind/duration. При изменении timeline увеличивается timelineRevision и пересоздаётся layout; seek/selection не меняют timelineRevision и историю.
`subscribe`: события {type:'state',state}, {type:'frame',requestId,revision,status,timeMs}, {type:'export-progress',jobId,progress,stage}, {type:'error',operation,code,message}. Отписка обязательна при размонтировании. UI не пишет состояние напрямую. Первый экран «Монтаж», вкладка «Сценарий» сохраняет v0.5.

## 3. Renderer / preview — контракт, не реализация
```ts
type FrameResult = {requestId:number;revision:number;timeMs:number;status:'ready'|'superseded'|'error';message?:string}
interface Renderer {
  attach(canvas:HTMLCanvasElement):void;
  renderFrame(layout:Layout,timeMs:number,options?:{signal?:AbortSignal;revision?:number}):Promise<FrameResult>;
  dispose():void;
}
```
Запрос кадра считывает sampleLayoutAt, декодирует нужные video/image локально, проверяет seeked / готовность фактического кадра; sourceMs видео не выходит за исходный диапазон. Для двух слоёв одного исходника нужны две независимые позиции/декодера. Только актуальный requestId и revision вправе заменить видимый canvas. При задержке показать «Загрузка кадра…», при ошибке — сообщение; старый кадр не выдавать за новый. Новые seek отменяют старые. Просмотр, экспорт, таймкоды и микшер используют одни правила и одну шкалу. Воспроизведение синхронизируется по master clock, без автозапуска звука до пользовательского действия. Не блокировать жесты Android/iOS длинными операциями.

## 4. Экспорт — контракт, не реализация
```ts
type ExportCapabilities = {
 mp4Supported:boolean; webmSupported:boolean;
 preferredMime:string|null; shareSupported:boolean;
}
type ExportOptions = {
 resolution:'720p'|'1080p'; aspect:'9:16'|'4:5'|'1:1'|'16:9';
 fps:24|30|60; mime?:string; signal?:AbortSignal;
}
type ExportResult = {
 blob:Blob; filename:string; mime:string; durationMs:number;
 width:number;height:number;
}
```
Проверяем browser encoder/container capability (в том числе аудиокодек AAC/Opus, WebAudio, captureStream). Это оценка возможностей, не гарантия реальной записи; ошибки отрабатываются явно. Предпочитаем MP4 H.264+AAC с аудио; WebM явно подписать, если MP4 недоступен. Не подменять видео MOV-слайдами. preferredMime=null если честного формата нет. shareSupported — предварительная поддержка API; нажатие «Поделиться» проверяет navigator.canShare({files}) для конкретного файла, не обещать системное сохранение. ExportResult возвращается только после успешного завершения записи и непустого файла; «Скачать» отдельно. Прогресс/отмена/восстановление интерфейса. Неподдерживаемый формат или отказ устройства — конкретная ошибка, нет фиктивного MP4.

## 5. Интеграция/приёмка
- Gemini может начать UI на ядре и mock bridge: крупная загрузка медиа, сенсорный таймлайн, trim handles, split только у выбранного клипа по sourceMs (виртуальный для фото), 4 перехода, компактный экспорт. UI не пересчитывает overlap самостоятельно.
- Vector/Codex: реализовать bridge, согласовать версию проекта и миграцию/ZIP (включая сырой многострочный сценарий), локальный renderer, микшер, экспорт. Не активировать новый формат на старой v0.5 с риском потери данных.
- Приёмка: фото растянуть с 3 до 6 с и разделить, звук нулевой; кэш после перемещения обновляется; 2 движущихся клипа с оригинальным звуком, четыре перехода, верный итоговый хронометраж, быстрый seek не рисует старый кадр; проверить undo/redo и ZIP между чистыми профилями.
- Физический Samsung A16, Android Chrome/обычный браузер, iPhone Safari, настольный Chrome: захват/загрузка файлов, клавиатура, жесты, воспроизведение, реальная загрузка/локальное открытие, выбор файла в приложении TikTok/Instagram без публикации. До этого не менять main/Pages и не объявлять редактор готовым.
