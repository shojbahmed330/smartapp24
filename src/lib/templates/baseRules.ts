// Shared mobile-first scaffold rules used by most mobile-app templates.
// Kept in its own file so each template module stays small and only imports
// what it needs.

export const baseRules = (appName: string) =>
  `Build a COMPLETE, fully working mobile-first ${appName}. Requirements:
- Use react-router-dom with proper routes for every screen and a fixed bottom navigation bar (icons + labels) that highlights the active tab.
- Every button, link, tab, filter chip, and card MUST be wired up — no dead UI. State is shared via React context or zustand so navigation between screens preserves data.
- Use a custom design system in index.css and tailwind.config.ts (HSL semantic tokens, gradient brand color, rounded-2xl cards, soft shadows, smooth framer-motion page transitions).
- Seed all screens with rich, realistic mock data (names, images via picsum / unsplash style placeholders, prices, dates).
- Use lucide-react icons, shadcn/ui components, and tailwind only — no extra UI libs.
- Include empty states, loading skeletons, and toast feedback for actions.

📁 **MODULAR FILE RULE (STRICT — applies to every file you generate from this template):**
- NO file may exceed **300 lines**. Target ~150-220 lines per file.
- If any component approaches 250 lines, split it into sub-components in a sibling folder (e.g. \`components/cart/CartItem.tsx\`, \`CartSummary.tsx\`, \`CartPromoInput.tsx\`).
- Each screen lives in \`src/pages/\` and ONLY composes components — pages should be thin (under 120 lines).
- Reusable UI primitives (Button variants, Card, Badge) → \`src/components/ui/\`.
- Feature components grouped by domain: \`src/components/<feature>/<Name>.tsx\` (e.g. \`components/product/\`, \`components/cart/\`).
- Hooks in \`src/hooks/\`, types in \`src/types.ts\`, mock data in \`src/data/<feature>.ts\`.
- Before writing any file >250 lines, STOP and split it. Maximum component nesting is fine — prefer many small files over few large ones.

Now build the following structure:`;
