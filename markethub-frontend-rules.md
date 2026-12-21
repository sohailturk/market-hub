# MarketHub — Frontend Rules (AGENTS.md for `apps/web`)

**Purpose:** these rules make every screen look smooth, calm and professional, like a real product, no matter which feature is being built. Save this file as `apps/web/AGENTS.md` (OpenCode and most agents read it automatically) and copy it to `.clinerules` for Cline. Tell the agent: *"Read AGENTS.md first and follow it for every change."*

**Facts checked in December 2026:** Next.js 16.5 is the current stable release. Lines marked **VERIFY** depend on a library's current API (Tailwind CSS 4, shadcn/ui, Next.js 16 caching, TanStack Query 5); confirm them in the official docs before relying on them. Never guess an option name.

---

## 0. How the agent must work

1. **Read before writing.** Look at the existing components in `components/ui` and `components/features` and reuse them. Do not create a second version of a component that exists.
2. **One feature at a time, finished completely:** layout, data, loading, empty, error, success, responsive, keyboard, tests. Half-finished UI is not done.
3. **Do not add a dependency** that is not in Section 11 without asking: say what it is, why, and the alternatives.
4. **Do not invent design.** Use the tokens and patterns in this file. If something is missing, propose an addition to this file instead of improvising a one-off style.
5. **Show your work:** end every task by listing the files changed, the states you handled, and the checklist items from Section 12 that you verified (and how).
6. **When unsure, ask.** A short question is cheaper than a redesign.

---

## 1. The non-negotiables (read these twice)

1. **Server Components by default.** Add `"use client"` only to the smallest component that needs state, effects or browser APIs.
2. **Every data view has four states:** loading (a skeleton shaped like the final content), empty (message and one clear action), error (plain sentence, retry button, request id), and success. No blank screens, no raw spinners for page loads.
3. **Server data lives in TanStack Query or in Server Components. Never copy server data into Zustand.** Zustand is only for small UI state (drawer open, selected tab, temporary UI preferences).
4. **Filters, sort, search and pagination live in the URL** (use `nuqs`), so links are shareable and the back button works.
5. **Forms use React Hook Form + the shared zod schema** from `packages/contracts`. Inline errors, disabled submit while pending, no double submits.
6. **Use only design tokens and the Tailwind scale.** No hard-coded hex colours, no arbitrary pixel values (`w-[372px]`) unless there is no token and you explain why in a comment.
7. **One accent colour (teal).** Everything else is neutral (zinc) plus semantic colours (success, warning, danger) used only for meaning.
8. **Text contrast meets WCAG AA (4.5:1).** Teal and emerald text and buttons use the 700 step; the 600 step is for non-text decoration only.
9. **Animate only `transform` and `opacity`** (and colour). Durations 120–300 ms. Respect `prefers-reduced-motion`.
10. **Money is always formatted by `formatMoney()`**; the UI never does arithmetic on prices (the server is the source of truth).
11. **Every interactive element is reachable by keyboard, has a visible focus ring, a hover state, a pressed state and a disabled state.**
12. **Images use `next/image`** with explicit dimensions or aspect ratio, `sizes`, a blur placeholder and meaningful `alt`.
13. **No layout shift.** Reserve space for images, skeletons, banners and async content.
14. **No `any`, no `// @ts-ignore`, no `console.log`, no commented-out code, no inline `style`** (except for truly dynamic values such as a progress width).
15. **Mutations call the REST API through the typed client.** Do not use Server Actions for business logic.

---

## 2. Visual language

### 2.1 Personality
Calm, clean, trustworthy, a little warm. Lots of white space, restrained colour, confident typography. Think "well-made product", not "template". Decoration is earned: if an element does not help the user decide or act, remove it.

### 2.2 Colour tokens
Run the shadcn/ui initialisation, then set the generated CSS variables to these semantic values. Do not hand-write the variable structure (**VERIFY** the current shadcn + Tailwind 4 setup).

| Token | Light mode value | Use |
|---|---|---|
| `background` | zinc-50 | Page background |
| `card` | white | Cards, popovers, inputs |
| `foreground` | zinc-900 | Main text |
| `muted` | zinc-100 | Quiet surfaces, skeletons, table headers |
| `muted-foreground` | zinc-600 | Secondary text (never lighter than zinc-600 on white) |
| `border` / `input` | zinc-200 | Borders and input outlines |
| `primary` | teal-700 | Buttons, links, active states |
| `primary-foreground` | white | Text on primary |
| `ring` | teal-600 | Focus ring (2 px, 2 px offset) |
| `accent` | teal-50 | Hover backgrounds, selected rows |
| `destructive` | rose-600 | Delete, errors |
| Success | emerald-700 text on emerald-50 | Delivered, saved |
| Warning | amber-800 text on amber-50 | Pending, low stock, deals |
| Info | sky-800 text on sky-50 | Neutral notices |

Why teal-700: it passes AA with white text (about 5.5:1); teal-600 does not (about 3.7:1). The same applies to emerald.

**Status badges** (always an icon or text plus colour, never colour alone):

| Status | Style |
|---|---|
| PENDING_PAYMENT, PENDING | amber |
| PAID, ACCEPTED, PACKED | sky |
| SHIPPED | violet |
| DELIVERED, COMPLETED, APPROVED, ACTIVE | emerald |
| CANCELLED, EXPIRED, ARCHIVED, DRAFT | zinc |
| FAILED, REJECTED, SUSPENDED, REFUND_REQUIRED | rose |

Keep this map in one file (`lib/status.ts`) and use it everywhere.

### 2.3 Typography
- **Font:** Inter via `next/font` (no external font request). One family only.
- **Scale (Tailwind):** `text-xs` 12 (captions only), `text-sm` 14 (dense UI, tables), `text-base` 16 (body), `text-lg` 18, `text-xl` 20, `text-2xl` 24, `text-3xl` 30, `text-4xl` 36 (hero only).
- **Weights:** 400 body, 500 labels and buttons, 600 headings and prices. Never 700+, never more than three weights.
- **Headings:** `tracking-tight`, `leading-tight`; page title `text-2xl md:text-3xl font-semibold`.
- **Numbers:** prices, quantities and table figures use `tabular-nums` so columns line up.
- **Prose:** `max-w-prose` (about 65 characters per line); left-aligned; never centre long text.
- **Truncation:** titles use `line-clamp-2`; single-line labels use `truncate` with a `title` attribute.

### 2.4 Spacing, shape and elevation
- **Grid:** a 4 px base. Use the Tailwind scale (1, 2, 3, 4, 6, 8, 10, 12, 16). Prefer `gap-*` and `space-y-*` over margins on children.
- **Page container:** `mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8`. Section rhythm `py-10 md:py-14`.
- **Cards:** `rounded-xl border bg-card`; padding `p-4` (dense) or `p-6` (roomy). Buttons and inputs `rounded-lg`. Pills and badges `rounded-full`.
- **Elevation levels:** 0 = border only (default); 1 = `shadow-sm` on card hover; 2 = `shadow-md` for popovers and menus; 3 = `shadow-xl` for dialogs. Never stack heavy shadows; borders do most of the work.
- **Z-index scale (only these):** sticky bars 30, header 40, dropdowns 50, dialogs 60, toasts 70.
- **Dividers:** `border-zinc-200`; do not use both a border and a shadow on the same surface at rest.

### 2.5 Motion
- **Durations:** hover and press 120–150 ms (`duration-150`); menus, sheets and dialogs 200 ms; page-level fades 300 ms at most.
- **Easing:** `ease-out` for things entering, `ease-in` for things leaving.
- **Allowed:** colour, opacity, small translate (up to 4 px), scale (up to 1.03 on images inside an `overflow-hidden` card), skeleton pulse, a short "added" tick on the add-to-cart button.
- **Forbidden:** bouncing, spinning decoration, parallax, auto-playing carousels, animating `width`, `height`, `top` or `left`, anything that delays the user.
- **Reduced motion:** wrap non-essential animation in `motion-safe:` variants.
- **Navigation feedback:** show per-link pending state while a route loads (**VERIFY** `useLinkStatus` in Next.js 16), and route-level `loading.tsx` skeletons.

### 2.6 Iconography
`lucide-react` only. Sizes 16 (inline), 20 (buttons), 24 (navigation). Stroke width default. Icons never carry meaning alone: pair them with text or an `aria-label`. No emoji in the UI.

---

## 3. Layout and responsiveness

- **Mobile-first.** Design at 360 px, then enhance at `md` (768) and `lg` (1024) and `xl` (1280).
- **Product grids:** 2 columns on mobile, 3 at `md`, 4 at `lg`, 5 at `xl`; `gap-4 md:gap-6`.
- **Tables become cards** below `md` (render a stacked card per row, not a horizontally scrolling table).
- **Filters** are a left column on desktop and a bottom `Sheet` with an "Apply" button on mobile.
- **Primary mobile actions** (Add to cart, Place order) sit in a sticky bottom bar with safe-area padding.
- **Touch targets** at least 44 × 44 px on mobile; at least 8 px between adjacent targets.
- **Header:** logo, search (expands on mobile), account menu, cart button with a count badge. Sticky, `z-40`, bottom border appears on scroll.
- **Dashboards:** a left sidebar on desktop (collapsible), a top bar plus a `Sheet` menu on mobile; content width `max-w-7xl`.
- **Never** let content touch the screen edge; never produce horizontal page scroll at any width from 320 px up.

---

## 4. Component rules

Use **shadcn/ui** primitives (built on Radix) generated into `components/ui`. Compose them into feature components in `components/features/<domain>`. Style variants with `cva`, merge classes with `cn()` (`clsx` + `tailwind-merge`). In React 19, `ref` is a normal prop; do not add `forwardRef` unless a library requires it.

| Component | Rules |
|---|---|
| **Button** | Variants: `default` (teal), `secondary`, `outline`, `ghost`, `destructive`, `link`. Sizes `sm`, `default`, `lg`. One primary button per view area. Loading state: spinner + label text kept + `aria-busy` + disabled. Labels are verbs ("Add to cart", "Place order"). |
| **Input / Textarea / Select** | Always a visible `<Label>`; helper text below; error text in `text-destructive` linked with `aria-describedby`; height 40 px (44 on mobile); placeholder is an example, never the label. |
| **Dialog** | For confirmations and short forms only. Always a title, a description, and a primary and cancel action. Never nest dialogs. |
| **Sheet** | Cart drawer, mobile filters, mobile menu. |
| **Toast (sonner)** | Confirms an action that already happened ("Added to cart"). Errors that block progress go inline, not in a toast. Position bottom-right on desktop, top on mobile. Max one visible at a time. |
| **Skeleton** | Mirrors the final layout exactly (same heights, same grid). |
| **Badge** | Status badges from `lib/status.ts`. |
| **Card** | Surface for grouped content; the whole card is the link when it represents one object (product, shop). |
| **Table** | Sticky header, right-aligned numeric columns, row hover, empty state row, responsive card fallback. |
| **Tabs** | For switching views of the same data (order states). Keep the active tab in the URL. |
| **Pagination** | Cursor-based "Load more" for storefront lists; numbered pagination only for admin tables if the API supports it. |
| **EmptyState** | Icon, one-line headline, one-line explanation, one action button. |
| **ErrorState** | Plain sentence of what happened, "Try again" button, small "Request id: …" text with a copy button. |
| **PriceTag** | Current price (font-semibold, `tabular-nums`), optional compare-at price (struck through, `text-muted-foreground`), optional discount badge. |
| **QuantityStepper** | Minus and plus buttons with `aria-label`s, a numeric display, disabled at 1 and at the available stock, debounced mutation, optimistic update. |
| **ImageWithBlur** | Wraps `next/image` with `placeholder="blur"`, aspect-ratio box and `alt` required in its props type. |
| **StatusTimeline** | Vertical steps with an icon, label, and timestamp; completed, current and upcoming states are visually distinct and also readable by screen readers. |
| **ConfirmDialog** | For destructive actions; the destructive button is `destructive` and names the action ("Cancel order"). |
| **KpiCard** | Label, value (`text-2xl font-semibold tabular-nums`), optional trend, skeleton variant. |

**Product card specification:** square image (`aspect-square rounded-xl bg-muted overflow-hidden`), image scales to 1.03 on hover inside the clipped box; title `text-sm font-medium line-clamp-2`; shop name `text-xs text-muted-foreground`; price row with `PriceTag`; optional "Only 3 left" in the warning style when stock is 5 or fewer; the whole card is one `<Link>` with a visible focus ring; a matching `ProductCardSkeleton` with identical dimensions.

---
## 5. Data fetching and state

### 5.1 Who owns what
| Kind of state | Owner |
|---|---|
| Server data on public pages (products, shops, categories) | Server Components, fetched on the server with cache tags |
| Server data that changes while the user is on the page (cart, orders, dashboards, inventory) | TanStack Query |
| Filters, sort, search, tabs, pagination | The URL, through `nuqs` |
| Form values | React Hook Form |
| Small UI state (cart drawer open, mobile menu open) | Zustand |
| Session | `/api/v1/me`, read on the server in layouts and through a `useSession()` hook (TanStack Query) on the client. Tokens are httpOnly cookies; JavaScript never sees them |

### 5.2 Server Components and caching
- Public storefront pages fetch on the server with `Promise.all` for independent requests (no waterfalls).
- Public data uses cache tags (for example `product:{slug}`, `category-tree`) so the worker can revalidate them when a product changes. **VERIFY** the exact Next.js 16 caching API (`use cache` or fetch cache options) in the official docs before writing any caching code.
- Authenticated pages are dynamic and never share a cache entry between users.
- Route protection: check the session in the server layout of each protected route group; add the Next.js request-interception file (`middleware`, or its renamed equivalent in Next.js 16; **VERIFY**) only for fast redirects. Never rely on client-side checks alone.

### 5.3 The API client (`lib/api/client.ts`)
- One typed `fetch` wrapper: base path `/api/v1`, `credentials: "include"`, JSON in and out, `AbortSignal` support, optional `idempotencyKey` header option.
- Types and zod schemas come from `packages/contracts`; never hand-write an API type in the web app.
- Errors: parse RFC 9457 problem details into `ApiError { status, title, detail, requestId, fieldErrors }`. The UI shows `title` or `detail`, never raw codes.
- On `401`: one silent refresh attempt, retry the request once, then redirect to login with a `next` parameter.
- Two entry points: `lib/api/server.ts` (forwards cookies, used in Server Components) and `lib/api/client.ts` (browser).

### 5.4 TanStack Query rules
- One `QueryClientProvider` in a client component near the root. Defaults: `staleTime` 30 s for lists, 5 min for rarely changing data (categories), `retry: 1` for queries, `retry: 0` for mutations, `refetchOnWindowFocus` on for dashboards and off for forms.
- **Query keys come from one factory** (`lib/query/keys.ts`); never write key arrays inline.
```ts
export const keys = {
  products: {
    all: ["products"] as const,
    list: (filters: ProductFilters) => ["products", "list", filters] as const,
    detail: (slug: string) => ["products", "detail", slug] as const,
  },
  cart: ["cart"] as const,
  orders: {
    all: ["orders"] as const,
    detail: (id: string) => ["orders", "detail", id] as const,
  },
};
```
- One hook per resource in `lib/query/hooks/` (`useCart`, `useOrders`, `useProductSearch`). Components never call `fetch` directly.
- Pagination and filter changes use `placeholderData: keepPreviousData` so the list does not flash empty.
- **Optimistic updates** for cart quantity, remove-from-cart, and toggles: cancel queries, snapshot, update the cache, roll back on error with a toast, then invalidate in `onSettled`.
```ts
useMutation({
  mutationFn: updateCartItem,
  onMutate: async (vars) => {
    await queryClient.cancelQueries({ queryKey: keys.cart });
    const previous = queryClient.getQueryData(keys.cart);
    queryClient.setQueryData(keys.cart, (cart) => applyQuantity(cart, vars));
    return { previous };
  },
  onError: (_err, _vars, ctx) => queryClient.setQueryData(keys.cart, ctx?.previous),
  onSettled: () => queryClient.invalidateQueries({ queryKey: keys.cart }),
});
```
- **Never** do these: copy query data into `useState` or Zustand; fetch in `useEffect`; invalidate everything (`queryClient.invalidateQueries()` with no key); use `any` for cache data.
- Prefetching on the server and hydrating on the client is allowed with `HydrationBoundary` (**VERIFY** the v5 pattern).

### 5.5 Zustand rules
- One small store per concern (`stores/ui-store.ts`). Always read with selectors: `useUiStore((s) => s.cartOpen)`.
- No server data, no tokens, no derived values you can compute. Persist only harmless preferences.

### 5.6 URL state
- Use `nuqs` for `q`, `category`, `minPrice`, `maxPrice`, `inStock`, `sort`, `cursor`, `tab`. Debounce the search input by 300 ms. Changing any filter resets the cursor. **VERIFY** the current `nuqs` API.

### 5.7 Real-time updates
- Order and notification updates use Server-Sent Events (`EventSource`) in one client hook that invalidates the matching query keys. Reconnect with backoff; if the connection fails, fall back to polling every 15 s. Close the connection when the component unmounts.

---

## 6. Forms

- **React Hook Form + `zodResolver`** with schemas imported from `packages/contracts`. Validate `onBlur`, re-validate `onChange` after the first error.
- Show an error only after the field was touched or the form was submitted. Error text sits under the field, `text-sm text-destructive`, linked with `aria-describedby`.
- On submit: disable the button and show its loading state; ignore further submits while pending; keep the user's input when the server rejects; map server `fieldErrors` onto fields with `setError`; focus the first invalid field.
- Money inputs use one `MoneyInput` component and one `toMinorUnits()` utility (tested). No other code converts between major and minor units.
- Passwords: show/hide toggle, `autoComplete` attributes (`current-password`, `new-password`, `email`), no paste blocking.
- Long forms (the product editor): group into cards with headings, a sticky bottom action bar (Save, Cancel), and a "you have unsaved changes" guard.
- **Checkout idempotency:** generate `crypto.randomUUID()` when the checkout page mounts and keep it in a ref. Reuse it for every retry of the same attempt. Create a new one only after a successful order or after the cart contents change.

---

## 7. States and feedback

| Situation | Pattern |
|---|---|
| Route is loading | `loading.tsx` with a skeleton that matches the page layout exactly |
| Client list is first loading | Skeleton rows or cards of the final size |
| Client list is refetching | Keep the old data visible; show a thin progress bar or reduce opacity slightly; no skeleton flash |
| No results | `EmptyState` with a hint ("Try fewer filters") and a clear-filters button |
| Request failed | `ErrorState` with retry and request id; for route-level failures use `error.tsx` per route group plus `global-error` |
| 403 | A friendly "You don't have access" page with a link home |
| 404 | `not-found.tsx` with search box and category links |
| Offline | A banner ("You appear to be offline") and queued retries; never lose form input |
| Action succeeded | A toast for actions that happened elsewhere ("Added to cart"); an inline "Saved" check for settings; a full confirmation page for orders |
| Reversible destructive action | Do it, then show a toast with Undo (for example "Removed from cart") |
| Irreversible destructive action | `ConfirmDialog` naming the action and what will happen |
| Long operation | A determinate progress bar (uploads), cancellable, with the file name |

**Add-to-cart micro-interaction:** the button shows a spinner until the server responds, changes to "Added" with a check for 1.5 s, the header cart count does a short scale pulse (respecting reduced motion), and the cart drawer does not open unless the user asked.

---

## 8. Performance and images

- **Targets (Core Web Vitals "good" thresholds):** LCP under 2.5 s, INP under 200 ms, CLS under 0.1, measured on the storefront home, search, product and checkout pages.
- **Images:** `next/image` always. `sizes` for product grids: `(min-width: 1280px) 20vw, (min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw`. `priority` only on the single LCP image (hero or the first product image). Use the backend's WebP variants (thumbnail, card, detail). Use `placeholder="blur"` with the blur data the API provides (**VERIFY** how `blurDataURL` works for remote images) or a `bg-muted` box. Configure remote image hosts in the Next.js config (**VERIFY** `images.remotePatterns`).
- **Bundle:** Server Components by default; dynamic-import heavy client pieces (Recharts, the image gallery's zoom, rich text) with `next/dynamic`; import icons by name; no whole-library imports. Goal: roughly 170 KB gzipped first-load JavaScript or less on storefront pages (a guideline; measure with the bundle analyzer and justify exceptions).
- **Fonts:** `next/font` with `display: swap`; one family.
- **Lists:** paginate with cursors; virtualise only past about 100 rows and only after asking.
- **Re-renders:** do not add `useMemo`, `useCallback` or `React.memo` until a profiler shows a problem.
- **Third-party scripts:** none without approval.
- **Verification:** run Lighthouse on key pages; aim for 90+ performance and 100 accessibility locally, and record the numbers in the pull request.

---

## 9. Accessibility (part of "beautiful")

- Landmarks: `header`, `nav`, `main`, `footer`; a "Skip to content" link as the first focusable element; exactly one `h1` per page; headings never skip levels.
- Every control has an accessible name; icon buttons have `aria-label`; form fields have `<Label>`; errors are announced (`aria-live="polite"` region for cart and toast updates).
- Focus: a visible ring on every interactive element (`focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`); never `outline-none` without a replacement; return focus to the trigger when a dialog or sheet closes; move focus to the `h1` after a route change if it is not already handled.
- Colour is never the only signal: statuses carry text or an icon; required fields say "required"; errors have icons or text.
- Contrast at least 4.5:1 for text, 3:1 for large text and UI borders.
- Links navigate, buttons act. Do not put click handlers on `div`s.
- Tables use proper `<th scope>`; lists use `<ul>`/`<ol>`; images have `alt` (empty `alt=""` only for pure decoration).
- Content works at 200% zoom and 320 px width without loss; motion respects `prefers-reduced-motion`.
- Test: a keyboard-only walkthrough and an automated axe scan on every new page.

---

## 10. Content, copy and formatting

**Voice:** clear, calm, human, short. Say what happened and what to do next. Never blame the user, never show raw error codes or stack traces.

| Instead of | Write |
|---|---|
| "Error 500" | "Something went wrong on our side. Please try again." |
| "Invalid input" | "Enter a valid email address, like name@example.com." |
| "Submit" | "Place order", "Save changes", "Create product" |
| "No data" | "No orders yet. When you place an order it will show up here." |
| "Out of stock" (in a banner) | "Only 2 left. We've updated your quantity." |
| "Are you sure?" | "Cancel this order? The shop will be notified." |

**Formatting utilities (the only formatters allowed):**
```ts
// lib/format/money.ts
export type Money = { amountMinor: number | string; currency: string };
const cache = new Map<string, Intl.NumberFormat>();

export function formatMoney({ amountMinor, currency }: Money): string {
  const major = Number(amountMinor) / 100; // the ONLY place prices are divided
  const whole = Number.isInteger(major);
  const key = `${currency}:${whole}`;
  let formatter = cache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-PK", {
      style: "currency",
      currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    });
    cache.set(key, formatter);
  }
  return formatter.format(major);
}
```
Write a unit test for it that asserts the exact output for 1250000 paisa, 1250050 paisa and 0 (the exact symbol, "Rs" or "PKR", depends on the ICU data; confirm in the test and keep it consistent). Dates use `Intl.DateTimeFormat` and `Intl.RelativeTimeFormat` in the user's local time; the API sends UTC. Order numbers display as `MH-10482`.

---

## 11. Allowed dependencies

**Allowed:** `next`, `react`, `react-dom`, `typescript`, `tailwindcss`, `tw-animate-css`, shadcn/ui and its Radix packages, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `sonner`, `@tanstack/react-query`, `zustand`, `react-hook-form`, `@hookform/resolvers`, `zod`, `nuqs`, `recharts` (dynamic import only), `embla-carousel-react` (product gallery), `prettier-plugin-tailwindcss`. Dev: `vitest`, `@testing-library/react`, `@testing-library/user-event`, `msw`, `@playwright/test`, `@axe-core/playwright`, `@next/bundle-analyzer`, `eslint`.

**Ask first:** any animation library, `@tanstack/virtual`, a date library, `next-themes`, an analytics script, a rich-text editor.

**Banned:** Redux, MUI, Chakra, Ant Design, styled-components, Emotion, Sass or CSS modules, axios (use `fetch`), moment, full lodash, jQuery.

---

## 12. Definition of done for any UI work (run this before saying "finished")

**Visual**
- [ ] Only tokens and the Tailwind scale are used; spacing is consistent and aligned to the 4 px grid.
- [ ] Checked at 360, 768 and 1280 px; no horizontal scroll at any width from 320 px.
- [ ] Tested with very long titles, missing images, zero items, one item and hundreds of items.
- [ ] Every interactive element has hover, focus-visible, pressed and disabled states.

**States**
- [ ] Loading, empty, error and success are all implemented; skeletons match the final layout.
- [ ] Slow network and offline behaviour are sensible; no input is lost on failure.

**Data**
- [ ] Query keys come from the factory; invalidation is targeted; optimistic updates roll back.
- [ ] Filters and pagination live in the URL; nothing server-owned is in Zustand.

**Forms**
- [ ] Shared zod schema; inline errors; server errors mapped; double submit impossible.

**Accessibility**
- [ ] Keyboard-only walkthrough done; axe scan shows no violations; focus order and return are correct; contrast passes.

**Performance**
- [ ] No layout shift; images sized and `priority` only on the LCP image; no unnecessary client components; bundle size checked.

**Code**
- [ ] TypeScript strict passes; lint passes; no `any`, no `console.log`, no dead code; tests added (Section 14).

**Report**
- [ ] The final message lists files changed, states handled, and the results of the checks above.

---

## 13. Project structure and code conventions

```
apps/web/
  app/
    (storefront)/  layout.tsx  page.tsx  search/  products/[slug]/  shops/[slug]/  cart/  checkout/  orders/[id]/
    (auth)/        login/  register/  verify-email/  forgot-password/  reset-password/
    (account)/     account/  (profile, addresses, orders)
    merchant/      layout.tsx  page.tsx  products/  inventory/  orders/  settings/
    admin/         layout.tsx  merchants/  orders/  users/  audit-log/
    loading.tsx  error.tsx  not-found.tsx  global-error.tsx
  components/
    ui/            (shadcn primitives; edit sparingly)
    features/      catalog/  cart/  checkout/  orders/  merchant/  admin/  common/
  lib/
    api/           client.ts  server.ts  errors.ts
    query/         keys.ts  provider.tsx  hooks/
    format/        money.ts  date.ts
    status.ts  utils.ts (cn)
  hooks/   stores/ui-store.ts   styles/globals.css   tests/
```
**Conventions:** kebab-case file names; PascalCase component names; named exports (default exports only for Next.js special files); one component per file, about 150 lines at most (split beyond that); props typed as `type Props`; hooks named `useX`; no prop drilling deeper than two levels (compose or use context); derive state instead of syncing it with effects; stable list keys; no barrel files; Tailwind classes sorted by `prettier-plugin-tailwindcss`; public environment variables only with the `NEXT_PUBLIC_` prefix and never secrets.

---

## 14. Testing

- **Unit and component (Vitest + Testing Library + msw):** `formatMoney`, `toMinorUnits`, the status map, `QuantityStepper`, form validation and server-error mapping, the cart optimistic mutation (including rollback).
- **End-to-end (Playwright) with an axe scan on each page:** guest adds to cart → signs in (cart merges) → checks out; merchant creates a product with images and fulfils an order; admin approves a merchant. Run on a desktop and a 390 px-wide mobile project.
- **Component gallery:** keep a `/dev/components` route (disabled in production) showing every shared component in every state (default, hover-like, loading, disabled, error, empty). Use it for visual review.
- Every bug fix gets a regression test.

---

## 15. Screen recipes

**Home:** hero search (large input, popular searches), category chips, a "new arrivals" product row, a shop spotlight; the LCP image is `priority`; skeletons for each row.

**Search results:** left filter column (sheet on mobile), result count and sort on the top bar, product grid, "Load more", empty state with clear-filters, active filters shown as removable chips.

**Product detail:** two columns on desktop (gallery left, buy box right), stacked on mobile with a sticky Add-to-cart bar; variant chips (unavailable options struck through and disabled); live stock message; price block; tabs for description, specifications, shipping; breadcrumb; shop card.

**Cart (drawer and page):** items grouped by shop with a shop subtotal; quantity stepper; remove with Undo; notices for price changes and stock changes; order summary; one primary "Checkout" button; empty state with a browse button.

**Checkout:** single column on mobile, two columns on desktop (form and summary); address step with saved addresses; shipping option; review; visible hold countdown; a banner for any price or stock change; the Place order button locks after the first click; the success page shows the order number and what happens next.

**Order detail:** status timeline per shop, items with snapshots, totals, address, a Cancel button only when the state machine allows it, with a confirmation.

**Merchant dashboard:** KPI cards (sales today, orders to fulfil, low stock), a 30-day chart (dynamic import), recent orders table, low-stock list. Orders page uses tabs in the URL and one next-action button per row. The product editor is sectioned cards (basics, images with drag-to-reorder, variants table, inventory) with a sticky save bar.

**Admin:** data tables with filters in the URL, row actions in a menu, a detail drawer, approval dialogs requiring a reason for rejections, an audit-log viewer with filters and a monospace diff view.

**Auth pages:** a centred card (max 400 px), one primary action, clear helper links, password rules shown before the user types, a generic error for failed logins.

---

## 16. Taste guardrails (what makes a UI look cheap, and what to do instead)

| Avoid | Do instead |
|---|---|
| Gradients, glows, many accent colours | One teal accent on neutral surfaces |
| Heavy drop shadows | A 1 px border and a light shadow only on hover |
| Four or more font weights, tiny grey text | Three weights, nothing under 12 px, secondary text zinc-600 |
| Centred paragraphs | Left-aligned text at about 65 characters |
| Modals for everything | Inline editing, sheets and dedicated pages; dialogs only to confirm |
| Spinners for page loads | Skeletons that match the layout |
| Auto-rotating carousels | Static, scannable rows |
| Different radii and paddings on every card | One radius and two paddings from the tokens |
| Full-width buttons on desktop | Buttons sized to their content; full width only in narrow cards and on mobile |
| Layout jumping when data arrives | Reserved space and fixed aspect ratios |
| Ten buttons of equal weight | One primary, a few secondary, the rest ghost or menu items |