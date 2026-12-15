# Testing

## 1) Test Stack and Commands

`npm run typecheck`, `npm run lint`, and `npm run build` are defined in `ui/package.json`. Rust plugin tests use `cargo test` in `core/plugin/smartdns-ui/`. DNS engine tests are under `core/test/`.

## 2) Test Layout

Rust REST integration tests live in `core/plugin/smartdns-ui/tests/restapi_test.rs`, with a local test server and client under `tests/common/`.

## 3) Test Scope Matrix

| Area | Existing check | Pending |
|---|---|---|
| UI types and style | package scripts | Browser mobile/RTL review |
| Rust API | REST tests | X28 package integration |
| C resolver | `core/test/` | Fork-specific regressions |

## 4) Mocking and Isolation Strategy

Rust REST tests use `common::TestServer` and `common::TestClient`; they do not contact the X28. Browser acceptance on the real router is [TODO].

## 5) Coverage and Quality Signals

No coverage percentage has been measured for this fork. Build/test results must be recorded before release.

## 6) Evidence

- `ui/package.json`
- `core/plugin/smartdns-ui/tests/restapi_test.rs`
- `core/plugin/smartdns-ui/tests/common/client.rs`
- `core/test/Makefile`
