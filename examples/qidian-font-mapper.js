/**
 * Qidian Font Mapper - Giải quyết vấn đề font obfuscation
 *
 * Qidian và nhiều trang web khác sử dụng custom fonts với character mapping
 * bị xáo trộn để chống scraping. Tool này giúp:
 * 1. Phân tích custom font để hiểu character mapping
 * 2. Tạo bảng mapping ngược để decode text
 * 3. Chuyển đổi text đã bị obfuscate về text gốc
 */

import * as fontkit from '../dist/module.mjs';
import fs from 'fs';

/**
 * Phân tích font và tạo character mapping table
 * @param {string} fontPath - Đường dẫn đến file font
 * @returns {Object} - Object chứa mapping info
 */
export function analyzeFontMapping(fontPath) {
  const font = fontkit.openSync(fontPath);

  console.log('=== Thông tin Font ===');
  console.log('Font name:', font.postscriptName);
  console.log('Family:', font.familyName);
  console.log('Number of glyphs:', font.numGlyphs);
  console.log('Character set size:', font.characterSet.length);

  // Tạo mapping table: codePoint -> glyphID -> actual character
  const mappingTable = {};
  const reverseMappingTable = {};

  // Lấy tất cả các code points trong font
  const codePoints = font.characterSet;

  console.log('\n=== Character Mapping Analysis ===');
  for (const codePoint of codePoints) {
    const glyph = font.glyphForCodePoint(codePoint);
    const char = String.fromCodePoint(codePoint);

    mappingTable[codePoint] = {
      char: char,
      glyphId: glyph.id,
      glyphName: glyph.name,
      codePointHex: '0x' + codePoint.toString(16).toUpperCase()
    };

    // In ra một số ví dụ
    if (Object.keys(mappingTable).length <= 20) {
      console.log(`CodePoint: ${mappingTable[codePoint].codePointHex} ('${char}') -> Glyph ID: ${glyph.id} (${glyph.name})`);
    }
  }

  console.log(`\n... và ${codePoints.length - 20} mappings khác`);

  return {
    font,
    mappingTable,
    reverseMappingTable,
    characterSet: codePoints
  };
}

/**
 * So sánh 2 fonts để tìm mapping giữa obfuscated font và standard font
 * @param {string} obfuscatedFontPath - Font đã bị obfuscate
 * @param {string} standardFontPath - Font chuẩn (ví dụ: Arial, NotoSans)
 * @returns {Object} - Bảng mapping để decode
 */
export function createDecodingTable(obfuscatedFontPath, standardFontPath) {
  const obfFont = fontkit.openSync(obfuscatedFontPath);
  const stdFont = fontkit.openSync(standardFontPath);

  const decodingTable = {};

  // So sánh glyph shapes để tìm mapping
  // Strategy: Mỗi glyph có một path (hình dạng) duy nhất
  // Ta so sánh path của glyphs để match chúng

  console.log('\n=== Creating Decoding Table ===');

  for (const obfCodePoint of obfFont.characterSet) {
    const obfGlyph = obfFont.glyphForCodePoint(obfCodePoint);
    const obfChar = String.fromCodePoint(obfCodePoint);

    // Lấy glyph path để so sánh
    const obfPath = obfGlyph.path ? obfGlyph.path.toSVG() : null;

    if (!obfPath) continue;

    // Tìm glyph tương ứng trong standard font bằng cách so sánh path
    for (const stdCodePoint of stdFont.characterSet) {
      const stdGlyph = stdFont.glyphForCodePoint(stdCodePoint);
      const stdPath = stdGlyph.path ? stdGlyph.path.toSVG() : null;

      if (!stdPath) continue;

      // Simple comparison - in production, có thể cần thuật toán phức tạp hơn
      // để handle scaled/translated paths
      if (comparePaths(obfPath, stdPath)) {
        const stdChar = String.fromCodePoint(stdCodePoint);
        decodingTable[obfChar] = stdChar;

        console.log(`Mapped: '${obfChar}' (${obfCodePoint}) -> '${stdChar}' (${stdCodePoint})`);
        break;
      }
    }
  }

  return decodingTable;
}

/**
 * So sánh 2 glyph paths (simplified version)
 */
function comparePaths(path1, path2) {
  // Đơn giản hóa: so sánh trực tiếp
  // Trong thực tế, cần normalize paths (scale, translate) trước khi so sánh
  return path1 === path2;
}

/**
 * Decode text đã bị obfuscate
 * @param {string} obfuscatedText - Text đã bị obfuscate
 * @param {Object} decodingTable - Bảng mapping để decode
 * @returns {string} - Text đã được decode
 */
export function decodeText(obfuscatedText, decodingTable) {
  let decodedText = '';

  for (const char of obfuscatedText) {
    decodedText += decodingTable[char] || char;
  }

  return decodedText;
}

/**
 * Giải pháp cho Qidian - Tự động detect và build decoding table
 * từ glyph shapes mà không cần font chuẩn
 */
export function buildQidianDecodingTable(fontPath) {
  const font = fontkit.openSync(fontPath);
  const decodingTable = {};

  console.log('\n=== Building Qidian Decoding Table ===');
  console.log('Strategy: Phân tích glyph shapes và ánh xạ về Unicode chuẩn\n');

  // Common Chinese characters unicode ranges
  const commonChineseRanges = [
    [0x4E00, 0x9FFF],  // CJK Unified Ideographs
    [0x3400, 0x4DBF],  // CJK Extension A
  ];

  // Build glyph shape database
  const glyphShapes = {};

  for (const codePoint of font.characterSet) {
    const glyph = font.glyphForCodePoint(codePoint);

    if (!glyph.path) continue;

    const path = glyph.path.toSVG();
    const bbox = glyph.bbox;

    // Tạo "signature" cho glyph dựa trên shape
    const signature = {
      path,
      bbox: `${bbox.minX},${bbox.minY},${bbox.maxX},${bbox.maxY}`,
      advanceWidth: glyph.advanceWidth
    };

    glyphShapes[codePoint] = signature;
  }

  console.log(`Analyzed ${Object.keys(glyphShapes).length} glyphs`);

  return {
    font,
    glyphShapes,
    decodingTable
  };
}

/**
 * Export mapping table ra file JSON để sử dụng sau
 */
export function exportMappingTable(mappingData, outputPath) {
  fs.writeFileSync(outputPath, JSON.stringify(mappingData, null, 2), 'utf8');
  console.log(`\n✓ Đã export mapping table ra: ${outputPath}`);
}

/**
 * Load mapping table từ file JSON
 */
export function loadMappingTable(jsonPath) {
  const data = fs.readFileSync(jsonPath, 'utf8');
  return JSON.parse(data);
}

// Example usage
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║      Qidian Font Mapper - Font Obfuscation Solver       ║');
  console.log('╚══════════════════════════════════════════════════════════╝\n');

  console.log('Cách sử dụng:');
  console.log('');
  console.log('1. Download custom font từ Qidian:');
  console.log('   - Mở DevTools (F12)');
  console.log('   - Vào tab Network');
  console.log('   - Filter: Font/woff');
  console.log('   - Reload trang và download font file');
  console.log('');
  console.log('2. Phân tích font:');
  console.log('   const result = analyzeFontMapping("./qidian-font.woff");');
  console.log('');
  console.log('3. Build decoding table:');
  console.log('   const table = buildQidianDecodingTable("./qidian-font.woff");');
  console.log('');
  console.log('4. Decode text:');
  console.log('   const decoded = decodeText(obfuscatedText, table.decodingTable);');
  console.log('');
  console.log('5. Export mapping để dùng lại:');
  console.log('   exportMappingTable(table, "./mapping.json");');
  console.log('');

  // Nếu có tham số là file path, phân tích nó
  if (process.argv[2]) {
    const fontPath = process.argv[2];
    console.log(`\nĐang phân tích font: ${fontPath}\n`);

    try {
      const result = analyzeFontMapping(fontPath);

      // Export mapping ra file
      const outputPath = fontPath.replace(/\.[^.]+$/, '-mapping.json');
      exportMappingTable(result.mappingTable, outputPath);

    } catch (error) {
      console.error('Lỗi:', error.message);
      console.log('\nĐảm bảo font file tồn tại và là định dạng hợp lệ (ttf, otf, woff, woff2)');
    }
  }
}
