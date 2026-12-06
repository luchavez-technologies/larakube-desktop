# Desktop revamp: nothing to install, Cloud servers in one sign-in, apps as data

**Status:** approved to build, not started. Written for Antigravity.
**Repo:** desktop (most of the work). Parts in cli, cloud and runner are named per phase.
**Supersedes:** `lean-desktop-zero-install.md` (its goals are kept here; its wrong assumptions are corrected below).
**Already done:** `cli/plans/active/desktop-trim-and-cloud-suites.md`. Mail, Drive, Identity, Secrets and Backups are gone from Desktop and live in Cloud. Phase 0 moves that plan to `cli/plans/completed/`.
**Depends on:** `cli/plans/active/apps-as-data.md` for Phase 4 only.

Read `AGENTS.md`, ADR 0038 (Cloud's cluster access), ADR 0042 (env keys), and Desktop ADR 0027 (design system) first.

---

## Goal

A person downloads LaraKube Desktop and uses it **without opening a terminal or installing anything else**. If they use LaraKube Cloud, one sign-in shows their servers and apps, ready to use. Everything still works without Cloud.

---

## What the old zero-install plan got wrong (checked against the code)

| It said                                                      | What is true                                                                                                                                                                                                                                                                         | What this plan does                                                                                                                                      |
| :----------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Users must install kubectl, helm, doctl, aws-cli and gcloud. | Nothing uses helm or doctl. Desktop needs **the LaraKube CLI and kubectl**. OpenTofu is needed only to create a server from Desktop. gcloud and aws are needed only for those providers (gcloud also for any GKE cluster, through `gke-gcloud-auth-plugin`).                         | Install the CLI and kubectl on first launch. Install the others only when a flow needs them.                                                             |
| Bundle kubectl inside the app.                               | Desktop already downloads the CLI itself (`CliInstaller`), and the CLI already installs kubectl and OpenTofu (`larakube setup --tools=…`). The only problem is that a person has to go to Setup and click.                                                                           | Same mechanism, done automatically. No second install path. (See decision 1.)                                                                            |
| Cloud delivers the cluster's kubeconfig to Desktop once.     | Cloud holds no admin kubeconfig to deliver. ADR 0038 gives Cloud a read-only ServiceAccount plus install access minted per Job, which is never stored and never sent to a browser. Handing out a long-lived admin kubeconfig would make Cloud the keeper of everyone's cluster keys. | Desktop gets **short-lived, per-person** access from Cloud, plus the person's **own** admin access kept on their machine. (See decision 2 and ADR 0049.) |
| "Deploy" calls a Cloud API, and Cloud runs the pipeline.     | Cloud has no projects and no deploy API. That arrives with the GitHub App onboarding work (`cloud/plans/active/github-app-onboarding.md`, someone else's, not started).                                                                                                              | Deploy stays as it is today (`cloud:deploy` and CI). Phase 5 hooks Desktop up after Cloud ships projects.                                                |
| Local development uses OrbStack and is already zero-install. | OrbStack is gone. The local cluster is Kiri, which needs a container runtime.                                                                                                                                                                                                        | Local development is out of scope. It stays the developer path, under "Develop".                                                                         |
| Primary nav: Projects, Secrets, Deploy, Status.              | Env values are edited per project (`ProjectDotenv`). There is no separate secrets area to show.                                                                                                                                                                                      | Env stays on the project page. The nav is in Phase 3.                                                                                                    |

Kept from the old plan:

- Cloud never receives, stores or passes on env values. `dotenv:push` goes from Desktop to the cluster directly, as now (ADR 0042 rules apply).
- Nothing is removed. Power-user flows move under "Advanced".
- Signing out of Cloud leaves everything local working.

---

## Decisions

1. **Download tools on first launch; don't bundle them.** Desktop already downloads the CLI on first run, so kubectl follows the same path: the CLI's `setup --tools=kubectl`, into a folder the user owns, with no Homebrew, no admin password and no prompt.
    - **Why:** one install path; kubectl updates don't need a Desktop release; the installer stays small across four platform builds.
    - **The cost:** first launch needs the internet. Desktop already needs it to download the CLI.
2. **Cloud gives Desktop per-person access, never a stored admin key** (new CLI ADR 0049, written in Phase 2).
    - **On k3s servers LaraKube provisioned:** Desktop asks Cloud for a token that lasts minutes, signed by the team's own issuer. k3s already trusts that issuer (`CloudInstallerTrust`). The kubeconfig calls `larakube cloud:token <server>` as a kubectl credential plugin, so it is refreshed as needed and nothing long-lived is saved.
    - **What the token can do follows the person's team role.** Owners and Admins get full access. Members get access to the project and app namespaces only. Removing someone from the team cuts them off at their next token, with no key to rotate.
    - **The way out:** every person can choose "Keep my own access" on a server. Desktop fetches the server's own admin kubeconfig with **the person's SSH key** (k3s) or through the provider (managed clusters). It's stored only on that machine and never passes through Cloud. This is what keeps "works without Cloud" true.
    - **Managed clusters (GKE, DOKS, EKS)** come after k3s. GKE still needs gcloud, and the plan says so in the UI instead of pretending otherwise.
3. **Server creation stays in Desktop.** When signed in to Cloud, "Create server" offers "In LaraKube Cloud" (opens Cloud) first and "On my own account" (the existing wizard) second. Desktop must still create servers without Cloud.
4. **Desktop knows no app by name.** After apps-as-data, every app action goes through the general verbs (`tool:show`, `tool:logs`, `app:install`, `app:remove`, `tool:pause` …). Desktop's per-app code is deleted.
5. **The Setup page stops being a gate.** It becomes "Setup and repair" under Advanced. Missing tools are installed when a flow needs them, with a progress line, not a blocking checklist.

---

## Phases

Each phase ends with a STOP: run the full suite (the commit hook does), report, and wait for the owner before the next phase.

### Phase 0: check and tidy (no feature code)

1. Move `cli/plans/active/desktop-trim-and-cloud-suites.md` to `cli/plans/completed/`. Check `git status` in cli first; another agent may be editing it.
2. Mark `lean-desktop-zero-install.md` as superseded by this plan (one line at the top), or delete it if the owner agrees. It is untracked, so ask first.
3. **List every CLI call Desktop makes**, with the file and line: `grep` for `'larakube'`, `->call(`, `->run(` and the command names under `app/`. Write the list in this plan under "Phase 0 findings". Mark each call that names one app (`{tool}:show`, `{tool}:logs`, `supabase:…`, and so on).
4. **Check how `larakube setup --tools=kubectl` installs kubectl** on macOS, Linux and Windows (WSL): where it puts the binary, whether it needs Homebrew, sudo or a prompt. Record it. Phase 1 depends on this answer.
5. **Check what admin access a person has today** to a server LaraKube Cloud provisioned: is their SSH key on it (`UserSshKey`, `ServerSshAccess`), and can `cloud:configure` fetch the kubeconfig over it? Record it. Phase 2's way out depends on this.

**STOP.** Report the findings.

### Phase 1: nothing to install (Desktop and CLI; no Cloud)

1. **On first launch,** Desktop installs the LaraKube CLI (existing `CliInstaller`), then runs `larakube setup --tools=kubectl --no-interaction --json` in the background. The window shows one calm progress line. It does not block the Dashboard.
2. **Fix the CLI's kubectl install** if Phase 0 found it needs Homebrew, sudo or a prompt: install the official binary into the CLI's own bin folder, check the published SHA-256, and use the latest stable kubectl (search the web for the current release before pinning; never guess).
3. **Desktop prefers the tools in that folder** over any on the system (`ToolLocator`), so a broken or old system kubectl doesn't break Desktop.
4. **Install on demand:** OpenTofu when "Create server on my own account" starts; gcloud or aws only on that provider's path. Each shows a progress line inside the flow that needs it.
5. **The Setup page moves under Advanced** as "Setup and repair": status, reinstall and channel switch (existing `ReadinessCheck`). The onboarding wizard no longer stops on missing tools.
6. **Windows:** the WSL path keeps its own plan (`10-windows-installer-with-wsl.md`). This phase only makes sure kubectl inside LaraKube Linux installs the same way.

**Tests:** Pest with `Process::fake()`: first launch runs the CLI install then the kubectl install; a failure shows a retry; Desktop picks its own kubectl over the system one; Create server installs OpenTofu first when it's missing.
**Live check by the owner:** a new macOS user account with no Homebrew and no kubectl. Install Desktop, open it, and reach a working Dashboard without a terminal.

**STOP.**

### Phase 2: one sign-in to Cloud (cli, cloud, desktop; ADR 0049)

1. **Write CLI ADR 0049,** "Desktop reaches Cloud servers with short-lived, per-person tokens": decision 2 above, plus what Members can and can't reach.
2. **Cloud:**
    - `POST /api/v1/servers/{server}/access-token`, authenticated as the signed-in person, scoped to their team.
        - It returns a token signed by the team's issuer (OpenBao signs; the key never leaves it), audience = that server, lifetime about 10 minutes, with a group claim from the person's role.
        - Refuse servers that aren't k3s servers LaraKube provisioned, and teams whose plan doesn't allow it.
        - Write an audit-log entry for each token.
    - `GET /api/v1/servers` for the signed-in person: id, name, provider, kind (k3s or managed), and API address.
    - Reuse the issuer behind `CloudInstallerTrust` and the existing token endpoint code. No new signing key.
3. **CLI:**
    - `cloud:servers --json` lists the person's Cloud servers.
    - `cloud:connect <server>` writes a kubeconfig context whose user runs `larakube cloud:token <server>` (kubectl's `exec` credential format, `client.authentication.k8s.io/v1`). It is safe to run twice: it updates the context in place.
    - `cloud:token <server>` prints the ExecCredential JSON and caches the token until shortly before it expires.
    - `cloud:keep-access <server>` fetches the server's own admin kubeconfig with the person's SSH key into a separate context (`<name>-own`). It never sends anything to Cloud.
    - The k3s side: RBAC bindings for the role groups (Owner and Admin → cluster-admin; Member → `edit` in project and app namespaces only), applied when Cloud provisions a server and by a re-runnable `cloud:access:roles` for existing servers.
    - These are commands a person runs, not Cloud runner verbs, so the runner allow-list doesn't change.
4. **Desktop:**
    - After sign-in (existing `cloud:login` device grant), the Servers page shows the person's Cloud servers with a "LaraKube Cloud" badge, connected automatically through `cloud:connect`.
    - A "Keep my own access" button on each Cloud server, with one sentence on why: "So you can still reach this server if you stop using LaraKube Cloud."
    - Signing out removes the Cloud contexts and keeps the `-own` ones.

**Tests:**

- Cloud: Pest on the host only. Token issued for one's own team; refused for another team's server; Member gets the Member group; audit entry written.
- CLI: `cloud:connect` twice gives one context; `cloud:token` output matches the ExecCredential schema and uses the cache.
- Desktop: sign-in lists and connects servers; sign-out keeps the own-access contexts.

**Live check by the owner** on cloud.test with the dev runner and a local k3s server:

- sign in from Desktop and see the server;
- open an app's logs;
- remove yourself from the team and confirm the next kubectl call is refused;
- confirm "Keep my own access" still works afterwards.

**STOP.**

### Phase 3: navigation and plain words (Desktop UI)

**The sidebar becomes:**

- **Home** (the Dashboard).
- **Projects**, **Apps** and **Servers**.
- **Develop:** Local, Dev Boxes.
- **Advanced:** Plex Commons, Activity, Setup and repair.
- **Settings** and **Help** at the bottom.

Every item keeps its icon (Cloud ADR 0001 / Desktop ADR 0027).

**Other changes:**

- **Create server** offers "In LaraKube Cloud" first when signed in, and "On my own account" second (decision 3).
- **Words:** review every page title and empty state for people who aren't developers. Say "server" and "app", never "context", "namespace" or "cluster tool" outside Advanced.
- **No routes are removed.** Old URLs keep working.

**Tests:** update `DashboardTest`, the layout tests and the Wayfinder routes. Check every page in the running app (`php artisan native:serve` or the dev build) in light and dark.

**STOP.**

### Phase 4: Desktop knows no app by name (after apps-as-data Phase 1 ships)

1. **Replace every per-app CLI call** found in Phase 0 with the general verb:
    - `{tool}:show --json` → `tool:show <slug> --json`;
    - `{tool}:logs --json` → `tool:logs <slug> --json`;
    - and so on.
    - This must land **before** apps-as-data deletes those commands. That plan's "Commands that go away" depends on it.
2. **Delete Desktop's app-specific code:**
    - `SupabaseFunctionsController`, `SupabaseMcpController` and their pages and routes;
    - any branch on an app's slug in `ToolCatalog`, `ToolInspector`, `ToolCredentials` and the `tools/` pages.
    - What they showed comes from the app's definition (`tool:show --json` gains the fields), or moves to the app's own web page.
3. **The Apps page lists data apps** from `tool:catalog --json`, which apps-as-data already provides.
4. **Commit as `refactor(apps): …`** in Desktop, since nothing user-facing is removed. If a page goes away, use `feat(apps)!:` with a `BREAKING CHANGE:` footer.

**Verification:** `grep` in Desktop finds no app slug outside test fixtures; the full suite passes; install, view, pause and remove n8n from Desktop on Kiri.

**STOP.**

### Phase 5: deploy through Cloud (blocked; don't start)

This waits until Cloud has projects (the GitHub App onboarding work). When it does:

- Desktop's Deploy button calls Cloud for projects connected to Cloud, and shows the run's status by polling Cloud;
- projects not on Cloud keep `cloud:deploy` and CI exactly as today.

Write that phase out properly when Cloud's project API exists. Don't build Desktop against an API that isn't there.

---

## Rules

- **Run the whole suite before saying anything is done.** The commit hook runs it. Never use `--no-verify`.
- **One heavy process at a time.**
- **Desktop migrations:** run both `migrate` and `php artisan native:migrate`.
- **Cloud tests run on the host only,** never in a pod.
- **Commits:** Conventional Commits. Desktop work goes on feature branches into `develop`. Cloud work goes on `develop`, then fast-forward `main`; the owner pushes Cloud.
- **The owner runs `./build` in cli.**
- **Before choosing a kubectl version or any tool,** check its latest release on the web.
- **No native dropdowns. An icon on every labelled control.**
- **Never put a token, kubeconfig or secret** in a command line, a log, or a run's output. Use environment variables and files with mode 0600.
- **Check `git status --porcelain` before every commit.** Other agents edit these repos.

---

## Phase 0 findings

(Antigravity fills this in.)

## Progress

- [ ] Phase 0
- [ ] Phase 1
- [ ] Phase 2 (ADR 0049)
- [ ] Phase 3
- [ ] Phase 4 (after apps-as-data Phase 1)
- [ ] Phase 5 (blocked on Cloud projects)
