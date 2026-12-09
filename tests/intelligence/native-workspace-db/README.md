# Native workspace disposable database qualification

This runner checks the native workspace/link and reviewed measurement import transactions against a fresh local PostgreSQL cluster with synthetic identities and fixtures. It does not connect to Supabase, read hosted credentials, copy customer rows or apply migrations to a deployed database. It supplements the JavaScript native workspace tests and the isolated app smoke test.

## Requirements

Run from the application root as a non-root local user in Linux, using an already installed `@embedded-postgres/linux-x64` runtime and its `pg` package. The runtime directory passed on the command line must contain its `package.json` and `node_modules`. The runner does not install packages or start Docker. A different database environment needs its own reviewed runner; this script does not accept a hosted connection URL.

```bash
QC_DB_EVIDENCE_DIR=../development-r721/quote \
  node tests/intelligence/native-workspace-db/run-local.mjs /absolute/path/to/postgres-test
```

Set `QC_DB_EVIDENCE_DIR` for every new checkpoint. A relative path is resolved from the application root; an absolute path is also accepted. Without this override the original R7.2 default remains `../development-r72/quote`, so a rerun would replace that checkpoint's result and log files.

## What it runs

The runner creates a private temporary cluster, chooses an available loopback-only port, loads the existing synthetic quote/import schema and the exact native migrations listed in `run-local.mjs`, then executes the three assertion files in this directory. It also uses independent database sessions to check concurrent same-job creation, a source-revision conflict and replay after a caller disconnects.

The native application functions under test are loaded from the repository. The synthetic bootstrap deliberately supplies the minimal supporting schema and native gateway fixtures; passing this harness does not establish compatibility with an unknown hosted schema, deployed migration history or business data.

## Evidence and cleanup

The evidence directory receives `local-db-result.json` with per-file SHA-256 and assertion outcomes, and `local-db-log.txt` with PostgreSQL output. Temporary credentials are generated locally, are never printed, and their password file is removed after initialization. The `finally` cleanup closes sessions, stops the temporary server and removes its temporary cluster directory on both success and failure. An interrupted operating-system process can still require local cleanup.

The process exits nonzero on failure. Only a `pass` result together with `serverStopped: true` and `temporaryClusterRemoved: true` is a successful completed run. Preserve its output alongside the corresponding source checkpoint. No production qualification or migration approval is implied by the result.
