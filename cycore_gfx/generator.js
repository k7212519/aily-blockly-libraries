'use strict';

function cycoreGfxValue(block, generator, name, fallback) {
  return generator.valueToCode(block, name, generator.ORDER_ATOMIC) || fallback;
}

function cycoreGfxSafeId(block, suffix) {
  const raw = block && block.id ? String(block.id) : String(suffix || 'image');
  return raw.replace(/[^A-Za-z0-9_]/g, '_');
}

function cycoreGfxSetWarning(block, message) {
  if (block && typeof block.setWarningText === 'function') {
    block.setWarningText(message || null);
  }
}

function cycoreGfxEnsureCore(generator) {
  generator.addLibrary('cycore_video_lock', '#include <CycoreVideo.h>');
  generator.addLibrary('cycore_gfx_spi', '#include <SPI.h>');
  generator.addLibrary('cycore_gfx_adafruit_gfx', '#include <Adafruit_GFX.h>');
  generator.addLibrary('cycore_gfx_st7789', '#include <Adafruit_ST7789.h>');
  generator.addLibrary('cycore_gfx_u8g2_fonts', '#include <U8g2_for_Adafruit_GFX.h>');
  generator.addLibrary('cycore_gfx_heap_caps', '#include <esp_heap_caps.h>');
  generator.addLibrary('cycore_gfx_pgmspace', '#include <pgmspace.h>');
  generator.addLibrary('cycore_gfx_new', '#include <new>');
  generator.addLibrary('cycore_gfx_string', '#include <string.h>');

  generator.addObject('cycore_gfx_core_objects', String.raw`
struct CycoreGfxImage {
  const uint16_t *data;
  uint16_t width;
  uint16_t height;
};

class CycoreGfxCanvas16 : public GFXcanvas16 {
 public:
  CycoreGfxCanvas16(uint16_t width, uint16_t height)
      : GFXcanvas16(width, height, false) {
    const size_t bytes = (size_t)width * (size_t)height * sizeof(uint16_t);
    buffer = (uint16_t *)heap_caps_calloc(1, bytes,
                                         MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!buffer) {
      buffer = (uint16_t *)heap_caps_calloc(1, bytes, MALLOC_CAP_8BIT);
    }
    buffer_owned = false;
  }

  ~CycoreGfxCanvas16() {
    if (buffer) {
      heap_caps_free(buffer);
      buffer = nullptr;
    }
  }

  bool valid() const { return buffer != nullptr; }
};

class CycoreGfxScaledTextSurface : public Adafruit_GFX {
 public:
  CycoreGfxScaledTextSurface()
      : Adafruit_GFX(1, 1), target_(nullptr), scale_(1), originX_(0), originY_(0) {}

  void attach(CycoreGfxCanvas16 *target) { target_ = target; }

  void configure(CycoreGfxCanvas16 *target, uint8_t scale,
                 int16_t originX, int16_t originY) {
    target_ = target;
    scale_ = scale > 0 ? scale : 1;
    originX_ = originX;
    originY_ = originY;
  }

  void drawPixel(int16_t x, int16_t y, uint16_t color) override {
    if (!target_) return;
    target_->fillRect(originX_ + x * scale_, originY_ + y * scale_,
                      scale_, scale_, color);
  }

  void drawFastHLine(int16_t x, int16_t y, int16_t width,
                     uint16_t color) override {
    if (!target_ || width <= 0) return;
    target_->fillRect(originX_ + x * scale_, originY_ + y * scale_,
                      width * scale_, scale_, color);
  }

  void drawFastVLine(int16_t x, int16_t y, int16_t height,
                     uint16_t color) override {
    if (!target_ || height <= 0) return;
    target_->fillRect(originX_ + x * scale_, originY_ + y * scale_,
                      scale_, height * scale_, color);
  }

 private:
  CycoreGfxCanvas16 *target_;
  uint8_t scale_;
  int16_t originX_;
  int16_t originY_;
};

SPIClass cycoreGfxSpi(HSPI);
Adafruit_ST7789 *cycoreGfxDisplay = nullptr;
CycoreGfxCanvas16 *cycoreGfxCanvas = nullptr;
CycoreGfxScaledTextSurface cycoreGfxTextSurface;
U8G2_FOR_ADAFRUIT_GFX cycoreGfxUnicode;
uint16_t cycoreGfxTextForeground = 0x0000;
uint16_t cycoreGfxTextBackground = 0xFFFF;
bool cycoreGfxTextOpaque = false;
bool cycoreGfxReady = false;
int8_t cycoreGfxBacklightPin = -1;
const CycoreGfxImage cycoreGfxEmptyImage = {nullptr, 0, 0};
`);

  generator.addFunction('cycore_gfx_core_functions', String.raw`
static void cycoreGfxDeleteCanvas() {
  CycoreGfxGuard cycoreGuard;
  if (cycoreGfxCanvas) {
    delete cycoreGfxCanvas;
    cycoreGfxCanvas = nullptr;
  }
}

static bool cycoreGfxCreateCanvas() {
  CycoreGfxGuard cycoreGuard;
  cycoreGfxDeleteCanvas();
  if (!cycoreGfxDisplay) return false;
  cycoreGfxCanvas = new (std::nothrow)
      CycoreGfxCanvas16(cycoreGfxDisplay->width(), cycoreGfxDisplay->height());
  if (!cycoreGfxCanvas || !cycoreGfxCanvas->valid()) {
    cycoreGfxDeleteCanvas();
    return false;
  }
  cycoreGfxCanvas->setRotation(0);
  cycoreGfxCanvas->fillScreen(0x0000);
  if (cycoreGfxTextOpaque) {
    cycoreGfxCanvas->setTextColor(cycoreGfxTextForeground,
                                  cycoreGfxTextBackground);
  } else {
    cycoreGfxCanvas->setTextColor(cycoreGfxTextForeground);
  }
  cycoreGfxTextSurface.attach(cycoreGfxCanvas);
  cycoreGfxUnicode.begin(cycoreGfxTextSurface);
  cycoreGfxUnicode.setFontDirection(0);
  cycoreGfxUnicode.setForegroundColor(cycoreGfxTextForeground);
  cycoreGfxUnicode.setBackgroundColor(cycoreGfxTextBackground);
  cycoreGfxUnicode.setFontMode(cycoreGfxTextOpaque ? 0 : 1);
  return true;
}

static bool cycoreGfxBegin(uint16_t panelWidth, uint16_t panelHeight,
                           uint8_t rotation, uint32_t spiFrequency,
                           int8_t sck, int8_t mosi, int8_t rst,
                           int8_t dc, int8_t cs, int8_t bl) {
  CycoreGfxGuard cycoreGuard;
  cycoreVideo.stop();
  cycoreGfxReady = false;
  cycoreGfxDeleteCanvas();
  if (cycoreGfxDisplay) {
    delete cycoreGfxDisplay;
    cycoreGfxDisplay = nullptr;
  }
  cycoreGfxSpi.end();

  if (!cycoreGfxSpi.begin(sck, -1, mosi, -1)) return false;
  cycoreGfxDisplay = new (std::nothrow)
      Adafruit_ST7789(&cycoreGfxSpi, cs, dc, rst);
  if (!cycoreGfxDisplay) {
    cycoreGfxSpi.end();
    return false;
  }

  cycoreGfxDisplay->init(panelWidth, panelHeight);
  cycoreGfxDisplay->setSPISpeed(spiFrequency);
  cycoreGfxDisplay->setRotation(rotation & 3);

  cycoreGfxBacklightPin = bl;
  if (cycoreGfxBacklightPin >= 0) {
    pinMode(cycoreGfxBacklightPin, OUTPUT);
    digitalWrite(cycoreGfxBacklightPin, HIGH);
  }

  cycoreGfxReady = cycoreGfxCreateCanvas();
  return cycoreGfxReady;
}

static bool cycoreGfxSetRotation(uint8_t rotation) {
  CycoreGfxGuard cycoreGuard;
  cycoreVideo.stop();
  if (!cycoreGfxDisplay) {
    cycoreGfxReady = false;
    return false;
  }
  cycoreGfxReady = false;
  cycoreGfxDisplay->setRotation(rotation & 3);
  cycoreGfxReady = cycoreGfxCreateCanvas();
  return cycoreGfxReady;
}

static bool cycoreGfxSetFrequency(uint32_t spiFrequency) {
  CycoreGfxGuard cycoreGuard;
  if (!cycoreGfxDisplay) return false;
  cycoreGfxDisplay->setSPISpeed(spiFrequency);
  return true;
}

static void cycoreGfxSetBacklight(bool enabled) {
  CycoreGfxGuard cycoreGuard;
  if (cycoreGfxBacklightPin >= 0) {
    digitalWrite(cycoreGfxBacklightPin, enabled ? HIGH : LOW);
  }
}

static void cycoreGfxSetTextColor(uint16_t foreground,
                                  uint16_t background,
                                  bool opaque) {
  CycoreGfxGuard cycoreGuard;
  cycoreGfxTextForeground = foreground;
  cycoreGfxTextBackground = background;
  cycoreGfxTextOpaque = opaque;
  if (cycoreGfxCanvas) {
    if (opaque) {
      cycoreGfxCanvas->setTextColor(foreground, background);
    } else {
      cycoreGfxCanvas->setTextColor(foreground);
    }
  }
  cycoreGfxUnicode.setForegroundColor(foreground);
  cycoreGfxUnicode.setBackgroundColor(background);
  cycoreGfxUnicode.setFontMode(opaque ? 0 : 1);
}

static void cycoreGfxDrawText(int32_t x, int32_t y, const String &text,
                              const uint8_t *font, uint8_t scale) {
  CycoreGfxGuard cycoreGuard;
  if (!cycoreGfxReady || !cycoreGfxCanvas) return;
  if (font) {
    cycoreGfxUnicode.setFont(font);
    cycoreGfxTextSurface.configure(cycoreGfxCanvas, scale > 0 ? scale : 1,
                                   (int16_t)x, (int16_t)y);
    cycoreGfxUnicode.setCursor(0, cycoreGfxUnicode.getFontAscent());
    cycoreGfxUnicode.print(text);
  } else {
    cycoreGfxCanvas->setTextSize(scale > 0 ? scale : 1);
    cycoreGfxCanvas->setCursor((int16_t)x, (int16_t)y);
    cycoreGfxCanvas->print(text);
  }
}

static bool cycoreGfxPresent() {
  CycoreGfxGuard cycoreGuard;
  if (!cycoreGfxReady || !cycoreGfxDisplay || !cycoreGfxCanvas ||
      !cycoreGfxCanvas->getBuffer()) return false;
  const uint16_t width = cycoreGfxCanvas->width();
  const uint16_t height = cycoreGfxCanvas->height();
  cycoreGfxDisplay->startWrite();
  cycoreGfxDisplay->setAddrWindow(0, 0, width, height);
  cycoreGfxDisplay->writePixels(cycoreGfxCanvas->getBuffer(),
                                (uint32_t)width * height, true, false);
  cycoreGfxDisplay->endWrite();
  return true;
}

static bool cycoreGfxPresentRegion(int32_t x, int32_t y,
                                   int32_t width, int32_t height) {
  CycoreGfxGuard cycoreGuard;
  if (!cycoreGfxReady || !cycoreGfxDisplay || !cycoreGfxCanvas ||
      !cycoreGfxCanvas->getBuffer() || width <= 0 || height <= 0) return false;

  int32_t right = x + width;
  int32_t bottom = y + height;
  const int32_t canvasWidth = cycoreGfxCanvas->width();
  const int32_t canvasHeight = cycoreGfxCanvas->height();
  if (right <= 0 || bottom <= 0 || x >= canvasWidth || y >= canvasHeight) {
    return false;
  }
  if (x < 0) x = 0;
  if (y < 0) y = 0;
  if (right > canvasWidth) right = canvasWidth;
  if (bottom > canvasHeight) bottom = canvasHeight;
  width = right - x;
  height = bottom - y;
  if (width <= 0 || height <= 0) return false;

  uint16_t *buffer = cycoreGfxCanvas->getBuffer();
  cycoreGfxDisplay->startWrite();
  cycoreGfxDisplay->setAddrWindow((uint16_t)x, (uint16_t)y,
                                  (uint16_t)width, (uint16_t)height);
  for (int32_t row = 0; row < height; ++row) {
    cycoreGfxDisplay->writePixels(
        buffer + (y + row) * canvasWidth + x, (uint32_t)width, true, false);
  }
  cycoreGfxDisplay->endWrite();
  return true;
}

static void cycoreGfxBlit(int32_t x, int32_t y,
                          const CycoreGfxImage &image) {
  CycoreGfxGuard cycoreGuard;
  if (!cycoreGfxReady || !cycoreGfxCanvas || !cycoreGfxCanvas->getBuffer() ||
      !image.data || image.width == 0 || image.height == 0) return;

  int32_t sourceX = 0;
  int32_t sourceY = 0;
  int32_t copyWidth = image.width;
  int32_t copyHeight = image.height;
  if (x < 0) {
    sourceX = -x;
    copyWidth += x;
    x = 0;
  }
  if (y < 0) {
    sourceY = -y;
    copyHeight += y;
    y = 0;
  }
  if (x + copyWidth > cycoreGfxCanvas->width()) {
    copyWidth = cycoreGfxCanvas->width() - x;
  }
  if (y + copyHeight > cycoreGfxCanvas->height()) {
    copyHeight = cycoreGfxCanvas->height() - y;
  }
  if (copyWidth <= 0 || copyHeight <= 0) return;

  uint16_t *destination = cycoreGfxCanvas->getBuffer();
  const int32_t stride = cycoreGfxCanvas->width();
  for (int32_t row = 0; row < copyHeight; ++row) {
    const uint16_t *source = image.data +
        (sourceY + row) * image.width + sourceX;
    uint16_t *target = destination + (y + row) * stride + x;
    memcpy_P(target, source, (size_t)copyWidth * sizeof(uint16_t));
  }
}
`);
}

function cycoreGfxDrawCall(block, generator, method, names, fallbacks) {
  cycoreGfxEnsureCore(generator);
  const args = names.map(function(name, index) {
    return cycoreGfxValue(block, generator, name, fallbacks[index]);
  });
  return 'if (cycoreGfxReady && cycoreGfxCanvas) cycoreGfxCanvas->' +
      method + '(' + args.join(', ') + ');\n';
}

function cycoreGfxRgb565(r, g, b) {
  return (((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3)) & 0xFFFF;
}

function cycoreGfxPixel(value) {
  if (Array.isArray(value)) {
    if (value.length < 3) throw new Error('RGB数组至少需要3个分量');
    return cycoreGfxRgb565(Number(value[0]), Number(value[1]), Number(value[2]));
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^#[0-9a-f]{6}$/i.test(text)) {
      return cycoreGfxRgb565(parseInt(text.slice(1, 3), 16),
          parseInt(text.slice(3, 5), 16), parseInt(text.slice(5, 7), 16));
    }
    if (/^0x[0-9a-f]+$/i.test(text)) {
      const digits = text.slice(2);
      const parsed = parseInt(digits, 16);
      return digits.length <= 4 ? parsed & 0xFFFF :
          cycoreGfxRgb565((parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255);
    }
    if (/^[0-9]+$/.test(text)) value = Number(text);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const pixel = Math.round(value);
    if (pixel >= 0 && pixel <= 0xFFFF) return pixel;
    if (pixel >= 0 && pixel <= 0xFFFFFF) {
      return cycoreGfxRgb565((pixel >> 16) & 255, (pixel >> 8) & 255, pixel & 255);
    }
  }
  throw new Error('不支持的像素格式');
}

function cycoreGfxParseBitmap(text) {
  const input = JSON.parse(String(text || '').trim());
  let width;
  let height;
  let pixels;
  if (Array.isArray(input)) {
    if (!input.length || !Array.isArray(input[0]) || !input[0].length) {
      throw new Error('二维像素数组不能为空');
    }
    height = input.length;
    width = input[0].length;
    if (!input.every(function(row) { return Array.isArray(row) && row.length === width; })) {
      throw new Error('二维像素数组的每一行必须等宽');
    }
    pixels = input.reduce(function(all, row) { return all.concat(row); }, []);
  } else if (input && typeof input === 'object') {
    width = Number(input.width);
    height = Number(input.height);
    pixels = input.pixels;
    if (Array.isArray(pixels) && pixels.length && Array.isArray(pixels[0]) &&
        pixels.length === height) {
      pixels = pixels.reduce(function(all, row) { return all.concat(row); }, []);
    }
  }
  width = Math.floor(width);
  height = Math.floor(height);
  if (!Number.isFinite(width) || !Number.isFinite(height) ||
      width < 1 || height < 1 || width > 320 || height > 320) {
    throw new Error('图像宽高必须在1到320之间');
  }
  if (!Array.isArray(pixels) || pixels.length !== width * height) {
    throw new Error('像素数量必须等于width×height');
  }
  return {width: width, height: height, pixels: pixels.map(cycoreGfxPixel)};
}

function cycoreGfxDeclareImage(generator, block, bitmap) {
  const name = 'cycoreGfxImage_' + cycoreGfxSafeId(block, 'bitmap');
  const rows = [];
  for (let y = 0; y < bitmap.height; ++y) {
    rows.push('  ' + bitmap.pixels.slice(y * bitmap.width, (y + 1) * bitmap.width)
        .map(function(pixel) { return '0x' + pixel.toString(16).padStart(4, '0').toUpperCase(); })
        .join(', '));
  }
  generator.addObject(name, 'static const uint16_t ' + name + '_pixels[] PROGMEM = {\n' +
      rows.join(',\n') + '\n};\n' +
      'static const CycoreGfxImage ' + name + ' = {' + name + '_pixels, ' +
      bitmap.width + ', ' + bitmap.height + '};');
  return name;
}

function cycoreGfxFieldImageData(block, width, height) {
  let value = block.getFieldValue('IMAGE_PREVIEW');
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed && (trimmed[0] === '{' || trimmed[0] === '[')) {
      try { value = JSON.parse(trimmed); } catch (error) { /* use cache key */ }
    }
  }

  const metadata = value && typeof value === 'object' ? value : null;
  let cached = metadata &&
      (Array.isArray(metadata.pixels) || metadata.imageElement || metadata.processedSizes) ?
      metadata : null;
  const keys = [];
  if (typeof value === 'string' && value) keys.push(value);
  if (metadata) {
    ['filePath', 'path', 'fileName', 'name'].forEach(function(key) {
      if (metadata[key]) keys.push(metadata[key]);
    });
  }
  if (typeof window !== 'undefined' && window.tftImageCache) {
    for (let i = 0; i < keys.length; ++i) {
      const hit = window.tftImageCache[keys[i]] ||
          window.tftImageCache[String(keys[i]).toLowerCase()] || null;
      if (hit) {
        cached = hit;
        break;
      }
    }
  }
  if (!cached) return null;

  if (Array.isArray(cached.pixels)) {
    const sourceWidth = Number(cached.width || width);
    const sourceHeight = Number(cached.height || height);
    const flat = cached.pixels.length && Array.isArray(cached.pixels[0]) ?
        cached.pixels.reduce(function(all, row) { return all.concat(row); }, []) : cached.pixels;
    if (flat.length === sourceWidth * sourceHeight) {
      const source = flat.map(cycoreGfxPixel);
      return cycoreGfxResizePixels(source, sourceWidth, sourceHeight, width, height);
    }
  }

  if (cached.imageElement && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (context) {
      context.fillStyle = '#000000';
      context.fillRect(0, 0, width, height);
      const image = cached.imageElement;
      const sourceRatio = image.width / image.height;
      const targetRatio = width / height;
      let drawWidth = width;
      let drawHeight = height;
      let offsetX = 0;
      let offsetY = 0;
      if (sourceRatio > targetRatio) {
        drawHeight = width / sourceRatio;
        offsetY = (height - drawHeight) / 2;
      } else {
        drawWidth = height * sourceRatio;
        offsetX = (width - drawWidth) / 2;
      }
      context.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
      const rgba = context.getImageData(0, 0, width, height).data;
      const pixels = [];
      for (let index = 0; index < rgba.length; index += 4) {
        pixels.push(cycoreGfxRgb565(rgba[index], rgba[index + 1], rgba[index + 2]));
      }
      return pixels;
    }
  }

  if (cached.processedSizes) {
    const sizes = Object.keys(cached.processedSizes).map(Number)
        .filter(function(size) { return Number.isFinite(size) && size > 0; });
    if (sizes.length) {
      const sourceSize = sizes.reduce(function(best, current) {
        return Math.abs(current - Math.max(width, height)) <
            Math.abs(best - Math.max(width, height)) ? current : best;
      }, sizes[0]);
      const source = cached.processedSizes[sourceSize].map(cycoreGfxPixel);
      if (source.length === sourceSize * sourceSize) {
        return cycoreGfxResizePixels(source, sourceSize, sourceSize, width, height);
      }
    }
  }
  return null;
}

function cycoreGfxResizePixels(source, sourceWidth, sourceHeight, width, height) {
  const result = new Array(width * height);
  for (let y = 0; y < height; ++y) {
    const sourceY = Math.min(sourceHeight - 1, Math.floor(y * sourceHeight / height));
    for (let x = 0; x < width; ++x) {
      const sourceX = Math.min(sourceWidth - 1, Math.floor(x * sourceWidth / width));
      result[y * width + x] = source[sourceY * sourceWidth + sourceX];
    }
  }
  return result;
}

Arduino.forBlock['cycore_gfx_init'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const height = block.getFieldValue('SIZE') === '240X320' ? '320' : '240';
  return 'cycoreGfxBegin(240, ' + height + ', 0, 32000000, ' +
      cycoreGfxValue(block, generator, 'SCK', '12') + ', ' +
      cycoreGfxValue(block, generator, 'MOSI', '11') + ', ' +
      cycoreGfxValue(block, generator, 'RST', '17') + ', ' +
      cycoreGfxValue(block, generator, 'DC', '18') + ', ' +
      cycoreGfxValue(block, generator, 'CS', '10') + ', ' +
      cycoreGfxValue(block, generator, 'BL', '21') + ');\n';
};

Arduino.forBlock['cycore_gfx_ready'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return ['cycoreGfxReady', generator.ORDER_ATOMIC];
};

Arduino.forBlock['cycore_gfx_dimension'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const method = block.getFieldValue('DIMENSION') === 'HEIGHT' ? 'height()' : 'width()';
  return ['(cycoreGfxDisplay ? cycoreGfxDisplay->' + method + ' : 0)', generator.ORDER_ATOMIC];
};

Arduino.forBlock['cycore_gfx_set_rotation'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return 'cycoreGfxSetRotation(' + (block.getFieldValue('ROTATION') || '0') + ');\n';
};

Arduino.forBlock['cycore_gfx_set_frequency'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return 'cycoreGfxSetFrequency(' +
      (block.getFieldValue('FREQUENCY') || '32000000') + ');\n';
};

Arduino.forBlock['cycore_gfx_invert'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const enabled = block.getFieldValue('INVERT') === 'TRUE' ? 'true' : 'false';
  return 'if (cycoreGfxDisplay) cycoreGfxDisplay->invertDisplay(' + enabled + ');\n';
};

Arduino.forBlock['cycore_gfx_backlight'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return 'cycoreGfxSetBacklight(' +
      (block.getFieldValue('STATE') === 'FALSE' ? 'false' : 'true') + ');\n';
};

Arduino.forBlock['cycore_gfx_present'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return 'cycoreGfxPresent();\n';
};

Arduino.forBlock['cycore_gfx_present_region'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return 'cycoreGfxPresentRegion(' +
      ['X', 'Y', 'WIDTH', 'HEIGHT'].map(function(name) {
        return cycoreGfxValue(block, generator, name, '0');
      }).join(', ') + ');\n';
};

Arduino.forBlock['cycore_gfx_frame'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return generator.statementToCode(block, 'DRAW') + 'cycoreGfxPresent();\n';
};

Arduino.forBlock['cycore_gfx_fill_screen'] = function(block, generator) {
  return cycoreGfxDrawCall(block, generator, 'fillScreen', ['COLOR'], ['0xFFFF']);
};

Arduino.forBlock['cycore_gfx_clear'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  return 'if (cycoreGfxReady && cycoreGfxCanvas) cycoreGfxCanvas->fillScreen(0x0000);\n';
};

Arduino.forBlock['cycore_gfx_color'] = function(block, generator) {
  const hex = (block.getFieldValue('COLOR') || '#ffffff').replace('#', '');
  const value = cycoreGfxRgb565(parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16));
  return ['0x' + value.toString(16).padStart(4, '0').toUpperCase(), generator.ORDER_ATOMIC];
};

Arduino.forBlock['cycore_gfx_rgb565'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const r = cycoreGfxValue(block, generator, 'R', '0');
  const g = cycoreGfxValue(block, generator, 'G', '0');
  const b = cycoreGfxValue(block, generator, 'B', '0');
  return ['(uint16_t)((((uint16_t)(' + r + ') & 0xF8) << 8) | ' +
      '(((uint16_t)(' + g + ') & 0xFC) << 3) | ((uint16_t)(' + b + ') >> 3))',
      generator.ORDER_ATOMIC];
};

Arduino.forBlock['cycore_gfx_set_text_color'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const foreground = cycoreGfxValue(block, generator, 'COLOR', '0x0000');
  const background = cycoreGfxValue(block, generator, 'BACKGROUND', '0xFFFF');
  const opaque = block.getFieldValue('MODE') === 'OPAQUE' ? 'true' : 'false';
  return 'cycoreGfxSetTextColor(' + foreground + ', ' + background + ', ' + opaque + ');\n';
};

function cycoreGfxFontSpec(font) {
  const fonts = {
    'u8g2_font_wqy14_t_gb2312': ['u8g2_font_wqy14_t_gb2312', 1],
    'u8g2_font_wqy16_t_gb2312': ['u8g2_font_wqy16_t_gb2312', 1],
    'WQY14_X2': ['u8g2_font_wqy14_t_gb2312', 2],
    'WQY16_X2': ['u8g2_font_wqy16_t_gb2312', 2],
    'WQY14_X3': ['u8g2_font_wqy14_t_gb2312', 3],
    'WQY16_X3': ['u8g2_font_wqy16_t_gb2312', 3],
    'LATIN_8': [null, 1],
    'LATIN_16': [null, 2],
    'LATIN_24': [null, 3],
    'LATIN_32': [null, 4],
    'DEFAULT': [null, 1],
    'u8g2_font_wqy12_t_gb2312': ['u8g2_font_wqy14_t_gb2312', 1]
  };
  return fonts[font] || fonts.u8g2_font_wqy16_t_gb2312;
}

Arduino.forBlock['cycore_gfx_draw_text'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const x = cycoreGfxValue(block, generator, 'X', '0');
  const y = cycoreGfxValue(block, generator, 'Y', '0');
  const text = cycoreGfxValue(block, generator, 'TEXT', '""');
  const selected = cycoreGfxFontSpec(
      block.getFieldValue('FONT') || 'u8g2_font_wqy16_t_gb2312');
  const font = selected[0] || 'nullptr';
  return 'cycoreGfxDrawText(' + x + ', ' + y + ', String(' + text + '), ' +
      font + ', ' + selected[1] + ');\n';
};

const cycoreGfxShapeBlocks = {
  cycore_gfx_draw_pixel: ['drawPixel', ['X', 'Y', 'COLOR'], ['0', '0', '0xFFFF']],
  cycore_gfx_draw_line: ['drawLine', ['X0', 'Y0', 'X1', 'Y1', 'COLOR'], ['0', '0', '0', '0', '0xFFFF']],
  cycore_gfx_draw_fast_h_line: ['drawFastHLine', ['X', 'Y', 'LENGTH', 'COLOR'], ['0', '0', '0', '0xFFFF']],
  cycore_gfx_draw_fast_v_line: ['drawFastVLine', ['X', 'Y', 'LENGTH', 'COLOR'], ['0', '0', '0', '0xFFFF']],
  cycore_gfx_draw_rect: ['drawRect', ['X', 'Y', 'WIDTH', 'HEIGHT', 'COLOR'], ['0', '0', '0', '0', '0xFFFF']],
  cycore_gfx_fill_rect: ['fillRect', ['X', 'Y', 'WIDTH', 'HEIGHT', 'COLOR'], ['0', '0', '0', '0', '0xFFFF']],
  cycore_gfx_draw_round_rect: ['drawRoundRect', ['X', 'Y', 'WIDTH', 'HEIGHT', 'RADIUS', 'COLOR'], ['0', '0', '0', '0', '0', '0xFFFF']],
  cycore_gfx_fill_round_rect: ['fillRoundRect', ['X', 'Y', 'WIDTH', 'HEIGHT', 'RADIUS', 'COLOR'], ['0', '0', '0', '0', '0', '0xFFFF']],
  cycore_gfx_draw_circle: ['drawCircle', ['X', 'Y', 'RADIUS', 'COLOR'], ['0', '0', '0', '0xFFFF']],
  cycore_gfx_fill_circle: ['fillCircle', ['X', 'Y', 'RADIUS', 'COLOR'], ['0', '0', '0', '0xFFFF']],
  cycore_gfx_draw_triangle: ['drawTriangle', ['X0', 'Y0', 'X1', 'Y1', 'X2', 'Y2', 'COLOR'], ['0', '0', '0', '0', '0', '0', '0xFFFF']],
  cycore_gfx_fill_triangle: ['fillTriangle', ['X0', 'Y0', 'X1', 'Y1', 'X2', 'Y2', 'COLOR'], ['0', '0', '0', '0', '0', '0', '0xFFFF']]
};

Object.keys(cycoreGfxShapeBlocks).forEach(function(type) {
  Arduino.forBlock[type] = function(block, generator) {
    const spec = cycoreGfxShapeBlocks[type];
    return cycoreGfxDrawCall(block, generator, spec[0], spec[1], spec[2]);
  };
});

Arduino.forBlock['cycore_gfx_bitmap_data'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  try {
    const bitmap = cycoreGfxParseBitmap(block.getFieldValue('DATA'));
    const name = cycoreGfxDeclareImage(generator, block, bitmap);
    cycoreGfxSetWarning(block, null);
    return [name, generator.ORDER_ATOMIC];
  } catch (error) {
    cycoreGfxSetWarning(block, '图像数据无效：' + error.message);
    return ['cycoreGfxEmptyImage', generator.ORDER_ATOMIC];
  }
};

Arduino.forBlock['cycore_gfx_draw_image'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const image = cycoreGfxValue(block, generator, 'IMAGE', 'cycoreGfxEmptyImage');
  return 'cycoreGfxBlit(' + cycoreGfxValue(block, generator, 'X', '0') + ', ' +
      cycoreGfxValue(block, generator, 'Y', '0') + ', ' + image + ');\n';
};

Arduino.forBlock['cycore_gfx_image_file'] = function(block, generator) {
  cycoreGfxEnsureCore(generator);
  const width = Math.max(1, Math.min(320, Number(block.getFieldValue('WIDTH')) || 32));
  const height = Math.max(1, Math.min(320, Number(block.getFieldValue('HEIGHT')) || 32));
  try {
    const pixels = cycoreGfxFieldImageData(block, width, height);
    if (!pixels || pixels.length !== width * height) {
      cycoreGfxSetWarning(block, '图片尚未加载或无法读取，请重新选择本地图片');
      return '';
    }
    const name = cycoreGfxDeclareImage(generator, block,
        {width: width, height: height, pixels: pixels});
    cycoreGfxSetWarning(block, null);
    return 'cycoreGfxBlit(' + (Number(block.getFieldValue('X')) || 0) + ', ' +
        (Number(block.getFieldValue('Y')) || 0) + ', ' + name + ');\n';
  } catch (error) {
    cycoreGfxSetWarning(block, '图片转换失败：' + error.message);
    return '';
  }
};

// Scope the display lock to individual operations, never user loop bodies.
Object.keys(Arduino.forBlock).filter(type => type.startsWith('cycore_gfx_')).forEach(type => {
  if (type === 'cycore_gfx_frame') return;
  const original = Arduino.forBlock[type];
  Arduino.forBlock[type] = function(block, generator) {
    const code = original(block, generator);
    return typeof code === 'string' && code ? '{ CycoreGfxGuard cycoreGuard;\n' + code + '}\n' : code;
  };
});

function cycoreGfxVideoCore(generator) {
  cycoreGfxEnsureCore(generator);
  generator.addLibrary('cycore_video_jpeg', '#include <TJpg_Decoder.h>');
  generator.addObject('cycore_video_marker', '// CYCORE_VIDEO_AUTOPARTITION_V1');
  generator.addFunction('cycore_video_render', `
static bool cycoreVideoPixels(int16_t x, int16_t y, uint16_t w, uint16_t h, uint16_t* pixels) {
  if (!cycoreGfxReady || !cycoreGfxCanvas) return false;
  cycoreGfxCanvas->drawRGBBitmap(x, y, pixels, w, h);
  return true;
}
static bool cycoreVideoRender(const uint8_t* data, uint32_t size, int16_t x, int16_t y) {
  CycoreGfxGuard guard;
  if (!cycoreGfxReady || !cycoreGfxCanvas) return false;
  // TJpg_Decoder callbacks read TJpgDec.thisPtr; use that same instance.
  TJpgDec.setCallback(cycoreVideoPixels);
  TJpgDec.setSwapBytes(false);
  TJpgDec.setJpgScale(1);
  uint16_t w=0, h=0;
  if (TJpgDec.getJpgSize(&w, &h, data, size) != JDR_OK) return false;
  if (TJpgDec.drawJpg(x, y, data, size) != JDR_OK) return false;
  cycoreGfxPresentRegion(x, y, w, h);
  return true;
}
`);
}

function cycoreGfxVideoBytes(raw) {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) throw new Error('请先选择视频文件并等待转换完成');
  let meta;
  try { meta = typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch (_) { throw new Error('视频资源数据不完整，请重新选择视频文件'); }
  if (!meta || meta.version !== 1 || !Number.isInteger(meta.sourceSize) || meta.sourceSize <= 0 || meta.sourceSize > 5*1024*1024) throw new Error('视频源文件必须不超过 5 MiB');
  if (typeof meta.base64 !== 'string' || meta.base64.length > 11*1024*1024 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(meta.base64)) throw new Error('视频数据无效或超过可容纳容量');
  const b = typeof atob === 'function' ? Uint8Array.from(atob(meta.base64), c=>c.charCodeAt(0)) : Uint8Array.from(Buffer.from(meta.base64,'base64'));
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u = n=>v.getUint32(n,true);
  if (b.length<40 || u(0)!==0x31564743) throw new Error('视频资源头损坏');
  const w=u(4),h=u(8),n=u(12),end=u(20),samples=u(24);
  if (![[240,240],[240,320],[320,240]].some(s=>s[0]===w&&s[1]===h) || !n || n>(b.length-32)/8 || u(16)!==n*100 || end<32+n*8 || end+samples*2!==b.length || (samples && samples!==n*1600) || u(28)!==16000) throw new Error('视频资源长度或时间信息损坏');
  let last=32+n*8;
  for (let i=0;i<n;i++) {
    const off=u(32+i*8),len=u(36+i*8);
    if(off!==last || len<4 || off+len>end || b[off]!==255 || b[off+1]!==216 || b[off+len-2]!==255 || b[off+len-1]!==217) throw new Error('视频帧损坏');
    last=off+len;
  }
  if(last!==end) throw new Error('视频帧索引损坏');
  // CRC32 covers the binary payload, including metadata and PCM.
  let crc=0xffffffff;
  for(const byte of b) { crc^=byte; for(let j=0;j<8;j++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
  if (((crc^0xffffffff)>>>0)!==meta.crc32) throw new Error('视频资源校验失败，请重新选择');
  return {b, key: meta.base64};
}
Arduino.forBlock['cycore_gfx_video_resource'] = function(block,generator) {
  cycoreGfxVideoCore(generator);
  try {
    if (typeof window!=='undefined' && window.cycoreVideoConversions && window.cycoreVideoConversions.size) throw new Error('视频正在转换，请完成后编译');
    const {b,key}=cycoreGfxVideoBytes(block.getFieldValue('VIDEO'));
    // Keep the cache attached to the current definitions object (recreated each generation).
    const definitions = generator.codeDict || generator.definitions_ || generator;
    if (!definitions.__cycoreVideoResources) Object.defineProperty(definitions,'__cycoreVideoResources',{value:new Map(),configurable:true});
    const cache=definitions.__cycoreVideoResources;
    if(cache.has(key)) return [cache.get(key),generator.ORDER_ATOMIC];
    const name='cycoreVideo_'+cycoreGfxSafeId(block);
    const rows=[];
    for(let i=0;i<b.length;i+=32) rows.push(Array.from(b.subarray(i,i+32)).join(','));
    generator.addObject(name,'static const uint8_t '+name+'_bytes[] PROGMEM = {\n'+rows.join(',\n')+'\n};\nstatic const CycoreVideoResource '+name+' = {'+name+'_bytes, sizeof('+name+'_bytes)};');
    cache.set(key,name); cycoreGfxSetWarning(block,null);
    return [name,generator.ORDER_ATOMIC];
  } catch(e) {
    cycoreGfxSetWarning(block,e.message);
    // Blockly regenerates the preview while a field is empty or being edited.
    // Emit a compile guard instead of throwing and breaking the editor.
    generator.addObject('cycore_video_invalid_'+cycoreGfxSafeId(block),
      '#error CYCORE_VIDEO_INVALID '+JSON.stringify(e.message));
    generator.addObject('cycore_video_empty','static const CycoreVideoResource cycoreVideoEmpty = {nullptr, 0};');
    return ['cycoreVideoEmpty',generator.ORDER_ATOMIC];
  }
};
Arduino.forBlock['cycore_gfx_video_audio'] = function(b,g) {
  cycoreGfxVideoCore(g);
  return 'cycoreVideo.audio('+['BCLK','WS','DOUT'].map((n,i)=>cycoreGfxValue(b,g,n,['38','39','40'][i])).join(', ')+');\n';
};
Arduino.forBlock['cycore_gfx_video_play'] = function(b,g) {
  cycoreGfxVideoCore(g);
  const resource=g.valueToCode(b,'VIDEO',g.ORDER_ATOMIC);
  if(!resource) {
    cycoreGfxSetWarning(b,'播放视频积木需要连接视频资源');
    g.addObject('cycore_video_missing_'+cycoreGfxSafeId(b), '#error CYCORE_VIDEO_INVALID "播放视频积木需要连接视频资源"');
    return '';
  }
  cycoreGfxSetWarning(b,null);
  return 'cycoreVideo.play('+resource+', '+cycoreGfxValue(b,g,'X','0')+', '+cycoreGfxValue(b,g,'Y','0')+', '+(b.getFieldValue('LOOP')==='TRUE')+', cycoreVideoRender);\n';
};
Arduino.forBlock['cycore_gfx_video_control'] = function(b,g) {
  cycoreGfxVideoCore(g);
  const action={PAUSE:'pause',RESUME:'resume',STOP:'stop'}[b.getFieldValue('ACTION')]||'stop';
  return 'cycoreVideo.'+action+'();\n';
};
Arduino.forBlock['cycore_gfx_video_volume'] = function(b,g) {cycoreGfxVideoCore(g);return 'cycoreVideo.volume('+cycoreGfxValue(b,g,'VOLUME','80')+');\n';};
Arduino.forBlock['cycore_gfx_video_state'] = function(b,g) {cycoreGfxVideoCore(g);return ['cycoreVideo.state()',g.ORDER_ATOMIC];};
Arduino.forBlock['cycore_gfx_video_error'] = function(b,g) {cycoreGfxVideoCore(g);return ['String(cycoreVideo.error())',g.ORDER_ATOMIC];};
