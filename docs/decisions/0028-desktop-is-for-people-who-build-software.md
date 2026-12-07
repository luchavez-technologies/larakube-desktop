# 0028. LaraKube Desktop is for people who build software; Windows requires WSL2

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

- **Desktop was meant for developers and non-developers alike.** On Windows, that led to work on running kubectl, aws, gcloud, OpenTofu, ssh and the LaraKube CLI directly on Windows, outside WSL, so that someone could create a server without WSL. Seven tools carry a Windows-host path (`runsOnWindowsHost()`), and about 16 files branch on it.
- **LaraKube Cloud now creates servers and installs apps for people who never touch code.** Those people no longer need Desktop.
- **Desktop's remaining audience is people who build software:** experienced developers, and beginners who are vibe coding their first app with an AI assistant. Both need a local cluster and their project's tools, which on Windows run in WSL anyway.

## Decision

1. **Desktop is for people who build software,** from beginners to experienced developers. People who only want apps running, and never touch code, are sent to LaraKube Cloud.

2. **On Windows, Desktop requires WSL2 and runs every command inside the LaraKube Linux distro** (ADR 0007). There is no Windows-native fallback.
    - The installer checks that WSL2 can run (virtualization is on, and the install has the rights it needs) **before** installing anything.
    - If it can't, the installer says so plainly and points to LaraKube Cloud. It must never fail halfway through.

3. **The Windows-host tool paths are removed.** kubectl ships only for macOS, Linux and the WSL image. Creating a server without Cloud still works on Windows, inside WSL, so the rule that everything works without Cloud still holds.

4. **Words: plain first, and the real term always visible.**
    - A label leads with the plain word, and the technical term sits right beside it. For example:
        - "Server", with the context name in small text;
        - "Running copies (pods)".
    - An error says in plain words what went wrong, then shows the raw output under a collapsible "Details".
    - Never invent a name that replaces a Kubernetes or Laravel term. Beginners paste errors into AI assistants and search engines, which use the real terms, so the screen must show those terms too.

5. **Desktop has no "Advanced" area hiding features.** The sidebar may group things, but everything stays in plain view.

## Consequences

- `desktop/plans/active/desktop-revamp.md` Phases 1 and 4 carry this out. `cli/plans/active/delegate-windows-desktop-logic-to-cli.md` is retired as far as it moves Windows work out of WSL.
- Windows machines that can't run WSL2 (virtualization off, some virtual machines, locked-down company laptops) can't use Desktop. Their people use LaraKube Cloud.
- Desktop has one way of running commands per platform, which shrinks the code and the test matrix.
- Cloud's copy stays written for non-developers; Desktop's copy is written for builders, beginners included.
