# Font Decoding Research: Chinese Novel Websites
**Date**: 2025-11-12
**Focus**: Qidian anti-crawling, fontkit usage, browser extension implementation

---

## 1. Qidian's Font Encoding Strategy

### 1.1 Technical Mechanism
Qidian (起点中文网) uses custom WOFF fonts to obfuscate numeric data by mapping Unicode codepoints to misleading glyphs.

**How it works**:
- **HTML Layer**: Sensitive numbers encoded as HTML entities (e.g., `&#100070;`)
- **Font Layer**: Custom `.woff` file contains character map where hex Unicode values (e.g., `0x186e6`) map to glyph names like `"nine"`, `"zero"`, `"period"`
- **Visual Display**: Browser renders encoded entities using custom font → correct visual appearance
- **Anti-Crawling**: HTML source contains garbled Unicode, text extraction yields wrong data

**Example mapping**:
```
0x186e6 (100070 decimal) → glyph "nine"     → displays as 9
0x186e8 (100072 decimal) → glyph "zero"     → displays as 0
0x186ef (100079 decimal) → glyph "six"      → displays as 6
0x186ee (100078 decimal) → glyph "period"   → displays as .
```

**Dynamic protection**: Font URLs change with format `https://qidian.gtimg.com/qd_anti_spider/[fontcode].woff`. Filename and mappings randomize per session, preventing static decoding tables.

[Sources: blog.csdn.net/qq_51926773, blog.csdn.net/jianmoumou233]

### 1.2 Breaking the Protection

**Python approach using fontTools**:
```python
from fontTools.ttLib import TTFont
import requests, re

# 1. Extract font URL from CSS @font-face
font_url = re.findall(r"url\('(.*?)'\) format\('woff'\)", html)[0]

# 2. Download and parse font
font_response = requests.get(font_url)
with open('font.woff', 'wb') as f:
    f.write(font_response.content)

# 3. Extract character mappings from cmap table
font = TTFont('font.woff')
font_map = font['cmap'].getBestCmap()  # Returns {unicode_int: glyph_name}

# 4. Create glyph-to-real-char translation
translation = {
    'one':'1', 'two':'2', 'three':'3', 'four':'4', 'five':'5',
    'six':'6', 'seven':'7', 'eight':'8', 'nine':'9', 'zero':'0', 'period':'.'
}

# 5. Replace encoded HTML entities
for unicode_val, glyph_name in font_map.items():
    html = html.replace(f'&#{unicode_val};', translation[glyph_name])
```

**Key challenge**: Frequent font rotation requires repeating extraction process per page load.

[Source: blog.csdn.net/qq_51926773/article/details/124058894]

---

## 2. Fontkit Usage for Font Decoding

### 2.1 Core APIs

**Loading fonts**:
```javascript
const fontkit = require('fontkit');

// Node.js
const font = fontkit.openSync('font.woff');

// Browser (requires webpack + brfs, ArrayBuffer conversion)
const response = await fetch('font.woff');
const buffer = await response.arrayBuffer();
const font = fontkit.create(Buffer.from(buffer));
```

**Character-to-glyph mapping**:
```javascript
// Map single codepoint → Glyph object
const glyph = font.glyphForCodePoint(0x186e6);  // No context-aware substitutions

// Check if font supports codepoint
const hasGlyph = font.hasGlyphForCodePoint(65); // true/false

// Get array of glyphs for string (one-to-one)
const glyphs = font.glyphsForString("hello");
```

**Advanced layout (with OpenType features)**:
```javascript
// Returns GlyphRun with Glyph[] and GlyphPosition[]
const run = font.layout('hello world!', ['liga', 'kern']);

// Access individual glyphs
run.glyphs.forEach((glyph, i) => {
    console.log(`ID: ${glyph.id}, Name: ${glyph.name}`);
    console.log(`CodePoints: ${glyph.codePoints}`);
    console.log(`Path: ${glyph.path.toSVG()}`);
});
```

**Extract glyph metadata**:
```javascript
// Glyph properties
glyph.id             // Numeric glyph ID
glyph.name           // String glyph name (e.g., "nine")
glyph.codePoints     // Unicode array mapped to this glyph
glyph.path           // Vector Path object
glyph.bbox           // Bounding box {minX, minY, maxX, maxY}
glyph.advanceWidth   // Horizontal advance
```

**Font metadata**:
```javascript
font.characterSet        // Array of all supported Unicode codepoints
font.availableFeatures   // OpenType feature tags ['liga', 'kern', ...]
font.numGlyphs           // Total glyph count
font.postscriptName      // Font identifier
```

[Source: github.com/foliojs/fontkit, fontkit README]

### 2.2 Reverse-Engineering Approach

**Strategy for obfuscated fonts**:
```javascript
// 1. Load custom font
const font = fontkit.openSync('qidian.woff');

// 2. Build codepoint → glyph name map
const mapping = {};
font.characterSet.forEach(codepoint => {
    const glyph = font.glyphForCodePoint(codepoint);
    mapping[codepoint] = {
        name: glyph.name,
        path: glyph.path.toSVG()  // For OCR/visual comparison
    };
});

// 3. Identify glyph names (via pattern matching or OCR)
// If glyph names follow convention: "one", "two", etc.
const glyphToChar = {
    'one': '1', 'two': '2', 'three': '3',
    // ... or use OCR on glyph.path rendered to canvas
};

// 4. Decode HTML entities
function decodeText(htmlText) {
    return htmlText.replace(/&#(\d+);/g, (match, dec) => {
        const codepoint = parseInt(dec);
        const glyph = font.glyphForCodePoint(codepoint);
        return glyphToChar[glyph.name] || match;
    });
}
```

**OCR-based glyph identification** (when names are obscured):
```javascript
// Render glyph to canvas
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d');
glyph.render(ctx, 48);  // Render at 48px

// Extract image data for OCR
const imageData = canvas.toDataURL();
// Feed to Tesseract.js or similar OCR library
```

[Sources: scrapehero.com/proprietary-web-font-extraction, cjting.me douyu crawler]

### 2.3 Browser Bundle Challenges

Fontkit uses Node.js `fs` module → requires webpack configuration:
```javascript
// webpack.config.js
module.exports = {
    module: {
        rules: [
            {
                test: /fontkit|unicode-trie|unicode-properties/,
                loader: 'transform-loader?brfs'
            }
        ]
    }
};
```

**ArrayBuffer conversion**:
```javascript
// Fetch WOFF file
const response = await fetch('https://example.com/font.woff');
const arrayBuffer = await response.arrayBuffer();

// Convert ArrayBuffer → Buffer for fontkit
const buffer = Buffer.from(arrayBuffer);
const font = fontkit.create(buffer);
```

[Source: github.com/foliojs/fontkit issues #41, #67]

---

## 3. Similar Anti-Crawling Techniques

### 3.1 Other Chinese Novel Sites

**Zongheng (纵横中文网)**: ~10M monthly visitors, uses similar font obfuscation
**17K (17K小说网)**: ~5M monthly visitors, employs custom font mappings

Both sites implement comparable techniques but specific implementations not publicly documented. Likely use:
- Private Use Area (U+E000–U+F8FF) Unicode mappings
- Dynamic font generation
- Obfuscated glyph names

[Sources: similarweb.com, toplist.info chinese novel sites]

### 3.2 Font Anti-Crawling Patterns

**Maoyan (猫眼电影) - Movie ticketing**:
- Multiple font variants with same glyph shapes, different Unicode mappings
- Requires "base font" comparison: compare TTGlyph coordinates across fonts
- Glyph coordinates (x,y) remain identical for same number across font files

```python
# Maoyan approach - compare glyph outlines
base_font = TTFont('base.woff')
target_font = TTFont('target.woff')

base_glyphs = base_font.getGlyphSet()
target_glyphs = target_font.getGlyphSet()

# Match by glyph outline coordinates
for unicode, glyph_name in target_font['cmap'].getBestCmap().items():
    target_outline = target_glyphs[glyph_name]._glyph.coordinates
    # Find base_glyph with matching coordinates...
```

[Sources: zhuanlan.zhihu.com/p/76636123, blog.csdn.net/qq_40558166]

**Douyu (斗鱼) - Live streaming**:
- Font obfuscation + WebSocket binary protocol
- Combines font anti-crawling with encrypted data transmission
- Uses SDL/TTF rendering + Tesseract OCR for automated decoding

**Common detection patterns**:
```javascript
// Detect custom font usage
const styles = getComputedStyle(element);
if (styles.fontFamily.includes('custom') ||
    element.textContent !== element.innerText) {
    // Font obfuscation detected
}

// Check for Private Use Area characters
const text = element.textContent;
const hasPUA = /[\uE000-\uF8FF]/.test(text);
```

[Sources: cjting.me/douyu-crawler, fatalerrors.org font-anti-crawling]

---

## 4. Browser Extension Implementation

### 4.1 Architecture

**Content Script approach** (recommended):
```javascript
// manifest.json
{
    "manifest_version": 3,
    "content_scripts": [{
        "matches": ["*://*.qidian.com/*"],
        "js": ["content.js"],
        "run_at": "document_end"
    }],
    "web_accessible_resources": [{
        "resources": ["fontkit.bundle.js"],
        "matches": ["<all_urls>"]
    }],
    "permissions": ["webRequest", "webRequestBlocking"],
    "host_permissions": ["*://*.qidian.com/*"]
}
```

**Content script workflow**:
```javascript
// content.js
(async function() {
    // 1. Intercept font load via MutationObserver
    const observer = new MutationObserver(mutations => {
        for (const mutation of mutations) {
            if (mutation.type === 'childList') {
                checkForFontFace(mutation.addedNodes);
            }
        }
    });

    observer.observe(document, {
        childList: true,
        subtree: true,
        characterData: true
    });

    // 2. Extract font URL from @font-face
    function checkForFontFace(nodes) {
        const styleSheets = Array.from(document.styleSheets);
        for (const sheet of styleSheets) {
            try {
                const rules = Array.from(sheet.cssRules);
                for (const rule of rules) {
                    if (rule instanceof CSSFontFaceRule) {
                        const src = rule.style.getPropertyValue('src');
                        const urlMatch = src.match(/url\(['"]?(.*?\.woff2?)['"]?\)/);
                        if (urlMatch) {
                            processFontUrl(urlMatch[1]);
                        }
                    }
                }
            } catch (e) {
                // Cross-origin stylesheet
            }
        }
    }

    // 3. Fetch and decode font
    async function processFontUrl(fontUrl) {
        const response = await fetch(fontUrl);
        const arrayBuffer = await response.arrayBuffer();

        // Use bundled fontkit
        const font = fontkit.create(Buffer.from(arrayBuffer));

        // Build decoding map
        const decodingMap = buildDecodingMap(font);

        // Decode page content
        decodePage(decodingMap);
    }

    // 4. Build decoding map
    function buildDecodingMap(font) {
        const map = new Map();
        font.characterSet.forEach(codepoint => {
            const glyph = font.glyphForCodePoint(codepoint);
            // Use glyph name or OCR path
            const realChar = identifyGlyph(glyph);
            map.set(codepoint, realChar);
        });
        return map;
    }

    // 5. Decode DOM text nodes
    function decodePage(decodingMap) {
        const walker = document.createTreeWalker(
            document.body,
            NodeFilter.SHOW_TEXT,
            null
        );

        let node;
        while (node = walker.nextNode()) {
            let decoded = node.textContent;
            // Replace encoded characters
            decodingMap.forEach((realChar, codepoint) => {
                const encodedChar = String.fromCodePoint(codepoint);
                decoded = decoded.replaceAll(encodedChar, realChar);
            });

            if (decoded !== node.textContent) {
                node.textContent = decoded;
            }
        }
    }
})();
```

[Sources: stackoverflow.com content-script, developer.chrome.com MutationObserver]

### 4.2 Alternative: webRequest Interception

**Background script** (Manifest V2 only):
```javascript
// background.js
chrome.webRequest.onBeforeRequest.addListener(
    details => {
        if (details.url.includes('.woff')) {
            // Store font URL for content script
            chrome.storage.local.set({
                fontUrl: details.url
            });
        }
    },
    {urls: ["<all_urls>"]},
    ["blocking"]
);
```

**Manifest V3 limitations**:
- No `webRequest` blocking API
- Must use `declarativeNetRequest` (cannot modify response bodies)
- Chrome extensions cannot modify WOFF response data directly
- **Workaround**: Fetch font separately in content script

**Firefox alternative** (supports response modification):
```javascript
// Firefox only - filterResponseData API
browser.webRequest.filterResponseData(requestId);
```

[Sources: developer.chrome.com/webRequest, stackoverflow.com intercept-requests]

### 4.3 Performance Optimization

**Cache decoded mappings**:
```javascript
// Store font hash → decoding map
const fontCache = new Map();

async function getCachedDecoding(fontUrl) {
    const response = await fetch(fontUrl);
    const arrayBuffer = await response.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const hashHex = Array.from(new Uint8Array(hash))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');

    if (!fontCache.has(hashHex)) {
        const font = fontkit.create(Buffer.from(arrayBuffer));
        fontCache.set(hashHex, buildDecodingMap(font));
    }

    return fontCache.get(hashHex);
}
```

**Lazy decoding**:
```javascript
// Only decode visible elements
const intersectionObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
        if (entry.isIntersecting) {
            decodeElement(entry.target);
        }
    });
});

document.querySelectorAll('.obfuscated').forEach(el => {
    intersectionObserver.observe(el);
});
```

---

## 5. Advanced Techniques

### 5.1 OCR-Based Glyph Recognition

**When glyph names are obfuscated**:
```javascript
// 1. Render glyph to canvas
function renderGlyphToImage(glyph, size = 48) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    // Clear background
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, size, size);

    // Render glyph (requires canvas-compatible render)
    ctx.fillStyle = 'black';
    glyph.render(ctx, size);

    return canvas.toDataURL();
}

// 2. Use Tesseract.js for OCR
import Tesseract from 'tesseract.js';

async function identifyGlyphOCR(glyph) {
    const imageData = renderGlyphToImage(glyph);
    const { data: { text } } = await Tesseract.recognize(imageData, 'chi_sim');
    return text.trim();
}
```

**Python equivalent with ddddocr**:
```python
import ddddocr
from PIL import Image
from fontTools.ttLib import TTFont

# Render glyph to image
def glyph_to_image(font, glyph_name):
    # Use font rendering library (e.g., freetype-py)
    # Return PIL Image
    pass

# OCR recognition
ocr = ddddocr.DdddOcr()
for glyph_name in font.getGlyphNames():
    img = glyph_to_image(font, glyph_name)
    recognized_char = ocr.classification(img)
    mapping[glyph_name] = recognized_char
```

[Sources: zhuanlan.zhihu.com OCR font breaking, blog.csdn.net ddddocr]

### 5.2 Glyph Outline Comparison

**Match glyphs across font versions**:
```javascript
// Compare glyph paths (shape similarity)
function compareGlyphs(glyph1, glyph2) {
    const path1 = glyph1.path.commands;
    const path2 = glyph2.path.commands;

    if (path1.length !== path2.length) return false;

    // Compare command types and rough coordinates
    for (let i = 0; i < path1.length; i++) {
        if (path1[i].type !== path2[i].type) return false;
        // Allow small coordinate differences (floating point)
        const coordDiff = Math.abs(path1[i].x - path2[i].x) +
                          Math.abs(path1[i].y - path2[i].y);
        if (coordDiff > 10) return false;  // Threshold
    }

    return true;
}

// Build reference font library
const referenceFont = fontkit.openSync('known_good.woff');
const referenceMap = new Map();  // glyph_path_hash → real_character

// Match unknown font against reference
const unknownFont = fontkit.openSync('obfuscated.woff');
unknownFont.characterSet.forEach(codepoint => {
    const glyph = unknownFont.glyphForCodePoint(codepoint);

    for (const [refCodepoint, refChar] of referenceMap) {
        const refGlyph = referenceFont.glyphForCodePoint(refCodepoint);
        if (compareGlyphs(glyph, refGlyph)) {
            console.log(`Codepoint ${codepoint} → '${refChar}'`);
            break;
        }
    }
});
```

[Source: zhuanlan.zhihu.com Maoyan font comparison]

---

## 6. Legal & Ethical Considerations

**Copyright & ToS violations**: Most sites' terms prohibit automated extraction. Font decoding may violate:
- Website Terms of Service
- CFAA (Computer Fraud and Abuse Act, US)
- Copyright on font software (though reverse engineering for interoperability may have safe harbor)

**Ethical use cases**:
- Accessibility tools for users with disabilities
- Personal archival/offline reading (fair use arguable)
- Research and education (limited scope)

**Risk mitigation**:
- Respect robots.txt and rate limits
- Add clear disclaimers in extension descriptions
- Consider requesting API access from content providers

[Sources: scrapehero.com legal considerations, github.com/JonasCz/How-To-Prevent-Scraping]

---

## Unresolved Questions

1. **Dynamic font generation algorithms**: Do sites like Qidian generate fonts on-demand or rotate pre-generated font pools? (Affects caching strategy)

2. **Server-side font fingerprinting**: Can servers detect font decoding by monitoring request patterns? (e.g., rapid font downloads)

3. **WebAssembly fontkit**: Would WASM-compiled fontkit improve browser extension performance vs. browserify bundle?

4. **Glyph substitution accuracy**: What OCR accuracy threshold is acceptable for production? (Tesseract.js ~85-95% on clean glyphs)

5. **Multi-language support**: Do non-Chinese sites (Japanese, Korean novels) use similar techniques? (Preliminary: less common)

6. **Font obfuscation detection**: Automated method to detect font anti-crawling without manual inspection? (Check PUA usage, glyph name randomness, cmap irregularities)

---

## Citations

[1] blog.csdn.net/qq_51926773/article/details/124058894 - Qidian font anti-crawling tutorial
[2] blog.csdn.net/jianmoumou233/article/details/81267055 - Qidian font file analysis
[3] cjting.me/2020/07/01/douyu-crawler-and-font-anti-crawling/ - Douyu font anti-crawling
[4] scrapehero.com/proprietary-web-font-extraction/ - Web font reverse engineering
[5] github.com/foliojs/fontkit - Fontkit library documentation
[6] zhuanlan.zhihu.com/p/76636123 - Maoyan font anti-crawling
[7] zhuanlan.zhihu.com/p/105996383 - Breaking font encryption tutorial
[8] developer.chrome.com/docs/extensions - Chrome extension APIs
[9] github.com/ma-pony/font-obfuscator - Font obfuscation tool (defense perspective)
[10] stackoverflow.com/questions/4535816 - Chrome extension @font-face usage
