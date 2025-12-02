# Pump Trend Analyzer - System Architecture

## Overview

The Pump Trend Analyzer is a real-time monitoring and analysis system for Solana token launches on Pump.fun. It ingests token data via WebSocket, performs multi-modal analysis using AI and pattern matching, tracks market metrics, and presents insights through both web and console dashboards.

The system uses advanced perception fusion to combine signals from multiple sources including:
- Theme classification (using both AI and rules-based approaches)
- Market analytics (heat scores, buyer behavior, liquidity)
- Social signals (presence of website, Twitter, Telegram)
- Temporal awareness (seasonal relevance, launch timing quality)
- Vision analysis (image classification when available)

This unified perception approach allows for sophisticated understanding of each token's characteristics, quality, and market potential.

## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     PUMP TREND ANALYZER                     │
└─────────────────────────────────────────────────────────────┘

┌───────────────┐         ┌────────────────┐         ┌──────────────┐
│  Data Sources │────────▶│  Core Pipeline │────────▶│   Outputs    │
└───────────────┘         └────────────────┘         └──────────────┘
      │                           │                         │
      ▼                           ▼                         ▼
 ┌────────────┐           ┌──────────────┐          ┌──────────────┐
 │ WebSocket  │           │  Analysis    │          │ Web Dashboard │
 │ REST API   │           │  Database    │          │ Console UI    │
 │ Scheduled  │           │  Theme AI    │          │ Notifications │
 │ Jobs       │           │  Market Data │          │ Trade Signals │
 └────────────┘           └──────────────┘          └──────────────┘
```

### Cognitive Architecture

```
┌───────────────────────────────────────────────────────────────────┐
│                     COGNITIVE ARCHITECTURE                         │
└───────────────────────────────────────────────────────────────────┘

┌─────────────┐   ┌────────────┐   ┌────────────┐   ┌───────────────┐
│ Perception  │   │ Working    │   │ Decision   │   │ Strategic     │
│ Layer       │──▶│ Memory     │──▶│ Engine     │──▶│ Intelligence  │
└─────────────┘   └────────────┘   └────────────┘   └───────────────┘
       │                │                │                 │
       ▼                ▼                ▼                 ▼
┌─────────────┐   ┌────────────┐   ┌────────────┐   ┌───────────────┐
│ • Theme     │   │ • Context  │   │ • Trading  │   │ • Trend       │
│ • Vision    │   │   Manager  │   │   Signals  │   │   Detection   │
│ • Social    │   │ • 100-token│   │ • Liquidity│   │ • Meta-Pattern│
│ • Market    │   │   window   │   │   Analysis │   │   Learning    │
│ • Temporal  │   │ • Market   │   │ • Risk     │   │ • Seasonal    │
└─────────────┘   └────────────┘   └────────────┘   └───────────────┘
```

## Architectural Principles

### 1. Separation of Concerns

The system is organized into distinct layers, each with clear responsibilities:

- **Data Ingestion Layer**: Collects raw token data from external sources
- **Perception Layer**: Analyzes and classifies tokens using multiple signals
- **Working Memory**: Maintains awareness of recent tokens and market context
- **Decision Layer**: Evaluates trading opportunities and generates signals
- **Presentation Layer**: Displays insights through web and console dashboards

This separation ensures that each component focuses on its core responsibility and makes the system easier to extend and maintain.

### 2. Fail-Safe Design

The system is built to be resilient against various failure modes:

- **WebSocket Reconnection**: Automatically reconnects with exponential backoff
- **Perception Cascade**: If AI fails, falls back to simpler classification methods
- **Context Window Validation**: Ensures AI prompts never exceed model limits
- **Graceful Degradation**: Continues operating even when components fail
- **Error Recovery**: Detailed error logging and stateful recovery

### 3. Multi-Modal Perception

The system uses a fusion approach to combine signals from diverse sources:

- **Theme Detection**: What the token is about (content-based)
- **Market Signals**: How the market is responding (activity-based)
- **Social Signals**: Online presence and community (platform-based)
- **Temporal Context**: Seasonal relevance and timing (time-based)
- **Visual Analysis**: Image understanding for meme identification (vision-based)

This multi-modal approach creates a richer understanding than any single signal could provide.

### 4. Intelligent Context Awareness

The system maintains a "working memory" of the 100 most recent tokens, enabling it to:

- **Detect Market Moods**: Identify hot/cold periods or theme trends
- **Maintain Theme Consistency**: Apply similar classifications to similar tokens
- **Develop Meta-Trends**: Recognize emerging patterns across tokens
- **Make Strategic Decisions**: Consider broader market context when evaluating

### 5. Extensibility

The system is designed to be easily extended:

- **Pluggable Analysis Modules**: New analysis can be added without modifying existing code
- **Perception Fusion**: Architecture accommodates additional signal types
- **Configurable Components**: Features can be enabled/disabled via configuration
- **Modular Database Schema**: Tables can be extended with new fields

## Technology Stack

- **Runtime**: Node.js 18+
- **Database**: PostgreSQL (via node-postgres)
- **AI Engine**: Ollama (local LLM interface)
- **Web Framework**: Express.js
- **Real-time Communication**: WebSocket (ws library)
- **Task Scheduling**: In-memory scheduled timers
- **UI**: HTML/CSS/JavaScript (dashboard)

## System Components

### Data Ingestion Layer

- **WebSocket Connection**: `src/api/pumpportalWs.js`
  - Maintains connection to Pump.fun WebSocket
  - Receives new token and graduation events
  - Implements reconnection with exponential backoff
  - Triggers analysis pipeline

- **REST API Fallback**: `src/api/pumpfunPoller.js`
  - Currently disabled (WebSocket is preferred)
  - Alternative data ingestion path

### Analysis Layer

- **Theme Classification**:
  - `src/analysis/keywordClassifier.js`: Fast rule-based classification
  - `src/analysis/intelligentThemeAI.js`: AI-powered theme detection
  - `src/analysis/temporalContext.js`: Seasonal and timing awareness
  - `src/analysis/metaTrendDetector.js`: Self-learning pattern recognition

- **Market Analysis**:
  - `src/analysis/marketSignalAnalyzer.js`: Overall market activity metrics
  - `src/analysis/priceTracker.js`: Token price monitoring and trends
  - `src/analysis/whaleDetector.js`: Large transaction detection
  - `src/analysis/liquidityChecker.js`: Liquidity analysis and rug risk

- **Cognitive Architecture**:
  - `src/analysis/contextManager.js`: Working memory for recent tokens
  - `src/analysis/perceptionFusion.js`: Multi-modal signal integration
  - `src/analysis/decisionEngine.js`: Trading signal generation

- **Other Analysis**:
  - `src/analysis/snapshotGenerator.js`: Theme popularity statistics
  - `src/analysis/notificationEngine.js`: Alerts for notable tokens
  - `src/analysis/dashboardDisplay.js`: Console visualization

### Database Layer

- `src/database/connection.js`: Connection pool management
- `src/database/schema.js`: Table definitions and migrations
- `src/database/queries.js`: Standard database operations
- `src/database/trainingQueries.js`: AI training data collection

### Presentation Layer

- **Web Dashboard**: `src/web/webServer.js`
  - Express server for web interface
  - WebSocket server for real-time updates
  - Interactive theme training and visualization

- **Console Dashboard**: `src/analysis/dashboardDisplay.js`
  - Real-time console visualization
  - Theme statistics and trending information

### Orchestration Layer

- `src/index.js`: Application bootstrap and lifecycle
- `src/jobs/scheduler.js`: Scheduled task management
- `src/jobs/cleanup.js`: Data retention management
- `src/config.js`: System configuration

### Utilities

- `src/utils/logger.js`: Structured logging
- `src/utils/formatters.js`: Data formatting helpers
- `src/utils/metadataFetcher.js`: Metadata retrieval
- `src/utils/aiPromptManager.js`: AI prompt optimization

## Data Model

The system uses several database tables:

### 1. `tokens` Table
- Primary storage for all token data
- Includes base fields (mint, name, symbol)
- Analysis results (theme, confidence, market metrics)
- Perception data (signal agreement, reasoning)
- Lifecycle tracking (launch time, graduation time)

### 2. `theme_snapshots` Table
- Time-series snapshots of theme popularity
- Used for trend analysis and reporting
- Includes metrics like graduation rates and growth

### 3. `system_state` Table
- System configuration and state
- Tracks last processed block and other stateful information

### 4. `training_feedback` Table
- User-provided corrections for AI learning
- Stores context and reasoning for corrections
- Used to improve theme detection over time

### 5. `trade_signals` Table
- Trading opportunities and recommendations
- Includes confidence levels and reasoning
- Links back to token data

## Operational Modes

The system supports several operational modes:

### Production Mode (default)
- Full data ingestion and analysis
- Database persistence enabled
- Scheduled jobs active
- Web and console dashboards running

### Display-Only Mode
- Enabled with `DISPLAY_ONLY=true`
- Data ingestion and analysis active
- No database writes
- Useful for testing or monitoring without side effects

### Development Mode
- Configured via NODE_ENV
- Enhanced logging and debug information
- Optionally disables certain intensive operations

## See Also

- [DATA_FLOW.md](./DATA_FLOW.md) - Detailed data flow documentation
- [COMPONENT_GUIDE.md](./COMPONENT_GUIDE.md) - Component reference guide
