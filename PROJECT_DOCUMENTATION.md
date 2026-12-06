# Chess Wizards — Complete Technical Blueprint & Reverse-Engineered Documentation

> **Document Scope & Verification Notice:** This documentation was generated through a direct, read-only inspection of the actual source code, configuration files, Mongoose schemas, Express routes/controllers/middleware, React components/hooks/services, CLI scripts, and Node.js test suites in `D:\projects\chess-training`. Note that `README.md` contains outdated references (e.g., 1,131 puzzles, Lichess Cloud Evaluation) that do not match the current implementation (700 Woodpecker puzzles, strictly local Stockfish WASM/UCI analysis). Every claim below reflects the verified source code.

---

## 1. PROJECT OVERVIEW

### Executive Summary
**Chess Wizards** is a full-stack, local-first chess tactical training and post-game analysis web application. It combines two core workflows: (1) a **Woodpecker Method Tactical Trainer** built around a fixed 700-puzzle dataset with cycle-over-cycle speed-halving tracking, and (2) a **Local Stockfish Game Analysis Studio** that imports games from Chess.com, raw PGN text, or `.pgn` files, evaluates every move locally in a browser Web Worker using bundled Stockfish WASM/JS, classifies moves (`Brilliant`, `Great`, `Best`, `Excellent`, `Good`, `Book`, `Inaccuracy`, `Mistake`, `Missed Win`, `Blunder`), and optionally generates concise AI move commentary via Google Gemini. Persistence is dual-mode: anonymous or registered users can persist analyses, variations, and game history to **MongoDB**, while the application transparently falls back to browser **`localStorage`** when MongoDB or the backend API is unavailable.

### Detailed Breakdown
- **What is this project?** A full-stack JavaScript (ESM) web application (`chess-wizards` v1.0.0) with a React 18 SPA frontend and a Node.js/Express 5 + MongoDB/Mongoose backend.
- **What problem does it solve?**
  1. **Tactical Pattern Internalization:** Standard puzzle trainers serve random, disconnected puzzles. Chess Wizards enforces the *Woodpecker Method* (Axel Smith & Hans Tikkanen), requiring users to solve the exact same 700 curated puzzles repeatedly across cycles while halving their target completion window (`28 → 14 → 7 → 4 → 2 → 1` days).
  2. **Private, Zero-API-Cost Engine Review:** Commercial chess platforms gate deep move-by-move game reviews behind subscriptions and send PGNs to remote servers. Chess Wizards executes Stockfish 10 WASM/JS locally inside browser Web Workers, calculating expected-points loss, ACPL, accuracy, opening book detection, and MultiPV lines without transmitting PGNs to external chess engines.
- **Intended Users:** Chess players (beginner to advanced) practicing tactical pattern recognition via the Woodpecker Method and reviewing their Chess.com or OTB/PGN games.
- **Application Type:** Full-stack Single-Page Application (SPA) + REST API with local-first (`localStorage` + Web Worker) resilience.
- **Main Business Logic:**
  - **Woodpecker Cycle Engine (`frontend/src/services/storageService.js`, `trainingStatsService.js`, `achievementService.js`):** Auto-seeds a 700-puzzle course (`woodpeckerCourse.json`), tracks every puzzle attempt, computes daily streaks and solve times, enforces 700-puzzle completion per cycle, and calculates cycle-to-cycle speed improvements.
  - **Game Analysis & Move Classification (`frontend/src/services/gameAnalysisEngine.js`, `stockfishEngine.js`, `openingBookService.js`):** Evaluates positions via `StockfishPool`, normalizes all scores and forced mates to White's perspective, computes logistic expected points (`1 / (1 + exp(-0.0035 * cp))`), classifies moves via opening book lookup + tactical sacrifice/gap heuristics + expected-points loss thresholds, and generates move accuracy (`103.16 * exp(-4 * loss) - 3.17`).
  - **Session & Account Continuity (`backend/controllers/authController.js`, `sessionController.js`):** Guests receive an anonymous bearer token; if they later register or log in, `moveSessionDataToAccount()` transfers their anonymous `Analysis`, `Variation`, and `GameHistory` documents to their `User` account.

---

## 2. TECHNOLOGY STACK

### Frontend
| Category | Technology | Purpose & Usage | Dependent Modules |
| :--- | :--- | :--- | :--- |
| **Framework & Library** | React `18.3.1` (`react`, `react-dom`) | Component-based UI rendering & hooks | All `frontend/src/pages/**` & `frontend/src/components/**` |
| **Language** | JavaScript (ES2022+ Modules, JSX) | Application logic and UI components | Entire `frontend/src/` |
| **CSS Framework** | Tailwind CSS v4 (`tailwindcss`, `@tailwindcss/vite`) | Utility-first styling, glassmorphism theme, responsive grids | `frontend/vite.config.js`, `frontend/src/index.css`, `App.css` |
| **UI Component Libraries** | `react-chessboard` `4.7.2`, `lucide-react` `1.24.0` | Interactive chessboard (drag-and-drop, arrows, square styles) and vector icons | `InteractiveAnalysisBoard.jsx`, `TrainingWorkspace.jsx`, navigation & cards |
| **Chess Logic** | `chess.js` `1.4.0` | Legal move generation, FEN/PGN parsing, check/mate/stalemate detection | `gameAnalysisEngine.js`, `analysisVariation.js`, `TrainingWorkspace.jsx`, `useBoardInteraction.js` |
| **Chess Engine** | `stockfish.js` `10.0.2` + `frontend/public/stockfish.*` | Local UCI chess engine running in browser Web Workers (WASM + JS fallback) | `stockfishEngine.js`, `useAnalysisEngine.js`, `gameAnalysisEngine.js` |
| **Routing** | `react-router-dom` `^7.13.2` (installed in `package.json`) | Declarative SPA routing (`/`, `/woodpecker`, `/training`, `/analysis/:analysisId`, `/settings`, `/about`) | `frontend/src/main.jsx`, `DashboardLayout.jsx` |
| **State Management** | React `useState` / `useMemo` / `useCallback` + Custom Observer (`storage.subscribe`) | Component state + pub/sub synchronization with `localStorage` | `DashboardLayout.jsx`, `storageService.js`, `DashboardView.jsx`, `WoodpeckerView.jsx` |
| **HTTP Client** | Native Browser `fetch` API | REST calls to `/api/*` and fallback direct fetches to Chess.com public API | `authService.js`, `analysisRepository.js`, `gameHistoryRepository.js` |
| **Audio** | Native Web Audio API (`AudioContext`) | Offline synthesized sound effects (move, capture, check, success, error) | `frontend/src/services/audioService.js` |
| **Build Tool** | Vite `8.1.1` (`@vitejs/plugin-react`) | Dev server with `/api` proxy and production bundling to `frontend/dist` | `frontend/vite.config.js`, `package.json` |

### Backend
| Category | Technology | Purpose & Usage | Dependent Modules |
| :--- | :--- | :--- | :--- |
| **Runtime** | Node.js (ESM `"type": "module"`, verified on `v24.21.0`) | Server execution and native `node:crypto`, `node:test`, `fetch` | `backend/index.js`, `scripts/*.js`, `test/*.test.js` |
| **Framework** | Express `5.3.0` | HTTP server, routing, middleware pipeline, static SPA serving | `backend/app.js`, `backend/routes/*.js` |
| **API Architecture** | RESTful JSON API | Resource-oriented endpoints under `/api/*` | `backend/routes/*.js`, `backend/controllers/*.js` |
| **Authentication** | Custom Opaque Bearer Tokens (SHA-256 hashed) + `scrypt` password hashing | Anonymous session tokens (`randomBytes(32)`) and email/password accounts | `sessionToken.js`, `authService.js`, `sessionMiddleware.js`, `authController.js` |
| **Authorization** | Ownership scoping (`req.ownerId = session.userId \|\| session._id`) | Ensures users/sessions can only read/modify/delete their own records | `sessionMiddleware.js`, `analysisController.js`, `gameHistoryController.js` |
| **Middleware** | `helmet` `8.3.0`, `cors` `2.8.6`, `express-rate-limit` `8.7.1`, custom middlewares | CSP headers, optional CORS, rate limiting, DB readiness check, error handling | `backend/app.js`, `backend/middleware/*.js` |

### Database
| Category | Technology | Purpose & Usage | Evidence |
| :--- | :--- | :--- | :--- |
| **Database** | MongoDB | Document store for users, sessions, analyses, variations, and game history | `backend/index.js`, `.env.example` |
| **ODM / Driver** | Mongoose `9.11.4` | Schema definition, validation, indexing, TTL expiration, queries | `backend/models/*.js`, `backend/controllers/*.js` |
| **Connection Method** | `mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 })` | Non-blocking startup connection; falls back to `local-only` mode on failure | `backend/index.js` |
| **Client-Side Store** | Browser `localStorage` | Primary persistence for Woodpecker progress, settings, streaks, and offline fallback for analyses | `storageService.js`, `analysisRepository.js`, `authService.js` |

### Infrastructure & External Services
| Service / Tool | Purpose & Usage | Where Used |
| :--- | :--- | :--- |
| **Chess.com Public API (`api.chess.com`, `chess.com/callback`)** | Unauthenticated fetching of player game archives and live game PGNs | `backend/services/gameHistoryService.js`, `frontend/src/services/gameHistoryRepository.js` |
| **Google Gemini API (`generativelanguage.googleapis.com`)** | Optional generation of concise 1-sentence move commentary from Stockfish evidence | `backend/services/commentary.js` |
| **Environment Config (`dotenv` `18.0.9`)** | Loads `.env` from project root and `backend/` | `backend/index.js`, `frontend/vite.config.js` (`loadEnv`) |
| **Process Runner (`concurrently` `10.0.6`)** | Runs backend API and Vite dev server together via `npm run dev` | Root `package.json` |

---

## 3. COMPLETE DEPENDENCY ANALYSIS

All dependencies are declared in the root `D:\projects\chess-training\package.json`. (`frontend/package.json` and `backend/package.json` contain only scripts and metadata, with zero declared dependencies.)

### Production Dependencies (`dependencies`)
| Package | Declared Version | Type | Purpose | Where Used |
| :--- | :--- | :--- | :--- | :--- |
| `@mliebelt/pgn-parser` | `^1.4.19` | Direct | Parses multi-game PGNs with variation trees and comments into AST | `frontend/src/services/pgnImporter.js` (used by `scripts/import-pgn.js`) |
| `@tailwindcss/vite` | `^4.3.2` | Direct | Vite plugin for Tailwind CSS v4 compilation | `frontend/vite.config.js` |
| `chess.js` | `^1.4.0` | Direct | Chess rules engine, FEN/PGN validation, legal move generation | Backend (`validation.js`, `gameHistoryService.js`) & Frontend (`gameAnalysisEngine.js`, `TrainingWorkspace.jsx`, `useBoardInteraction.js`, etc.) |
| `cors` | `^2.8.6` | Direct | Express CORS middleware (enabled when `CORS_ORIGIN` env var is set) | `backend/app.js` |
| `dotenv` | `^18.0.9` | Direct | Loads `.env` environment variables into `process.env` | `backend/index.js` |
| `express` | `^5.3.0` | Direct | Web framework for REST API and static SPA serving | `backend/app.js`, `backend/routes/*.js` |
| `express-rate-limit` | `^8.7.1` | Direct | Rate limiting for sessions, auth, analysis writes, and coach endpoints | `backend/middleware/rateLimiterMiddleware.js` |
| `helmet` | `^8.3.0` | Direct | Sets HTTP security headers and strict CSP (`wasm-unsafe-eval`, `blob:` workers) | `backend/app.js` |
| `lucide-react` | `^1.24.0` | Direct | SVG icon library used across all views and modals | `frontend/src/components/**`, `frontend/src/pages/**` |
| `mongoose` | `^9.11.4` | Direct | MongoDB ODM for schemas, indexes, TTLs, and CRUD | `backend/index.js`, `backend/models/*.js`, `backend/middleware/databaseMiddleware.js`, `backend/controllers/gameHistoryController.js` |
| `react` | `18.3.1` | Direct | Core React UI library (pinned to 18.3.1 for `react-chessboard` compatibility) | `frontend/src/**/*.jsx` |
| `react-chessboard` | `4.7.2` | Direct | Interactive SVG/HTML chessboard component | `InteractiveAnalysisBoard.jsx`, `TrainingWorkspace.jsx` |
| `react-dom` | `18.3.1` | Direct | React DOM renderer | `frontend/src/main.jsx` |
| `react-router-dom` | `^7.13.2` | Direct | Client-side routing (`BrowserRouter`, `Routes`, `Route`, hooks) | `frontend/src/main.jsx`, `frontend/src/pages/dashboard/DashboardLayout.jsx` |
| `react-toastify` | `^11.1.0` | Direct | Toast notifications library | **Unused** — not imported anywhere in `frontend/`, `backend/`, or `scripts/` |
| `stockfish.js` | `^10.0.2` | Direct | Stockfish chess engine npm package (runtime worker loads copied assets from `frontend/public/`) | `frontend/public/stockfish.*` (runtime asset origin) |
| `tailwindcss` | `^4.3.2` | Direct | CSS utility framework | `frontend/src/index.css` |

### Development Dependencies (`devDependencies`)
| Package | Declared Version | Type | Purpose | Where Used |
| :--- | :--- | :--- | :--- | :--- |
| `@eslint/js` | `^10.0.1` | Dev | ESLint recommended JS ruleset | `eslint.config.js` |
| `@types/react` | `^19.2.17` | Dev | TypeScript definitions for React (IDE type hints) | Editor/IDE IntelliSense |
| `@types/react-dom` | `^19.2.3` | Dev | TypeScript definitions for React DOM | Editor/IDE IntelliSense |
| `@vitejs/plugin-react` | `^6.0.3` | Dev | Vite React Fast Refresh and JSX transform | `frontend/vite.config.js` |
| `concurrently` | `^10.0.6` | Dev | Runs `npm run server` and `npm run client` simultaneously | `package.json` (`dev`, `dev:all` scripts) |
| `eslint` | `^10.6.0` | Dev | JavaScript/JSX linter | `eslint.config.js`, `npm run lint` |
| `eslint-plugin-react-hooks` | `^7.1.1` | Dev | Enforces Rules of Hooks | `eslint.config.js` |
| `eslint-plugin-react-refresh` | `^0.5.3` | Dev | Validates Vite Fast Refresh component exports | `eslint.config.js` |
| `globals` | `^17.7.0` | Dev | Browser global definitions for ESLint | `eslint.config.js` |
| `vite` | `^8.1.1` | Dev | Frontend bundler and dev server | `package.json`, `frontend/vite.config.js` |

### Dependency Audit Findings
1. **Verified Unused Dependency:** `react-toastify` (`^11.1.0`) is present in `package.json` and `package-lock.json` but is never imported in any source file; components render custom inline toast banners instead.
2. **Version Mismatch in Type Definitions:** `@types/react` (`^19.2.17`) and `@types/react-dom` (`^19.2.3`) target React 19, while runtime `react` and `react-dom` are pinned to `18.3.1`.
3. **CLI-Only Frontend Service Dependency:** `@mliebelt/pgn-parser` is imported only by `frontend/src/services/pgnImporter.js`, which is executed by `scripts/import-pgn.js` (not imported by the active React UI).

---

## 4. COMPLETE PROJECT DIRECTORY STRUCTURE

```text
chess-training/
├── .env.example                        # Template for environment variables (PORT, MONGODB_URI, GEMINI_*)
├── eslint.config.js                    # Flat ESLint configuration for JS/JSX & React Hooks
├── package.json                        # Root workspace scripts, dependencies, and devDependencies
├── README.md                           # Legacy project README (partially outdated vs. current codebase)
├── backend/
│   ├── index.js                        # Server entrypoint: loads dotenv, starts Express, connects MongoDB
│   ├── app.js                          # Express app factory: Helmet CSP, CORS, JSON parser, mounts API & SPA fallback
│   ├── package.json                    # Backend package metadata (ESM type)
│   ├── controllers/                    # HTTP request handlers separated from route definitions
│   │   ├── analysisController.js       # CRUD for analyses, resume state, commentary persistence, variations
│   │   ├── authController.js           # User registration, login, /me check, session logout, data migration
│   │   ├── chessComController.js       # Public proxy handlers for Chess.com player games & single game lookup
│   │   ├── coachController.js          # Stateless AI commentary generation endpoint handler
│   │   ├── gameHistoryController.js    # Saved game history listing, PGN batch import, accuracy update, deletion
│   │   └── sessionController.js        # Anonymous bearer session creation
│   ├── middleware/                     # Express request pipeline middleware
│   │   ├── databaseMiddleware.js       # Returns 503 if mongoose.connection.readyState !== 1
│   │   ├── errorMiddleware.js          # 404 handler and centralized error-to-HTTP-status mapper
│   │   ├── rateLimiterMiddleware.js    # express-rate-limit policies (session, auth, writes, coach)
│   │   └── sessionMiddleware.js        # Validates Bearer token and sets req.anonymousSession & req.ownerId
│   ├── models/                         # Mongoose schemas
│   │   ├── Analysis.js                 # Saved PGN, headers, Stockfish report, Gemini commentary, selectedPly
│   │   ├── AnonymousSession.js         # SHA-256 tokenHash, optional userId ref, TTL expiresAt index
│   │   ├── GameHistory.js              # Deduplicated saved games (upload/paste/chess.com) with accuracy
│   │   ├── User.js                     # Email, scrypt passwordHash (select: false), optional chessComUsername
│   │   └── Variation.js                # Exploratory variation branches tied to an Analysis and sessionId
│   ├── routes/                         # Express Router definitions
│   │   ├── analysisRoutes.js           # /api/analyses/*
│   │   ├── authRoutes.js               # /api/auth/*
│   │   ├── chessComRoutes.js           # /api/chesscom/*
│   │   ├── coachRoutes.js              # /api/coach/*
│   │   ├── gameHistoryRoutes.js        # /api/history/*
│   │   └── sessionRoutes.js            # /api/sessions/*
│   └── services/                       # Backend domain & integration services
│       ├── authService.js              # scrypt password hashing and timingSafeEqual verification
│       ├── commentary.js               # Gemini API client, prompt construction, JSON validation, LRU-style Map cache
│       ├── gameHistoryService.js       # PGN splitting/parsing, SHA-256 fingerprinting, Chess.com API client, bulk insert
│       ├── sessionToken.js             # Opaque token generation, SHA-256 hashing, session lookup/deletion
│       └── validation.js               # PGN, FEN, Stockfish report, variation, and resume state validators
├── frontend/
│   ├── index.html                      # SPA HTML entry point
│   ├── package.json                    # Frontend script delegator
│   ├── vite.config.js                  # Vite + React + Tailwind v4 config with /api proxy
│   ├── public/                         # Static assets served at site root
│   │   ├── favicon.svg / icons.svg     # App icons
│   │   ├── stockfish.js                # Standard JS Stockfish fallback worker
│   │   ├── stockfish.wasm              # Stockfish WebAssembly binary
│   │   └── stockfish.wasm.js           # Stockfish WASM Web Worker loader
│   └── src/
│       ├── main.jsx                    # Mounts React root wrapped in <BrowserRouter>
│       ├── App.jsx                     # Root component rendering <DashboardLayout />
│       ├── App.css / index.css         # Tailwind v4 imports, custom dark glassmorphism classes, animations
│       ├── data/
│       │   ├── woodpeckerCourse.json   # Pre-generated 700-puzzle Woodpecker course JSON
│       │   └── woodpeckerPuzzles.js    # Source 700 puzzle dataset array
│       ├── resources/
│       │   ├── openings.json           # WintrChess-style piece-placement opening dictionary
│       │   └── openingsData.js         # Re-export wrapper for openings.json
│       ├── pages/                      # Route-level page wrappers & shell layout
│       │   ├── about/AboutPage.jsx
│       │   ├── dashboard/
│       │   │   ├── DashboardLayout.jsx # Main shell, React Router <Routes>, auth & training context state
│       │   │   ├── MobileNav.jsx       # Responsive mobile header & drawer
│       │   │   ├── SidebarNav.jsx      # Desktop vertical sidebar navigation & streak summary
│       │   │   ├── UserAccountCard.jsx # Sign in / Sign out / User email display card
│       │   │   └── navigationConstants.js # NAV_ITEMS & TAB_PATHS
│       │   ├── gameanalysis/GameAnalysisPage.jsx
│       │   ├── home/HomePage.jsx
│       │   ├── setting/SettingPage.jsx
│       │   └── woodpecker/WoodpeckerPage.jsx
│       ├── components/
│       │   ├── about/AboutAppView.jsx
│       │   ├── analysis/
│       │   │   ├── GameAnalysisView.jsx        # Game import tabs (Chess.com, Paste, Upload) & analysis orchestration
│       │   │   ├── ChessComImportPanel.jsx     # Chess.com username/archive/URL search & game list
│       │   │   ├── PgnPastePanel.jsx           # Raw PGN textarea + Kasparov/Morphy sample buttons
│       │   │   ├── PgnUploadPanel.jsx          # Local .pgn file selector
│       │   │   ├── InteractiveAnalysisBoard.jsx # Main analysis board coordinator
│       │   │   ├── board/                      # 9 modular board UI subcomponents
│       │   │   └── hooks/                      # useAnalysisEngine.js, useBoardInteraction.js
│       │   ├── dashboard/                      # DashboardHero, DashboardStatsGrid, DashboardQuickActions, DashboardView
│       │   ├── layout/AccountModal.jsx         # Login / Register modal dialog
│       │   ├── settings/SettingsView.jsx       # Board themes, audio, daily goal, JSON backup/restore
│       │   ├── training/TrainingWorkspace.jsx  # Interactive Woodpecker puzzle solving board
│       │   └── woodpecker/                     # WoodpeckerView, ActiveCard, CycleHistory, CreateModal, GuideModal
│       └── services/
│           ├── achievementService.js           # 9 achievement definitions & unlock evaluator
│           ├── analysisRepository.js           # Hybrid MongoDB API + localStorage persistence for analyses
│           ├── analysisVariation.js            # Variation tree state helpers & SAN/UCI line extraction
│           ├── audioService.js                 # Web Audio API synthesizer
│           ├── authService.js                  # Frontend auth API client & token storage
│           ├── courseSchema.js                 # Course/Chapter/Lesson schema templates & normalizer
│           ├── gameAnalysisEngine.js           # StockfishPool runner, minimax fallback, EP/ACPL/accuracy & move classifier
│           ├── gameHistoryRepository.js        # Chess.com & /api/history client with direct browser fallback
│           ├── moveCommentary.js               # Candidate selection rules & verified engine-only fallback text
│           ├── openingBookService.js           # ECO opening lookup & book move detection (first 24 plies)
│           ├── pgnImporter.js                  # Multi-game PGN-to-Course JSON converter (used by CLI)
│           ├── stockfishEngine.js              # StockfishEngine & StockfishPool Web Worker wrappers
│           ├── storageService.js               # Versioned localStorage manager + pub/sub
│           ├── trainingStatsService.js         # Daily activity map, streaks, overall stats, cycle comparison
│           └── woodpeckerMigration.js          # Converts woodpeckerPuzzles.js to 700-puzzle Course JSON
├── scripts/
│   ├── import-pgn.js                   # CLI tool: `npm run import:pgn`
│   └── migrate-woodpecker.js           # CLI tool: `npm run migrate:woodpecker`
└── test/
    ├── moveClassification.test.js      # 15 regression tests for evaluation math & move classification
    └── woodpecker700.test.js           # 3 tests for 700-puzzle dataset & StorageService cycle logic
```

---

## 5. COMPLETE APPLICATION FEATURES

### Module 1: Dashboard & Progress Tracking
- **Overview Dashboard (`DashboardView.jsx`, `DashboardHero.jsx`, `DashboardStatsGrid.jsx`, `DashboardQuickActions.jsx`)** — **Fully Implemented**:
  - Displays current day streak, today's solved puzzle count vs. daily goal, overall accuracy, total training time, and active Woodpecker cycle progress.
  - Provides one-click "Resume Training" targeting the next unsolved puzzle in the active cycle (or first unsolved puzzle in the course).

### Module 2: Woodpecker Method Tactical Trainer
- **700-Puzzle Fixed Regimen (`WoodpeckerView.jsx`, `WoodpeckerActiveCard.jsx`, `WoodpeckerCycleHistory.jsx`, `storageService.js`)** — **Fully Implemented**:
  - Auto-initializes `Cycle 1` with all 700 puzzles from `woodpeckerCourse.json` (28-day target, ~25 puzzles/day).
  - Enforces solving all 700 puzzles per cycle; tracks solved count, accuracy, total time, average time per puzzle, and speed change % across cycles.
  - Supports creating new cycles (`WoodpeckerCreateModal.jsx`), starting the next cycle with automatic halving of target days (`Math.max(1, Math.round(curDays / 2))`), switching active cycles, deleting cycles, and reading the method guide (`WoodpeckerGuideModal.jsx`).
- **Interactive Training Workspace (`TrainingWorkspace.jsx`)** — **Fully Implemented**:
  - Renders `react-chessboard` with both drag-and-drop and click-to-move (with legal move dot indicators).
  - Highlights opponent's pre-move (`lesson.metadata.preMove`), auto-plays opponent responses after 600ms, supports step-by-step solution reveal, square-highlighted hints, board flip (`F`), reset (`R`), and keyboard navigation (`←`, `→`, `Space`).
  - Records attempts to `storageService.js`, plays Web Audio API effects, evaluates achievements (`achievementService.js`), and auto-advances when enabled.

### Module 3: Local Stockfish Game Analysis Studio
- **Game Import (`GameAnalysisView.jsx`, `ChessComImportPanel.jsx`, `PgnPastePanel.jsx`, `PgnUploadPanel.jsx`)** — **Fully Implemented (with minor persistence caveat)**:
  - **Chess.com Import:** Fetches recent games (with archive month selector, format filter `all/rapid/blitz/bullet/daily`, opponent search, and load-more pagination) or a single game by URL/numeric ID via `/api/chesscom/*` with automatic direct browser fallback.
  - **Paste PGN & Sample Games:** Accepts arbitrary PGN text and provides two master samples (Kasparov vs. Topalov 1999, Morphy Opera Game 1858).
  - **Upload PGN:** Reads `.pgn`/text files client-side via `FileReader` and runs analysis immediately.
- **Local Engine Evaluation & Move Classification (`gameAnalysisEngine.js`, `stockfishEngine.js`, `openingBookService.js`)** — **Fully Implemented**:
  - Runs `StockfishPool` (depth 16, 1 thread, 16 MB hash, MultiPV 2) locally in browser Web Workers (`stockfish.wasm.js` / `stockfish.js`), with a deterministic depth-2 minimax fallback when Web Workers are unavailable (e.g., Node.js test runner).
  - Normalizes all centipawn and mate scores to White's perspective; computes expected points loss, ACPL, accuracy, and 10 move classifications.
- **Interactive Analysis Board (`InteractiveAnalysisBoard.jsx`, `board/*`, `hooks/*`)** — **Fully Implemented**:
  - Synchronized vertical evaluation bar (`AnalysisEvalBar`), clickable SVG evaluation graph with critical-move dots (`AnalysisEvalGraph`), White/Black accuracy & classification breakdown (`AnalysisReportSummary`), MultiPV engine lines with freeze-and-step subline exploration (`AnalysisEngineLines`), move list with exploratory branching (`AnalysisMoveList`), best-move arrow, keyboard navigation (`←`, `→`, `Home`, `End`, `F`), and PGN/FEN clipboard sharing.
- **AI Coach Move Commentary (`backend/services/commentary.js`, `moveCommentary.js`)** — **Fully Implemented (Optional Server Feature)**:
  - Selects up to 18 critical moves (blunders, missed wins, mistakes, hanging pieces, brilliant/great moves, defended checks).
  - Immediately displays verified engine-only fallback commentary client-side; if `GEMINI_API_KEY` and `GEMINI_MODEL` are configured on the backend, upgrades commentary via `/api/coach/commentary` or `/api/analyses/:id/commentary`.

### Module 4: User Accounts, Settings & Data Portability
- **Anonymous & Registered Accounts (`AccountModal.jsx`, `authService.js`, `authController.js`)** — **Fully Implemented (Requires MongoDB)**:
  - Auto-provisions an anonymous bearer session on first API interaction; allows upgrading via Registration or Login, migrating anonymous `Analysis`, `Variation`, and `GameHistory` records to the user account.
- **Settings & Backup (`SettingsView.jsx`)** — **Fully Implemented**:
  - Configures 5 board themes, audio toggle/volume, auto-advance toggle, daily puzzle goal (5–100), full JSON backup export/restore, and full data reset.

### Feature Completeness & Partially Wired Endpoints
- **Backend Game History Library (`/api/history/*`):** Backend endpoints (`GET /api/history`, `POST /api/history/import/pgn`, `PATCH /api/history/:id/accuracy`, `DELETE /api/history/:id`) and frontend repository helpers (`gameHistoryRepository.js`) are **fully implemented**, **except** there is no dedicated Game History Library UI view in the current frontend navigation—only `?historyId=...` loading and `updateGameAccuracy` inside `GameAnalysisView.jsx` are wired.
- **Auto-Saving New Analyses:** In `GameAnalysisView.jsx` (line 249), `createAnalysis()` is wrapped in `if (analysisId)`, meaning analyses started fresh at `/analysis` (where `analysisId` is `null`) run and render locally in React state without automatically calling `POST /api/analyses` to persist to MongoDB/localStorage.

---

## 6. COMPLETE DATABASE DOCUMENTATION

The backend uses **MongoDB** via **Mongoose 9.11.4**. All schemas are defined in `backend/models/`. *(Note: No live MongoDB instance was inspected; all definitions below are verified directly from Mongoose schema source files.)*

### Collection 1: `users` (`backend/models/User.js`)
| Field | Data Type | Required | Default | Constraints / Indexes | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Auto | Primary Key | Unique user identifier |
| `email` | `String` | Yes | — | `unique: true`, `lowercase: true`, `trim: true`, `maxlength: 254` | User login email |
| `passwordHash` | `String` | Yes | — | `select: false` | Salted `scrypt` hash (`salt:hexKey`) |
| `chessComUsername` | `String` | No | `''` | `trim: true`, `maxlength: 50` | Optional saved Chess.com handle |
| `createdAt` / `updatedAt` | `Date` | Auto | Auto | `timestamps: true` | Audit timestamps |

### Collection 2: `anonymoussessions` (`backend/models/AnonymousSession.js`)
| Field | Data Type | Required | Default | Constraints / Indexes | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Auto | Primary Key | Session document ID (used as `ownerId` for guests) |
| `tokenHash` | `String` | Yes | — | `unique: true`, `index: true` | SHA-256 hex digest of bearer token |
| `userId` | `ObjectId` | No | `null` | `ref: 'User'`, `index: true` | Linked `User._id` after login/register |
| `expiresAt` | `Date` | Yes | Now + 365d | `index: { expires: 0 }` (TTL index) | MongoDB auto-deletes expired sessions |
| `createdAt` / `updatedAt` | `Date` | Auto | Auto | `timestamps: true` | Audit timestamps |

### Collection 3: `analyses` (`backend/models/Analysis.js`)
| Field | Data Type | Required | Default | Constraints / Indexes | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Auto | Primary Key | Analysis identifier (used in `/analysis/:analysisId`) |
| `sessionId` | `ObjectId` | Yes | — | `ref: 'AnonymousSession'`, `index: true` | Owner ID (`User._id` or `AnonymousSession._id`) |
| `title` | `String` | Yes | — | `maxlength: 160` | Display title |
| `sourcePgn` | `String` | Yes | — | `maxlength: 1,000,000` | Raw PGN string |
| `headers` | `Mixed` | No | `{}` | — | Parsed PGN tag headers |
| `report` | `Mixed` | No | `null` | `minimize: false` | Full Stockfish evaluation report & `positions` array |
| `commentary` | `[Mixed]` | No | `[]` | — | Cached Gemini commentary entries |
| `selectedPly` | `Number` | No | `0` | `min: 0` | Saved resume ply cursor |
| `schemaVersion` | `Number` | No | `1` | — | Schema version |
| `createdAt` / `updatedAt` | `Date` | Auto | Auto | Compound index `{ sessionId: 1, updatedAt: -1 }` | Audit timestamps |

### Collection 4: `variations` (`backend/models/Variation.js`)
| Field | Data Type | Required | Default | Constraints / Indexes | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Auto | Primary Key | Variation document ID |
| `sessionId` | `ObjectId` | Yes | — | `ref: 'AnonymousSession'`, `index: true` | Owner ID (`User._id` or `AnonymousSession._id`) |
| `analysisId` | `ObjectId` | Yes | — | `ref: 'Analysis'`, `index: true` | Parent analysis reference |
| `branchId` | `String` | Yes | — | `maxlength: 80`; unique with `analysisId` | Branch key (e.g., `'active'`) |
| `rootFen` | `String` | Yes | — | `maxlength: 120` | Starting FEN of the variation |
| `originalPly` | `Number` | Yes | — | `min: 0` | Mainline ply where branch originated |
| `moves` | `[String]` | Yes | `[]` | — | Array of UCI move strings |
| `cursor` | `Number` | Yes | — | `min: 0` | Current ply index within variation |
| `createdAt` / `updatedAt` | `Date` | Auto | Auto | `timestamps: true` | Audit timestamps |

### Collection 5: `gamehistories` (`backend/models/GameHistory.js`)
| Field | Data Type | Required | Default | Constraints / Indexes | Description |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | Auto | Auto | Primary Key | History record ID |
| `userId` | `ObjectId` | Yes | — | `ref: 'AnonymousSession'`, `index: true` | Owner ID (`User._id` or `AnonymousSession._id`) |
| `source` | `String` | Yes | `'paste'` | Enum: `['upload', 'paste', 'chess.com']` | Import origin |
| `externalId` | `String` | No | `null` | `trim: true`, `maxlength: 255` | Chess.com game URL if applicable |
| `fingerprint` | `String` | Yes | — | `maxlength: 128`; unique with `userId` | Deduplication key (`chesscom:<id>` or `pgn:<sha256>`) |
| `game` | Embedded `gameMetadataSchema` | Yes | `{}` | `_id: false` | `{ white, black, whiteElo, blackElo, result, date, timeControl, opening, eco }` |
| `pgn` | `String` | Yes | — | `maxlength: 1,000,000` | Validated PGN string |
| `accuracy` | Embedded `accuracySchema` | No | `null` | `_id: false`, `min: 0, max: 100` | `{ white: Number\|null, black: Number\|null }` |
| `createdAt` / `updatedAt` | `Date` | Auto | Auto | Indexes: `(userId, createdAt: -1)`, `(userId, game.white)`, `(userId, game.black)`, `(userId, game.result)` | Audit timestamps |

### Collection Relationship Diagram
```mermaid
erDiagram
    User ||--o{ AnonymousSession : "authenticates (userId)"
    AnonymousSession ||--o{ Analysis : "owns (sessionId / ownerId)"
    AnonymousSession ||--o{ GameHistory : "owns (userId / ownerId)"
    Analysis ||--o{ Variation : "has branches (analysisId)"
    AnonymousSession ||--o{ Variation : "owns (sessionId / ownerId)"
```

### Cascading & Connection Behavior
- **Connection:** `backend/index.js` connects to `MONGODB_URI` with a 10s selection timeout. If `MONGODB_URI` is unset or connection fails, the server remains online in `local-only` mode and `requireDatabase` returns `503` on DB-backed routes.
- **Cascading Delete:** `DELETE /api/analyses/:analysisId` explicitly deletes associated `Variation` documents via `Variation.deleteMany({ analysisId, sessionId: req.ownerId })`.

---

## 7. COMPLETE API DOCUMENTATION

All backend routes are mounted in `backend/app.js`.

| Method | Endpoint | Purpose | Auth / Middleware | Controller |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | API, MongoDB, and Gemini coach status | Public | Inline in `app.js` |
| `POST` | `/api/sessions` | Create anonymous bearer session | Public + `requireDatabase` + `sessionLimiter` | `sessionController.createSession` |
| `POST` | `/api/auth/register` | Register user & migrate guest data | Public (optional Bearer) + `requireDatabase` + `authLimiter` | `authController.register` |
| `POST` | `/api/auth/login` | Login user & migrate guest data | Public (optional Bearer) + `requireDatabase` + `authLimiter` | `authController.login` |
| `GET` | `/api/auth/me` | Get authenticated user profile | Optional Bearer + `requireDatabase` + `authLimiter` | `authController.getCurrentUser` |
| `DELETE` | `/api/auth/session` | Revoke current session (logout) | Bearer token + `requireDatabase` + `authLimiter` | `authController.deleteCurrentSession` |
| `POST` | `/api/analyses` | Save new PGN & Stockfish report | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.createAnalysis` |
| `GET` | `/api/analyses` | List up to 100 saved analyses | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.listAnalyses` |
| `GET` | `/api/analyses/:analysisId` | Load analysis + variations | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.getAnalysisById` |
| `POST` | `/api/analyses/:analysisId/commentary` | Generate & save Gemini commentary | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.generateCommentary` |
| `PATCH` | `/api/analyses/:analysisId` | Update `selectedPly` resume state | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.updateAnalysisResume` |
| `DELETE` | `/api/analyses/:analysisId` | Delete analysis & its variations | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.deleteAnalysis` |
| `GET` | `/api/analyses/:analysisId/variations` | List saved variations for analysis | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.listVariations` |
| `POST` | `/api/analyses/:analysisId/variations` | Upsert variation branch (max 100) | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `analysisController.saveVariation` |
| `POST` | `/api/coach/commentary` | Stateless Gemini move commentary | Public + `coachLimiter` | `coachController.getCommentary` |
| `GET` | `/api/history/chesscom/recent` | Fetch 10 recent Chess.com games | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `gameHistoryController.getRecentChessCom` |
| `GET` | `/api/history` | Paginated, filtered saved games | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `gameHistoryController.listSavedGames` |
| `GET` | `/api/history/:id` | Get single saved game by ID | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `gameHistoryController.getGameById` |
| `POST` | `/api/history/import/pgn` | Batch import & deduplicate PGNs | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `gameHistoryController.importPgnGames` |
| `PATCH` | `/api/history/:id/accuracy` | Save White/Black accuracy scores | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `gameHistoryController.updateAccuracy` |
| `DELETE` | `/api/history/:id` | Delete saved game | `requireDatabase` + `requireSession` + `analysisWriteLimiter` | `gameHistoryController.deleteGame` |
| `GET` | `/api/chesscom/user/:username/games` | Public Chess.com games & archives | Public | `chessComController.getUserGames` |
| `GET` | `/api/chesscom/game` | Public Chess.com single game lookup | Public | `chessComController.getGameByIdOrUrl` |

### Key Endpoint Payloads
- **`GET /api/health`** → `200 OK`:
  ```json
  {
    "status": "available",
    "api": { "available": true },
    "database": { "configured": true, "connected": true, "state": "connected" },
    "persistence": "mongodb",
    "coach": { "configured": false, "modelConfigured": false }
  }
  ```
- **`POST /api/sessions`** → `201 Created`:
  `{ "token": "<base64url-43-chars>", "session": { "id": "<objectId>", "expiresAt": "2027-..." } }`
- **`POST /api/auth/register`** (Body: `{ "email": "...", "password": "...", "chessComUsername": "..." }`) → `201 Created`:
  `{ "token": "...", "user": { "id": "...", "email": "...", "chessComUsername": "..." } }`
- **`POST /api/analyses`** (Body: `{ "pgn": "...", "title": "...", "report": { "positions": [...] }, "selectedPly": 0 }`) → `201 Created` (`{ "analysis": { ... } }`). Validated via `validatePgn()` and `validateReport()` (verifies every position FEN replays cleanly against PGN moves and is `<= 2.5 MB`).
- **`GET /api/chesscom/user/:username/games?limit=20&archive=...`** → `200 OK`:
  `{ "username": "...", "games": [...], "archives": [{ "url": "...", "year": "2026", "month": "11", "label": "November 2026" }] }`

---

## 8. COMPLETE SYSTEM ARCHITECTURE

The system follows a **Modular Layered Monolith (Backend)** paired with a **Local-First Component-Based SPA (Frontend)**.

```mermaid
flowchart LR
    User((User Browser)) --> FE[React 18 SPA + React Router]
    FE --> LS[(Browser localStorage)]
    FE --> SF[Stockfish WASM Web Workers]
    FE --> Audio[Web Audio API]
    FE -- "/api/* (Vite Proxy in Dev)" --> Express[Express 5 Server]
    FE -- "Fallback if API down" --> ChessCom[Chess.com Public API]

    subgraph Backend Layers
        Express --> MW[Helmet / CORS / RateLimit / DB & Session Middleware]
        MW --> Routes[Express Routers]
        Routes --> Controllers[Controllers]
        Controllers --> Services[Services & Validators]
        Services --> Models[Mongoose Models]
    end

    Models --> Mongo[(MongoDB)]
    Services --> ChessCom
    Services --> Gemini[Google Gemini API]
```

### Design Patterns Observed
- **Repository Pattern with Offline Fallback:** `analysisRepository.js` writes to `localStorage` first, then syncs to `/api/analyses` if MongoDB/backend is reachable.
- **Observer Pattern:** `StorageService` maintains a `Set` of subscribers (`storage.subscribe`) so React views (`DashboardLayout`, `DashboardView`, `WoodpeckerView`) re-render automatically on `localStorage` mutations.
- **Worker Pool Pattern:** `StockfishPool` manages queued analysis requests across `StockfishEngine` Web Worker instances with `AbortSignal` cancellation.
- **Controller-Service-Model Separation:** Express routes delegate to controllers, which call pure validation/domain services and Mongoose models.

---

## 9. COMPLETE SYSTEM EXECUTION FLOW

### 1. Application Startup
- **Backend (`backend/index.js`):** Loads `.env` from project root and `backend/`, creates Express app via `createApp()`, binds HTTP listener to `HOST:PORT` (`127.0.0.1:3001`), and initiates non-blocking `mongoose.connect()`.
- **Frontend (`frontend/src/main.jsx` → `App.jsx` → `DashboardLayout.jsx`):** Importing `storageService.js` triggers `storage.ensureInitialized()`, seeding `woodpeckerCourse.json` (700 puzzles) and `Cycle 1` into `localStorage` if absent. `DashboardLayout` mounts `<Routes>` and calls `getCurrentUser()` if a session token exists.

### 2. Game Analysis Request Lifecycle
```mermaid
sequenceDiagram
    actor U as User
    participant GAV as GameAnalysisView
    participant GHR as gameHistoryRepository
    participant API as Backend /api/chesscom
    participant SFE as StockfishPool (Web Worker)
    participant IAB as InteractiveAnalysisBoard
    participant Coach as /api/coach/commentary

    U->>GAV: Selects Chess.com game or pastes PGN
    GAV->>GAV: createAnalysisPreview(pgn)
    GAV->>SFE: analyzePgnGame(pgn, onProgress)
    loop Every distinct FEN in game
        SFE->>SFE: Search depth 16, MultiPV 2
        SFE-->>GAV: Progress % & interim report
    end
    GAV->>GAV: selectCommentaryCandidates() + createCommentaryFallback()
    GAV->>Coach: generateAnalysisCommentary(analysisId, pgn, result)
    Coach-->>GAV: Gemini 1-sentence explanations (or 503 if unconfigured)
    GAV->>IAB: Renders board, eval bar, graph, & move table
```

### 3. Authentication & Guest Migration Flow
```mermaid
sequenceDiagram
    actor U as Guest User
    participant AM as AccountModal
    participant AS as frontend/authService
    participant AC as authController
    participant DB as MongoDB

    U->>AM: Submits Register / Login form
    AM->>AS: registerAccount() / loginAccount()
    AS->>API: ensureSessionToken() -> POST /api/sessions (if no token)
    AS->>AC: POST /api/auth/register (Bearer <guestToken>)
    AC->>DB: Create/Verify User (scrypt hash)
    alt Existing anonymous session without userId
        AC->>DB: Update Analysis, Variation, GameHistory ownerId -> user._id
        AC->>DB: Set session.userId = user._id
    else New session needed
        AC->>DB: createAnonymousSession(user._id)
    end
    AC-->>AS: 200/201 { token, user }
    AS->>AS: Store token in localStorage & update UI state
```

---

## 10. FRONTEND ARCHITECTURE

- **Entry Point:** `frontend/src/main.jsx` wraps `<App />` in `<BrowserRouter>`.
- **Root Shell:** `App.jsx` renders `<DashboardLayout />`.
- **Routing (`DashboardLayout.jsx`):** Uses React Router v7 `<Routes>`:
  - `/` (aliases `/home`, `/dashboard`) → `HomePage` → `DashboardView`
  - `/woodpecker` → `WoodpeckerPage` (`isTraining={false}`) → `WoodpeckerView`
  - `/training` → `WoodpeckerPage` (`isTraining={true}`) → `TrainingWorkspace`
  - `/analysis` and `/analysis/:analysisId` (aliases `/gameanalysis`, `/history`) → `AnalysisRouteWrapper` → `GameAnalysisPage` → `GameAnalysisView`
  - `/settings` (alias `/setting`) → `SettingPage` → `SettingsView`
  - `/about` → `AboutPage` → `AboutAppView`
  - `*` → `NotFoundRouteWrapper`
- **Component Hierarchy (Analysis Board):**
  `GameAnalysisView` → `InteractiveAnalysisBoard` → (`AnalysisPlayerCard`, `AnalysisEvalBar`, `Chessboard`, `AnalysisSettingsModal`, `AnalysisCoachBanner`, `AnalysisEvalGraph`, `AnalysisReportSummary`, `AnalysisEngineLines`, `AnalysisMoveList`) powered by `useAnalysisEngine` and `useBoardInteraction`.
- **State & Persistence:** No Redux or Zustand; state lives in React hooks backed by `storageService.js` (`localStorage` + pub/sub) and `analysisRepository.js`.

---

## 11. BACKEND ARCHITECTURE

- **Entry Point:** `backend/index.js` initializes environment, Express listener, MongoDB connection, and `SIGINT`/`SIGTERM` graceful shutdown.
- **App Composition (`backend/app.js`):**
  1. Disables `x-powered-by`.
  2. Applies `helmet` with CSP allowing `'wasm-unsafe-eval'` and `blob:` workers for Stockfish WASM.
  3. Conditionally enables `cors` if `CORS_ORIGIN` is set.
  4. Parses JSON bodies up to `4mb` (`strict: true`).
  5. Mounts `/api/health`, `/api/sessions`, `/api/auth`, `/api/analyses`, `/api/history`, `/api/coach`, `/api/chesscom`.
  6. Serves static files from `frontend/dist` (or `dist`) and falls back non-`/api/` GETs to `index.html` for SPA routing.
  7. Attaches `notFoundHandler` and `errorHandler`.

---

## 12. AUTHENTICATION & SECURITY AUDIT

| Finding | Severity | Evidence & Details |
| :--- | :--- | :--- |
| **Password Hashing (`scrypt` + `timingSafeEqual`)** | Good Practice (No Issue) | `backend/services/authService.js`: Uses 16-byte random salt, 64-byte `scrypt` key derivation, and constant-time `timingSafeEqual`. `passwordHash` has `select: false` on `User` schema. |
| **Opaque Session Tokens (Hashed at Rest)** | Good Practice (No Issue) | `backend/services/sessionToken.js`: Generates 32 random bytes (`base64url`), stores only SHA-256 `tokenHash` in MongoDB with a 365-day TTL index. |
| **Bearer Token Stored in `localStorage`** | **Medium** | `authService.js` & `analysisRepository.js` store `chess_analysis_v2_session` in `localStorage`. Any XSS vulnerability could read the bearer token (mitigated partially by Helmet CSP without `'unsafe-inline'` for scripts). |
| **Rate Limiting** | Good Practice (No Issue) | `rateLimiterMiddleware.js`: Sessions (10/hr), Auth (20/15m), Coach (20/hr in `coachRoutes` or `coachLimiter` 30/15m), Writes (1000/15m). |
| **NoSQL Query & Input Validation** | Good Practice (No Issue) | `gameHistoryController.js` escapes regex characters before constructing `RegExp` for search (`term.replace(/[.*+?^${}()\|[\]\\]/g, '\\$&')`) and validates `ObjectId` format. `validation.js` replays every PGN move and FEN via `chess.js`. |
| **CORS Configuration** | Informational | `backend/app.js`: CORS middleware is only mounted when `CORS_ORIGIN` is configured; same-origin requests are used by default. |
| **Unauthenticated Chess.com Proxy & Stateless Coach** | **Low** | `/api/chesscom/*` has no rate limiter (unlike `/api/coach/commentary`), which could allow a caller to trigger outbound requests to Chess.com through the server. `/api/coach/commentary` is public (rate-limited to 30/15m) and can consume server `GEMINI_API_KEY` quota without a session token. |
| **Browser `confirm()` / `alert()` Dialogs** | Low / UX | `WoodpeckerView.jsx` and `SettingsView.jsx` use native `confirm()` / `alert()`. |

*(Note: `.env` was NOT printed or exposed; only variable names from `.env.example` and code references are documented.)*

---

## 13. ENVIRONMENT CONFIGURATION

Verified from `.env.example`, `backend/index.js`, `backend/app.js`, `backend/services/commentary.js`, `frontend/vite.config.js`, and frontend services:

| Variable | Purpose | Required | Used In |
| :--- | :--- | :--- | :--- |
| `PORT` | Backend HTTP port (default `3001`) | No | `backend/index.js`, `frontend/vite.config.js` |
| `HOST` | Backend bind address (default `127.0.0.1`) | No | `backend/index.js` |
| `MONGODB_URI` | MongoDB connection string (falls back to `local-only` if missing) | No (Required for DB persistence) | `backend/index.js`, `backend/app.js` (`/api/health`) |
| `GEMINI_API_KEY` | Google Gemini API key for AI move commentary | No (Coach returns 503 if unset) | `backend/services/commentary.js`, `backend/app.js` |
| `GEMINI_MODEL` | Gemini model ID (e.g., `gemini-2.0-flash`) | No | `backend/services/commentary.js`, `backend/app.js` |
| `CORS_ORIGIN` | Comma-separated allowed origins if frontend is hosted separately | No | `backend/app.js` |
| `VITE_API_PROXY_TARGET` | Overrides Vite dev proxy target for `/api` | No | `frontend/vite.config.js` |
| `VITE_API_PORT` | Alternative port for Vite dev proxy target | No | `frontend/vite.config.js` |
| `VITE_API_BASE_URL` | Frontend API base path override (defaults to `/api`) | No | `authService.js`, `analysisRepository.js`, `gameHistoryRepository.js` |

---

## 14. ERROR HANDLING & VALIDATION

- **Backend Global Error Middleware (`backend/middleware/errorMiddleware.js`):** Maps `error.status` (400–599), `entity.too.large` (413), `entity.parse.failed` (400), Mongoose `ValidationError`/`CastError` (400), and domain validation messages matching `/PGN|FEN|Report|Variation|Selected ply|Question|UCI move/` (400). Unexpected errors return generic `500` without stack traces.
- **Backend Input Validation (`backend/services/validation.js`):** Enforces `MAX_PGN_LENGTH` (1 MB), `MAX_MOVES` (20,000), `MAX_REPORT_BYTES` (2.5 MB), `MAX_VARIATIONS` (100), strict FEN round-trip validation, and UCI move legality against `chess.js`.
- **Frontend Error Handling:** Custom error classes (`AuthApiError`, `AnalysisApiError`, `GameHistoryApiError`) preserve HTTP status and error codes. Repositories gracefully catch network/DB errors and fall back to `localStorage` or direct Chess.com browser requests.
- **Inconsistency Noted:** `rateLimiterMiddleware.js` exports `coachLimiter` (30 req/15min), which is used by `coachRoutes.js` (`backend/routes/coachRoutes.js` imports `coachLimiter`), replacing an earlier 20 req/hr limiter.

---

## 15. THIRD-PARTY INTEGRATIONS

| Service | Purpose | Integration Method | Relevant Files | Failure Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Chess.com Public API** | Fetch player archives, recent games, and individual live game PGNs | Backend HTTP `fetch` with custom `User-Agent` + Frontend direct `fetch` fallback | `backend/services/gameHistoryService.js`, `frontend/src/services/gameHistoryRepository.js` | Throws descriptive error (404 user not found, 429 rate limited); UI shows `fetchError` banner while PGN paste/upload remain available. |
| **Google Gemini API** | Generate 1-sentence (<=180 char) move explanations from engine evidence | Backend `POST` to `generativelanguage.googleapis.com/v1beta/models/:generateContent` with `25s` timeout | `backend/services/commentary.js` | Returns `503` (unconfigured), `429` (quota), `502` (upstream), or `504` (timeout). Frontend silently retains verified engine-only fallback commentary. |

---

## 16. BUILD, RUN & DEPLOYMENT

### Prerequisites
- **Node.js:** ESM-capable Node (verified running on `v24.21.0`).
- **MongoDB:** Optional (local `mongodb://127.0.0.1:27017/chess-training` or Atlas URI) for persistent accounts, saved analyses, and game history.

### Commands (from `D:\projects\chess-training\package.json`)
- **Install dependencies:** `npm install`
- **Environment setup:** Copy `.env.example` to `.env` and configure `MONGODB_URI` / `GEMINI_API_KEY` as needed.
- **Run development (Frontend + Backend concurrently):** `npm run dev` (Vite on `http://localhost:5173` proxying `/api` to `http://127.0.0.1:3001`).
- **Run separately:** `npm run server` (Express) and `npm run client` (Vite).
- **Production build:** `npm run build` (outputs to `frontend/dist/`).
- **Production start:** `npm start` (Express serves `frontend/dist` and handles SPA routing).
- **Tests & Linting:** `npm test` (`node --test test/*.test.js`), `npm run lint` (`eslint frontend`).
- **Data Utilities:** `npm run import:pgn -- <path>` and `npm run migrate:woodpecker`.

---

## 17. CODE QUALITY & TECHNICAL DEBT

| File Location | Issue Description | Impact / Problem | Suggested Improvement | Priority |
| :--- | :--- | :--- | :--- | :--- |
| `package.json` | `react-toastify` (`^11.1.0`) is declared but never imported | Bloats dependency tree and `package-lock.json` | Uninstall `react-toastify` or integrate it for unified toasts | Low |
| `GameAnalysisView.jsx` (L249) | `createAnalysis(...)` is gated by `if (analysisId)` | Newly analyzed PGNs at `/analysis` are not automatically saved to `/api/analyses` or `localStorage` | Change condition to `if (!analysisId)` or provide an explicit "Save Analysis" action | High |
| `GameAnalysisView.jsx` (L333) & `gameHistoryRepository.js` | `POST /api/history/import/pgn` and `GameHistory` CRUD exist on backend, but no UI lists saved `GameHistory` games | Users cannot browse or manage their MongoDB `GameHistory` library from the UI | Add a "Saved Library" tab in `GameAnalysisView.jsx` wired to `/api/history` | Medium |
| `frontend/src/components/analysis/hooks/useAnalysisEngine.js` | `useAnalysisEngine` uses single `StockfishEngine` without `MultiPV` override for exploratory lines unless defaulted | Exploratory line depth/MultiPV settings aren't exposed in `AnalysisSettingsModal` | Expose depth & MultiPV controls in `AnalysisSettingsModal.jsx` | Low |
| `README.md` | Documents outdated 1,131-puzzle Woodpecker structure and Lichess Cloud Evaluation | Misleads new developers onboarding to the project | Replace or sync `README.md` with current 700-puzzle & local-only engine architecture | Medium |
| `backend/routes/chessComRoutes.js` | Public proxy endpoints lack rate limiting | Could allow unbounded outbound fetches to Chess.com via server IP | Attach a dedicated rate limiter middleware | Low |

---

## 18. TESTING ANALYSIS

- **Test Runner:** Native Node.js test runner (`node --test test/*.test.js`).
- **Executed Verification (`npm test`):** **19 / 19 tests passed (0 failed, ~1.37s)**:
  1. `test/moveClassification.test.js` (**15 tests**): Verifies White/Black perspective symmetry, Blunder detection, Brilliant sacrifice validation vs. false sacrifice rejection, Great defensive move gaps, Missed forced mate (White & Black), stalemate/draw stability, forced single-move classification, promotions/en-passant, Opening Book 100% accuracy, ACPL/accuracy edge cases, and `analyzePgnGame` end-to-end execution (using deterministic depth-2 minimax fallback in Node).
  2. `test/woodpecker700.test.js` (**3 tests**, plus suite wrapper = 19 total test cases): Verifies `woodpeckerCourse.json` contains 700 puzzles in 1 chapter, exact first/last puzzle IDs (`0000H` and `00Oyf`), and `StorageService` cycle initialization, attempt recording, and cycle-2 day-halving (`28 -> 14`).
- **Untested Areas:**
  - **Backend Integration / API Tests:** `backend/package.json` references `node --test tests/*.test.js`, but no `backend/tests/` directory exists. Express routes, controllers, auth, and Mongoose models have no automated integration tests.
  - **Frontend Component / E2E Tests:** No React Testing Library, Vitest, or Playwright tests exist for UI interactions or browser Stockfish WASM worker execution.

---

## 19. COMPLETE DATA FLOW DIAGRAM

```mermaid
flowchart TD
    User((User)) -->|Clicks / Drags / Pastes PGN| UI[React Components: TrainingWorkspace / GameAnalysisView]
    UI -->|Puzzle Attempts & Cycles| Storage[storageService.js]
    Storage -->|Read / Write JSON| LS[(localStorage)]
    Storage -->|Notify Subscribers| UI

    UI -->|FEN / PGN| Engine[gameAnalysisEngine.js & StockfishPool]
    Engine -->|UCI Commands| Worker[Stockfish WASM Web Worker]
    Worker -->|Score / Mate / MultiPV| Engine
    Engine -->|Classified Report| UI

    UI -->|Auth & Saved Analyses| Repo[authService.js & analysisRepository.js]
    Repo -->|REST + Bearer Token| Express[Express Router & Middleware]
    Express --> Ctrl[Controllers & Validation]
    Ctrl <-->|Mongoose CRUD| Mongo[(MongoDB)]
    Ctrl -->|External Fetch| Ext[Chess.com API / Gemini API]
```

---

## 20. FINAL PROJECT SUMMARY

1. **Project Purpose:** **Chess Wizards** is a local-first, full-stack chess training and game analysis platform combining the 700-puzzle Woodpecker Method tactical training regimen with a browser-based Stockfish WASM/UCI game reviewer and optional Gemini AI move commentary.
2. **Complete Technology Stack:** React 18, Vite 8, Tailwind CSS v4, `react-router-dom` v7, `react-chessboard`, `chess.js`, `stockfish.js` (WASM/JS Web Workers), `lucide-react`, Node.js (ESM), Express 5, MongoDB + Mongoose 9, `helmet`, `cors`, `express-rate-limit`, `dotenv`, Web Audio API.
3. **Total Direct Dependencies:** 17 production dependencies (16 actively used; `react-toastify` unused) + 10 devDependencies in root `package.json`.
4. **Main Application Modules:** Dashboard & Progress Stats (`dashboard/`), Woodpecker 700-Puzzle Cycle Engine (`woodpecker/`, `training/`, `storageService.js`), Local Stockfish Analysis & Classification Engine (`analysis/`, `gameAnalysisEngine.js`, `stockfishEngine.js`, `openingBookService.js`), Backend REST API & Auth (`backend/`), and CLI PGN/Migration Scripts (`scripts/`).
5. **Complete Feature List:** Woodpecker 700-puzzle cycles with day-halving, interactive puzzle board (drag + click-to-move + hints + reveal + Web Audio), Chess.com recent/archive/URL game importer, PGN paste & file upload, local Stockfish depth-16 MultiPV game review, 10-category move classification, eval bar & clickable SVG graph, subline exploration, optional Gemini commentary, guest-to-account migration, and JSON backup/restore.
6. **Database Collections Count:** **5** Mongoose collections (`User`, `AnonymousSession`, `Analysis`, `Variation`, `GameHistory`).
7. **API Endpoints Count:** **23** REST endpoints (`/api/health`, 1 `/api/sessions`, 4 `/api/auth`, 8 `/api/analyses`, 1 `/api/coach`, 6 `/api/history`, 2 `/api/chesscom`).
8. **Authentication Mechanism:** Opaque `base64url` bearer tokens (stored as SHA-256 `tokenHash` in `AnonymousSession` with 365-day TTL) paired with `scrypt`-hashed email/password `User` accounts and automatic guest data migration.
9. **Architecture Pattern:** Layered Backend (Routes → Middleware → Controllers → Services → Models) + Modular Local-First SPA Frontend (Pages → Feature Views → Subcomponents & Custom Hooks → Repositories/Services).
10. **External Integrations:** Chess.com Public API (game archives & live PGNs) and Google Gemini API (optional move commentary).
11. **Important System Workflows:** Startup dual-mode DB detection; Woodpecker puzzle attempt → streak/achievement evaluation → cycle progression; PGN → local Stockfish Web Worker pool → White-normalized EP/ACPL/classification → interactive board & optional Gemini commentary.
12. **Current Project Maturity:** **Functional Beta / Portfolio-Ready Full-Stack App** — core training and local Stockfish analysis work end-to-end with 19 passing domain tests, though backend API tests, a `GameHistory` UI browser, and auto-saving new `/analysis` sessions need completion.
13. **Major Technical Weaknesses:** `GameAnalysisView.jsx` gates `createAnalysis()` behind `if (analysisId)` (preventing auto-save of brand-new analyses), no frontend UI exists for the implemented `/api/history` library, zero automated backend/UI tests, and an outdated `README.md`.
14. **Recommended Improvements:** Fix the `createAnalysis()` condition in `GameAnalysisView.jsx`, build a Saved Games Library panel for `/api/history`, add rate limiting to `/api/chesscom/*`, remove unused `react-toastify`, add Supertest/Mongoose integration tests, and update `README.md`.
15. **What a New Developer Must Understand:** (a) All Stockfish evaluations are normalized to **White's perspective**; (b) The app is intentionally **local-first**—never break `localStorage` fallback when MongoDB is disconnected; (c) Stockfish worker files in `frontend/public/` must stay co-located with their exact filenames for CSP/WASM loading; (d) Never trust `README.md` over `gameAnalysisEngine.js`, `woodpeckerCourse.json`, and `backend/app.js`.
