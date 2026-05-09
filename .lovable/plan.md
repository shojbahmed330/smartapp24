# Bold Editorial UI Polish — Mobile + Desktop

## Direction
Bold editorial / maximalist with conviction:
- **Display type**: oversized, tight tracking, mixed weights (regular + black) for editorial contrast
- **Color**: keep existing primary token; add layered gradient washes, single saturated accent per screen
- **Composition**: asymmetric grids, generous negative space on desktop / dense rhythm on mobile
- **Motion**: framer-motion springs (stiffness 260 / damping 28), staggered list reveals, magnetic hover on desktop, haptic-tied tap feedback on mobile
- **Surfaces**: layered glass + soft 1px borders + dramatic shadow stacks (`0 30px 60px -20px primary/0.35`)

No new color classes — extend `index.css` tokens (`--gradient-editorial`, `--shadow-editorial`, `--surface-glass`).

## Scope (in approved order)

### 1. Foundations (touches all screens)
- `src/index.css` — add editorial gradients, shadow stack, glass surface tokens, `--font-display` (Fraunces or similar serif for display, paired with existing sans body)
- `tailwind.config.ts` — register new tokens + spring keyframes (`reveal-up`, `stagger-fade`, `magnetic`)
- New `src/components/motion/EditorialReveal.tsx` — stagger wrapper used across pages
- Tighten mobile type scale in `index.css` (line-height 1.15 for display, 1.55 for body)

### 2. Auth + Onboarding
- `src/pages/Auth.tsx` + `auth/AuthBrandShowcase.tsx` — split layout: oversized editorial wordmark left, glass card form right; mobile becomes single-column with floating glass card over animated aurora
- `src/pages/Splash.tsx` — typewriter → reveal sequence with stagger
- `src/pages/Onboarding.tsx` — full-bleed step cards with progress dots, bottom-anchored CTA on mobile (thumb-zone), keyboard-aware

### 3. Dashboard + Builder shell
- `src/pages/Dashboard.tsx` — editorial hero ("Your projects, ready to ship") with oversized count, asymmetric stat cards, magnetic project cards, sticky filter chip rail on mobile
- `src/components/dashboard/StatCard.tsx`, `EmptyProjectsState.tsx`, `RecentActivityTimeline.tsx` — refined typography + reveal motion
- `src/pages/BuilderV2.tsx` chrome — translucent top bar w/ project name display-serif, refined tab pills, mobile bottom-sheet for chat/preview swap with spring physics
- `src/components/agent/AgentMessage.tsx`, `AgentRunMeter.tsx` — tighter density, monospace numerics for token counts, subtle glow on streaming

### 4. Shop + Profile
- `src/pages/Shop.tsx` + `pages/shop/PackageGrid.tsx`, `ShopHeader.tsx` — editorial header with display-serif "Credits" + tagline, asymmetric package cards (one featured XL), animated counter on price, tilt only on desktop
- `src/pages/Profile.tsx` — banner with gradient mesh, avatar with concentric ring on hover, sectioned cards with reveal-up

### 5. Admin
- `src/pages/AdminShop.tsx`, `AdminActivity.tsx` and `src/components/admin/*` — tightened tables, sticky toolbar with glass blur, refined empty states, monospace ID columns, status badges with dot+pulse for active states

### 6. Mobile-native polish (cross-cutting)
- `src/components/mobile/BottomNav.tsx` — active pill indicator with layoutId spring transition, haptic on tap, larger 44px tap targets, label fade on inactive
- `src/components/mobile/MobileLayout.tsx` — already strong, add scroll-driven header opacity
- `src/components/motion/PageTransition.tsx` — refined enter (slide+fade) tuned to 240ms
- Add `active:scale-[0.97]` + haptic on every primary CTA via Button variants
- Tighten line-height + letter-spacing in mobile breakpoint via CSS

## Out of scope
- Landing page (`/`) — user did not select
- Backend/agent logic, auth flow, business rules
- New routes or features

## Technical notes
- All work is presentation-only. No DB migrations, no edge function edits.
- Files >150 lines split into subcomponents per project memory.
- Semantic tokens only — no `text-white` / `bg-black` / hex literals in components.
- Both light & dark themes verified on each screen via preview.
- Display font added via `index.html` `<link>` (Fraunces 400/900 + variable) — keep payload <30KB by subsetting Latin.

## Delivery order
Phase 1 (Foundations) → Phase 2 (Auth+Onboarding) → Phase 3 (Dashboard+Builder) → Phase 4 (Shop+Profile) → Phase 5 (Admin) → Phase 6 (Mobile polish sweep). Each phase shippable independently; I'll verify visually before moving on.

```text
foundations  ──►  auth/onboard ──►  dashboard/builder
                                    │
                       shop/profile ◄┘
                                    │
                              admin ─┴──►  mobile polish sweep
```
