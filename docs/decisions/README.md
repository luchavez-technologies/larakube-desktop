# Architecture Decision Records (Desktop)

Short, durable records of _why_ the LaraKube Desktop application works the way it does — the decisions and trade-offs that aren't obvious from the code alone. Each ADR is self-contained: read it without needing the conversation that produced it.

These live in the repo (not in anyone's local notes) so contributors and AI agents share the same context, and so knowledge-graph and RAG tooling can index them.

## Format

One decision per file, `NNNN-kebab-title.md`, with **Status / Context / Decision / Consequences**. Statuses: `Accepted`, `Superseded by NNNN`, `Proposed`.

## Index

| #                                                                            | Decision                                                                                                       | Status   |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------- |
| [0001](0001-drive-the-cli-never-embed-it.md)                                 | Drive the LaraKube CLI as a subprocess; never embed its code                                                   | Accepted |
| [0002](0002-isolated-environment-for-every-cli-call.md)                      | Every CLI call runs in an isolated environment                                                                 | Accepted |
| [0003](0003-run-output-and-json-contract.md)                                 | How runs report progress and results                                                                           | Accepted |
| [0004](0004-server-is-the-source-of-truth.md)                                | Ask the server; show fast answers first; cache slow ones                                                       | Accepted |
| [0005](0005-no-app-login.md)                                                 | No app-level login                                                                                             | Accepted |
| [0006](0006-cancel-lets-opentofu-finish.md)                                  | Cancel stops the CLI but lets OpenTofu save its state                                                          | Accepted |
| [0007](0007-windows-via-a-bundled-wsl-distro.md)                             | Windows runs the CLI inside a bundled WSL distro                                                               | Accepted |
| [0008](0008-workshop-deploys-build-locally-first.md)                         | Workshop deploys build locally first; CI builds come second                                                    | Accepted |
| [0009](0009-skeletons-not-spinners-for-loading-sections.md)                  | Skeletons, not spinners, for sections waiting on data                                                          | Accepted |
| [0010](0010-tool-deploy-options-are-cli-described-never-hand-curated.md)     | A tool's deploy options come from the CLI's own `initFields`, never a hand-curated per-app list                | Accepted |
| [0011](0011-external-links-never-trigger-inertia-visits.md)                  | External links use background `/open` dispatch; never trigger Inertia visits                                   | Accepted |
| [0012](0012-desktop-navigation-performance-and-caching.md)                   | Subprocess caching, sentinel timeout guards, and Inertia v3 navigation primitives                              | Accepted |
| [0013](0013-always-paginate-large-data-lists.md)                             | Always paginate high-cardinality data lists (Mail, Activity, Projects, Servers)                                | Accepted |
| [0014](0014-nativephp-runtime-security-and-os-integration.md)                | NativePHP runtime configuration, security scrubbing, OS disks, and child processes                             | Accepted |
| [0015](0015-nativephp-settings-facade-over-browser-localstorage.md)          | Use NativePHP Settings facade over browser LocalStorage for persistent application state                       | Accepted |
| [0016](0016-interactive-simulation-engine-xyflow-motion.md)                  | Interactive Request Simulation Engine via React Flow and Motion                                                | Accepted |
| [0017](0017-always-run-native-migrate-after-adding-migrations.md)            | Always run `php artisan native:migrate` after adding or changing a migration                                   | Accepted |
| [0018](0018-database-first-background-sync-and-tabbed-service-pages.md)      | Database-first background sync and tabbed UI for cluster service pages                                         | Accepted |
| [0019](0019-scope-mutating-router-calls-with-only.md)                        | Scope every mutating router call with `only` — never trigger a full-page reload for a small action             | Accepted |
| [0020](0020-inertia-forms-sanitation-precognition-and-optimistic-updates.md) | Standardize UI forms on Inertia `<Form>`, `SanitizingFormRequest`, Precognition, and optimistic updates        | Accepted |
| [0021](0021-push-data-changes-to-the-ui.md)                                  | Push data changes to the UI through NativePHP events; polling is the fallback                                  | Accepted |
| [0022](0022-name-the-wsl-system-larakube-linux.md)                           | Call the WSL system "LaraKube Linux"; keep `larakube-ubuntu` as its technical name                             | Accepted |
| [0023](0023-sqlite-immediate-transactions.md)                                | SQLite transactions are IMMEDIATE, so concurrent writers wait instead of failing                               | Accepted |
| [0024](0024-app-configuration-transparency.md)                               | An app's configuration is fully visible; Secret values are revealed one at a time                              | Accepted |
| [0025](0025-no-native-browser-dialogs.md)                                    | No native browser dialogs (`window.confirm`, `alert`, or `prompt`); use `<ConfirmModal>`                       | Accepted |
| [0026](0026-published-electron-project-upgrades.md)                          | The published Electron project is upgraded by three-way merge, against a written list of our changes           | Accepted |
| [0027](0027-desktop-follows-cloud-design-system.md)                          | LaraKube Desktop follows LaraKube Cloud's design system (shadcn neutral, colour only for status)               | Accepted |
| [0028](0028-desktop-is-for-people-who-build-software.md)                     | LaraKube Desktop is for people who build software; Windows requires WSL2; plain words with the real term shown | Accepted |

Cross-cutting decisions recorded in the LaraKube CLI repo also apply to Desktop, e.g. [CLI ADR 0046: versioning across LaraKube software](../../../cli/docs/decisions/0046-versioning-across-larakube-software.md).
