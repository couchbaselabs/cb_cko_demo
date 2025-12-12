# Couchbase Lite CKO Demo - AGENTS.md

## Project Overview

A React Native Expo application demonstrating Couchbase Lite mobile database capabilities with Sync Gateway integration.

## Tech Stack

- **Framework**: React Native with Expo SDK 52
- **Language**: TypeScript
- **Navigation**: Expo Router (file-based routing)
- **Database**: Couchbase Lite via `cbl-reactnative` (v0.6.3)
- **Sync**: Couchbase Sync Gateway (WebSocket replication)

## Software Versions

| Package | Version |
|---------|---------|
| React Native | 0.76.3 |
| Expo SDK | 52.0.0 |
| Expo Router | 4.0.0 |
| cbl-reactnative | 0.6.3 |
| Couchbase Lite | 3.2.x |
| React | 18.3.1 |
| TypeScript | 5.3.3 |

## Project Structure

```
cb_cko_demo/
├── cb_cko_demo_app/           # Main Expo app
│   ├── app/                   # Expo Router pages
│   │   ├── _layout.tsx        # Root layout with navigation
│   │   ├── index.tsx          # Home screen (dashboard)
│   │   ├── products.tsx       # Products collection view
│   │   └── vectors.tsx        # Vectors collection view
│   ├── providers/
│   │   └── DatabaseProvider.tsx  # React context for DB access
│   ├── services/
│   │   └── database.service.ts   # Couchbase Lite operations
│   ├── ios/                   # iOS native project
│   ├── app.json               # Expo configuration
│   └── package.json           # Dependencies
└── README.md
```

## Database Schema

- **Database Name**: `db`
- **Scope**: `catalog`
- **Collections**:
  - `products` - Product catalog data
  - `vectors` - Vector embeddings for search
  - `myItems` - User-captured items with image blobs (requires `owner` field for channel sync)

## Sync Gateway Configuration

- **URL**: `wss://vexlc6f-ekguwo9l.apps.cloud.couchbase.com:4984/cko`
- **Auth**: Basic authentication (username/password)
- **Mode**: One-time pull replication

## Commands

```bash
# Navigate to app directory
cd cb_cko_demo_app

# Install dependencies
npm install

# Start Metro bundler
npm start

# Run on iOS simulator
npm run ios

# Run on Android
npm run android

# Prebuild native projects (if needed)
npx expo prebuild --clean
```

## Development Notes

### Couchbase Lite Plugin

The `cbl-reactnative` plugin requires native modules and cannot run in Expo Go. Use `expo run:ios` or `expo run:android` for development builds.

### iOS Requirements

- Xcode 15+
- iOS 13.0+ deployment target
- Pod install required after prebuild

### Key Files

- `services/database.service.ts` - All Couchbase Lite operations
- `providers/DatabaseProvider.tsx` - React context for database access
- `app/index.tsx` - Main dashboard with sync controls
- `app/products.tsx` - Products collection browser
- `app/vectors.tsx` - Vectors collection browser

## Project Phases

- **Crawl** ✅: Basic setup, database initialization, sync button
- **Walk** ✅: Collection viewers, settings page, improved UX
- **Run** 🚧: Visual product search (camera → vector query → results)

See [RUN.md](RUN.md) for Run phase implementation details.
