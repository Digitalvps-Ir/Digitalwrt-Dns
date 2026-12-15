# Development Conventions

## 1) Naming Rules

UI components use PascalCase exports and kebab-case filenames under `ui/src/components/`. Rust API handlers use `api_*` names in `http_server_api.rs`.

## 2) Formatting and Linting

The UI runs ESLint and TypeScript via `ui/package.json`. Rust formatting uses `cargo fmt`. The imported sources have not been reformatted as a whole.

## 3) Import and Module Conventions

UI modules use `@/` imports defined in `ui/tsconfig.json`. Rust internal modules use `crate::` imports in `core/plugin/smartdns-ui/src/http_server_api.rs`.

## 4) Error and Logging Conventions

`DataServer.fetch()` converts non-success HTTP responses to an error result. API handlers return `Result<Response<Full<Bytes>>, HttpError>`.

## 5) Testing Conventions

Rust REST tests start a local `TestServer` and use `TestClient` (`core/plugin/smartdns-ui/tests/`). UI quality scripts are in `ui/package.json`.

## 6) Evidence

- `ui/package.json`
- `ui/tsconfig.json`
- `ui/src/lib/backend/server.ts`
- `core/plugin/smartdns-ui/tests/restapi_test.rs`
