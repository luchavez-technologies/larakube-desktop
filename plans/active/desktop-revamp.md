# Desktop revamp: nothing to install, Cloud servers in one sign-in, env editing in Cloud, apps as data

**Status:** approved to build, not started. Written for Antigravity.
**Repo:** desktop (most of the work). The cli, cloud and runner parts are named in each phase. Phase 3 is mostly Cloud work; `cloud/plans/active/env-editing-in-cloud.md` points here.
**Supersedes:** `lean-desktop-zero-install.md`. Its goals are kept here, and the assumptions it got wrong are corrected below.
**Already done:** `cli/plans/active/desktop-trim-and-cloud-suites.md`. Mail, Drive, Identity, Secrets and Backups are gone from Desktop and live in Cloud. Phase 0 moves that plan to `cli/plans/completed/`.
**Depends on:** `cli/plans/active/apps-as-data.md`, for Phase 5 only.

Read these first:

- `AGENTS.md`;
- desktop ADR 0001 (drive the CLI as a subprocess), ADR 0002 (isolated environment per call), ADR 0007 (Windows runs the CLI in WSL), ADR 0027 (design system) and **ADR 0028 (Desktop is for people who build software; WSL2 required on Windows; plain words with the real term shown)**;
- CLI ADR 0038 (Cloud's cluster access) and ADR 0042 (env keys).

---

## Goal

Desktop is for people who build software, from beginners vibe coding their first app to experienced developers (ADR 0028). People who only want apps running go to LaraKube Cloud.

- **Nothing to install.** A person downloads LaraKube Desktop and uses it without opening a terminal, installing anything else, or clicking an install button.
- **One sign-in to Cloud.** It shows their servers and apps, ready to use, and gives them their own access to their servers, which also works in kubectl and k9s.
- **Env values can be changed in Cloud too,** for projects and apps, without Cloud ever keeping them.
- **Everything still works without Cloud.**

---

## What the old zero-install plan got wrong (checked against the code)

| It said                                                                                             | What is true                                                                                                                                                                                                                                                                                      | What this plan does                                                                                                                                              |
| :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Users must install kubectl, helm, doctl, aws-cli and gcloud.                                        | **Nothing uses helm or doctl.** Desktop needs **the LaraKube CLI and kubectl**. OpenTofu is needed only to create a server from Desktop. gcloud and aws are needed only for those providers; gcloud is also needed for any GKE cluster, through `gke-gcloud-auth-plugin`.                         | **Bundle kubectl** with Desktop. **Install the other tools by themselves** when a flow first needs them.                                                         |
| Cloud delivers the cluster's kubeconfig to Desktop once.                                            | **Cloud holds no admin kubeconfig to deliver.** ADR 0038 gives Cloud a read-only ServiceAccount, plus install access minted per Job that is never stored and never sent to a browser. A shared admin key handed to everyone also can't be taken back from one person without rotating it for all. | **Each person gets their own access,** created on their machine; see decision 2 and ADR 0049.                                                                    |
| "Deploy" calls a Cloud API, and Cloud runs the pipeline.                                            | **Cloud has no projects and no deploy API.** That comes with the GitHub App onboarding work (`cloud/plans/active/github-app-onboarding.md`, someone else's, not started).                                                                                                                         | **Deploy stays as it is today** (`cloud:deploy` and CI). Phase 6 hooks Desktop up once Cloud has projects. Env editing in Cloud doesn't wait for that (Phase 3). |
| Cloud never handles env values.                                                                     | Kept in spirit: Cloud never **stores** them. But people need to change an API key from Cloud.                                                                                                                                                                                                     | **Cloud passes a new value through once, write-only, and keeps nothing** (decision 4, ADR 0050).                                                                 |
| Windows needs kubectl, aws, gcloud and OpenTofu outside WSL, so servers can be created without WSL. | Only true while Desktop served people who don't build software. They now use Cloud, and builders need WSL anyway.                                                                                                                                                                                 | **WSL2 is required on Windows** and every command runs in the LaraKube Linux distro (ADR 0028). The Windows-host tool paths are removed in Phase 1.              |
| Local development uses OrbStack and is already zero-install.                                        | **OrbStack is gone.** The local cluster is Kiri, which needs a container runtime.                                                                                                                                                                                                                 | **Out of scope.** Local development stays as it is, under "Develop".                                                                                             |

---

## Decisions

### 1. kubectl ships inside Desktop

**What ships:**

- **macOS and Linux:** the official kubectl binary for each platform build (macOS arm64 and x64, Linux x64 and arm64) is placed in the app bundle and signed and notarized with it.
- **Windows:** kubectl ships only inside the LaraKube Linux WSL image (ADR 0007). There is no Windows build of kubectl or any other tool: Desktop requires WSL2 on Windows and runs every command there (ADR 0028).

**How it's used:**

- **Desktop passes its kubectl to every CLI run,** as `LARAKUBE_KUBECTL=<path>` in the run's environment (ADR 0002). The CLI's `CliTool::KUBECTL->resolveBinary()` uses that first, then falls back to the system one, so a missing, old or broken system kubectl never affects Desktop.
- **It is not put on the person's PATH.** Their own terminal, kubectl and k9s keep whatever they installed. The access contexts Desktop writes (decision 2) work with those too.

**Keeping it current:**

- The version is pinned in one file (`build/kubectl.json`: version, plus a SHA-256 per platform), and the build checks every checksum.
- A scheduled CI job opens a pull request when a new stable kubectl ships.
- kubectl is supported against servers one minor version either side of it, so updating it with each Desktop release is enough.
- Look up the latest stable release on the web before pinning. Never guess.

**Why bundle it:**

- nothing to wait for on first launch;
- it works offline;
- it's signed with the app;
- there's no button to click.

**What it costs:** about 50 MB per build, and a kubectl update needs a Desktop release.

**Other tools are still downloaded,** by themselves, the first time a flow needs them, with a progress line inside that flow:

- the LaraKube CLI, through the existing `CliInstaller` on first launch, so channel switching still works;
- OpenTofu, when "Create server on my own account" starts;
- gcloud or aws, on that provider's path.

### 2. Everyone gets their own access to their servers, automatically

There are two layers, and both are set up without the person doing anything.

**Day-to-day access: a token that lasts minutes, from Cloud** (k3s servers LaraKube provisioned).

- Desktop's kubeconfig context for a Cloud server runs `larakube cloud:token <server>` as a kubectl credential plugin.
- Cloud returns a token of about 10 minutes, signed by the team's own issuer, which k3s already trusts (`CloudInstallerTrust`).
- What the token can do follows the person's team role:
    - Owners and Admins get full access;
    - Members get the project and app namespaces only.
- Removing someone from the team cuts this access off at their next token.

**Their own access, which works without Cloud: a personal certificate.**

- When an Owner or Admin first connects a server, Desktop does this in the background:
    1. it makes a private key **on the person's machine**;
    2. it sends a Kubernetes `CertificateSigningRequest` for the identity `larakube:<team>:<user>` (using the Cloud token above);
    3. it approves the request and saves the certificate.
- A `ClusterRoleBinding` named after the person gives that identity cluster-admin.
- **The private key never leaves the machine,** and nothing goes through Cloud.
- The context is written to `~/.kube/config` as `<server>-own`, so their own kubectl and k9s work with it straight away.
- **The certificate lasts one year.** Desktop renews it by itself while the person is still allowed.
- **Removing someone from the team** deletes their `ClusterRoleBinding`, through a runner Job. Their certificate then can do nothing, and nobody else's access is touched.
- **If the team stops using Cloud,** these certificates keep working until they expire, and an admin can renew them with plain kubectl.

**Servers created from Desktop** already give the person the server's admin kubeconfig and SSH access during provisioning; Phase 0 confirms exactly what. Nothing changes for them, except that the context is also written to `~/.kube/config`.

**SSH:**

- On the first sign-in, Desktop creates an SSH key for the person if they have none, the same way it already does when creating servers, and registers the public key with Cloud (`UserSshKey`).
- Cloud adds it to the servers that person may reach as Owner or Admin (`ServerSshAccess`), and removes it when they leave the team.
- Members get no SSH.

**Managed clusters (GKE, DOKS, EKS)** come after k3s. GKE still needs gcloud, and the UI says so instead of pretending otherwise.

### 3. Server creation stays in Desktop

When signed in to Cloud, "Create server" offers "In LaraKube Cloud" first, which opens Cloud, and "On my own account" second (the existing wizard). Desktop must still be able to create servers without Cloud.

### 4. Env values: Cloud writes them, never keeps them, never shows a secret (CLI ADR 0050)

**Where values live** doesn't change. They stay in the cluster, in OpenBao when the server has it, and in the developer's local `.env.<env>`. The same ADR 0042 classifier decides what counts as a secret, a setting or a build-time key.

**What Cloud shows:**

- every key's name;
- the value of **settings**;
- for **secrets**, only "Set", plus when and by whom it was last changed.

These come from a snapshot that a runner Job returns. Cloud's read-only access is never widened to read Secrets.

**What Cloud can do:** set, change or remove a value, and optionally restart the app so it uses the new value. Cloud keeps no copy of the value:

- **For a secret,** the new value goes only into the runner Job's own Kubernetes Secret, the same pattern as the suites' `/secrets/suite.json`, which is deleted with the Job.
- **For a setting,** the value is kept only for that one Job.
- **It is never stored in Cloud's database, logs, or a Job's arguments.**
- **The audit log records the key name, who changed it and when;** never the value.

**Build-time keys** (`VITE_*` and the like, per ADR 0042) take effect only when the app is rebuilt. Cloud says so and doesn't offer a restart for them.

**Desktop never silently undoes a change made in Cloud.** Every change records who changed what and when on the cluster object. Before `dotenv:push`:

- Desktop's env page shows "Changed in LaraKube Cloud by <name>, <time> ago" next to those keys, with a "Get the new value" action;
- a push leaves those keys alone unless the person chooses to overwrite them.

### 5. Desktop knows no app by name

After apps-as-data, every app action goes through the general verbs: `tool:show`, `tool:logs`, `app:install`, `app:remove`, `tool:pause` and so on. Desktop's per-app code is deleted.

### 6. Setup stops being a gate

The Setup page becomes "Setup and repair". Nothing blocks the first launch.

### 7. Plain words, with the real term always shown (ADR 0028)

Every label leads with the plain word and shows the technical term beside it, for example "Server" with the context name in small text, or "Running copies (pods)". Errors say in plain words what went wrong, then show the raw output under a collapsible "Details". Never invent a name that replaces a Kubernetes or Laravel term: beginners paste errors into AI assistants, which use the real terms.

---

## Phases

Each phase ends with a STOP: run the full suite (the commit hook does), report, and wait for the owner before going on.

**Order:** Phases 1 and 2 are mostly Desktop and the CLI. Phase 3 is mostly Cloud, the CLI and the runner, and can be built alongside them.

### Phase 0: check and tidy (no feature code)

1. **Tidy the old plans.**
    - Move `cli/plans/active/desktop-trim-and-cloud-suites.md` to `cli/plans/completed/`. Check `git status` in cli first; another agent may be editing it.
    - Mark `lean-desktop-zero-install.md` as superseded by this plan, with one line at the top. Or delete it, if the owner agrees: it is untracked, so ask first.
2. **List every LaraKube CLI call Desktop makes,** with the file and line:
    - `grep` for `'larakube'`, `->call(` and `->run(`, and for the command names, under `app/`;
    - mark each call that names one app (`{tool}:show`, `{tool}:logs`, `supabase:…`, and so on).
3. **List every place the CLI runs kubectl,** and confirm they all go through `CliTool::KUBECTL->resolveBinary()`. Any that run plain `kubectl` must be fixed in Phase 1.
4. **Record what a person gets today:**
    - when Desktop creates a server: the kubeconfig, its context name, the SSH key, and where each lives;
    - when Cloud creates one: is their SSH key on it (`UserSshKey`, `ServerSshAccess`)?
5. **Check that k3s signs `CertificateSigningRequest`s** for the `kubernetes.io/kube-apiserver-client` signer, and what `expirationSeconds` it honours. Search the k3s docs and test it on a local k3s server.
6. **Record where `dotenv:push` and `tool:env:set` write each kind of key** (ConfigMap, Secret, OpenBao path), so Phase 3 writes to exactly the same places.

Write the answers under "Phase 0 findings" below.

**STOP.**

### Phase 1: nothing to install (Desktop, CLI and the WSL image; no Cloud)

1. **Bundle kubectl** as decision 1 describes:
    - `build/kubectl.json` with the version and checksums;
    - the build step that downloads, checks and places the binary for each platform;
    - signing and notarization on macOS;
    - kubectl added to the LaraKube Linux image for Windows.
2. **The CLI honours `LARAKUBE_KUBECTL`** in `resolveBinary()`. Fix any plain `kubectl` calls that Phase 0 found.
3. **Desktop sets `LARAKUBE_KUBECTL`** on every CLI run, and uses the same binary for its own kubectl calls (`ToolLocator`).
4. **First launch** installs the LaraKube CLI in the background with one calm progress line. It doesn't block the Dashboard, and on failure it offers a retry.
5. **Install on demand:** OpenTofu when "Create server on my own account" starts, and gcloud or aws on that provider's path, each with a progress line inside the flow.
6. **Setup becomes "Setup and repair":** status, reinstall, and channel switch. Onboarding no longer stops on missing tools.
7. **Windows requires WSL2 (ADR 0028):**
    - Remove the Windows-host paths: `runsOnWindowsHost()` and its callers for kubectl, aws, gcloud, OpenTofu, k9s, ssh and the LaraKube CLI (Phase 0 lists the files; about 16). On Windows every command runs in the LaraKube Linux distro.
    - The Windows installer checks that WSL2 can run (virtualization on, enough rights) **before** installing anything. If it can't, it says so plainly and links to LaraKube Cloud. It never fails halfway.
    - Mark `cli/plans/active/delegate-windows-desktop-logic-to-cli.md` as retired where it moves work out of WSL.
    - Commit as `feat(windows)!:` with a `BREAKING CHANGE:` footer: Windows without WSL2 is no longer supported.
8. **A scheduled CI workflow** opens a pull request when a newer stable kubectl exists.

**Tests:** Pest with `Process::fake()`:

- every CLI run gets `LARAKUBE_KUBECTL`;
- Desktop uses its own kubectl over the system one;
- first launch installs the CLI, and retries after a failure;
- Create server installs OpenTofu first when it's missing.

**Live check by the owner:** a new macOS user account with no Homebrew and no kubectl. Install Desktop, open it, and use a local or remote server without a terminal.

**STOP.**

### Phase 2: one sign-in to Cloud, and everyone's own access (cli, cloud, desktop; ADR 0049)

1. **Write CLI ADR 0049,** "People reach their servers with short-lived Cloud tokens and their own certificates": decision 2, including what Members can and can't reach, and how removing someone works.
2. **Cloud:**
    - **`GET /api/v1/servers`** for the signed-in person: id, name, provider, kind (k3s or managed), API address, and their role.
    - **`POST /api/v1/servers/{server}/access-token`:**
        - it returns a token signed by the team's issuer (OpenBao signs; the key never leaves it), with audience = that server, a lifetime of about 10 minutes, and a group claim from the person's role;
        - it refuses another team's servers, and servers that aren't k3s servers LaraKube provisioned;
        - it writes an audit-log entry for each token.
    - **`POST /api/v1/me/ssh-keys`** registers the person's public key. Cloud adds it to the servers they may reach as Owner or Admin, and removes it when they leave the team or lose that role.
    - **When someone leaves the team or loses Owner or Admin,** a runner Job deletes their `ClusterRoleBinding`s and SSH key on every team server. Add the new verb to the runner allow-list (see `AGENTS.md`, "New CLI Commands That LaraKube Cloud Runs").
3. **CLI:**
    - `cloud:servers --json`.
    - `cloud:connect <server>`:
        - it writes or updates the `<server>` context, whose user runs `larakube cloud:token <server>`, in kubectl's `exec` credential format (`client.authentication.k8s.io/v1`);
        - for Owners and Admins, it also creates their own access: a key made locally, a CSR, approval, the certificate, the `ClusterRoleBinding`, and the `<server>-own` context;
        - it is safe to run twice.
    - `cloud:token <server>` prints the ExecCredential JSON and caches the token until shortly before it expires.
    - `cloud:access:renew <server>` renews the own certificate.
    - `cloud:access:roles <server>` (re-runnable) applies the role-group RBAC on existing servers. Newly provisioned servers get it at provisioning time.
4. **Desktop:**
    - **After sign-in** (the existing `cloud:login` device grant):
        - the person's SSH key is registered;
        - every Cloud server is connected with `cloud:connect`;
        - the Servers page shows them with a "LaraKube Cloud" badge;
        - a server card says "Your own access: ready", with one sentence on why: "So you can still reach this server with kubectl or k9s, even without LaraKube Cloud."
    - **Renewal:** a scheduled job renews own certificates a month before they expire.
    - **Signing out** removes the Cloud-token contexts and keeps the `-own` ones.
    - **Servers created from Desktop** also get their context written to `~/.kube/config`.

**Tests:**

- **Cloud** (Pest, on the host only):
    - a token is issued for your own team's server and refused for another team's;
    - a Member gets the Member group;
    - an audit entry is written;
    - leaving the team starts the clean-up Job.
- **CLI:**
    - running `cloud:connect` twice gives one context of each kind;
    - the private key file has mode 0600 and never appears in output;
    - `cloud:token` matches the ExecCredential schema and uses its cache.
- **Desktop:** sign-in connects servers; sign-out keeps the `-own` contexts.

**Live check by the owner** on cloud.test, with the dev runner and a local k3s server:

1. sign in from Desktop, see the server, and open an app's logs;
2. run `k9s --context <server>-own`;
3. remove a second test account from the team, then confirm both its token and its certificate are refused while the owner's still work.

**STOP.**

### Phase 3: change env values from Cloud (cloud, cli, runner, desktop; ADR 0050)

1. **Write CLI ADR 0050,** "Cloud writes env values but never keeps or shows secrets": decision 4. It amends the old principle that Cloud never handles env values.
2. **CLI**, as runner verbs. Payloads only ever come through `--payload-file`, never arguments:
    - **`cloud:env:show <target> --json`:**
        - `<target>` is a project and environment found on the server, or an installed app;
        - it returns the key names, the values of settings, "set" for secrets, the build-time flag, and who last changed each key and when.
    - **`cloud:env:set <target> --payload-file=… [--restart]`:**
        - it sets, changes and removes keys, writing to exactly the places `dotenv:push` (projects) and `tool:env:set` (apps) use;
        - it records the change (key, who, when, "LaraKube Cloud") in an annotation on the cluster object;
        - it never prints a value.
    - **Projects are found from the cluster,** through the labels LaraKube puts on project namespaces. No Cloud project model is needed.
    - Change `dotenv:push` to record the same "changed by" annotation, and to skip keys changed elsewhere since the last pull, unless `--overwrite=KEY` is given.
3. **Runner:** add both verbs to `runner/entrypoint.sh` and `runner/scripts/smoke.sh`. Push the runner with the CLI release that adds them.
4. **Cloud:**
    - Map both verbs in `OperationLauncher`. New values go only into the Job's own Secret (the suites' ephemeral-secret path).
    - **The server page gets "Projects on this server",** with an **Env** tab per project environment. Each app's manage drawer also gets an Env tab.
    - **The Env tab** lists the keys (settings show their values; secrets show "Set"), with an edit button per key and an "Add a key" button.
        - Saving offers "Save" and "Save and restart".
        - Build-time keys say "Applies the next time your app is built", with no restart button.
    - **Who can do what:** Owners and Admins can edit; Members can view key names only.
    - Every save writes an audit entry: key names only.
    - Plain words, an icon on every control, no native select.
5. **Desktop:**
    - The env page reads the "changed by" annotation and shows "Changed in LaraKube Cloud by …, … ago", with a "Get the new value" action (`dotenv:pull` for those keys).
    - A push lists those keys and leaves them alone unless the person ticks "Overwrite".

**Tests:**

- **CLI:**
    - set writes the same places as `dotenv:push` and `tool:env:set`;
    - no value appears in output;
    - `dotenv:push` skips keys changed elsewhere unless told to overwrite.
- **Cloud** (on the host):
    - no value reaches the database, the logs or the Job's arguments, checked by searching them in the test;
    - Members can't edit;
    - the audit entry holds names only.
- **Desktop:** the "changed in Cloud" notice, and a push that leaves those keys alone.

**Live check by the owner:**

1. Change a project's API key in Cloud on cloud.test and restart; the app uses it.
2. Push from Desktop without pulling first; the Cloud change survives.
3. Do the same for an installed app.

**STOP.**

### Phase 4: navigation and words (Desktop UI)

**The sidebar becomes:**

- **Home** (the Dashboard);
- **Projects**, **Apps** and **Servers**;
- **Develop:** Local, Dev Boxes;
- **Server tools:** Plex Commons, Activity, Setup and repair;
- **Settings** and **Help**, at the bottom.

Every item keeps its icon.

**Other changes:**

- **Create server** offers "In LaraKube Cloud" first when signed in, and "On my own account" second.
- **Nothing is hidden.** There is no "Advanced" area; the groups above only organise the sidebar (ADR 0028).
- **Words** (decision 7): review every page title, label, empty state and error. Lead with the plain word and show the real term beside it. Errors get a plain sentence plus a collapsible "Details" with the raw output. Never invent a name that replaces a Kubernetes or Laravel term.
- **No routes are removed.** Old URLs keep working.

**Tests:** update `DashboardTest`, the layout tests and the Wayfinder routes. Check every page in the running app, in light and dark.

**STOP.**

### Phase 5: Desktop knows no app by name (after apps-as-data Phase 1 ships)

1. **Replace every per-app CLI call** found in Phase 0 with the general verb:
    - `{tool}:show --json` → `tool:show <slug> --json`;
    - `{tool}:logs --json` → `tool:logs <slug> --json`;
    - and so on.
    - This must land **before** apps-as-data deletes those commands.
2. **Delete Desktop's app-specific code:**
    - `SupabaseFunctionsController`, `SupabaseMcpController`, and their pages and routes;
    - any branch on an app's slug in `ToolCatalog`, `ToolInspector`, `ToolCredentials` and the `tools/` pages.
    - What they showed comes from the app's definition (`tool:show --json` gains the fields), or moves to the app's own web page.
3. **The Apps page lists data apps** from `tool:catalog --json`.
4. **Commit as `refactor(apps): …`.** If a page goes away, use `feat(apps)!:` with a `BREAKING CHANGE:` footer.

**Verification:**

- `grep` in Desktop finds no app slug outside test fixtures;
- install, view, pause and remove n8n from Desktop on Kiri.

**STOP.**

### Phase 6: deploy through Cloud (blocked; don't start)

This waits until Cloud has projects (the GitHub App onboarding work). When it does:

- Desktop's Deploy button calls Cloud for projects connected to Cloud, and shows the run by polling Cloud;
- other projects keep `cloud:deploy` and CI exactly as today.

Write this phase out once Cloud's project API exists.

---

## Rules

- **Run the whole suite before saying anything is done.** The commit hook runs it. Never use `--no-verify`.
- **One heavy process at a time.**
- **Desktop migrations:** run both `migrate` and `php artisan native:migrate`.
- **Cloud tests run on the host only,** never in a pod.
- **Commits:** Conventional Commits.
    - Desktop: feature branches into `develop`.
    - Cloud: on `develop`, then fast-forward `main`. The owner pushes Cloud.
    - CLI: `develop` needs a pull request.
- **The owner runs `./build` in cli.**
- **Check the latest release on the web** before pinning kubectl or any tool.
- **No native dropdowns. An icon on every labelled control.**
- **Never put a token, key, certificate, kubeconfig or env value** in a command line, a log, a run's output or Cloud's database. Use environment variables, payload files, and files with mode 0600.
- **Check `git status --porcelain` before every commit.** Other agents edit these repos.

---

## Phase 0 findings

(Antigravity fills this in.)

## Progress

- [ ] Phase 0
- [ ] Phase 1: kubectl bundled, nothing to install
- [ ] Phase 2: one sign-in, own access (ADR 0049)
- [ ] Phase 3: env editing in Cloud (ADR 0050)
- [ ] Phase 4: navigation
- [ ] Phase 5: apps as data (after apps-as-data Phase 1)
- [ ] Phase 6: deploy through Cloud (blocked on Cloud projects)
