# Tech Stack - AI Novel Translation Chrome Extension

## Overview
Full-stack solution for real-time AI-powered novel translation with custom font decoding, subscription management, and multi-model AI support.

---

## Chrome Extension (Frontend)

### Core Technology
- **Manifest Version**: V3 (required for Chrome Web Store)
- **Language**: TypeScript
- **Build Tool**: Vite + Rollup
- **UI Framework**: React 18 (for popup/options pages)

### Key Libraries
- **fontkit** (existing): Custom font decoding for Qidian/Zongheng anti-crawling
- **@types/chrome**: Chrome Extension API types
- **zustand**: Lightweight state management (3KB)
- **shadcn/ui**: UI components (Radix + Tailwind)
- **dompurify**: XSS protection for translated content

### Extension Components
- **Content Script**: Font decoding, DOM manipulation, translation overlay (Shadow DOM)
- **Service Worker**: API communication, auth token management, request batching
- **Popup**: Quick settings, usage stats, model selection
- **Options Page**: Full configuration, site-specific selectors, glossary management

### Storage
- **chrome.storage.sync**: User settings (100KB)
- **chrome.storage.local**: Auth tokens, cached translations (10MB)
- **IndexedDB**: Long-term translation cache, site adapters (unlimited)

---

## Backend (API Server)

### Core Framework
- **Runtime**: Node.js 20 LTS
- **Framework**: NestJS 10 with Fastify adapter
  - **Why NestJS**: Enterprise architecture, dependency injection, built-in guards/interceptors
  - **Why Fastify**: 4x performance vs Express, native TypeScript support
- **Language**: TypeScript 5.3+

### Database Layer
- **Primary DB**: PostgreSQL 16
  - User accounts, subscriptions, usage logs, payment records
  - JSONB for flexible user settings/site configs
- **Cache/Queue**: Redis 7
  - Rate limiting (token bucket algorithm)
  - Translation caching (30-365 days TTL)
  - Session management
  - Job queues for async translation

### Authentication
- **Framework**: Better-auth 1.0
  - Email/password with email verification
  - OAuth providers: Google, Facebook
  - JWT-based (access token + refresh token)
  - Session management with Redis

### Payment Integration
- **International**: Stripe
  - Subscription webhooks (`customer.subscription.*`)
  - Usage-based billing with metering API
  - PCI compliance (no card data stored)
- **Vietnam**: SePay
  - Bank transfer webhook integration
  - Manual verification + auto-upgrade

### AI Model Integration
- **Multi-Provider Pattern**
  ```typescript
  interface AIProvider {
    translate(text: string, context: Context): Promise<string>;
    streamTranslate(text: string): AsyncIterable<string>;
    estimateTokens(text: string): number;
  }
  ```
- **Supported Models**:
  - **GPT-4o**: OpenAI API (for Premium tier)
  - **Gemini 1.5 Flash**: Google AI Studio (for Free/Basic tiers)
  - **Gemini 1.5 Pro**: Full-book context (for Premium tier)
- **Features**:
  - Request routing based on subscription tier
  - Automatic fallback (GPT-4 → Gemini if quota exceeded)
  - Token counting per user per month
  - Cost tracking per request

### Key Libraries
- **@nestjs/typeorm**: Database ORM
- **ioredis**: Redis client
- **stripe**: Stripe SDK
- **@google/generative-ai**: Gemini API
- **openai**: OpenAI API
- **helmet**: Security headers
- **rate-limiter-flexible**: Advanced rate limiting
- **pino**: High-performance logging
- **joi**: Request validation

---

## Database Schema

### PostgreSQL Tables

```sql
-- Users
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255), -- NULL for OAuth-only users
  display_name VARCHAR(100),
  oauth_provider VARCHAR(20), -- 'google', 'facebook', NULL
  oauth_id VARCHAR(255),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Subscriptions
CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  tier VARCHAR(20) NOT NULL, -- 'free', 'basic', 'premium'
  status VARCHAR(20) NOT NULL, -- 'active', 'canceled', 'expired'
  stripe_subscription_id VARCHAR(255),
  sepay_order_id VARCHAR(255),
  current_period_start TIMESTAMP NOT NULL,
  current_period_end TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Usage Tracking
CREATE TABLE usage_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  model VARCHAR(50) NOT NULL, -- 'gpt-4o', 'gemini-1.5-flash'
  tokens_used INTEGER NOT NULL,
  request_timestamp TIMESTAMP DEFAULT NOW(),
  INDEX idx_user_month (user_id, date_trunc('month', request_timestamp))
);

-- Translation Cache
CREATE TABLE translation_cache (
  id BIGSERIAL PRIMARY KEY,
  content_hash VARCHAR(64) UNIQUE NOT NULL, -- SHA256 of source text
  source_text TEXT NOT NULL,
  target_language VARCHAR(10) NOT NULL,
  translated_text TEXT NOT NULL,
  model VARCHAR(50) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  expires_at TIMESTAMP NOT NULL,
  INDEX idx_hash (content_hash)
);

-- Site Adapters (user-customizable)
CREATE TABLE site_adapters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  site_domain VARCHAR(255) NOT NULL,
  selectors JSONB NOT NULL, -- { "title": ".chapter-title", "content": "#content" }
  font_detection JSONB, -- { "privateUseArea": true, "fontUrlPattern": "*.woff" }
  is_public BOOLEAN DEFAULT FALSE, -- Allow sharing adapters
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, site_domain)
);
```

### Redis Keys

```
# Rate Limiting
rate:translation:{userId}:{minute}  -> counter (TTL: 60s)
rate:api:{userId}:{hour}             -> counter (TTL: 3600s)

# Session Management
session:{sessionId}                  -> {userId, expiresAt} (TTL: 7d)

# Translation Cache
cache:translation:{contentHash}      -> translated text (TTL: 30-365d)

# Usage Quotas
quota:tokens:{userId}:{YYYYMM}       -> counter (TTL: 90d)
```

---

## Subscription Tiers

| Feature | Free | Basic ($3.99/mo) | Premium ($9.99/mo) |
|---------|------|------------------|---------------------|
| **Token Limit** | 300K/month | 6M/month | 30M/month |
| **AI Models** | unlimited | unlimited | unlimited |
| **Context Window** | 1 chapter | 1 chapter | Full book (2M tokens) |
| **Translation Speed** | Streaming (real-time) | Streaming (real-time) | Streaming + priority queue |
| **Custom Site Adapters** | Unlimited | Unlimited | Unlimited |
| **Glossary Terms** | 50 + auto-extract | Unlimited + auto-extract | Unlimited + auto-extract |
| **Translation History** | 7 days | 90 days | 1 year |
| **Cache Priority** | Medium | Medium | High (instant repeat) |

**Token Consumption Examples**:
- 1 Chinese chapter (~3000 chars) = ~15K tokens (input) + ~20K tokens (output) = **35K tokens**
- Free tier: ~9 chapters/month
- Basic tier: ~171 chapters/month
- Premium tier: ~855 chapters/month

---

## Deployment (VPS Ubuntu)

### Infrastructure
- **VPS Specs**: 4 vCPU, 8GB RAM, 160GB SSD (AWS t3.large or equivalent)
- **OS**: Ubuntu 22.04 LTS
- **Container**: Docker 24 + Docker Compose
- **Process Manager**: PM2 (for Node.js processes)
- **Reverse Proxy**: Nginx 1.24
- **SSL/TLS**: Let's Encrypt (Certbot)

### Services
```yaml
# docker-compose.yml
services:
  postgres:
    image: postgres:16-alpine
    volumes: [./data/postgres:/var/lib/postgresql/data]

  redis:
    image: redis:7-alpine
    command: redis-server --maxmemory 2gb --maxmemory-policy allkeys-lru

  api:
    build: ./backend
    ports: [3000:3000]
    depends_on: [postgres, redis]
    environment:
      NODE_ENV: production
      DATABASE_URL: postgresql://...
      REDIS_URL: redis://redis:6379
```

### CI/CD
- **Git**: GitHub with Actions
- **Pipeline**:
  1. Lint/Test (Vitest, Jest)
  2. Build (Docker image)
  3. Deploy (SSH + docker-compose pull)
- **Zero Downtime**: Blue-green deployment or rolling updates

### Monitoring
- **Logging**: Pino → file rotation (daily)
- **Metrics**: Node.js built-in `perf_hooks` + custom dashboard
- **Alerting**: Email alerts for 500 errors, quota exceeded

---

## Development Tools

### Code Quality
- **Linting**: ESLint + Prettier (shared config)
- **Type Checking**: TypeScript strict mode
- **Testing**:
  - **Unit**: Vitest (extension), Jest (backend)
  - **E2E**: Playwright (extension), Supertest (API)
- **Git Hooks**: Husky + lint-staged (pre-commit)

### Extension Development
- **Hot Reload**: vite-plugin-web-extension
- **Testing**: Chrome DevTools + Playwright
- **Distribution**: Chrome Web Store + manual CRX (for testing)

### Backend Development
- **API Docs**: Swagger/OpenAPI (NestJS auto-generated)
- **Database Migrations**: TypeORM migrations
- **Seeding**: Faker.js for test data

---

## Security Considerations

### Extension
- **CSP**: `script-src 'self'; connect-src https://api.yourdomain.com`
- **XSS Prevention**: DOMPurify for all translated content
- **Token Storage**: chrome.storage.local (encrypted by OS)
- **HTTPS Only**: Enforce secure connections to backend

### Backend
- **Helmet**: Security headers (HSTS, CSP, X-Frame-Options)
- **CORS**: Whitelist extension origin only
- **Rate Limiting**: 60 req/min per user (sliding window)
- **SQL Injection**: Parameterized queries (TypeORM)
- **Secrets Management**: Environment variables (never commit)
- **API Keys**: Stripe webhook signing, OAuth client secrets

---

## Cost Estimation (Monthly)

### Infrastructure
- **VPS (AWS t3.large)**: $70/month
- **PostgreSQL storage (100GB)**: $10/month
- **Bandwidth (1TB)**: $90/month
- **Backups**: $20/month
- **Total**: ~$190/month

### AI API Costs (at scale)
- **100 users**:
  - 20 Free users × 100K tokens = 2M tokens → $0.10 (Gemini Flash)
  - 60 Basic users × 2M tokens = 120M tokens → $7.20
  - 20 Premium users × 10M tokens = 200M tokens → $12
- **Total AI costs**: ~$20/month (10% of revenue)

### Revenue Projection
- 60 Basic ($9.99) + 20 Premium ($29.99) = **$1,199/month**
- **Gross Margin**: $1,199 - $190 - $20 - Stripe fees (2.9%) = ~$950/month

---

## Scalability Path

### Vertical Scaling (1K users)
- Upgrade VPS to 8 vCPU, 16GB RAM ($150/month)
- Add Redis Cluster for caching (3 nodes)
- Enable PostgreSQL connection pooling (PgBouncer)

### Horizontal Scaling (10K+ users)
- Load balancer (Nginx) → multiple API servers
- PostgreSQL read replicas (1 write, 2 read)
- CDN for extension assets (Cloudflare)
- Separate AI gateway service (dedicated server)

---

## Why This Stack?

### ✅ Strengths
1. **Performance**: Fastify + Redis caching = sub-100ms API responses
2. **Type Safety**: Full TypeScript stack (extension + backend)
3. **Developer Experience**: NestJS modular architecture, hot reload, Swagger docs
4. **Cost Effective**: Gemini Flash = 99% cheaper than GPT-4 (for free tier)
5. **Flexible AI**: Easy to add new models (Anthropic Claude, local models)
6. **Proven**: Better-auth (OAuth), Stripe (payments), fontkit (font decoding)
7. **Scalable**: Starts on single VPS, scales to Kubernetes later

### ⚠️ Trade-offs
1. **Learning Curve**: NestJS is opinionated (but reduces decision fatigue)
2. **Node.js**: Single-threaded (use worker threads for CPU-heavy tasks like font decoding)
3. **VPS Management**: Requires sysadmin skills (vs managed services like Vercel)

---

## Alternative Considered

### Python (FastAPI) Backend
- **Pros**: Better for ML/AI (if doing custom fine-tuning), mature ecosystem
- **Cons**: Slower than Node.js for I/O-heavy workloads, less suitable for real-time streaming

**Decision**: Node.js chosen for superior WebSocket/SSE performance and unified TypeScript stack.

---

## Next Steps

1. ✅ Research complete
2. 🔄 **Create detailed implementation plan** (phases, timelines, milestones)
3. ⏳ Setup project structure (monorepo: extension + backend)
4. ⏳ Implement Phase 1: Extension font decoding + basic UI
5. ⏳ Implement Phase 2: Backend auth + API
6. ⏳ Implement Phase 3: AI integration + payment
7. ⏳ Testing + deployment

---

**Document Version**: 1.0
**Last Updated**: 2025-11-12
**Status**: Pending user approval
