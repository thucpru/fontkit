# Chrome Extension Translation Overlay Architecture Research
**Date:** 2025-11-12
**Research Scope:** Manifest V3 architecture, translation overlay techniques, message passing, storage, performance optimization

---

## 1. MANIFEST V3 ARCHITECTURE

### Core Components

**Service Worker (Background Script)**
- Event-driven, non-persistent background script replacing persistent background pages
- Only runs when needed, terminates when idle to save resources
- No access to `window`, `document`, or `setInterval` - use alarms API for timing
- Cannot store global variables between invocations - use `chrome.storage.session`
- Handles: API calls, cross-component coordination, event management

**Content Scripts**
- JavaScript injected into web page contexts
- Can read/modify page DOM directly
- Each instance runs in isolated process
- Bridge between web pages and extension logic
- Access to both page DOM and limited Chrome APIs

**Popup/Options Pages**
- Optional UI components with full DOM access
- Can communicate with service worker and content scripts via messaging

### Required Permissions

```json
{
  "manifest_version": 3,
  "permissions": [
    "storage",           // For chrome.storage API
    "contextMenus",      // Right-click translation menu
    "activeTab",         // Access current tab on user action
    "scripting"          // Dynamic content script injection
  ],
  "host_permissions": [
    "https://your-api.com/*"  // External API endpoints
  ],
  "content_security_policy": {
    "extension_pages": "script-src 'self'; object-src 'self'"
  }
}
```

**Key CSP Restrictions:**
- All code MUST be bundled in extension package (no remote scripts)
- Can fetch data via `fetch()` but cannot execute remote JavaScript
- Use `upgrade-insecure-requests` directive (default in MV3)
- Only `https://` and `wss://` for external communication

---

## 2. TRANSLATION OVERLAY TECHNIQUES

### Shadow DOM Implementation (RECOMMENDED)

**Why Shadow DOM:**
- Perfect CSS/JS encapsulation from host page
- Isolated namespace prevents class conflicts
- No need for `!important` declarations
- `querySelector` scoped to shadow root only
- Clean communication with content script

**Implementation Pattern:**
```javascript
// In content script
const overlay = document.createElement('div');
overlay.id = 'translation-overlay-host';

const shadowRoot = overlay.attachShadow({ mode: 'open' });
shadowRoot.innerHTML = `
  <style>
    /* Fully isolated styles */
    .translation-popup { /* ... */ }
  </style>
  <div class="translation-popup">
    <!-- Translation UI -->
  </div>
`;

document.body.appendChild(overlay);
```

**Style Injection in Shadow DOM:**
- Use `<style>` tags directly in shadow root
- Or: Import CSS via `style-loader` in build process
- Avoid external stylesheets (CSP restrictions)

**Positioning Strategy:**
```javascript
// Position relative to selected text
const selection = window.getSelection();
const range = selection.getRangeAt(0);
const rect = range.getBoundingClientRect();

const popup = shadowRoot.querySelector('.translation-popup');
popup.style.top = `${rect.bottom + window.scrollY}px`;
popup.style.left = `${rect.left + window.scrollX}px`;
```

### Alternative: Iframe (Not Recommended)
- Better isolation but communication overhead
- Performance penalty from separate context
- Positioning complexity with cross-origin restrictions

---

## 3. DYNAMIC CONTENT MONITORING

### MutationObserver Optimization

**Performance Critical Points:**
- Process ONLY mutated nodes from `mutationsList` - never rescan entire document
- Use classic `for` loops (10-100x faster than `forEach` in V8 with thousands of nodes)
- Scope observer to specific container, not `document.body`
- Observe only needed mutation types: `{ childList: true, subtree: true }`

**Optimized Pattern:**
```javascript
const observer = new MutationObserver((mutationsList) => {
  for (let i = 0; i < mutationsList.length; i++) {
    const mutation = mutationsList[i];

    for (let j = 0; j < mutation.addedNodes.length; j++) {
      const node = mutation.addedNodes[j];
      if (node.nodeType === Node.ELEMENT_NODE) {
        // Process only new nodes, not entire document
        processTextNodes(node);
      }
    }
  }
});

// Observe specific container, not entire document
const contentArea = document.querySelector('.novel-content');
observer.observe(contentArea, {
  childList: true,
  subtree: true
});
```

**Selector Optimization:**
- If `querySelectorAll` unavoidable, check with `querySelector` first
- Cache selectors when possible
- Limit scope to mutation target, not entire document

**For Large Novel Chapters:**
- Debounce observer callback (300-500ms)
- Use `requestIdleCallback` for non-urgent processing
- Implement virtual scrolling for very long content
- Consider lazy translation on viewport intersection

---

## 4. TEXT SELECTION & CONTEXT MENU

### Context Menu API

**Setup in Service Worker:**
```javascript
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "translate-selection",
    title: "Translate '%s'",  // %s shows selected text
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "translate-selection") {
    chrome.tabs.sendMessage(tab.id, {
      action: "translate",
      text: info.selectionText
    });
  }
});
```

### Selection Handling in Content Script

**Get Selection Context:**
```javascript
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "translate") {
    const selection = window.getSelection();
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();

    showTranslationOverlay({
      text: request.text,
      position: { x: rect.left, y: rect.bottom }
    });
  }
});
```

### Keyboard Shortcuts

**Manifest Declaration:**
```json
{
  "commands": {
    "translate-selection": {
      "suggested_key": {
        "default": "Ctrl+Shift+T",
        "mac": "Command+Shift+T"
      },
      "description": "Translate selected text"
    }
  }
}
```

**Handler in Service Worker:**
```javascript
chrome.commands.onCommand.addListener((command) => {
  if (command === "translate-selection") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      chrome.tabs.sendMessage(tabs[0].id, { action: "translateSelection" });
    });
  }
});
```

---

## 5. STORAGE & STATE MANAGEMENT

### Storage Strategy Matrix

| Data Type | Storage | Quota | Sync | Use Case |
|-----------|---------|-------|------|----------|
| **User settings** | `chrome.storage.sync` | 100KB | Yes | Language preferences, UI settings |
| **Auth tokens** | `chrome.storage.local` | 10MB | No | API keys, session tokens |
| **Cached translations** | IndexedDB | Unlimited* | No | Large translation cache |
| **Service worker state** | `chrome.storage.session` | 10MB | No | Runtime state, temporary data |

*Requires `unlimitedStorage` permission

### Implementation Examples

**Settings Sync:**
```javascript
// Save user preference (syncs across devices)
await chrome.storage.sync.set({
  targetLanguage: 'en',
  autoTranslate: false
});

// Load settings
const { targetLanguage, autoTranslate } = await chrome.storage.sync.get([
  'targetLanguage',
  'autoTranslate'
]);
```

**Translation Cache (IndexedDB):**
```javascript
// IndexedDB for large translation cache
const db = await openDB('TranslationCache', 1, {
  upgrade(db) {
    const store = db.createObjectStore('translations', { keyPath: 'hash' });
    store.createIndex('timestamp', 'timestamp');
  }
});

// Cache translation
await db.put('translations', {
  hash: hashText(sourceText),
  sourceText,
  translation,
  timestamp: Date.now()
});

// Retrieve cached translation
const cached = await db.get('translations', hashText(sourceText));
```

**Auth Tokens (Local Storage):**
```javascript
// Store API tokens locally (not synced for security)
await chrome.storage.local.set({ apiToken: 'secret-token' });
```

**Service Worker State (Session):**
```javascript
// Temporary state that doesn't persist across browser restarts
await chrome.storage.session.set({
  pendingRequests: requestQueue,
  lastRequestTime: Date.now()
});
```

### Storage Change Monitoring

```javascript
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && changes.targetLanguage) {
    updateTranslationLanguage(changes.targetLanguage.newValue);
  }
});
```

---

## 6. MESSAGE PASSING & BACKGROUND PROCESSING

### One-Time Messages (Simple Requests)

**Content Script → Service Worker:**
```javascript
// Content script
const response = await chrome.runtime.sendMessage({
  action: 'translate',
  text: selectedText,
  targetLang: 'en'
});

console.log(response.translation);
```

**Service Worker Handler:**
```javascript
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'translate') {
    // Async API call
    fetch('https://api.translate.com/v1/translate', {
      method: 'POST',
      body: JSON.stringify({
        text: request.text,
        target: request.targetLang
      })
    })
      .then(res => res.json())
      .then(data => sendResponse({ translation: data.result }))
      .catch(err => sendResponse({ error: err.message }));

    return true;  // CRITICAL: Keeps message channel open for async
  }
});
```

### Long-Lived Connections (Streaming/Real-Time)

**Content Script Initiates:**
```javascript
const port = chrome.runtime.connect({ name: 'translation-stream' });

port.postMessage({ text: chapterText, chunkSize: 1000 });

port.onMessage.addListener((msg) => {
  if (msg.type === 'chunk-translated') {
    updateChapterTranslation(msg.index, msg.translation);
  }
});
```

**Service Worker Receives:**
```javascript
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'translation-stream') {
    port.onMessage.addListener(async (msg) => {
      const chunks = splitIntoChunks(msg.text, msg.chunkSize);

      for (let i = 0; i < chunks.length; i++) {
        const translation = await translateChunk(chunks[i]);
        port.postMessage({
          type: 'chunk-translated',
          index: i,
          translation
        });
      }
    });
  }
});
```

### Security Validation

```javascript
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // ALWAYS validate sender
  if (!sender.tab || sender.tab.id !== expectedTabId) {
    console.warn('Untrusted message sender');
    return;
  }

  // Sanitize inputs - assume content script compromised
  const sanitizedText = sanitizeInput(request.text);
  // Process...
});
```

---

## 7. REQUEST BATCHING & RATE LIMITING

### Batching Strategy

**Queue-Based Batching:**
```javascript
class TranslationQueue {
  constructor() {
    this.queue = [];
    this.batchSize = 10;
    this.batchDelay = 300; // ms
    this.timer = null;
  }

  add(text, callback) {
    this.queue.push({ text, callback });

    if (this.queue.length >= this.batchSize) {
      this.flush();
    } else {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), this.batchDelay);
    }
  }

  async flush() {
    if (this.queue.length === 0) return;

    const batch = this.queue.splice(0, this.batchSize);
    const texts = batch.map(item => item.text);

    // Single batched API call
    const translations = await this.translateBatch(texts);

    batch.forEach((item, i) => {
      item.callback(translations[i]);
    });
  }

  async translateBatch(texts) {
    const response = await fetch('https://api.translate.com/v1/batch', {
      method: 'POST',
      body: JSON.stringify({ texts })
    });
    return response.json();
  }
}

const queue = new TranslationQueue();
```

### Rate Limiting

**Token Bucket Algorithm:**
```javascript
class RateLimiter {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.tokens = maxRequests;
    this.lastRefill = Date.now();
  }

  async acquire() {
    this.refill();

    if (this.tokens > 0) {
      this.tokens--;
      return true;
    }

    // Wait for token refill
    const waitTime = this.windowMs - (Date.now() - this.lastRefill);
    await new Promise(resolve => setTimeout(resolve, waitTime));
    return this.acquire();
  }

  refill() {
    const now = Date.now();
    const elapsed = now - this.lastRefill;

    if (elapsed >= this.windowMs) {
      this.tokens = this.maxRequests;
      this.lastRefill = now;
    }
  }
}

// Usage: 60 requests per minute
const limiter = new RateLimiter(60, 60000);

async function translate(text) {
  await limiter.acquire();
  return fetch('/api/translate', { body: JSON.stringify({ text }) });
}
```

### Exponential Backoff

```javascript
async function translateWithRetry(text, maxRetries = 3) {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fetch('/api/translate', {
        method: 'POST',
        body: JSON.stringify({ text })
      });
    } catch (error) {
      if (attempt === maxRetries - 1) throw error;

      // Exponential backoff: 1s, 2s, 4s
      const delay = Math.pow(2, attempt) * 1000;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}
```

### Caching to Reduce Requests

```javascript
const translationCache = new Map();

async function translateWithCache(text, targetLang) {
  const cacheKey = `${text}:${targetLang}`;

  if (translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey);
  }

  const translation = await translate(text, targetLang);
  translationCache.set(cacheKey, translation);

  // Optional: Persist to IndexedDB for cross-session cache
  await saveToIndexedDB(cacheKey, translation);

  return translation;
}
```

---

## 8. PERFORMANCE OPTIMIZATION CHECKLIST

### For Large Novel Chapters

**1. Lazy Loading:**
- Translate only visible viewport content
- Use `IntersectionObserver` for on-demand translation
- Load translations as user scrolls

**2. Virtual Scrolling:**
- Render only visible DOM elements for very long chapters (10k+ paragraphs)
- Recycle DOM nodes outside viewport

**3. Debouncing:**
- Debounce MutationObserver callbacks (300-500ms)
- Throttle scroll-triggered translations

**4. Worker Threads (Offscreen Documents):**
```javascript
// Manifest permission
"permissions": ["offscreen"]

// Create offscreen document for heavy processing
await chrome.offscreen.createDocument({
  url: 'offscreen.html',
  reasons: ['DOM_PARSER'],
  justification: 'Parse and process large text content'
});
```

**5. IndexedDB for Large Caches:**
- Store translations in IndexedDB (unlimited storage)
- Use compound indexes for fast lookups: `[sourceHash, targetLang]`
- Implement cache expiration based on timestamp

**6. Request Coalescing:**
- Batch identical concurrent requests
- Cache in-flight requests to prevent duplicates

---

## 9. ARCHITECTURE RECOMMENDATIONS

### Recommended Tech Stack

**Extension Framework:**
- Vanilla JS + TypeScript (best performance, smallest bundle)
- Or React + Shadow DOM (if UI complexity justifies overhead)
- Build tool: Vite or webpack with extension plugins

**Storage:**
- Settings: `chrome.storage.sync`
- Tokens: `chrome.storage.local`
- Cache: IndexedDB (with `idb` wrapper library)
- Runtime state: `chrome.storage.session`

**Translation API:**
- Service worker handles all API calls
- Implement request queue with batching
- Rate limiting with token bucket algorithm
- Cache-first strategy with stale-while-revalidate

### File Structure

```
extension/
├── manifest.json
├── service-worker.js           # Background event handler
├── content/
│   ├── content-script.js       # Injected into web pages
│   ├── overlay.js              # Shadow DOM overlay component
│   └── observer.js             # MutationObserver for dynamic content
├── popup/
│   ├── popup.html
│   └── popup.js
├── lib/
│   ├── storage.js              # Storage abstraction layer
│   ├── translation-api.js      # API client with batching/rate limiting
│   └── cache.js                # IndexedDB cache manager
└── styles/
    └── overlay.css             # Injected into shadow root
```

### Communication Flow

```
User Action (text selection)
  ↓
Content Script (detects selection)
  ↓
Message to Service Worker (request translation)
  ↓
Service Worker:
  1. Check IndexedDB cache
  2. If miss: Queue API request
  3. Batch with other requests
  4. Apply rate limiting
  ↓
API Response
  ↓
Service Worker → Content Script (send translation)
  ↓
Content Script:
  1. Create/update Shadow DOM overlay
  2. Position near selected text
  3. Display translation
```

---

## 10. SECURITY BEST PRACTICES

1. **Validate all messages** - Assume content scripts compromised
2. **Sanitize user inputs** - Prevent XSS via translation content
3. **Use HTTPS only** for API calls
4. **Store tokens in `chrome.storage.local`** (not sync for security)
5. **Implement CSP** strictly - no `unsafe-eval`, no inline scripts
6. **Request minimal permissions** - avoid `<all_urls>` if possible
7. **Bundle all code** - no remote script execution
8. **Validate sender identity** in message handlers

---

## UNRESOLVED QUESTIONS

1. **Specific Translation API Provider:**
   - What translation service will be used (Google, DeepL, custom)?
   - Does API support batch requests natively?
   - What are exact rate limits?

2. **Novel Website Structure:**
   - Are chapter containers consistent across sites?
   - Is this for a specific novel reader platform or generic?
   - Do sites use SPAs (React/Vue) requiring special handling?

3. **Offline Support:**
   - Should extension work offline with cached translations?
   - What's the cache retention policy?

4. **Privacy Requirements:**
   - Store translations locally or sync across devices?
   - Send telemetry/analytics?
   - GDPR compliance needs?

---

**Research completed:** 2025-11-12
**Sources:** Chrome Developer Documentation, StackOverflow, Mozilla Developer Network, Medium articles
**Methodology:** Web search + official documentation analysis
