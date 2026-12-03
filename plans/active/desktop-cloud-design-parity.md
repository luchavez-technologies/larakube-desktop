# Desktop follows Cloud's design system

Approved 2026-12-03. **Status: built; awaiting a side-by-side visual check with Cloud (light and dark).** Recorded as ADR 0027. Desktop adopts LaraKube Cloud's look as-is: shadcn new-york on the neutral base, OKLCH tokens, Instrument Sans, the shadcn inset Sidebar, Cloud's `components/ui/*`, 0.625rem radius, colour only for status.

## Defaults taken (open questions answered by approval)

- Fully neutral palette. LaraKube red stays only in the logo and for destructive actions. Per-section cube colours are dropped.
- Dark mode follows the system as today (Cloud's `.dark` tokens). A manual toggle is a follow-up.
- One branch (`feat/cloud-design-parity`): phases 1-4 land together, page sweeps as separate commits.

## Phases

1. **Tokens and font**: Cloud's `@theme`, `:root`, `.dark` in `resources/css/app.css`; Instrument Sans via `bunny()` in `vite.config.ts`; mono only for code-like text. Old tokens (`paper`, `surface`, `ink`, `soft`, `faint`, `line`, `badge`, `accent`, `ok`, `warn`, `busy`, `tools`, `servers`, `brand`) aliased to Cloud variables so every page changes at once. `term-*` kept for log panels.
2. **Primitives**: `components.json` and `resources/js/components/ui/*` copied from Cloud, with Radix, `class-variance-authority`, `tw-animate-css`.
3. **Shell**: `layouts/app-layout.tsx` rebuilt on `SidebarProvider` + `Sidebar variant="inset"` + `SidebarInset`; plain lucide icons, no coloured tiles; Cloud's group labels, active state and footer; ⌘B via `SidebarTrigger`; Electron drag region kept.
4. **Shared components**: `button.tsx`, `card.tsx`, `page-header.tsx`, modals, drawers, selects, tooltips, badges and status pills rebuilt on the primitives, keeping their exports.
5. **Page sweep**: projects/show, dashboard, servers, tools, projects index/create, local, plex, runs, devboxes, settings, readiness, onboarding, help, tray. Old token classes become Cloud classes; `text-[Npx]` becomes `text-xs`/`text-sm`; uppercase micro-labels become normal titles; `rounded-2xl ring-*` becomes `rounded-xl border`; mono only for paths, IPs, pod names, images, logs.
6. **Lock-in**: remove aliases, add a guard test against old tokens and arbitrary pixel font sizes, record Desktop ADR 0027.

## Verification

`npm run types:check`, `npm run check`, `composer test` after each phase; side-by-side visual check with Cloud in light and dark; window drag, ⌘B, tray, no native dialogs (ADR 0025).
