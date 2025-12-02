# Pump Trend Analyzer - Component Reference Guide

This document provides a detailed reference for all components in the Pump Trend Analyzer system, organized by subsystem. Each entry includes the component's purpose, responsibilities, dependencies, and usage patterns.

## Core Application

### src/index.js
**Purpose:** Application entry point and orchestration  
**Responsibilities:**
- Initializes all subsystems in correct order (database → WebSocket → web server → scheduled jobs)
- Manages application lifecycle (startup, shutdown)
- Handles process signals (SIGINT, SIGTERM)
- Coordinates scheduled jobs and dashboard updates
- Provides graceful shutdown sequence

**Dependencies:** All major modules  
**Called by:** Node.js runtime when application starts

### src/config.js
**Purpose:** Central configuration management  
**Responsibilities:**
- Loads environment variables with defaults
- Provides configuration to all modules
- Controls feature flags (e.g., displayOnly mode)
- Centralizes API endpoints and connection parameters

**Dependencies:** None  
**Called by:** Nearly every module in the system

### src/jobs/scheduler.js
**Purpose:** Manages scheduled tasks  
**Responsibilities:**
- Initializes all periodic jobs
- Manages job execution timing
- Provides centralized scheduling interface
- Handles clean shutdown of running jobs

**Dependencies:** Various task modules  
**Called by:** src/index.js during startup

### src/jobs/cleanup.js
**Purpose:** Database maintenance and data retention  
**Responsibilities:**
- Deletes old tokens based on configurable retention policy
- Removes unused database entries
- Prevents database from growing indefinitely
- Optimizes storage usage

**Dependencies:** Database queries  
**Called by:** scheduler.js periodically (typically every 30 minutes)

## Data Ingestion Layer

### src/api/pumpportalWs.js
**Purpose:** WebSocket connection to Pump Portal  
**Responsibilities:**
- Maintains persistent WebSocket connection
- Handles reconnection with exponential backoff
- Parses incoming token and graduation messages
- Triggers initial theme detection and analysis
- Routes events to appropriate handlers
- Monitors connection health

**Dependencies:** ws library, database queries, theme detection  
**Called by:** src/index.js during startup

### src/api/pumpfunPoller.js
**Purpose:** REST API fallback for token data  
**Responsibilities:**
- Provides alternative data source when WebSocket is unavailable
- Periodically polls REST API endpoints
- Handles API rate limits and errors
- Processes API responses to extract token data

**Dependencies:** node-fetch, database queries  
**Called by:** src/index.js during startup (currently disabled in favor of WebSocket)

## Analysis Layer - Theme Detection

### src/analysis/intelligentThemeAI.js
**Purpose:** AI-powered theme detection and classification  
**Responsibilities:**
- Analyzes token names and descriptions
- Builds context-aware prompts for Ollama
- Validates prompt sizes to prevent truncation
- Maintains theme memory for consistent classifications
- Learns from user corrections over time
- Provides fallback mechanisms for AI failures

**Dependencies:** Ollama API, aiPromptManager, temporalContext, metaTrendDetector  
**Called by:** pumpportalWs.js when new tokens arrive

### src/analysis/keywordClassifier.js
**Purpose:** Fast rule-based token classification  
**Responsibilities:**
- Provides instant theme detection without AI
- Uses keyword and pattern matching
- Serves as first stage in detection cascade
- Optimizes performance for common themes

**Dependencies:** None  
**Called by:** intelligentThemeAI.js as first detection method

### src/analysis/temporalContext.js
**Purpose:** Date and time awareness for analysis  
**Responsibilities:**
- Tracks seasonal relevance (Halloween, Christmas, etc.)
- Calculates seasonal intensity curves
- Provides launch timing quality assessment
- Detects approaching cultural events
- Enhances theme detection with temporal awareness

**Dependencies:** None  
**Called by:** intelligentThemeAI.js, perceptionFusion.js

### src/analysis/metaTrendDetector.js
**Purpose:** Self-learning pattern detection  
**Responsibilities:**
- Identifies emerging theme patterns across tokens
- Tracks theme frequency and acceleration
- Provides pattern-based classification
- Updates dynamically as new tokens arrive
- Learns from successful classifications

**Dependencies:** themeMemory from intelligentThemeAI  
**Called by:** intelligentThemeAI.js as part of detection cascade

## Analysis Layer - Market Analysis

### src/analysis/marketSignalAnalyzer.js
**Purpose:** On-chain activity analysis  
**Responsibilities:**
- Fetches transaction data for tokens
- Calculates market heat scores
- Counts unique buyers and transaction velocity
- Determines market interpretation
- Provides trend analysis (60s vs 120s)

**Dependencies:** priceTracker, whaleDetector, liquidityChecker  
**Called by:** delayedAnalysisQueue.js after 60-second delay

### src/analysis/priceTracker.js
**Purpose:** Token price monitoring and tracking  
**Responsibilities:**
- Fetches real-time price data from multiple sources
- Calculates price changes and trends
- Identifies all-time highs and lows
- Monitors price action patterns
- Provides price context for decision making

**Dependencies:** External APIs (Helius, DexScreener)  
**Called by:** marketSignalAnalyzer.js during market analysis

### src/analysis/whaleDetector.js
**Purpose:** Large holder and transaction analysis  
**Responsibilities:**
- Identifies large wallet transactions
- Tracks whale wallet activity patterns
- Calculates whale concentration metrics
- Detects suspicious trading patterns
- Provides whale analysis for market signals

**Dependencies:** External blockchain APIs  
**Called by:** marketSignalAnalyzer.js during market analysis

### src/analysis/liquidityChecker.js
**Purpose:** Liquidity and safety analysis  
**Responsibilities:**
- Evaluates token liquidity depth
- Checks for LP token burning/locking
- Calculates rug pull risk
- Verifies pool health and stability
- Provides safety signals for decision making

**Dependencies:** External DEX APIs  
**Called by:** marketSignalAnalyzer.js during market analysis

## Analysis Layer - Cognitive Architecture

### src/analysis/contextManager.js
**Purpose:** System working memory  
**Responsibilities:**
- Maintains rolling window of 100 recent tokens
- Tracks market mood and theme diversity
- Provides context for new token analysis
- Enables pattern recognition across tokens
- Supplies relevant context to decision engine

**Dependencies:** None  
**Called by:** pumpportalWs.js, delayedAnalysisQueue.js

### src/analysis/perceptionFusion.js
**Purpose:** Multi-modal signal integration  
**Responsibilities:**
- Synthesizes signals from multiple analysis modules
- Detects agreements and conflicts between signals
- Calculates confidence based on signal agreement
- Produces unified understanding of tokens
- Generates rich textual reasoning

**Dependencies:** temporalContext  
**Called by:** pumpportalWs.js, delayedAnalysisQueue.js

### src/analysis/decisionEngine.js
**Purpose:** Trading signal generation  
**Responsibilities:**
- Evaluates tokens for trading opportunities
- Generates signals (STRONG_BUY, BUY, WATCH, etc.)
- Calculates opportunity scores
- Provides detailed reasoning for decisions
- Considers multiple factors in decision making

**Dependencies:** contextManager  
**Called by:** delayedAnalysisQueue.js after market analysis

## Analysis Layer - Support Modules

### src/analysis/delayedAnalysisQueue.js
**Purpose:** Deferred analysis coordination  
**Responsibilities:**
- Queues tokens for market analysis after delay
- Manages 60-second and 120-second analysis timing
- Coordinates market signal analysis
- Updates database with analysis results
- Broadcasts updates to web dashboard

**Dependencies:** marketSignalAnalyzer, perceptionFusion, decisionEngine  
**Called by:** pumpportalWs.js after initial token detection

### src/analysis/notificationEngine.js
**Purpose:** Alert generation for notable tokens  
**Responsibilities:**
- Monitors for viral tokens
- Detects suspicious patterns
- Identifies hot themes and opportunities
- Generates AI-powered notifications
- Broadcasts alerts to web dashboard

**Dependencies:** Database queries, contextManager  
**Called by:** delayedAnalysisQueue.js after market analysis

### src/analysis/snapshotGenerator.js
**Purpose:** Theme statistics collection  
**Responsibilities:**
- Generates snapshots of theme popularity
- Tracks graduation rates and time-to-grad
- Calculates theme trends over time
- Maintains historical theme data
- Provides data for dashboard displays

**Dependencies:** Database queries  
**Called by:** scheduler.js periodically (every 5 minutes)

### src/analysis/dashboardDisplay.js
**Purpose:** Console visualization  
**Responsibilities:**
- Formats and displays token data in console
- Shows theme statistics and trends
- Provides real-time system status
- Visualizes market activity
- Enhances monitoring and debugging

**Dependencies:** Database queries, formatters  
**Called by:** scheduler.js periodically (every minute)

## Database Layer

### src/database/connection.js
**Purpose:** Database connection management  
**Responsibilities:**
- Establishes and maintains PostgreSQL connection
- Provides connection pool management
- Handles connection errors and retries
- Ensures proper connection cleanup on shutdown

**Dependencies:** pg (node-postgres)  
**Called by:** All database-related operations

### src/database/schema.js
**Purpose:** Database structure definition  
**Responsibilities:**
- Creates database tables if they don't exist
- Manages schema migrations and updates
- Adds new columns as system evolves
- Ensures database structure matches application needs
- Creates appropriate indexes for performance

**Dependencies:** database connection  
**Called by:** src/index.js during startup

### src/database/queries.js
**Purpose:** Standard database operations  
**Responsibilities:**
- Provides functions for common database operations
- Handles token saving and updating
- Manages database queries for token data
- Implements data retrieval patterns
- Processes token graduations

**Dependencies:** database connection  
**Called by:** Various components throughout the system

### src/database/trainingQueries.js
**Purpose:** AI training data management  
**Responsibilities:**
- Stores user corrections for AI learning
- Retrieves training examples for AI
- Tracks feedback patterns
- Supports continuous AI improvement
- Provides learning statistics

**Dependencies:** database connection  
**Called by:** intelligentThemeAI.js, web dashboard

## Presentation Layer

### src/web/webServer.js
**Purpose:** Web dashboard server  
**Responsibilities:**
- Serves web interface files
- Provides API endpoints for dashboard
- Manages WebSocket connections to clients
- Broadcasts real-time updates
- Handles user feedback and corrections
- Exposes system health endpoints

**Dependencies:** express, ws, database queries  
**Called by:** src/index.js during startup

### src/web/public/app.js
**Purpose:** Web dashboard frontend  
**Responsibilities:**
- Manages browser-side dashboard interface
- Handles WebSocket connection to server
- Renders token displays and statistics
- Provides user interaction for AI training
- Updates visualizations in real time

**Dependencies:** Browser DOM, WebSocket API  
**Called by:** Browser when loading dashboard

### src/web/public/index.html
**Purpose:** Main web dashboard layout  
**Responsibilities:**
- Defines dashboard structure
- Includes required JavaScript and CSS
- Provides containers for dynamic content
- Sets up responsive layout

**Dependencies:** styles.css, app.js  
**Called by:** webServer.js when serving dashboard

### src/web/public/styles.css
**Purpose:** Web dashboard styling  
**Responsibilities:**
- Defines visual appearance of dashboard
- Implements responsive design
- Provides theme and component styling
- Ensures consistent visual language

**Dependencies:** None  
**Called by:** index.html when rendering dashboard

## Utility Layer

### src/utils/logger.js
**Purpose:** Structured logging system  
**Responsibilities:**
- Provides consistent logging interface
- Formats log messages with timestamps
- Supports different log levels
- Enhances debugging and monitoring
- Manages console output formatting

**Dependencies:** None  
**Called by:** Most components throughout the system

### src/utils/formatters.js
**Purpose:** Data formatting utilities  
**Responsibilities:**
- Standardizes date and time formatting
- Provides number formatting (currency, percentages)
- Formats theme names consistently
- Implements string truncation and cleaning
- Enhances display readability

**Dependencies:** None  
**Called by:** Various components, especially dashboard displays

### src/utils/metadataFetcher.js
**Purpose:** Token metadata retrieval  
**Responsibilities:**
- Fetches token metadata from URI
- Extracts social links and descriptions
- Handles different metadata formats
- Manages timeouts and retries
- Normalizes metadata structure

**Dependencies:** node-fetch  
**Called by:** pumpportalWs.js after token detection

### src/utils/aiPromptManager.js
**Purpose:** AI prompt optimization  
**Responsibilities:**
- Estimates token counts for prompts
- Validates prompts against context windows
- Intelligently trims prompts when too large
- Tracks AI usage statistics
- Prevents silent AI failures due to truncation

**Dependencies:** logger  
**Called by:** intelligentThemeAI.js before AI calls

## Test and Demo Files

### src/test-ai-prompt-manager.js
**Purpose:** Test suite for AI prompt management  
**Responsibilities:**
- Validates token counting accuracy
- Tests prompt validation logic
- Demonstrates prompt trimming capabilities
- Verifies list truncation functionality
- Confirms handling of oversized prompts
- Checks usage statistics tracking

**Dependencies:** aiPromptManager  
**Called by:** Developers during testing

### src/analysis/test-context-manager.js
**Purpose:** Demonstration of working memory system  
**Responsibilities:**
- Shows how context manager stores token history
- Demonstrates market mood tracking
- Illustrates theme frequency analysis
- Tests relevant context retrieval
- Provides examples of working memory usage

**Dependencies:** contextManager  
**Called by:** Developers during testing

### src/analysis/test-perception-fusion.js
**Purpose:** Multi-modal fusion demonstration  
**Responsibilities:**
- Tests signal extraction from different sources
- Shows how conflicts between signals are handled
- Demonstrates confidence calculation logic
- Illustrates quality assessment capabilities
- Provides examples of rich reasoning generation

**Dependencies:** perceptionFusion  
**Called by:** Developers during testing

### src/analysis/test-temporal-enhanced.js
**Purpose:** Temporal intelligence demonstration  
**Responsibilities:**
- Tests seasonal awareness with different dates
- Shows launch timing quality assessment
- Demonstrates cultural moment detection
- Illustrates transition window identification
- Provides examples of strategic timing insights

**Dependencies:** temporalContext  
**Called by:** Developers during testing

## See Also

- [ARCHITECTURE.md](./ARCHITECTURE.md) - System architecture overview
- [DATA_FLOW.md](./DATA_FLOW.md) - Detailed data flow documentation
