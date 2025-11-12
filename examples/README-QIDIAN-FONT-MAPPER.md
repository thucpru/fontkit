# Qidian Font Mapper - Giải Quyết Font Obfuscation

Bộ công cụ giải quyết vấn đề font mapping/obfuscation trên các trang web như Qidian.com và các trang tương tự.

## 🎯 Vấn Đề

Nhiều trang web (đặc biệt là các trang web novel Trung Quốc như Qidian) sử dụng kỹ thuật **font obfuscation** để chống web scraping:

1. **Cách hoạt động:**
   - Trang web tạo custom font với character mapping bị xáo trộn
   - Ví dụ: Ký tự "我" (U+6211) được map sang U+E001 (Private Use Area)
   - HTML hiển thị `&#xE001;` nhưng browser render đúng thành "我" nhờ custom font
   - Khi scraper lấy HTML, chỉ thấy `&#xE001;` → Không đọc được nội dung

2. **Tại sao khó xử lý:**
   - Mapping thay đổi liên tục (mỗi chapter hoặc mỗi session có font khác nhau)
   - Không thể dùng simple find-replace
   - Cần phân tích font file để hiểu mapping

## 🛠️ Giải Pháp

Bộ công cụ này sử dụng **fontkit** để:

1. ✅ Parse font files (WOFF, WOFF2, TTF, OTF)
2. ✅ Phân tích character-to-glyph mapping (cmap table)
3. ✅ So sánh glyph shapes để tìm mapping thực tế
4. ✅ Build decoding table tự động
5. ✅ Decode obfuscated text về text gốc

## 📦 Các Files

```
examples/
├── qidian-font-mapper.js          # Core library - các hàm chính
├── qidian-scraper-example.js      # Ví dụ thực tế với web scraping
├── qidian-browser-decoder.html    # Web UI để test và demo
└── README-QIDIAN-FONT-MAPPER.md   # File này
```

## 🚀 Cài Đặt & Sử Dụng

### 1. Build fontkit (nếu chưa có)

```bash
cd /path/to/fontkit
npm install
npm run build
```

### 2. Sử dụng Core Library

```javascript
import {
  analyzeFontMapping,
  buildQidianDecodingTable,
  decodeText
} from './qidian-font-mapper.js';

// Phân tích font
const result = analyzeFontMapping('./qidian-font.woff');

// Build decoding table
const table = buildQidianDecodingTable('./qidian-font.woff');

// Decode text
const decoded = decodeText(obfuscatedText, table.decodingTable);
```

### 3. CLI Usage

```bash
# Phân tích font
node qidian-font-mapper.js ./qidian-font.woff

# Full scraping workflow
node qidian-scraper-example.js scrape https://www.qidian.com/chapter/xxx/xxx/

# Download font từ URL
node qidian-scraper-example.js download https://example.com/font.woff ./font.woff

# So sánh 2 fonts
node qidian-scraper-example.js decode ./obfuscated.woff ./standard-font.otf
```

### 4. Web UI

Mở `qidian-browser-decoder.html` trong browser để sử dụng giao diện web:

```bash
# Simple HTTP server
python3 -m http.server 8000
# hoặc
npx http-server

# Mở browser: http://localhost:8000/examples/qidian-browser-decoder.html
```

## 📖 Hướng Dẫn Chi Tiết

### Bước 1: Lấy Font File Từ Qidian

1. Mở trang Qidian trong browser
2. Mở DevTools (F12)
3. Vào tab **Network**
4. Filter: `Font` hoặc `woff`
5. Reload trang (Ctrl+R)
6. Tìm request download font (thường có tên như `font_xxxxx.woff`)
7. Click chuột phải → **Save as...** → Lưu file

**Ví dụ font URLs từ Qidian:**
```
https://qidian.qpic.cn/qidian_common/fonts/font_xxxxx.woff
https://qidian.qpic.cn/qidian_common/fonts/font_xxxxx.woff2
```

### Bước 2: Phân Tích Font

```javascript
import * as fontkit from 'fontkit';

// Load font
const font = fontkit.openSync('./qidian-font.woff');

// Xem thông tin cơ bản
console.log('Font name:', font.postscriptName);
console.log('Number of glyphs:', font.numGlyphs);
console.log('Characters:', font.characterSet.length);

// Kiểm tra xem có dùng Private Use Area không
const privateUse = font.characterSet.filter(cp =>
  cp >= 0xE000 && cp <= 0xF8FF
);

if (privateUse.length > 0) {
  console.log('⚠️  Font uses Private Use Area - likely obfuscated!');
  console.log('Private Use characters:', privateUse.length);
}

// Xem character mapping
for (const codePoint of font.characterSet) {
  const glyph = font.glyphForCodePoint(codePoint);
  const char = String.fromCodePoint(codePoint);

  console.log(`U+${codePoint.toString(16).toUpperCase()} ('${char}') -> Glyph #${glyph.id}`);
}
```

### Bước 3: Build Decoding Table

#### Phương pháp 1: So sánh với Reference Font (Chính xác)

```javascript
import { buildDecodingTableWithReference } from './qidian-scraper-example.js';

// Cần 2 fonts:
// - Font bị obfuscate từ Qidian
// - Font chuẩn (như Noto Sans SC, Source Han Sans)

const decodingTable = await buildDecodingTableWithReference(
  './qidian-font.woff',
  './NotoSansSC-Regular.otf'  // Download từ Google Fonts
);

// Save để dùng lại
import fs from 'fs';
fs.writeFileSync('decoding-table.json', JSON.stringify(decodingTable, null, 2));
```

**Download Reference Fonts:**
- [Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC) - Google Fonts
- [Source Han Sans](https://github.com/adobe-fonts/source-han-sans) - Adobe

#### Phương pháp 2: Heuristic Analysis (Nhanh hơn)

```javascript
import { buildQidianDecodingTable } from './qidian-font-mapper.js';

const result = buildQidianDecodingTable('./qidian-font.woff');

// Phân tích glyph shapes và patterns
console.log('Glyph shapes:', Object.keys(result.glyphShapes).length);
console.log('Private Use Area:', result.privateUseArea.length);

// Thường cần manual mapping cho một số characters
// sau đó có thể infer pattern cho phần còn lại
```

### Bước 4: Decode Text

```javascript
import { decodeText } from './qidian-font-mapper.js';

// Load decoding table
const decodingTable = JSON.parse(
  fs.readFileSync('./decoding-table.json', 'utf8')
);

// Obfuscated text từ Qidian
const obfuscatedText = '\uE001\uE002\uE003\uE004\uE005';

// Decode
const decoded = decodeText(obfuscatedText, decodingTable);
console.log('Original:', obfuscatedText);
console.log('Decoded:', decoded);  // Output: "我们是中国"
```

### Bước 5: Integration với Web Scraper

```javascript
import axios from 'axios';
import * as cheerio from 'cheerio';
import { decodeText } from './qidian-font-mapper.js';

async function scrapeQidianChapter(url, decodingTable) {
  // Fetch HTML
  const response = await axios.get(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0...',
      'Cookie': 'your-login-cookie'  // Cần login
    }
  });

  const $ = cheerio.load(response.data);

  // Extract content
  const obfuscatedContent = $('.chapter-content').text();

  // Decode
  const decodedContent = decodeText(obfuscatedContent, decodingTable);

  return {
    title: $('.chapter-title').text(),
    content: decodedContent
  };
}

// Usage
const chapter = await scrapeQidianChapter(
  'https://www.qidian.com/chapter/xxx/xxx/',
  decodingTable
);

console.log(chapter.title);
console.log(chapter.content);
```

## 🧪 Testing

```bash
# Test với sample font
node qidian-font-mapper.js test/fonts/sample-chinese.ttf

# Test decoding
node qidian-scraper-example.js analyze test/fonts/qidian-sample.woff
```

## 🎓 Advanced Topics

### 1. Glyph Shape Comparison

So sánh shapes của 2 glyphs để match chúng:

```javascript
function compareGlyphShapes(glyph1, glyph2) {
  // Compare bounding boxes
  const bbox1 = glyph1.bbox;
  const bbox2 = glyph2.bbox;

  const width1 = bbox1.maxX - bbox1.minX;
  const width2 = bbox2.maxX - bbox2.minX;
  const height1 = bbox1.maxY - bbox1.minY;
  const height2 = bbox2.maxY - bbox2.minY;

  // Normalize và so sánh
  const ratio1 = width1 / height1;
  const ratio2 = width2 / height2;

  if (Math.abs(ratio1 - ratio2) > 0.1) return false;

  // Compare advance width
  if (Math.abs(glyph1.advanceWidth - glyph2.advanceWidth) > 50) {
    return false;
  }

  // Compare path data (simplified)
  const path1 = glyph1.path.toSVG();
  const path2 = glyph2.path.toSVG();

  // In production, use more sophisticated comparison
  // (shape descriptors, Hausdorff distance, etc.)

  return path1 === path2;
}
```

### 2. Pattern Detection

Detect patterns trong mapping để auto-infer:

```javascript
function detectMappingPattern(font) {
  const mappings = [];

  // Get all Private Use Area characters
  const pua = font.characterSet.filter(cp =>
    cp >= 0xE000 && cp <= 0xF8FF
  ).sort();

  // Thường Qidian map sequential
  // PUA -> CJK cũng sequential

  // Ví dụ: E001, E002, E003... -> 4E00, 4E01, 4E02...
  // Tìm offset

  if (pua.length > 10) {
    console.log('Pattern detected: Sequential mapping');
    console.log(`PUA start: U+${pua[0].toString(16)}`);

    // Infer CJK start từ glyph shapes
    // ...
  }

  return mappings;
}
```

### 3. Machine Learning Approach

Sử dụng ML để classify glyphs:

```javascript
// Pseudo-code
function buildMLDecoder(obfuscatedFont, trainingData) {
  // 1. Extract features từ glyphs
  const features = extractGlyphFeatures(obfuscatedFont);

  // Features có thể bao gồm:
  // - Bounding box dimensions
  // - Path complexity (số points, curves)
  // - Symmetry
  // - Stroke count estimate
  // - etc.

  // 2. Train classifier
  const model = trainClassifier(features, trainingData);

  // 3. Predict
  const predictions = model.predict(features);

  return buildTableFromPredictions(predictions);
}
```

## ⚠️ Legal & Ethical Considerations

**Quan trọng:**

1. **Chỉ sử dụng cho mục đích nghiên cứu và học tập**
2. **Tôn trọng Terms of Service của website**
3. **Không scrape quá nhiều để tránh ảnh hưởng đến server**
4. **Nếu website có API, sử dụng API thay vì scraping**
5. **Tôn trọng bản quyền nội dung**

Công cụ này được tạo ra để:
- ✅ Nghiên cứu kỹ thuật font encoding
- ✅ Học về web scraping và anti-scraping
- ✅ Personal use (đọc nội dung đã mua/subscribe)
- ❌ KHÔNG để steal hoặc redistribute content

## 🐛 Troubleshooting

### Font không parse được

```javascript
// Check format
import * as fontkit from 'fontkit';

try {
  const font = fontkit.openSync('./font.woff');
  console.log('✓ Font loaded successfully');
} catch (error) {
  console.error('✗ Error:', error.message);

  // Có thể font bị corrupt hoặc format không support
  // Try: convert sang TTF/OTF trước
}
```

### Mapping không chính xác

```javascript
// Debug mapping process
function debugMapping(font) {
  console.log('\n=== Debug Info ===');

  // Check character set
  console.log('Character Set:');
  const charSetByRange = {
    ascii: [],
    cjk: [],
    pua: [],
    other: []
  };

  for (const cp of font.characterSet) {
    if (cp < 0x80) charSetByRange.ascii.push(cp);
    else if (cp >= 0x4E00 && cp <= 0x9FFF) charSetByRange.cjk.push(cp);
    else if (cp >= 0xE000 && cp <= 0xF8FF) charSetByRange.pua.push(cp);
    else charSetByRange.other.push(cp);
  }

  console.log('ASCII:', charSetByRange.ascii.length);
  console.log('CJK:', charSetByRange.cjk.length);
  console.log('PUA:', charSetByRange.pua.length);
  console.log('Other:', charSetByRange.other.length);

  // Check glyphs
  console.log('\nSample Glyphs:');
  charSetByRange.pua.slice(0, 10).forEach(cp => {
    const glyph = font.glyphForCodePoint(cp);
    console.log(`U+${cp.toString(16)} -> Glyph ${glyph.id} (width: ${glyph.advanceWidth})`);
  });
}
```

### Qidian font thay đổi liên tục

```javascript
// Solution: Cache fonts và mappings
import crypto from 'crypto';

function getFontHash(fontBuffer) {
  return crypto.createHash('md5')
    .update(fontBuffer)
    .digest('hex');
}

const fontCache = new Map();

async function getDecodingTable(fontUrl) {
  const fontBuffer = await downloadFont(fontUrl);
  const hash = getFontHash(fontBuffer);

  if (fontCache.has(hash)) {
    console.log('✓ Using cached mapping');
    return fontCache.get(hash);
  }

  console.log('✗ New font detected, building mapping...');
  const table = await buildDecodingTable(fontBuffer);
  fontCache.set(hash, table);

  return table;
}
```

## 📚 Tài Liệu Tham Khảo

- [OpenType Specification](https://docs.microsoft.com/en-us/typography/opentype/spec/)
- [cmap - Character to Glyph Index Mapping Table](https://docs.microsoft.com/en-us/typography/opentype/spec/cmap)
- [Fontkit Documentation](https://github.com/foliojs/fontkit)
- [Unicode Private Use Area](https://en.wikipedia.org/wiki/Private_Use_Areas)

## 🤝 Contributing

Contributions are welcome! Areas để improve:

1. Better glyph shape comparison algorithms
2. ML-based character recognition
3. Support cho các loại font obfuscation khác
4. Performance optimizations
5. More test cases

## 📝 License

MIT License - see fontkit main LICENSE file

---

**Created for educational purposes. Use responsibly.**

## 💡 Tips & Tricks

### 1. Faster Analysis với Parallel Processing

```javascript
import { Worker } from 'worker_threads';

async function parallelFontAnalysis(fonts) {
  const workers = fonts.map(font => {
    return new Promise((resolve, reject) => {
      const worker = new Worker('./worker.js', {
        workerData: { fontPath: font }
      });

      worker.on('message', resolve);
      worker.on('error', reject);
    });
  });

  return Promise.all(workers);
}
```

### 2. Auto-update Mapping Tables

```javascript
// Định kỳ check và update mappings
setInterval(async () => {
  const latestFont = await fetchLatestFont();
  const currentHash = getFontHash(latestFont);

  if (currentHash !== lastKnownHash) {
    console.log('New font version detected!');
    await rebuildMappingTable(latestFont);
    lastKnownHash = currentHash;
  }
}, 3600000); // Check every hour
```

### 3. Fallback Strategy

```javascript
function decodeWithFallback(text, mappingTable, fallbackTable) {
  return text.split('').map(char => {
    // Try primary mapping
    if (mappingTable[char]) {
      return mappingTable[char];
    }

    // Try fallback (older mapping)
    if (fallbackTable[char]) {
      return fallbackTable[char];
    }

    // Return as-is
    return char;
  }).join('');
}
```

---

**Happy Decoding! 🚀**
