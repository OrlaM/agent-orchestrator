# Mobile app guide

Expo iOS/Android app. The repo-wide rules in [../../AGENTS.md](../../AGENTS.md) also apply. Setup, device builds, pairing and releases are in [README.md](README.md).

## Checks

```bash
npm ci                 # postinstall applies patches/
npm run typecheck
npx vitest run lib/<file>.test.ts
npm test
```

CI runs the last two whole-package commands on Node 20.

## Rules

- The app is a thin client of the daemon. No provider, lifecycle or status logic here: the daemon owns it.
- Screens are in `app/` (expo-router), logic in `lib/`, local native modules in `modules/`, dependency patches in `patches/`. Code shared with the desktop app is in `../shared/`.
- Development builds only; Expo Go cannot load the native modules.
- Never run `npm install --force`, and keep the `react` and `react-native` pins in `metro.config.js`. Two copies of React stop the app at launch.
- Install a new native build for changes to this fork. Over-the-air updates are disabled.
- Send pairing credentials only to the paired daemon.
- Released apps talk to newer and older daemons. Treat a missing route or field as an older daemon, and see `MobileAPIVersion` in `backend/internal/httpd/controllers/identity.go` before a breaking change.
