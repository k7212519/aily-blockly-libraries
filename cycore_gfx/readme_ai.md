# Cycore Display

## Metadata

- Package: `@aily-project/lib-cycore-gfx`
- Version: `1.0.0`
- Board: `esp32:esp32:wifiduino32s3` only
- Voltage: 3.3V
- Display: write-only 8-pin ST7789 (GND, VCC, SCL, SDA, RST, DC, CS, BL)
- Sizes: 240×240 and 240×320

## Architecture

The library creates `SPIClass cycoreGfxSpi(HSPI)` and calls `begin(sck, -1, mosi, -1)`. It constructs `Adafruit_ST7789` with the hardware-SPI pointer. Drawing targets an RGB565 `GFXcanvas16` whose buffer is allocated from PSRAM first, then internal RAM. It never falls back to direct-to-display drawing.

The canvas always has rotation 0 and is recreated to match `tft.width()` and `tft.height()` after the display rotation changes. Reinitialization and rotation therefore clear the pending frame. 240×320 becomes 320×240 at rotations 1 and 3.

`cycore_gfx_present` sets one full-screen address window and calls `writePixels()` once. `cycore_gfx_present_region` clips the rectangle, opens one SPI transaction and sends one contiguous row at a time. `cycore_gfx_frame` runs nested statements then performs a full refresh.

## Initialization

Use `cycore_gfx_init` in setup. It initializes at rotation 0 and 32MHz; use `cycore_gfx_set_rotation` and `cycore_gfx_set_frequency` afterward when different settings are needed. Defaults: size 240×240, SCK 12, MOSI 11, CS 10, RST 17, DC 18, BL 21. Available frequencies are 20, 32, and 40MHz. MISO is fixed to -1. The backlight is active-high.

Check `cycore_gfx_ready` before relying on output when allocation may fail. Width and height reporters return the current rotated logical dimensions. Repeated initialization releases the old canvas/display, ends HSPI, and configures it again.

## Drawing workflow

1. Initialize once.
2. Draw or clear the canvas with `cycore_gfx_*` drawing blocks.
3. Refresh the full screen or a clipped region.

Changes remain invisible until refresh. This avoids character-by-character and shape-by-shape redraw artifacts. The display has no TE signal, so refresh is not synchronized to vertical blanking.

There is no global font or font-size state. Each `cycore_gfx_draw_text` block independently selects from one `FONT` field: complete WenQuanYi GB2312 at 14 or 16 pixels, integer-scaled Chinese 28/32/42/48 pixels, or built-in Latin 8/16/24/32 pixels. Chinese choices accept runtime UTF-8 `String` values containing Simplified Chinese, mixed ASCII, and symbols such as `℃` (U+2103). Scaling is applied per draw call while rendering into the canvas. Text supports foreground color, transparent or opaque background, and X/Y placement. Geometry includes pixels, lines, fast horizontal/vertical lines, rectangles, rounded rectangles, circles, triangles, and filled variants. Colors are RGB565 values; use the color picker or RGB conversion block.

## Images

`cycore_gfx_bitmap_data` accepts JSON in either form:

```json
[["#ff0000", "#00ff00"], ["#0000ff", "#ffffff"]]
```

or:

```json
{"width":2,"height":2,"pixels":[63488,2016,31,65535]}
```

Pixels may be RGB565 numbers, `0xFFFF`, `#RRGGBB`, or `[r,g,b]`. Local image fields are converted at code-generation time to `static const uint16_t[] PROGMEM`; the runtime helper clips and copies rows into the canvas. Invalid/unavailable images set a block warning and generate no draw statement. URL, HTTP, Wi-Fi, SD and runtime file loading are intentionally unsupported.

## Resource use

- 240×240 canvas: 115,200 bytes
- 240×320 canvas: 153,600 bytes

PSRAM should be enabled for the target board. Full-frame transfer targets are under 100ms for 240×240 and under 120ms for 240×320 under normal wiring at 32MHz, but actual timing depends on the module and wiring quality.

## Embedded video (1.1.0)

Requires matching web editor and cloud compiler updates. New blocks: `cycore_gfx_video_resource` (serializable `field_cycore_video`), `cycore_gfx_video_audio`, `cycore_gfx_video_play`, `cycore_gfx_video_control`, `cycore_gfx_video_volume`, `cycore_gfx_video_state`, `cycore_gfx_video_error`. Resource reporter type: `CycoreVideo`. Default audio pins: BCLK 38 / WS 39 / DOUT 40. Initialize audio before playing resources with audio. Controls do not require loop polling.

The browser accepts a source <=5 MiB, converts at 10 fps, fits/letterboxes 240×240 / 240×320 / 320×240, and encodes baseline JPEG plus 16kHz signed little-endian mono PCM. Source audio timestamps are normalized relative to the first video frame, preserving leading silence. The first video stream and default audio stream are selected. Resource cap: 7 MiB; compiler independently checks the total firmware capacity. Original file is not persisted; converted resource is. Do not claim every <=5 MiB input will fit.

CGV1 binary layout: magic (4 bytes), then seven uint32 LE values: width, height, frameCount, durationMs, audioOffset, sampleCount, sampleRate. Header size is 32 bytes. Each frame index is an absolute uint32 offset plus uint32 length. Contiguous JPEG bytes follow the index; PCM follows at audioOffset. Duration is frameCount*100ms; audio is either absent or frameCount*1600 samples. Field metadata includes version=1, sourceSize, base64, crc32 (IEEE), fileName and preview metadata. Generator validates bounds and checksum, deduplicates identical binary resources, emits PROGMEM arrays, and rejects pending/invalid resources.

`CycoreVideoPlayer` states: STOPPED=0, PLAYING=1, PAUSED=2, ENDED=3, ERROR=4. Audio uses standard I2S stereo slots with duplicated mono samples, 2×10ms DMA buffers and sent callbacks as the playback clock. Video drops late frames without slowing sound; silent clips use the monotonic clock. An underrun stops with an error. A recursive display lock coordinates decoding, canvas drawing, refresh, reinitialization and rotation. Pause/stop disable audio and preserve the displayed frame. Resume rebuilds DMA from the completed sample position (10ms granularity). Hardware timing acceptance remains required.

The `CYCORE_VIDEO_AUTOPARTITION_V1` code marker enables server planning only for wifiduino32s3. Project-local `.cycore/video-partitions.csv` and `cycoreVideoPartition` retain the layout. Standard dual OTA + FFat layouts are supported. Measurement artifacts are discarded; final artifacts include validated partition data. Existing generated layouts never shrink automatically. Browser USB flashing reads device capacity and old partition data before any destructive write.
