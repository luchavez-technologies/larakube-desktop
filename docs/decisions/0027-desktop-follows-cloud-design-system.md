# 0027. LaraKube Desktop follows LaraKube Cloud's design system

- **Status:** Accepted
- **Date:** 2026-12-03

## Context

LaraKube Desktop had its own look: Geist, a grey page colour, per-section colours taken from the logo's cubes, uppercase micro-labels, many pixel font sizes and hand-built primitives. LaraKube Cloud uses shadcn (new-york, neutral base) with OKLCH tokens and Instrument Sans. The same person moves between the two, and two design systems meant every component was drawn twice and drifted.

## Decision

1. Desktop uses Cloud's design system as-is: the same `@theme`, `:root` and `.dark` tokens in `resources/css/app.css`, Instrument Sans, a 0.625rem radius, and Cloud's `components/ui/*` primitives (`components.json` matches Cloud's).
2. The palette is neutral. Colour is used only for status (`success`, `warning`, `info`, `destructive`) and for app and provider logos. LaraKube red appears in the logo and destructive actions only; sections have no colours of their own.
3. The shell is the shadcn inset sidebar (`SidebarProvider`, `Sidebar variant="inset"`, `SidebarInset`), with ⌘B to collapse.
4. Text uses Tailwind's type scale (`text-xs`, `text-sm`, …), never arbitrary pixel sizes. Labels and titles are sentence case, not uppercase micro-labels. Monospace is for code-like text only: paths, hosts, IPs, ports, pod and image names, env keys, commands, versions and logs.
5. Log and terminal panels keep the `term-*` tokens, dark in both themes.
6. Desktop's shared components (`button.tsx`, `card.tsx`, `page-header.tsx`, `status-pill.tsx`, `confirm-modal.tsx`, `info-tooltip.tsx`) wrap the primitives, so pages keep one import each.

## Consequences

- A token, primitive or pattern added to Cloud is copied to Desktop unchanged; the token block in `app.css` stays identical to Cloud's.
- `tests/Feature/DesignSystemGuardTest.php` fails on Desktop's old token classes (`bg-paper`, `text-ink`, `text-soft`, `border-line`, `text-brand`, …) and on arbitrary pixel font sizes.
- Dark mode still follows the setting (system, light or dark) through the `.dark` class.
