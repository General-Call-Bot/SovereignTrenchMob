# Pump Trend Analyzer - Data Flow Documentation

This document provides detailed information about the data flows within the Pump Trend Analyzer system, showing exactly how information moves between components.

## Token Ingestion Flow

```
┌─────────────────┐
│   Pump Portal   │
│    WebSocket    │
└────────┬────────┘
         │
         │ 1. Raw JSON message
         ▼
┌─────────────────┐
│  pumpportalWs.js│  • Validate message format
│  WebSocket      │  • Parse token data
│  Handler        │  • Extract metadata URI
└────────┬────────┘
         │
         │ 2. Basic token data
         ▼
┌─────────────────┐
│metadataFetcher.js│  • Fetch social links
│                 │  • Get image URL
│                 │  • Extract description
└────────┬────────┘
         │
         │ 3. Enriched token with metadata
         ▼
┌─────────────────┐
│  Theme Detection│
│  Cascade        │  ◄─────────────────┐
└────────┬────────┘                    │
         │                             │
         │                    ┌────────┴────────┐
         ▼                    │ AI Prompt Mgr   │
┌─────────────────┐           │ • Size validation│
│keywordClassifier│───Yes─►   │ • Optimization  │
│ Fast match?     │           │ • Usage tracking│
└────────┬────────┘           └─────────────────┘
         │ No                           ▲
         ▼                              │
┌─────────────────┐                     │
│temporalContext.js│───Yes─►            │
│ Seasonal match? │                     │
└────────┬────────┘                     │
         │ No                           │
         ▼                              │
┌─────────────────┐                     │
│metaTrendDetector│───Yes─►             │
│ Trend match?    │                     │
└────────┬────────┘                     │
         │ No                           │
         ▼                              │
┌─────────────────┐                     │
│intelligentThemeAI│─────────────────────┘
│ AI analysis     │
└────────┬────────┘
         │
         │ 4. Theme classification result
         ▼
┌─────────────────┐
│    Database     │
│    (Initial)    │  • Save token with basic data
│                 │  • Store theme & confidence
└────────┬────────┘
         │
         │ 5. Stored token record
         ▼
┌─────────────────┐
│ delayedAnalysis │
│     Queue       │  • Queue for market analysis
│                 │  • Wait 60 seconds for market data
└────────┬────────┘
         │
         │ 6. After 60 seconds delay
         ▼
┌────────────────────────────────────────────────────┐
│              Delayed Analysis Pipeline              │
└────────────────────────────────────────────────────┘
         │
         ├──────────────┐
         │              │
         ▼              ▼              ▼
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│ priceTracker│  │whaleDetector│  │liquidityChkr│
│             │  │             │  │             │
└──────┬──────┘  └──────┬──────┘  └──────┬──────┘
       │                │                │
       └────────────────┼────────────────┘
                        │
                        │ 7. Market signals
                        ▼
┌─────────────────────────────────────────────┐
│            perceptionFusion.js              │
│  • Synthesize all signals                   │
│  • Calculate confidence                     │
│  • Detect conflicts                         │
│  • Produce unified reasoning                │
└─────────────────────┬───────────────────────┘
                      │
                      │ 8. Unified perception
                      ▼
┌─────────────────────────────────────────────┐
│             contextManager.js               │
│  • Add to 100-token working memory          │
│  • Update market mood                       │
│  • Track theme frequency                    │
└─────────────────────┬───────────────────────┘
                      │
                      │ 9. Contextual token data
                      ▼
┌─────────────────────────────────────────────┐
│              decisionEngine.js              │
│  • Evaluate trading opportunity             │
│  • Generate signal level                    │
│  • Calculate opportunity score              │
└─────────────────────┬───────────────────────┘
                      │
                      │ 10. Complete analysis
                      ▼
┌─────────────────────────────────────────────┐
│                  Database                   │
│                  (Update)                   │
└─────────────────────┬───────────────────────┘
                      │
                      │ 11. Fully analyzed token
                      ▼
┌─────────────────────────────────────────────┐
│                Output Layer                 │
├─────────────────────────────────────────────┤
│ • Web dashboard update (WebSocket)          │
│ • Console display refresh                   │
│ • Notification check                        │
└─────────────────────────────────────────────┘
```

## Theme Detection Decision Tree

The system uses a cascading approach to theme detection, starting with the fastest methods and falling back to more sophisticated but slower methods if needed:

```
┌────────────────────────┐
│     Token Arrives      │
└──────────┬─────────────┘
           │
           ▼
┌──────────────────────────────────────────┐
│ 1. KEYWORD CLASSIFIER (Fast, rule-based) │
│    • Check name against keyword database  │
│    • Match token symbols                  │
│    • Pattern matching on description      │
└──────────┬───────────────────────────────┘
           │
           ├─────Yes──► RETURN THEME
           │
           │ No match
           ▼
┌──────────────────────────────────────────┐
│ 2. SEASONAL CHECKER (Date-aware)         │
│    • Check if token is seasonal based     │
│      on current date                      │
│    • October = Halloween bias             │
│    • December = Christmas bias            │
└──────────┬───────────────────────────────┘
           │
           ├─────Yes──► RETURN THEME
           │
           │ No match
           ▼
┌──────────────────────────────────────────┐
│ 3. META-TREND MATCHER (Self-learning)    │
│    • Check against recent discovered      │
│      patterns and trends                  │
│    • Apply pattern matching algorithms    │
└──────────┬───────────────────────────────┘
           │
           ├─────Yes──► RETURN THEME
           │
           │ No match
           ▼
┌──────────────────────────────────────────┐
│ 4. AI THEME DETECTION (Deep analysis)    │
│    • Generate LLM prompt with context     │
│    • Include working memory insights      │
│    • Validate prompt size                 │
│    • Process with Ollama                  │
│    • Parse and normalize response         │
└──────────┬───────────────────────────────┘
           │
           └─────────► RETURN THEME
```

## Market Signal Analysis Flow

Market signal analysis happens 60 seconds after token detection to allow time for on-chain activity:

```
┌────────────────────────┐
│  Token in Queue        │
│  (60s after launch)    │
└──────────┬─────────────┘
           │
           ▼
┌──────────────────────────────────────────┐
│     marketSignalAnalyzer.js              │
└──────────┬───────────────────────────────┘
           │
           ├─────────────┬─────────────┬─────────────┐
           │             │             │             │
           ▼             ▼             ▼             ▼
┌────────────────┐┌─────────────┐┌─────────────┐┌──────────────┐
│ Transaction    ││ Price Data  ││  Whale      ││  Liquidity   │
│ Count & Speed  ││ (if avail)  ││  Detection  ││  Analysis    │
└───────┬────────┘└──────┬──────┘└──────┬──────┘└──────┬───────┘
        │                │              │              │
        └────────────────┼──────────────┼──────────────┘
                         │              │
                         ▼              ▼
               ┌───────────────────────────────────┐
               │      Market Heat Calculation      │
               │   (weighted algorithm based on    │
               │    buyers, tx, volume, liquidity) │
               └───────────────┬───────────────────┘
                               │
                               ▼
               ┌───────────────────────────────────┐
               │        Trend Detection            │
               │   (comparison with metrics at     │
               │    previous time intervals)       │
               └───────────────┬───────────────────┘
                               │
                               ▼
               ┌───────────────────────────────────┐
               │        Return Market Signals      │
               │   (heat, buyer count, tx/minute,  │
               │    price, whales, liquidity)      │
               └───────────────────────────────────┘
```

## Perception Fusion Flow

When multiple signals are available, the system fuses them to create a unified understanding:

```
┌───────────────────────────────────────────────────────┐
│                 PERCEPTION FUSION                     │
└───────────────────────────────────────────────────────┘

┌───────────┐   ┌───────────┐   ┌───────────┐   ┌───────────┐
│ Theme     │   │ Vision    │   │ Market    │   │ Temporal  │
│ Analysis  │   │ Analysis  │   │ Signals   │   │ Context   │
└─────┬─────┘   └─────┬─────┘   └─────┬─────┘   └─────┬─────┘
      │               │               │               │
      └───────────────┼───────────────┼───────────────┘
                      │               │
                      ▼               ▼
┌──────────────────────────┐   ┌──────────────────────────┐
│    Signal Extraction     │   │     Signal Agreement     │
│  • Extract meaningful    │   │  • Check for conflicts   │
│    insights from each    │   │  • Calculate agreement   │
│    analysis module       │   │    score between signals │
└────────────┬─────────────┘   └────────────┬─────────────┘
             │                               │
             └───────────────┬───────────────┘
                             │
                             ▼
                  ┌────────────────────────┐
                  │ Confidence Calculation │
                  └────────────┬───────────┘
                               │
                               ▼
                  ┌────────────────────────┐
                  │  Quality Assessment    │
                  └────────────┬───────────┘
                               │
                               ▼
                  ┌────────────────────────┐
                  │ Generate Rich Summary  │
                  └────────────────────────┘
```

## Working Memory System

The contextManager maintains a rolling window of the 100 most recent tokens:

```
┌───────────────────────────────────────────────────────┐
│                 WORKING MEMORY SYSTEM                 │
└───────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────┐
│                   100-Token Buffer                      │
├─────────────────────────────────────────────────────────┤
│ ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐      ┌─────┐ ┌─────┐   │
│ │Token│ │Token│ │Token│ │Token│ ....  │Token│ │Token│   │
│ │ 100 │ │ 99  │ │ 98  │ │ 97  │      │  2  │ │  1  │   │
│ └─────┘ └─────┘ └─────┘ └─────┘      └─────┘ └─────┘   │
└─────────────────────────────────────────────────────────┘
                          │
         ┌────────────────┼───────────────────┐
         │                │                   │
         ▼                ▼                   ▼
┌──────────────────┐┌────────────────┐┌────────────────────┐
│  Theme Frequency ││  Market Mood   ││   Token Context    │
│• Count themes    ││• Activity level││• Find similar tokens│
│• Track shifts    ││• Theme diversity││• Create token groups│
│• Monitor trends  ││• Buyer behavior││• Provide context    │
└──────────────────┘└────────────────┘└────────────────────┘
```

## Scheduled Job Flows

The system runs several scheduled tasks:

```
┌──────────────────────────┐
│    Scheduler (jobs/)     │
└────────────┬─────────────┘
             │
    ┌────────┴───────┬────────────────┬──────────────────┐
    │                │                │                  │
    ▼                ▼                ▼                  ▼
┌─────────┐     ┌─────────┐     ┌──────────┐      ┌────────────┐
│ Every   │     │ Every   │     │ Every    │      │ Every      │
│ 1 min   │     │ 5 mins  │     │ 30 mins  │      │ 60 mins    │
└────┬────┘     └────┬────┘     └─────┬────┘      └─────┬──────┘
     │               │                │                  │
     ▼               ▼                ▼                  ▼
┌─────────┐     ┌─────────┐     ┌──────────┐      ┌────────────┐
│ Update  │     │ Snapshot│     │ Database │      │ Long-term  │
│dashboard│     │generator│     │ cleanup  │      │  analysis  │
└─────────┘     └─────────┘     └──────────┘      └────────────┘
```

## Error Recovery Flows

The system includes multiple error recovery mechanisms:

```
┌──────────────────────────────────────┐
│        Error Recovery Flows          │
└──────────────────┬───────────────────┘
                   │
        ┌──────────┴──────────┐
        │                     │
        ▼                     ▼
┌────────────────┐    ┌────────────────┐
│  WebSocket     │    │  Analysis      │
│  Disconnection │    │  Failure       │
└───────┬────────┘    └────────┬───────┘
        │                      │
        ▼                      ▼
┌────────────────┐    ┌────────────────┐
│1. Detect       │    │1. Catch error  │
│  connection    │    │  in try/catch  │
│  loss          │    │                │
└───────┬────────┘    └────────┬───────┘
        │                      │
        ▼                      ▼
┌────────────────┐    ┌────────────────┐
│2. Enter        │    │2. Log with     │
│  reconnecting  │    │  context       │
│  state         │    │                │
└───────┬────────┘    └────────┬───────┘
        │                      │
        ▼                      ▼
┌────────────────┐    ┌────────────────┐
│3. Calculate    │    │3. Fall back to │
│  backoff delay │    │  simpler       │
│  (exponential) │    │  analysis      │
└───────┬────────┘    └────────┬───────┘
        │                      │
        ▼                      ▼
┌────────────────┐    ┌────────────────┐
│4. Attempt      │    │4. Continue     │
│  reconnection  │    │  processing    │
│                │    │  pipeline      │
└───────┬────────┘    └────────┬───────┘
        │                      │
        ▼                      ▼
┌────────────────┐    ┌────────────────┐
│5. If successful│    │5. Flag token   │
│  resubscribe   │    │  for review    │
│  to streams    │    │  if needed     │
└───────┬────────┘    └────────────────┘
        │
        ▼
┌────────────────┐
│6. Resume       │
│  normal        │
│  operation     │
└────────────────┘
```

## Notification Flow

The notification engine monitors tokens for viral or suspicious patterns:

```
┌───────────────────────────┐
│      Token Analyzed       │
└─────────────┬─────────────┘
              │
              ▼
┌───────────────────────────┐
│   notificationEngine.js   │
└─────────────┬─────────────┘
              │
     ┌────────┴──────────┬───────────────┐
     │                   │               │
     ▼                   ▼               ▼
┌──────────┐      ┌─────────────┐  ┌─────────────┐
│ Viral    │      │ Suspicious  │  │ Hot Theme   │
│ Detection│      │ Detection   │  │ Detection   │
└────┬─────┘      └──────┬──────┘  └──────┬──────┘
     │                   │               │
     ▼                   ▼               ▼
┌──────────┐      ┌─────────────┐  ┌─────────────┐
│Check heat│      │Check rug risk│  │Check theme  │
│& buyers  │      │& anomalies   │  │acceleration │
└────┬─────┘      └──────┬──────┘  └──────┬──────┘
     │                   │               │
     └───────────────────┼───────────────┘
                         │
                         ▼
                ┌──────────────────┐
                │   Generate AI    │
                │   Notification   │
                └─────────┬────────┘
                          │
                          ▼
                ┌──────────────────┐
                │ Broadcast to Web │
                │    Dashboard     │
                └──────────────────┘
```

## See Also

- [ARCHITECTURE.md](./ARCHITECTURE.md) - System architecture overview
- [COMPONENT_GUIDE.md](./COMPONENT_GUIDE.md) - Component reference guide
