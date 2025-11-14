/**
 * Ví dụ thực tế: Scrape nội dung từ Qidian với font obfuscation
 *
 * Flow:
 * 1. Fetch trang web
 * 2. Detect và download custom font
 * 3. Parse font với fontkit
 * 4. Build decoding table
 * 5. Decode nội dung
 */

import * as fontkit from '../dist/module.mjs';
import https from 'https';
import http from 'http';
import fs from 'fs';

/**
 * Download font từ URL
 */
async function downloadFont(url, outputPath) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;

    protocol.get(url, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        // Handle redirect
        return downloadFont(response.headers.location, outputPath)
          .then(resolve)
          .catch(reject);
      }

      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download: ${response.statusCode}`));
        return;
      }

      const fileStream = fs.createWriteStream(outputPath);
      response.pipe(fileStream);

      fileStream.on('finish', () => {
        fileStream.close();
        console.log(`✓ Downloaded font to: ${outputPath}`);
        resolve(outputPath);
      });

      fileStream.on('error', reject);
    }).on('error', reject);
  });
}

/**
 * Extract font URLs từ HTML hoặc CSS
 */
function extractFontUrls(htmlOrCss) {
  const fontUrlPattern = /(https?:)?\/\/[^'"\s)]+\.(woff2?|ttf|otf|eot)/gi;
  const matches = htmlOrCss.match(fontUrlPattern) || [];

  return [...new Set(matches)].map(url => {
    // Add protocol nếu missing
    if (url.startsWith('//')) {
      return 'https:' + url;
    }
    return url;
  });
}

/**
 * Phân tích HTML và extract style/font info
 */
function analyzePageForFonts(html) {
  console.log('\n=== Analyzing page for custom fonts ===\n');

  // Extract inline styles
  const styleMatches = html.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) || [];

  let allStyles = '';
  for (const styleTag of styleMatches) {
    const content = styleTag.replace(/<\/?style[^>]*>/gi, '');
    allStyles += content + '\n';
  }

  // Extract @font-face rules
  const fontFacePattern = /@font-face\s*{([^}]+)}/gi;
  const fontFaces = [...allStyles.matchAll(fontFacePattern)];

  const fonts = [];
  for (const match of fontFaces) {
    const fontFaceRule = match[1];

    // Extract font-family name
    const familyMatch = fontFaceRule.match(/font-family:\s*['"]?([^'";\s]+)['"]?/i);
    const srcMatch = fontFaceRule.match(/src:\s*([^;]+)/i);

    if (familyMatch && srcMatch) {
      const fontFamily = familyMatch[1];
      const fontUrls = extractFontUrls(srcMatch[1]);

      fonts.push({
        family: fontFamily,
        urls: fontUrls,
        rule: fontFaceRule.trim()
      });

      console.log(`Found font: ${fontFamily}`);
      fontUrls.forEach(url => console.log(`  URL: ${url}`));
    }
  }

  // Extract elements sử dụng custom fonts
  const classPattern = /class="([^"]+)"/gi;
  const classes = [...html.matchAll(classPattern)].map(m => m[1]);

  console.log(`\nFound ${fonts.length} custom fonts`);
  console.log(`Found ${classes.length} elements with classes`);

  return {
    fonts,
    styles: allStyles,
    classes
  };
}

/**
 * Build comprehensive decoding table cho Chinese characters
 */
function buildChineseDecodingTable(font) {
  const decodingTable = {};
  const glyphToCodePoint = new Map();

  console.log('\n=== Building Chinese Character Decoding Table ===\n');

  // Strategy: Trong font obfuscation của Qidian, thường:
  // - Glyph shapes vẫn giữ nguyên
  // - Chỉ code point bị đổi
  // - Cần build database glyph shapes từ standard font để compare

  // Step 1: Extract all glyph shapes from obfuscated font
  const obfGlyphShapes = {};

  for (const codePoint of font.characterSet) {
    const glyph = font.glyphForCodePoint(codePoint);

    if (!glyph.path) continue;

    const path = glyph.path.toSVG();
    const bbox = glyph.bbox;

    // Create glyph signature
    const signature = `${glyph.advanceWidth}|${bbox.minX},${bbox.minY},${bbox.maxX},${bbox.maxY}|${path}`;

    obfGlyphShapes[codePoint] = {
      glyphId: glyph.id,
      signature,
      path,
      bbox,
      advanceWidth: glyph.advanceWidth,
      char: String.fromCodePoint(codePoint)
    };
  }

  console.log(`Extracted ${Object.keys(obfGlyphShapes).length} glyph shapes`);

  // Step 2: Simple heuristic approach
  // Qidian thường map characters trong một range sang một range khác
  // Ví dụ: 0xE000-0xE0FF (Private Use Area) -> 0x4E00-0x4EFF (CJK)

  // Detect nếu font dùng Private Use Area
  const privateUseArea = font.characterSet.filter(cp =>
    (cp >= 0xE000 && cp <= 0xF8FF) || // Private Use Area
    (cp >= 0xF0000 && cp <= 0xFFFFD) || // Supplementary Private Use Area-A
    (cp >= 0x100000 && cp <= 0x10FFFD) // Supplementary Private Use Area-B
  );

  if (privateUseArea.length > 0) {
    console.log(`\n⚠ Font uses Private Use Area: ${privateUseArea.length} characters`);
    console.log('This is typical of obfuscated fonts!\n');

    // Strategy: Private Use Area characters thường được map theo thứ tự
    // với actual Chinese characters
    // Cần phân tích actual content để tìm pattern
  }

  // Step 3: Analyze bounding boxes và advance widths
  // Chinese characters có widths tương tự nhau
  const widthGroups = {};

  for (const [codePoint, data] of Object.entries(obfGlyphShapes)) {
    const width = Math.round(data.advanceWidth / 10) * 10; // Group by 10s

    if (!widthGroups[width]) {
      widthGroups[width] = [];
    }

    widthGroups[width].push({
      codePoint: parseInt(codePoint),
      char: data.char,
      ...data
    });
  }

  console.log('\nAdvance Width Distribution:');
  Object.keys(widthGroups)
    .sort((a, b) => b - a)
    .slice(0, 10)
    .forEach(width => {
      console.log(`  ${width}: ${widthGroups[width].length} characters`);
    });

  return {
    decodingTable,
    glyphShapes: obfGlyphShapes,
    widthGroups,
    privateUseArea,
    stats: {
      totalGlyphs: Object.keys(obfGlyphShapes).length,
      privateUseCount: privateUseArea.length
    }
  };
}

/**
 * Advanced: Sử dụng machine learning approach
 * Compare glyph shapes với database để tìm matching
 */
async function buildDecodingTableWithReference(obfuscatedFontPath, referenceFontPath) {
  console.log('\n=== Building Decoding Table with Reference Font ===\n');

  const obfFont = fontkit.openSync(obfuscatedFontPath);
  const refFont = fontkit.openSync(referenceFontPath);

  const decodingTable = {};
  let matchCount = 0;

  // Build reference glyph database
  const refGlyphDb = new Map();

  console.log('Building reference database...');
  for (const codePoint of refFont.characterSet) {
    const glyph = refFont.glyphForCodePoint(codePoint);

    if (!glyph.path) continue;

    const signature = createGlyphSignature(glyph);
    refGlyphDb.set(signature, {
      codePoint,
      char: String.fromCodePoint(codePoint),
      glyph
    });
  }

  console.log(`Reference database: ${refGlyphDb.size} glyphs`);
  console.log('\nMatching obfuscated glyphs...\n');

  // Match obfuscated glyphs
  for (const obfCodePoint of obfFont.characterSet) {
    const obfGlyph = obfFont.glyphForCodePoint(obfCodePoint);

    if (!obfGlyph.path) continue;

    const signature = createGlyphSignature(obfGlyph);
    const match = refGlyphDb.get(signature);

    if (match) {
      const obfChar = String.fromCodePoint(obfCodePoint);
      decodingTable[obfChar] = match.char;
      matchCount++;

      if (matchCount <= 20) {
        console.log(`✓ '${obfChar}' (U+${obfCodePoint.toString(16).toUpperCase().padStart(4, '0')}) -> '${match.char}' (U+${match.codePoint.toString(16).toUpperCase().padStart(4, '0')})`);
      }
    }
  }

  console.log(`\nMatched ${matchCount} / ${obfFont.characterSet.length} characters`);

  return decodingTable;
}

/**
 * Create normalized glyph signature for comparison
 */
function createGlyphSignature(glyph) {
  if (!glyph.path) return null;

  // Use bounding box and advance width as signature
  // In production, would use more sophisticated shape matching
  const bbox = glyph.bbox;
  const width = Math.round(glyph.advanceWidth);

  // Normalize bbox to 0-1000 scale
  const bboxWidth = bbox.maxX - bbox.minX;
  const bboxHeight = bbox.maxY - bbox.minY;

  return `${width}:${Math.round(bboxWidth)}x${Math.round(bboxHeight)}`;
}

/**
 * Main scraping workflow
 */
async function scrapeQidianContent(chapterUrl) {
  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║         Qidian Content Scraper with Font Decoder        ║');
  console.log('╚══════════════════════════════════════════════════════════╝\n');

  console.log(`Target URL: ${chapterUrl}\n`);

  // Note: Qidian requires login and has anti-bot measures
  // This is a demonstration of the technique
  console.log('⚠️  Lưu ý: Qidian có anti-bot protection và yêu cầu login');
  console.log('    Demo này chỉ mô phỏng workflow, cần authentication thực tế\n');

  // Step 1: Extract font URLs từ example
  const exampleFontUrls = [
    'https://qidian.qpic.cn/qidian_common/fonts/font_xxxxx.woff',
    'https://qidian.qpic.cn/qidian_common/fonts/font_xxxxx.woff2'
  ];

  console.log('Step 1: Download custom fonts');
  console.log('  (Trong thực tế sẽ extract từ HTML/CSS)');

  // Step 2: Analyze font
  console.log('\nStep 2: Analyze font structure');
  console.log('  Use DevTools để tìm font URL thực tế\n');

  // Step 3: Build decoder
  console.log('Step 3: Build decoding table');
  console.log('  Có 2 approaches:');
  console.log('  a) So sánh với reference font (chính xác nhưng chậm)');
  console.log('  b) Heuristic analysis (nhanh nhưng có thể sai)\n');

  // Step 4: Decode content
  console.log('Step 4: Decode obfuscated content');
  console.log('  Apply decoding table lên HTML content\n');

  return {
    success: false,
    message: 'Demonstration workflow - require actual font file'
  };
}

// CLI interface
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log('Usage:');
    console.log('  node qidian-scraper-example.js <command> [options]\n');
    console.log('Commands:');
    console.log('  analyze <font-file>              - Analyze font structure');
    console.log('  decode <obf-font> <ref-font>     - Build decoding table');
    console.log('  scrape <chapter-url>             - Full scraping workflow');
    console.log('  download <font-url> <output>     - Download font from URL\n');
    console.log('Example:');
    console.log('  node qidian-scraper-example.js analyze ./qidian-font.woff');
    console.log('  node qidian-scraper-example.js decode ./qidian.woff ./noto-sans-sc.otf');
  } else {
    const command = args[0];

    switch (command) {
      case 'analyze':
        if (args[1]) {
          const result = buildChineseDecodingTable(fontkit.openSync(args[1]));
          console.log('\n=== Analysis Complete ===');
          console.log(JSON.stringify(result.stats, null, 2));
        } else {
          console.log('Error: Missing font file path');
        }
        break;

      case 'decode':
        if (args[1] && args[2]) {
          buildDecodingTableWithReference(args[1], args[2])
            .then(table => {
              const outputPath = './decoding-table.json';
              fs.writeFileSync(outputPath, JSON.stringify(table, null, 2));
              console.log(`\n✓ Saved decoding table to: ${outputPath}`);
            });
        } else {
          console.log('Error: Missing font file paths');
        }
        break;

      case 'scrape':
        scrapeQidianContent(args[1] || 'https://www.qidian.com/chapter/1044572097/839265529/');
        break;

      case 'download':
        if (args[1] && args[2]) {
          downloadFont(args[1], args[2])
            .then(() => console.log('Download complete!'))
            .catch(err => console.error('Error:', err.message));
        } else {
          console.log('Error: Missing URL or output path');
        }
        break;

      default:
        console.log(`Unknown command: ${command}`);
    }
  }
}

export {
  downloadFont,
  extractFontUrls,
  analyzePageForFonts,
  buildChineseDecodingTable,
  buildDecodingTableWithReference,
  scrapeQidianContent
};
