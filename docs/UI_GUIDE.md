# Brmble UI Contributor Guide

Audience: AI agents (Claude sessions) and human contributors building Brmble UI.
Format: Flat rulebook. Numbered rules, tables, do/don't examples. No fluff.

---

## 1. Quick Reference

| Resource | Path | Contents |
|---|---|---|
| Global tokens | `src/Brmble.Web/src/index.css` | 41 `:root` tokens (spacing, font sizes, layout, transitions, animations, heading scale) |
| Heading classes | `src/Brmble.Web/src/styles/headings.css` | 3-tier heading system |
| Theme template | `src/Brmble.Web/src/themes/_template.css` | 73 per-theme token slots with derivation formulas |
| Icon component | `src/Brmble.Web/src/components/Icon/Icon.tsx` | Centralized icon map + `<Icon>` component |

### Heading Classes (Quick)

| Class | Element | Size | Use |
|---|---|---|---|
| `.heading-title` | `<h2>` | 28px | Page titles, modal titles |
| `.heading-section` | `<h3>` | 18px | Uppercase section headers |
| `.heading-label` | `<h4>` | 10px | Uppercase italic sidebar labels |

### The Absolute Rule

**Never hardcode colors, font sizes, font families, spacing, border radius, shadows, or transition values. Always use CSS custom property tokens.**

### AI Agent UI Gate

Treat a task as UI work if it creates, changes, styles, or reviews anything user-visible. This includes prompts, confirmations, notifications, settings rows, help text, tooltips, empty/loading/error states, icons, screen share surfaces, sidebar rows, and copy inside UI components.

Before changing UI code:
1. Find the matching pattern in this guide.
2. Use the existing component/pattern rather than inventing a new one.
3. If no matching pattern exists, update this guide in the same branch before or alongside the UI change.

Do not create new UI systems, one-off component patterns, ad-hoc CSS, native browser dialogs, toast components, or hardcoded visual values.

---

## 2. Token System Rules

All visual properties must come from CSS custom properties. Two layers exist:

### Layer 1: Global Tokens (42 in `:root`, `index.css`)

| Group | Tokens | Range |
|---|---|---|
| Spacing | `--space-2xs` through `--space-3xl` | 4px - 64px (8 tokens) |
| Font sizes | `--text-2xs` through `--text-5xl` | 10px - 64px (10 tokens) |
| Layout | `--sidebar-width`, `--header-height`, component layout tokens | Shared layout dimensions and component-specific widths |
| Transitions | `--transition-fast`, `--transition-normal`, `--transition-slow` | 150ms, 250ms, 400ms (3 tokens) |
| Entrance animations | `--animation-fast/normal/slow`, `--stagger-step` | 150ms, 300ms, 400ms, 50ms (4 tokens) |
| Continuous animations | `--animation-blink` through `--animation-heartbeat` | 0.5s - 4s (9 tokens) |
| Heading scale | `--heading-title-size/color`, `--heading-section-size/color`, `--heading-label-size/color` | (6 tokens) |

### Layer 2: Per-Theme Tokens (73 in `_template.css`)

| Group | Count | Prefix |
|---|---|---|
| Backgrounds | 12 | `--bg-*` |
| Primary accent | 7 | `--accent-primary*` |
| Secondary accent | 3 | `--accent-secondary*` |
| Success accent | 3 | `--accent-success*` |
| Decorative accent | 4 | `--accent-decorative*`, `--bg-avatar-*` |
| Danger accent | 6 | `--accent-danger*` |
| Status | 1 | `--status-connected` |
| Text | 7 | `--text-*` |
| Borders & effects | 2 | `--border-*` |
| Glass | 3 | `--glass-*` |
| Shadows | 3 | `--shadow-*` |
| Glow | 3 | `--glow-*` |
| Border radius | 6 | `--radius-*` |
| Typography | 3 | `--font-*` |
| Heading scale | 6 | `--heading-*` |
| Theme features | 4 | `--theme-*` |

### Semantic Naming Convention

| Prefix | Purpose |
|---|---|
| `--bg-*` | Background colors and overlays |
| `--text-*` | Text colors |
| `--accent-*` | Accent colors (primary, secondary, success, danger, decorative) |
| `--radius-*` | Border radius values |
| `--space-*` | Spacing (padding, margin, gap) |
| `--transition-*` | Transition timing |
| `--glass-*` | Glass/frosted panel effects |
| `--shadow-*` | Box shadows and drop shadows |
| `--glow-*` | Glow spread radius |

### Do / Don't

| Don't | Do |
|---|---|
| `color: #f5f0e8` | `color: var(--text-primary)` |
| `background: rgba(61, 42, 92, 0.15)` | `background: var(--bg-surface)` |
| `border-radius: 8px` | `border-radius: var(--radius-md)` |
| `font-family: 'Cormorant Garamond'` | `font-family: var(--font-display)` |
| `transition: 150ms ease` | `transition: var(--transition-fast)` |
| `padding: 1rem` | `padding: var(--space-md)` |
| `box-shadow: 0 8px 32px rgba(0,0,0,0.4)` | `box-shadow: var(--shadow-elevated)` |

### Text On An Accent Fill

When text or an icon sits on a filled accent background (`--accent-primary`,
`--accent-success`, unread/mention badges, the active conversation tab), its colour is
**`var(--bg-deep)`**. This is the established convention across `ChatPanel.css`,
`ChannelTree.css`, `ConversationTabStrip.module.css` and `NeonD.module.css`. There is no
`--text-on-accent` token — do not invent one, and do not hardcode white.

### Phantom Tokens (do not copy)

These names appear in older code and in AI-generated CSS but are **defined nowhere**. A
`var()` on them resolves to nothing, so the declaration silently does nothing:

| Phantom (not real) | Use instead |
|---|---|
| `--radius-pill` | `--radius-lg` (or `--radius-full` for a true circle) |
| `--bg-subtle` | `--bg-surface` |
| `--text-on-accent` | `--bg-deep` (see above) |
| `--font-size-xs` | `--text-xs` |

Before using any token, confirm it exists in `index.css` (`:root`) or
`themes/_template.css`. Font-size tokens are `--text-*`, never `--font-size-*`.

### Blending Between Tokens

Some UI needs a colour *between* two tokens — a value that ramps with state rather
than switching at a threshold. Do not sample a token and interpolate the channels
yourself, and do not pick a literal midpoint colour: both break the moment a theme
changes, which is exactly what tokens exist to prevent.

Use `color-mix` on the tokens themselves:

```ts
`color-mix(in oklab, ${danger} ${percent}%, ${neutral})`
```

Mix in `oklab` rather than `srgb`; sRGB interpolation darkens and desaturates
through the middle of a ramp, which is very visible on a slow transition.

This works in CSS and as a canvas `strokeStyle` / `fillStyle`. **On canvas it fails
silently** — an invalid value leaves the previous colour in place rather than
throwing, so a ramp that quietly stops updating looks like a rendering bug rather
than an unsupported colour. Pin the computed string in a test.

Example: the Arena lip ramps from `--text-muted` to `--accent-danger` as the arena
closes (`ArenaRenderer.ts`), replacing a phase label that stated the same thing in
text without ever making it feel urgent.

---

## 3. Heading System

Reference: `src/Brmble.Web/src/styles/headings.css`

### Tiers

| Tier | Class | Element | Size Token | Color Token | Style |
|---|---|---|---|---|---|
| Title | `.heading-title` | `<h2>` | `--heading-title-size` (28px) | `--heading-title-color` | `letter-spacing: 0.02em` |
| Section | `.heading-section` | `<h3>` | `--heading-section-size` (18px) | `--heading-section-color` | `text-transform: uppercase; letter-spacing: 0.05em` |
| Label | `.heading-label` | `<h4>` | `--heading-label-size` (10px) | `--heading-label-color` | `text-transform: uppercase; letter-spacing: 0.18em; font-style: italic` |

### Shared Properties (All Tiers)

```css
font-family: var(--font-display);
font-weight: 600;
margin: 0;
```

### Usage Pattern

Heading classes are combined with component-specific classes for spacing and positioning:

```jsx
<h2 className="heading-title modal-title">Settings</h2>
<h3 className="heading-section settings-section-title">Input</h3>
<h4 className="heading-label">Channels</h4>
```

### Exclusions (NOT Part of the Heading System)

- `.header-logo` in `Header.tsx` -- uses CSS gradient text fill, standalone branding element
- `.user-info-label` in `UserInfoDialog.tsx` -- form field label for volume/mute/comment, not a structural heading

---

## 4. Component Patterns

### Modal Pattern

Reference: `ConnectModal.tsx`, `SettingsModal.tsx`

```
div.modal-overlay
  div.[modal-name].glass-panel.animate-slide-up
    button.modal-close  (optional, SVG X icon)
    div.modal-header
      h2.heading-title.modal-title
      p.modal-subtitle
    [content area - form, tabs, etc.]
    div.[modal]-footer
      button.btn.btn-primary
```

Rules:
1. Overlay uses `div.modal-overlay` with `onClick={onClose}`
2. Modal container always has `.glass-panel.animate-slide-up`
3. Content area stops propagation: `onClick={(e) => e.stopPropagation()}`
4. Title is always `h2.heading-title.modal-title`

### Collaborative Paint Pattern

Reference: `components/Paint/`

Collaborative paint opens above channel chat and keeps the chat pane mounted. The header entry
point is an icon-only `btn btn-ghost btn-icon` using the `palette` icon. It is disabled whenever
the user cannot start paint **or** a paint session is already active; wrap the disabled button in
`Tooltip` so its active-session explanation remains available.

The paint editor uses the standard button classes: Undo is `btn-secondary`, Clear and End are
`btn-danger`, and Save to chat is `btn-primary`. Every action button uses `type="button"`.

Paint colors are a deliberate exception to the theme-color rule: swatches display the exact,
fixed palette value sent with the stroke so collaborators see the color that will be drawn.
Set each swatch's `--paint-swatch-color` from `PAINT_COLORS` and use that property for its
background. Do not substitute theme surface or accent tokens for a swatch's displayed color.
The fixed palette is White (`#ffffff`), Ink (`#111827`), Red (`#ef4444`), Amber (`#f59e0b`),
Green (`#22c55e`), and Blue (`#4ec9ff`); supported stroke widths are 3px, 6px, and 12px.

The paint setup dialog follows the shared modal shell and adds these accessibility requirements:

1. Move focus to the Cancel button on open and keep Tab / Shift+Tab focus within the dialog.
2. Escape and overlay click call the same cancel/close callback; the dialog content stops overlay propagation.
3. Cancel remains a visible `btn-secondary` button and Start paint is the `btn-primary` action.
4. Keep `role="dialog"`, `aria-modal="true"`, and an accessible dialog label.

### Vertical Split Pane Pattern

Reference: `components/VerticalSplitPane/VerticalSplitPane.tsx`

Use `VerticalSplitPane` when an optional top surface (such as paint) shares a vertical workspace
with a persistent lower surface (such as chat). Pass `top={null}` to hide the upper pane without
unmounting the lower content. Provide a descriptive `label` for the horizontal separator and a
stable `storageKey` so the 20-80% split persists locally.

The divider supports ArrowUp / ArrowDown keyboard resizing in 5% steps. Pointer drags must release
their document listeners on pointerup, pointercancel, window blur, and component unmount; do not
duplicate this listener lifecycle in a consumer.

The main panel has **exactly one** split, keyed `brmble-main-split` (channel activity above,
conversation below). No component may introduce a second splitter inside the main panel. See the
Main Panel Region Pattern.

### Main Panel Region Pattern

Reference: `src/Brmble.Web/src/components/MainPanel/MainPanel.tsx`,
`workspace/mainPanelMode.ts`, `components/ChannelActivityRegion/ChannelActivityRegion.tsx`,
`App.tsx`

Rules:
1. The main panel has exactly two modes. In `game` mode a single game surface fills it
   entirely — no activity chips, no tab strip, no chat. In `split` mode the channel
   activity region sits above the conversation region, separated by one
   `VerticalSplitPane` keyed `brmble-main-split`.
2. Game mode is entered by **participating** in a game, never by spectating one. Opening
   the solo idle game is participation. Spectating is the opposite direction of the same
   rule: it is a chip in the split layer (`ChannelActivityKind = 'spectate'`, label
   `Game`) and must never set `MainPanelMode = 'game'`. The kind is `'spectate'` rather
   than `'game'` precisely so the two cannot be confused.
3. The channel activity region is bound to the joined voice channel and to nothing else.
   It never renders at server root, and never renders when the channel has no activity —
   in that case the panel has no upper pane and no divider.
4. The activity region stages exactly one activity. Chips list everything live — there
   are exactly three kinds, `'screen-share'` (label `Screen share`), `'paint'` (label
   `Paint`) and `'spectate'` (label `Game`), mapped by a total `ACTIVITY_LABELS` record
   in `App.tsx` so a new kind without a label is a compile error. The first activity to
   appear takes the stage, later arrivals never steal it, and an explicit chip click
   always wins.
5. A backgrounded screen share stays subscribed for a 10-second grace period, then
   unsubscribes. Watched list, order, focus, receive quality, room membership and local
   publishing are never changed by staging.
6. No component may introduce a second splitter inside the main panel.
7. The region has no collapse, minimise or maximise affordance, for any activity kind.
   It is not dismissible: the gate is purely derived, and clicking the active chip
   re-selects the same value. Every activity ends by terminating itself. A collapse
   toggle would create a subscribed-but-invisible state — the ambiguity that already
   costs the most in this region.

### Conversation Tab Strip Pattern

Reference: `src/Brmble.Web/src/components/ConversationTabStrip/ConversationTabStrip.tsx`,
`ConversationTabStrip.module.css`, `workspace/` conversation tab state

Rules:
1. The strip is a single `role="tablist"`. The home tab is first, is derived from the
   joined voice channel, has no close control, and is pinned outside the scroll container.
2. Moving voice channel **replaces** the home tab. A browsed tab for the new channel is
   absorbed rather than duplicated. Presence never creates history.
3. Only an explicit click to read a channel or a user creates a tab, and every such click
   creates a permanent tab. There are no preview tabs.
4. Overflow shrinks labels to `--conversation-tab-min-width` with ellipsis, then scrolls
   horizontally.
5. An open conversation's unread badge lives on its tab; its sidebar row or contact entry
   shows nothing. Aggregate counts are computed **before** suppression.
6. Tabs persist per server and are validated on restore. The home tab is never restored
   from storage.

### Conversation Region Pattern

Reference: `src/Brmble.Web/src/components/ConversationTabStrip/ConversationTabStrip.tsx`,
`App.tsx` (`.conversation-region`), `App.css`

The main panel's conversation slot is a single `.conversation-region` column: a
`ConversationTabStrip` above **one** `ChatPanel`. There is no second, hidden chat panel and
no sliding transform — the active tab decides which conversation the one panel renders.

Rules:
1. Never render more than one `ChatPanel`. Channel and DM prop sets are selected by the
   active conversation's kind, not rendered side by side.
2. Do not reintroduce `aria-hidden` / `inert` conversation slides or a transform-based
   route transition. Nothing *inside* the conversation region is mounted-but-hidden, so
   there is nothing there to mark inert. (This is about the region's own contents. The
   whole region *is* hidden as one layer when a game owns the main panel — see the
   Minigame Panel Pattern — which is a different concern.)
3. Every tab must have a visible label. A channel whose name cannot be resolved falls back
   to its channel id.
4. The "you are here" (home) tab is the joined voice channel and follows presence; it is
   not closeable and is never persisted. Use the `.sr-only` pattern for its suffix.
5. Root chat (`'server-root'`) is not Matrix-backed and therefore has no unread source. It
   must render **no** badge, not a zero.
6. Presence and unread signals live on the tab, not in the `.chat-header`.

### Minigame Panel Pattern

Reference: `components/Games/DeathrollBoard.tsx`, `DeathrollBoard.module.css`,
`components/Games/RpsBoard.tsx`, `RpsBoard.module.css`, `components/Games/GameSurface.tsx`

These are boards, not modals, and are named accordingly. They keep the shared
`.modal-close` / `.modal-header` / `.modal-title` classes because those are a
cross-app card convention, not a claim about being a dialog.

This section governs a minigame the local player is **participating** in, and nothing
else. It does not govern spectator boards: spectating never owns the main panel and
never enters game mode, so the shell a spectator surface wears is a design choice for
that surface rather than a requirement inherited from here. See the Game Spectator
Pattern.

A minigame the local player is participating in — and the result of the one that just
finished — **owns the whole main panel**. It is not a dialog: there is no
`div.modal-overlay`, no click-outside dismissal, no focus trap and no `role="dialog"`.
App composes the panel with `<MainPanel>` (`components/MainPanel/MainPanel.tsx`), whose
mode comes from `selectMainPanelMode` (`workspace/mainPanelMode.ts`); the board is
centered in the panel by the `<GameSurface>` wrapper. The idle Neon-D game uses the same
main-panel slot and is closed by its own close control. Chat, paint and screen share stay
mounted underneath and simply reappear when the panel returns to `split`.

`MainPanel` renders the two surfaces as persistent **layers**
(`components/MainPanel/MainPanel.css`), never as an either/or route. The split layer is
always mounted; when a game owns the panel it is hidden with `visibility` — which keeps
scroll offsets and canvas backing stores alive — and marked `inert` + `aria-hidden` so it
is neither focusable nor announced. The game layer is taken out of flow (`position:
absolute; inset: 0`) so it fills the panel rather than sharing space with the
hidden-but-still-laid-out split. Do **not** return the game surface early in place of the
split: that unmounts `ChatPanel` (message draft, search state, scroll position) and
`PaintSessionView` (canvas contents, in-flight strokes, the session snapshot, which then
refetches and flashes).

The board itself still reuses the shared card shell — `.glass-panel.animate-slide-up`,
`.modal-close`, `.modal-header`, `h2.heading-title.modal-title` — and adds game-specific
content styling via a colocated CSS module (`*.module.css`). Do not build a bespoke
positioning system, and do not put a live match back behind an overlay. Note that the
shell has **two different owners** across the two surfaces: for a participant the
*board* wears it, while for a spectator the *stage host* wears it and the boards are
bare bodies (see the Game Spectator Pattern).

Two boards fit the surface in two different ways, and `GameSurface` supports both. By
default it centers a content-sized child with `padding: var(--space-lg)`, which is right
for Deathroll and RPS: they are small cards and centering them reads as deliberate. A
continuous board with a fixed-geometry canvas is the opposite case — Arena's world is
20 000 units square and the letterboxed canvas should be as large as the panel allows —
so `<GameSurface fill>` stretches its single child to the full surface instead. The board
still wears the same shared card shell; only `align-items` / `justify-content` / `padding`
change. Do not add a third layout mode, and do not make `fill` the default: centering is
correct for every discrete board.

**Arena's HUD split.** A continuous board splits its HUD between real DOM and the canvas,
and the split is not a free choice. The header holds what is textual and stable — match
title, round and score, the phase countdown, session mute, and close/forfeit — as ordinary
DOM, so it is focusable, selectable, translatable and reachable by a screen reader without
any parallel implementation. The canvas draws what is spatial: bodies with clipped avatars,
names and non-colour side markers, the always-visible thin aim line, the growing charge
line with its attached forced-fire countdown, projectiles with presentation-only trails,
the arena circle, a shrink-phase label at the canvas edge, and — **on the player's own
body** — the shot-cooldown arc and the dash marker. Combat state sits at the player because
a knockback brawler is unplayable if you have to look away from your character to learn
whether you can shoot.

Everything drawn on the canvas is also mirrored into an `.sr-only` live region on the
board. **No gameplay information may exist only on the canvas, and none may be conveyed by
colour or sound alone.** Colour is always supplementary: names, distinct outlines and side
notches carry identity, and thickness or texture carries charge intensity.

`prefers-reduced-motion` removes shake, flashes and decorative trail motion. It must not
change simulation timing, state, or any information the player needs.

Each game gets its **own** board component (Deathroll and RPS do not share a body). The
`view` prop is the generic `GameView` union from `useGameState`; each one narrows it to its
own shape with the `isRpsView` guard and ignores views it doesn't understand. App picks which
board to render from `activeMatch?.gameType ?? ended?.gameType`.

Rules:
1. Reuse the shared card shell classes above; only game-board content (player rows,
   stat tiles, countdown bar, pick buttons, result banner) lives in the CSS module.
2. All module CSS uses tokens (`--bg-surface`, `--glass-border`, `--accent-primary`,
   `--radius-*`, `--space-*`, `--text-*`, `--font-*`) — no hardcoded visual values.
3. Turn countdowns render as a token-styled shrinking bar plus a seconds label; drive
   them with a local `setInterval` and clear it on unmount/when the match ends. The
   bar's window length comes from the server (`turnMs`), not a hardcoded constant, so
   escalation phases (e.g. Deathroll's 5s timeout-penalty turns) shrink correctly. In
   an escalation/penalty phase (`penalty` flag), swap the bar, seconds label, and the
   escalating stat (ceiling) to the danger tokens (`--accent-danger`,
   `--accent-danger-text`) to signal urgency — never hardcode a red value.
4. Action buttons use the shared `.btn` classes (`btn-primary` for the main action,
   `btn-danger` for forfeit). Disable the primary action when it is not the local
   player's turn.
5. **Simultaneous-commit games (RPS):** both players act at once, so there is no "your
   turn" gate — instead disable the pick buttons once the local player has committed
   (`myPick` set) and show a "waiting for opponent" hint. Keep the opponent's choice
   hidden (`opponentPicked` boolean only) until the round resolves (`lastRound`), then
   reveal both picks and the round outcome. Show running round wins against
   `targetWins` / `bestOf`. Pick buttons use `btn-secondary` at rest and `btn-primary`
   when selected (plus `aria-pressed`), each with its own choice icon (`rps-rock`,
   `rps-paper`, `rps-scissors`) so the options read as distinct, clickable controls.
6. **Reveal suspense (simultaneous-commit games):** a resolved round arrives instantly
   from the server (and, on the deciding round, `game.ended` immediately after — which
   nulls the view). Don't reveal the result raw. Freeze the pre-resolution board, run a
   short token-styled `3…2…1` countdown in the status area, then reveal the updated
   score and `lastRound`. Gate this with local state (the raw `view` prop is the source
   of truth; a `display` copy lags during the reveal). **Hold the end result banner
   until the reveal has finished** — the deciding round and `game.ended` arrive
   together, so releasing the banner early reveals the outcome while the board still
   shows the previous round's throws. The beat's length is `REVEAL_SECONDS` from
   `components/Games/rpsShared.ts`, shared with the spectator board (see the Game
   Spectator Pattern) and never redeclared. Key the board on the match id in App so
   this reveal state resets between matches — and keep the live match and its result in
   the **same** mount site, or the reveal state is destroyed by a remount the moment
   `game.ended` nulls the view.
7. A board may show a **Head-to-head** panel (see the Head-to-head pattern) below the
   result, scoped to the current opponent.

### Pre-Round Overlay Pattern (real-time games)

A real-time game with a pre-round phase may draw a **countdown and control legend**
over its canvas. Arena Knockoff is the reference (`ArenaBoard.tsx`,
`ArenaBoard.module.css`).

Rules:

1. **DOM overlay, never canvas text.** Absolutely position it inside the canvas
   wrapper (`position: relative` on the wrapper, `inset: 0` on the overlay).
   Canvas-drawn text cannot use tokens, needs hand-rolled metrics, and is invisible
   to tests. The overlay uses real tokens, the real `<Icon>` component, and CSS
   animation.
2. **`pointer-events: none`.** The canvas below owns pointer input — an overlay that
   swallows clicks breaks aiming.
3. **`aria-hidden="true"`.** These boards already carry an `aria-live` status region
   describing phase and countdown. An announced overlay double-announces.
4. **Visible only in the pre-round phase**, and gated on the *authoritative* snapshot
   phase — the same source as the HUD countdown — so the overlay and the HUD can
   never disagree.
5. **Any looping animation is gated on `prefers-reduced-motion`.** Apply the animation
   class conditionally rather than disabling it in CSS, so the test can assert it.

Control legends use key glyph icons (`keys-wasd`, `key-space`, `mouse-left`) with a
caption beneath each. The glyphs carry no lettering — the caption states the binding
("WASD to move"), so the key faces stay legible at small sizes and need no text
scaling. These icons are wider or taller than square, so they declare their own
`viewBox` and are sized by CSS `height` with `width: auto`, not by the `Icon` `size`
prop, which is square.

### Minigame Invite Pattern

Incoming minigame invites use the shared top-right `<Notification>` + `useNotificationQueue`
(status `info`). The single primary action button is Accept; the `×` dismiss declines the
invite (`onDismiss` → decline). Do not add a separate "Decline" text button — `×` is the
decline affordance, per the Notification rules. Register the invite under a stable queue id
(`game-invite`) and unregister it from `onExited`.

The invite notification uses `duration={null}` — it has NO client auto-dismiss timer and
does NOT extend on hover. The server owns the 30s invite window and removes the invite by
emitting `game.expired` at timeout (distinct from `game.declined` when the recipient presses
`×`). Do not re-add a client-side timer to this notification.

The invite notification passes `countdownMs` (from the server `game.invited` payload's
`inviteMs`) to `<Notification>`. This renders a **visual-only** shrinking progress bar showing
the remaining accept window. It is purely cosmetic: it never auto-dismisses, never pauses on
hover, and never triggers `onDismiss` (which would decline). The server remains the sole owner
of the timeout via `game.expired`. Use `countdownMs` (not `duration`) whenever a notification
needs a visible countdown without client-side dismissal.

The per-user "Challenge to a duel" entry point is a `ContextMenu` item on the user row
(same menu as Direct Message / User Info), shown only when the target `isBrmbleClient` and
shares the local user's voice channel. It is a submenu of game types: **Deathroll** challenges
immediately; **Rock Paper Scissors** opens a further "Best of 3 / 5 / 7" submenu, each option
inviting with that best-of length (`invite(session, 'rps', { bestOf })`). The menu is assembled
by the shared `buildChallengeMenuItem` helper (`components/Games/challengeMenu.tsx`) and reused
by both `Sidebar` and `ChannelTree` — add new games there so both user-row menus stay in sync.

A player may only be queued or in one live game at a time, and the server refuses the
challenge if either side already holds a duel commitment. The entry is therefore rendered
**disabled** (`ContextMenuItem.disabled`, no `children`, so no empty flyout) when either
player is committed, and its label states the reason: `You're in a duel` when the local
player is the blocker (this takes precedence, since it blocks every challenge), otherwise
`<name> is in a duel`. Committed sessions come from the queue snapshot via
`collectCommittedSessions` (`components/Games/committedSessions.ts`) and are threaded down
as `committedDuelSessions` alongside `duelChannelIds`.

#### Challenger pending-invite notification

While an outgoing challenge is awaiting an answer, the challenger sees a single `info`
notification under the queue id `game-pending` (driven by `useGameState.outgoingInvite`), with a
`btn-danger` **Cancel** action that withdraws the challenge (`cancelInvite`). Like the incoming
invite it uses `duration={null}` + `countdownMs` (the server owns the window) — never a
client-side timer. `×`/Cancel both cancel. The matchId needed to cancel arrives from the
server's `game.invitePending` event (the fire-and-forget WebView invite can't return it).

#### Project 1 Duel Queue Pattern

The server allows only one live duel per channel. During project 1, a channel with an active duel
(including `starting`), ready check, or non-empty accepted-pair queue shows a swords badge button
(`<Icon name="swords">`, `--accent-primary`) in the channel row. App derives `duelChannelIds` from
complete `game.queueSnapshot` replacements and clears them on voice disconnect; do not use the old
`game.duelState` event or `channelBusy` UI state. Keep the button next to the access-lock icon and do
not invent a new row-status container. Activating it opens that channel's duel activity without
selecting or joining the channel. A watch toggle (`<Icon name="eye">`) sits beside it under the same
activity condition — see the Game Spectator Pattern.

Project 1's duel activity surface is a temporary shared modal using the standard token-styled modal
shell. Apart from a single action (see below) it contains metadata only: active/starting pair,
ready-check state, accepted pairs in server order, game display name, format, and the
server-provided static ETA (`About …` or exactly `Unknown`). It does not locally decrement or
derive ETAs.

The active-duel card carries a single action, **Watch**, which starts spectating — the modal is no
longer metadata-only. It is enabled only when
`activityChannelMatchesPresence(joinedChannelId, String(snapshot.channelId))`
(`workspace/activityPresence.ts`) is true: the modal can peek at other channels' queues, but
spectating is same-channel only. Always go through that helper rather than writing the comparison
by hand — it also rejects a null presence **and server root**, and string-coerces the numeric
snapshot `channelId`, all three of which a hand-rolled `===` silently loses. A `Tooltip` wraps the
button in both states and explains the disabled one. Everything else in the modal stays read-only.
This is one of **two** entry points into spectating; the other, and the primary one, is the watch
toggle (`eye`) on the channel row, which unlike this button also appears for ready-checks and
queues. Both run the same handler. See the Game Spectator Pattern.

Duel activity cards show two distinct server-owned values. `Estimated duration: ~25s` is that duel's
own expected length (server full-duration median; `Unknown` when the server has too few samples).
The live card additionally shows `Elapsed: 12s` and either `Ends in about 13s` or, past the estimate,
`6s over estimate` in `--accent-danger`. Queued cards show `Starts in about 50s` (cumulative, excludes
their own duration) or `Starts in: Unknown` when any earlier segment is unknown — showing each duel's
own estimate is what makes that propagation legible, so never invent a partial ETA. Elapsed and
over-estimate values tick once per second from the server `startedAt`; they are display-only and never
end, delay, or otherwise control a match.

Ready checks use one persistent top-right `warning` `<Notification>` under the stable id
`game-ready`. Show it only when the local participant is not ready. Its single primary action is
**Ready**; the `×` dismiss affordance declines. Its detail is two lines: the opponent pair, then
`Deathroll · 1v1 · Estimated duration: ~10s`. The pair label and the estimate come from
`components/Games/duelFormatting.ts` (`pairLabel`, `estimateText`); the game name comes from
`utils/games.ts` (`gameDisplayName`), and the format is raw snapshot data. The duel activity modal's
ready-check card calls the same helpers, so the wording of the pair and the estimate cannot drift
between the two — the layout can and does: the card also shows the ruleset version and puts the
estimate on its own line. Neither surface shows a start ETA, because participant readiness rather
than queue position controls advancement.

Incoming rematches use one persistent top-right `info` notification under `game-rematch`, with
**Accept** as the single primary action and `×` as decline. Both it and the ready check may show a
visual-only countdown derived from the server expiry and never own the authoritative timeout.
Derive `countdownMs` only from a present, parseable expiry — an absent or malformed `expiresAt`
must yield `undefined` (no bar), never `NaN`, and the value must be memoized per offer/reservation
identity so unrelated re-renders don't restart the bar animation.

A rejected duel command (`game.error` correlated to ready / rematch response / rematch request, or
a direct request rejection) is surfaced as one persistent top-right `error` notification under the
stable id `game-command-error`. Title names the failed operation (e.g. `Ready check failed`); the
detail is the server `reason`. It is **not** gated behind optional notification settings — errors
stay ungated per section 13. Dismissal is tracked by the hook's monotonic `commandError.revision`
so the next failure re-shows.

Rematch **requests** from the result modal are locked client-side on `sourceMatchId` the same way
Ready/Accept are locked, because `outgoingRematch` only arrives after the server answers. The lock
releases on a correlated `requestRematch` error or when the completed match changes.

Completed Deathroll and Rock Paper Scissors participant result panels place a secondary
**Rematch** action beside **Close**. A pending request disables that action and leaves the
result panel open.

#### Duel queue confirmation

When an accepted challenge enters the queue, each participant gets one `info` notification under the
stable id `game-queued`, titled `Added to duel queue`, with the opponent pair and a `Deathroll · 1v1`
game/format line as detail. It uses the default `info` auto-dismiss and has no actions; `×`
dismisses. A later reservation replaces it under the same id rather than stacking — hence a stable
id, not a per-reservation one: replacement happens without any dismissal in between, so a generated
id would never be unregistered and would leak a queue slot forever.

It is derived from queue snapshots, not from `game.accepted`: that event carries an `offerId` while
snapshots carry a `reservationId`, and the two do not correlate. A pair accepted into an idle channel
is promoted to a ready check before the snapshot is built, so it never appears queued and no
confirmation fires — the ready check is the confirmation in that case. The first snapshot per channel
**per session** is consumed as a baseline (`useQueuedDuelConfirmation` re-baselines whenever
`selfSession` changes, i.e. on reconnect), so reconnecting never replays an old confirmation.

Being a repeatable informational notification, it respects Notifications -> `Disable optional
notifications` and the `Duel queue updates` (`notificationDuelQueued`) category toggle. The gate is
applied before `register`, per section 13.

#### Missed ready check

An expired ready check is reported as one top-right `<Notification>` under the stable id
`game-ready-missed`, in one of two forms:

- `warning` / **Missed your duel** — detail `You did not ready up in time` then
  `<pair> removed from the queue`. Persistent.
- `info` / **Duel canceled** — detail `<opponent> did not ready up in time`. Auto-dismisses on
  the default `info` timer.

When neither player readied, both see the **Missed your duel** form.

The persistent form passes no `duration` prop: `warning` defaults to `duration: null`
(`Notification.tsx:53`). That is the point — the player who missed the check was away, so the
report has to survive until they come back. Do not "fix" it with an explicit duration.

Only `reason === 'expired'` on `game.commitmentCanceled` produces it. The handler allow-lists that
one reason rather than deny-listing the others, so a reason added server-side later cannot silently
start reporting itself as a missed check. The other reasons are `declined` (a deliberate refusal),
`disconnected`, `leftChannel`, `channelRemoved`, and `startFailed` — none of them are the player
failing to answer. Note that `startFailed` is published inline
(`DuelOrchestrator.cs:662`) rather than through `PublishReservationCancellationAsync`, so
enumerating that helper's callers does not give you the full reason list.

The ready state is captured from raw queue snapshots, not from App's derived `readyCheck`: that
value filters to checks the local player has **not** readied, so it goes null the instant they
press Ready and the "I readied, they didn't" case would never fire.

The **Duel canceled** form requires *both* that `localReadied` is true and that
`unreadyOpponents` is non-empty; everything else falls back to **Missed your duel**. Both parts
are load-bearing. `localReadied` carries the rule that missing your own check outranks the opponent
missing theirs — without it the neither-readied case wrongly blames the opponent, since they are in
`unreadyOpponents` too. The length check is the safety net: `pairLabel([])` returns an empty string,
so a degenerate capture falls back to the pair form instead of rendering a bare
" did not ready up in time". The registration effect and the render read the same derived flag.

The ready-check notification (`game-ready`) is suppressed while a missed report exists for the
**same reservation id**. Without that, the player saw a live "Ready to play?" with a running
countdown and an enabled Ready button next to "Missed your duel" — and that button was live but
dead: pressing it POSTed `games/ready` for a reservation the server had already dropped, got
rejected, and raised a third notification under `game-command-error`. `useDuelQueueState` does not
subscribe to `game.commitmentCanceled`, so the derived `readyCheck` only clears on the next
snapshot, and the server publishes the cancellation inline while deferring the snapshot rebuild to
an async worker lane (`DuelOrchestrator.ExpireReadyAsync`) — the cancellation usually wins that
race. Match on reservation id so a newer ready check is never suppressed.

It is **not** behind an optional notification setting, matching the other duel outcome
notifications: it is the outcome of an action the player took, not ambient information.

The queue holds accepted pairs, so an expired check drops the pair rather than returning either
player to their old position. Getting back in means a fresh challenge, which joins at the back.
That is by design, not a gap to paper over in the UI.

Project 1 adds no spectator board, screen-share pause or restore behavior, `ChatPanel` foreground
game state, or new toast system. Those belong to project 2. (The spectator board has since
landed — see the Game Spectator Pattern. Screen-share pause/restore, `ChatPanel` foreground game
state and a toast system remain out of scope.)

#### Head-to-head record

Reference: `components/Games/HeadToHead.tsx`, `HeadToHead.css`

The `<HeadToHead opponentSession opponentName>` component shows the local user's lifetime record
versus one opponent (all games), with a per-game breakdown, fetched via `getHeadToHead` (server
resolves the local identity from the client certificate). It reuses the stat-tile / ratio visual
language of `GameStats` (tokens only) and renders loading / empty / error inline states. It
appears in two places: (1) below the result inside the active game modal, scoped to the current
opponent; (2) as a second **"Head-to-head"** tab in `UserInfoDialog` (shown only for other
users, not self). The dialog's tab bar uses `.user-info-tab` buttons styled like the
`GameStats` window toggle — active tab uses `--accent-primary`.

#### Challenger invite-outcome notifications

The challenger (not the recipient) sees exactly one of three replaceable `info` notifications
under the queue id `game-outcome`, driven by `useGameState.inviteOutcome`:

- **"Challenge declined"** — recipient pressed `×` (`game.declined`).
- **"No response"** — the 30s invite window expired with no answer (`game.expired`).
- **"Challenge blocked"** — recipient has "Block all challenges" enabled (the invite request
  is rejected server-side with the message `"This player isn't accepting challenges."`).

Because it is a generated/replaceable id, the App effect unregisters `game-outcome` before
re-registering it so only one outcome shows at a time (covered by the repeated-event test in
`hooks/useNotificationQueue.test.ts`). These use the default `info` 5s auto-dismiss.

#### Deathroll spectator feed (ephemeral chat)

Live Deathroll play is narrated into the match channel's chat as **ephemeral system
messages**, not notifications and not persistent chat. The server (`GameSessionManager`)
composes the copy and broadcasts a `game.feed` event (`{ channelId, text, … }`) to everyone
in the channel. App injects each line into the channel chat store via
`addMessage(...'system'..., 'game')` / `addMessageToStore(..., 'game')`, rendering with the
existing `MessageBubble` `isSystem` styling — reuse it, do not create a new game-log component.

`'game'` is registered in `EPHEMERAL_TYPES` (`useChatStore.ts`), so these lines are purged
from `localStorage` on reconnect and are **never** written to Matrix. A user who joins or
reconnects mid-match sees no backlog — the feed is strictly live. Game results are therefore
no longer posted to Matrix (the old `IGameAnnouncer`/`MatrixGameAnnouncer` path was removed).

Copy is emoji-led and playful: `⚔️` match start, `🎲` each roll / timeout, `💀` a losing
roll, `🏳️` a forfeit. Keep new game feed copy in this style and compose it server-side.

**Per-game avatar & sender.** Each `game.feed` payload carries a `gameType` (e.g. `deathroll`).
App threads it as the message `gameType` (`ChatMessage.gameType`), and uses it to set the
sender label to the game's display name (e.g. "Deathroll") instead of a generic "Game".
`<Avatar gameType=…>` renders a per-game icon (`avatar--game` variant) via the `<Icon>`
component instead of the Mumble/Brmble fallback. Game presentation (display name + icon) is
centralized in `src/Brmble.Web/src/utils/games.ts`. **To add a future game (e.g. Rock Paper
Scissors):** add its icon under the GAMES category in `Icon.tsx`, then add one entry to the
`GAME_META` map in `games.ts` — the feed label and avatar update automatically, no other
wiring needed.

#### Games settings tab

The **Games** settings tab (`GamesSettingsTab.tsx`) holds the server-backed "Block all
challenges" toggle and the (relocated) Deathroll stats. Deathroll stats are no longer shown in
the Profile tab. The toggle uses the standard `settings-item settings-toggle` + `brmble-toggle`
markup and persists via `getGameSettings`/`setGameSettings` (server-authoritative).


### Game Spectator Pattern

Reference: `components/Games/SpectatorActivity.tsx`, `SpectatorActivity.module.css`,
`components/Games/DeathrollSpectatorBoard.tsx`, `components/Games/RpsSpectatorBoard.tsx`,
`components/Games/useSpectatorState.ts`, `components/Games/rpsShared.ts`,
`components/Sidebar/ChannelTree.tsx`, `workspace/channelActivity.ts`

Watching a minigame you are not playing is the third chip in the channel activity
region (`'spectate'`, label `Game`). It is never game mode: game mode is
participation, and spectating must never set `MainPanelMode = 'game'`.

The Minigame Panel Pattern does **not** govern this surface. That section scopes itself,
in its own scoping paragraph, to a minigame the local player is participating in, one
that owns the whole main panel — spectating is neither. So the shell described below is
a design choice for this surface, not a rule inherited from there. (An implementer has
already read it the other way round; it is written out here so nobody has to guess
again.)

The shared card shell (`.glass-panel.animate-slide-up`, `.modal-header`,
`h2.heading-title.modal-title`) therefore has **two owners**. For a participant the
*board* wears it. For a spectator the *stage host*, `SpectatorActivity`, wears it and
the spectator boards are bare bodies. The reason is concrete: `SpectatorActivity` is the
only component in the spectate path that knows `match.gameType`, because each board is
narrowed to a single `view` shape and cannot name the game it is rendering. Without the
host's header, nothing on screen would say what is being watched.

`SpectatorActivity` deliberately renders **no** `.modal-close`, even though the shell
list includes one. The region is not dismissible: **Stop watching** is its only exit
(the channel-row watch toggle is the same exit reached from the sidebar — see the rules
below).

Rules:
1. **Opt-in is always a local click**, and there are two entry points. The primary one
   is the channel row's **watch toggle** (`<Icon name="eye">`, beside the swords
   badge), shown whenever the channel has duel activity — a live match, a ready-check
   or a queue — and enabled only for the channel you have joined; a `Tooltip` wraps it
   in both states and explains the disabled one. It is a true toggle: clicking it on
   the channel you are already watching **stops** watching, which is what its
   `aria-pressed` and its flipped `Stop watching` tooltip express. The second entry
   point is the **Watch** button on `DuelQueueModal`'s active-duel card, which also
   closes the modal. Both run the same handler (`handleWatchDuel`), so both start
   spectating, both set the explicit activity so the stage takes focus, and both gate
   on the joined voice channel via `activityChannelMatchesPresence` — spectating is
   same-channel only. No activity may appear without a click.
2. **Spectating is a channel mode that outlives any single match.** You keep watching
   match after match until you stop, leave the channel, or disconnect. A match ending
   does not stop it and never requires a resubscribe.
3. The stage has exactly three states, and **Stop watching** is present in all of
   them: **Live** (the spectator board), **Ended** (the same board showing its
   result, held until the next match starts) and **Idle** (the next-up card). Stop
   watching uses the shared `.btn.btn-secondary.btn-sm` — `.btn-sm`, not the default
   `.btn`, because the whole panel's chrome has to fit inside
   `--activity-stage-min-height` (8rem) and a full-size `.btn` line box overflows it.
   Do not "tidy" it back to `.btn`; no test catches that overflow.
4. The Idle card shows only the upcoming pair, game and format, or the ready-check
   waiting line, read from the already-broadcast queue snapshot. **No queue list and
   no ETAs** — the queue lives in the sidebar badge and `DuelQueueModal`. It is
   reachable directly: the channel-row toggle appears on any duel activity, so you can
   start watching a queued channel and see the next-up card before the match begins.
   (This supersedes an earlier rule calling Idle a continuation state with no entry —
   that was true only while the modal's Watch button was the sole way in.)
5. **There is no collapse affordance.** **Stop watching** is the only exit *from the
   stage*; clicking the channel row's watch toggle again is the same exit reached from
   the sidebar, and there is no third. The region collapses on its own when nothing else is live.
   Switching the stage to another chip leaves you subscribed with the chip lit; there
   is no grace period and no pause machinery, because spectator frames are
   low-frequency.
6. Spectator boards are **read-only**: no action buttons, no forfeit, no Head-to-head
   panel, and **no turn countdown** — a spectator has no turn, so a timer measuring
   their time running out would be meaningless. They reuse the participant boards'
   visual language and tokens.
7. A **reveal beat is not a turn countdown.** RPS holds a newly resolved round for
   `REVEAL_SECONDS` before showing it, on the spectator board as well as the
   participant board, so a watcher gets the same moment of tension. The constant is
   shared (`components/Games/rpsShared.ts`) and imported by both boards, never copied:
   its whole purpose is keeping the two surfaces synchronised, and a second
   declaration could drift with no test noticing. Both boards also **hold the
   end-of-match banner until the reveal completes** — the server sends the deciding
   round and the match-ended signal back to back, so without the hold the result
   paints while the board still shows the previous round's throws, telling the watcher
   the outcome three seconds early and looking broken. As on the participant board,
   **the board is keyed on the match id** — `key={match.matchId}` in
   `SpectatorActivity` — so the reveal state resets between matches structurally
   rather than by inference. That key is safe precisely because `useSpectatorState`
   does **not** null `match` on `game.spectatorMatchEnded`: the match id is stable
   across the end of a match, so the in-flight reveal survives to release the end
   banner, and every path that does clear `match` also clears `spectatingChannelId`
   and unmounts the whole activity anyway. `RpsSpectatorBoard` keeps a null-`lastRound`
   reset as a backstop, but the key is the primary mechanism.
8. **A spectator board must never render hidden state.** RPS renders commitment as a
   per-player state ("Thrown" / "Choosing…"), never a throw, and reveals throws only
   from `lastRound`. The server enforces this by giving `IGameEngine` a
   `SpectatorView` with no default implementation: a new engine cannot compile until
   its author decides what a spectator may see. Never infer a spectator view from a
   participant view.
9. Player cards carry each player's **latest** action — the number they just rolled
   (Deathroll) or the throw they just made (RPS). This is deliberately **not history**:
   there is no strip, log or scrollback on a spectator board. Deathroll attributes the
   roll from the **server-derived** `lastRollBy` on the spectator view (computed in
   `DeathrollEngine` and sent on the wire; the board only reads it), never by inferring
   the roller from `currentPlayer`: that inference breaks at match end, when
   `currentPlayer` goes null. Beyond that latest action, spectator views carry no
   history at all — `game.feed` remains the running record, is broadcast channel-wide
   and renders in the conversation region directly below the stage, so duplicating it
   on the board would create a second source of truth that can disagree with it.


### Settings Tab Pattern

Reference: `AudioSettingsTab.tsx`

```
div.[tab-name]-tab
  div.settings-section
    h3.heading-section.settings-section-title
    div.settings-item
    div.settings-item.settings-toggle
    div.settings-item.settings-slider
  div.settings-section
    h3.heading-section.settings-section-title
    ...
```

Rules:
1. Each logical group is a `div.settings-section`
2. Section title is always `h3.heading-section.settings-section-title`
3. Each control row is `div.settings-item` with optional modifier (`.settings-toggle`, `.settings-slider`)
4. Do not hide normal-user settings inside sub-tabs or nested settings menus. Normal settings must be visible in the tab.
5. Admin settings are the only exception: admin-only tools may use sub-tabs because they are advanced, specialized workflows.
6. Do not add plain inline help paragraphs under settings controls. Settings rows stay compact; if a setting needs explanation, use `SettingsHelp`. Inline text is reserved for empty states, loading states, validation errors, and feature placeholders.
7. Settings `?` help uses `SettingsHelp` from `src/Brmble.Web/src/components/SettingsModal/SettingsHelp.tsx`. Do not create CSS-only `data-tooltip` spans or one-off `?` button markup in settings tabs.

### Companion Picker Pattern

The full companion overlay uses a sectioned picker instead of a flat select. The
Built-in section remains fixed above an independently scrollable Custom list.
Every custom row contains a lazy `192 x 234` thumbnail or placeholder, the
companion name, an uploader hint, and a selected state. Loading, empty,
unavailable, and ready are distinct states. Upload actions use
`<Icon name="upload">`. All picker dimensions and spacing use CSS custom
properties and shared UI tokens.

Custom rows use viewport observation before requesting thumbnails. Gallery
metadata and opening the picker never preload full atlases. Selecting a custom
companion requests only that companion's full atlas. Browser and server policy
enforce PNG/WebP type and server safety limits. An `8 x 9` equal-cell sprite
sheet remains guidance rather than a browser acceptance rule, and browser
preview is best-effort.

Settings help example:

```tsx
<div className="settings-label-group">
  <span className="settings-label">Resolution</span>
  <SettingsHelp content="Higher resolution uses more bandwidth" label="More information about resolution" />
</div>
```

### Sidebar Section Pattern

Reference: `Sidebar.tsx`

```
div.[section]-panel
  div.[section]-header
    h4.heading-label
    span.[section]-count
  div.[section]-list
    div.[item]-row
```

Example from `Sidebar.tsx`:
```
div.root-users-panel
  div.root-users-header
    h4.heading-label          "Connected"
    span.root-users-count
  div.root-users-list
    div.root-user-row
```

### Channel Tree User Row Layout

Reference: `ChannelTree.tsx`, `ChannelTree.css`, `Sidebar.tsx` (root users), `Sidebar.css`

User rows are visually indented under their channel to form a tree structure. The space to the left of the avatar is a **fixed-width status area** that doubles as tree indentation. **Both** channel-tree user rows and root-user rows (the "Connected" section in `Sidebar.tsx`) use the same layout pattern.

```
# Channel
  [Deafen] [Muted] [Avatar] Username (you) ● Sharing
  ╰─ 24px status ─╯
```

The `.user-status-area` container is **always 24px wide** (room for two 11px icons + 2px gap), with `justify-content: flex-end` so icons right-align against the avatar. When no icons are active, the 24px is empty space providing the tree indent. When icons appear, they fill from right to left within that fixed space. **Nothing outside the status area shifts.**

Channel-tree user rows use `paddingLeft: calc(4px + level * 20px)` for tree indentation. Root user rows use a fixed `padding-left: 16px`.

| Element | Class | Width | Behaviour |
|---|---|---|---|
| Status area | `.user-status-area` | 24px (fixed) | Always present; contains deafen/muted icons right-aligned |
| Avatar | `.avatar` | 20px | Always present, never moves |
| Username | `.user-name` / `.root-user-name` | flex: 1 | Always present, never moves |
| Self badge | `.self-badge` / `.root-self-badge` | auto | Only for self user |
| Brmble badge | `.brmble-badge` | 7px | Only if user has `matrixUserId` |
| Sharing badge | `.sharing-badge` | auto | Only if screen-sharing |

**Do**: Keep status icons inside `.user-status-area`. Icons are conditionally rendered but the container is always 24px.
**Don't**: Put icons outside the status area or change its width — this shifts the avatar and breaks the tree alignment.
**Don't**: Use the old `.root-user-status` / `.user-status-extra` / `.status-icon--mic` pattern — these have been removed.

### Prompt Pattern

Reference: `src/Brmble.Web/src/hooks/usePrompt.tsx`, `src/Brmble.Web/src/components/Prompt/Prompt.css`

Use the `confirm()` function for any action that requires a user decision before proceeding (e.g., destructive actions, conflict resolution). Do **not** use `window.confirm()` — it returns `false` immediately in WebView2.

Prompts and confirmations are UI work. Before adding confirmation copy, buttons, or branching behavior, follow this pattern instead of creating a custom modal or native browser dialog.

#### Setup (once, in App.tsx only)

```tsx
// App.tsx
import { usePrompt } from './hooks/usePrompt';

const { Prompt, PromptWithInput } = usePrompt();

return (
  <div className="app">
    {/* ... all other content ... */}
    <Prompt />
    <PromptWithInput />
  </div>
);
```

`usePrompt()` must only be called **once** in the tree (in `App.tsx`). It registers a module-level force-update so that `confirm()` and `prompt()` calls from any component trigger the correct re-render. Render `<Prompt />` and `<PromptWithInput />` exactly once, as the last children of the root `<div className="app">`, so both prompt variants render above all other content.

#### Usage (any component)

```tsx
import { confirm } from '../../hooks/usePrompt';

const result = await confirm({
  title: 'Are you sure?',
  message: 'This action cannot be undone.',
  confirmLabel: 'Delete',   // default: 'Confirm'
  cancelLabel: 'Cancel',    // default: 'Cancel'
});

if (result) {
  // user clicked Confirm
}
```

For destructive actions that benefit from visual identity, keep using the same
App-owned confirmation host and pass rich preview content:

```tsx
const result = await confirm({
  title: 'Remove custom companion?',
  message: 'This sprite will be removed for everyone and cannot be restored.',
  content: (
    <div className="custom-companion-confirmation">
      <img src={thumbnailUrl} alt={`${name} preview`} />
      <div>
        <strong>{name}</strong>
        <span>Uploaded by {uploaderName}</span>
      </div>
    </div>
  ),
  confirmLabel: 'Remove',
  destructive: true,
});
```

`message` and `content` may contain React nodes for confirmations. `content`
renders between the header and footer, and `destructive: true` changes the
confirmation action to `btn-danger`. Rich confirmations do not add another
prompt host or a feature-specific modal.

Use `prompt()` when the shared confirmation flow also needs a short text input, such as a reason or typed confirmation:

```tsx
import { prompt } from '../../hooks/usePrompt';

const result = await prompt({
  title: 'Remove Channel',
  message: 'Type "Remove" to confirm deleting "Secret".',
  placeholder: 'Remove',
  confirmLabel: 'Remove',
  cancelLabel: 'Cancel',
});

if (result === 'Remove') {
  // proceed with destructive action
}
```

Password input prompt example:

```tsx
const password = await prompt({
  title: 'Channel Password',
  message: 'Enter the password for Secret.',
  placeholder: 'Password',
  confirmLabel: 'Join',
  cancelLabel: 'Cancel',
  isPassword: true,
});

if (password) {
  // proceed with password-protected action
}
```

Use `prompt()` for one short text input only. For multi-field flows such as creating or editing a server profile, use the modal/form pattern instead of trying to extend `prompt()`.
Input prompt messages remain strings and input prompts do not accept rich
`content` or `destructive` options.

#### DOM structure

Confirmation prompt:

```
div.modal-overlay          (click → cancel)
  div.prompt.glass-panel.animate-slide-up   (stops propagation)
    div.modal-header
      h2.heading-title.modal-title
      div.modal-subtitle
    div.prompt-content             (optional rich preview)
    div.prompt-footer
      button.btn.btn-secondary   Cancel  (autoFocus, bottom-left)
      button.btn.btn-primary     Confirm (bottom-right, default)
      button.btn.btn-danger      Confirm (bottom-right, destructive only)
```

Input prompt:

```
div.modal-overlay          (click → cancel)
  div.prompt.glass-panel.animate-slide-up   (stops propagation)
    div.modal-header
      h2.heading-title.modal-title
      p.modal-subtitle
    div.prompt-input-container
      input.brmble-input
      button.password-toggle-btn   Icon eye/eye-off (password prompts only)
    div.prompt-footer
      button.btn.btn-secondary   Cancel
      button.btn.btn-primary     Action
```

Rules:
1. No close button — ESC and overlay click both cancel
2. Cancel is always `btn-secondary` on the left; Confirm is `btn-primary` by default and `btn-danger` only when `destructive: true`
3. `<Prompt />` and `<PromptWithInput />` must be the **last children** of the root `<div className="app">` so they render above all other content
4. Never call `usePrompt()` in more than one component — only the owner of the prompt host components should call it; all others use `confirm()` or `prompt()` directly
5. For typed confirmations or reason capture, use the shared `prompt()` / `<PromptWithInput />` flow instead of building a one-off modal
6. Do not use native `title` attributes on prompt controls; use accessible labels and the shared Tooltip pattern when hover help is needed
7. Password input prompts must use the same icon-only reveal pattern as `ServerList`: `Icon name="eye"` for hidden, `Icon name="eye-off"` for visible, shown only while the input or reveal button has focus
8. Rich preview confirmations still use the single App-owned prompt host; never mount a second host for feature-specific content

### Permanently Visible User Panel Pattern

Reference: `src/Brmble.Web/src/components/DMContactList/DMContactList.tsx`,
`DMContactList.css`, `App.tsx` (`.app-body`), `App.css`

`.app-body` is a static three-column workspace: sidebar | main content | user panel
(`DMContactList`). The user panel is **permanently visible** whenever the client is
connected. It is not a reading surface — clicking a contact opens a conversation tab.

Rules:
1. There is no visibility state, no toggle control, and no `visible` prop. Do not
   reintroduce `messagesPanelExpanded`, a Header/UserPanel DM toggle button, or any
   activity-driven auto-collapse (screen share, game, remote watching).
2. Below `60rem` the panel narrows to a compact rail. That collapse is **presentation
   only**: driven by a CSS media query on viewport width alone. No reducer state, no
   JavaScript, not user-toggleable.
3. Widths come from `--dm-panel-width` and `--dm-rail-width` in `:root` (`index.css`).
4. Unread counts render unconditionally and stay visible in the rail (absolutely
   positioned on the contact entry). Never gate a badge on panel width.
5. Text that is the accessible name of a control must be visually hidden with the
   `.sr-only` technique in the rail, never `display: none`. Do not use `aria-label`
   on a contact entry — it would replace the accessible name and silence the unread
   badge (see the `.sr-only` section).
6. The panel is rendered only while connected, so it never appears on the
   server-list, onboarding, connecting, or disconnected screens.

### Screen-Reader-Only Text (`.sr-only`)

Reference: `src/Brmble.Web/src/index.css`

Use the global `.sr-only` utility for text that must reach assistive technology but not the
screen — for example marking which item is the current one. Prefer it over `aria-label` on any
element that also carries visible dynamic content (unread counts, mention badges, status
chips): `aria-label` **replaces** the whole accessible name and silences those badges.

Because the accessible name is the concatenation of inline children **without separators**, do
not rely on a leading space inside the `.sr-only` span (it is trimmed). Instead repeat the label
inside the `.sr-only` span and mark the visible copy `aria-hidden="true"`:

```tsx
<span className={styles.text} aria-hidden="true">{label}</span>
<span className="sr-only">{`${label} (you are here)`}</span>
```

Do not add per-component visually-hidden helpers, and never use `display: none` or
`visibility: hidden` for this — both remove the text from the accessibility tree.

### Form Inputs

| Element | Class / Component | Notes |
|---|---|---|
| Text input | `input.brmble-input` | Global style in `index.css` |
| Select dropdown | `<Select>` component | Custom themed dropdown (see Select Pattern below) |
| Toggle switch | `label.brmble-toggle > input[type=checkbox] + span.brmble-toggle-slider` | 44x24px, track uses `--radius-lg`, knob uses `--radius-md` |

### Buttons

| Class | Use |
|---|---|
| `button.btn.btn-primary` | Primary actions (Connect, Save, Close) |
| `button.btn.btn-secondary` | Secondary actions |
| `button.btn.btn-ghost` | Tertiary/subtle actions |
| `button.btn.btn-danger` | Destructive actions (Disconnect, Ban) |
| `.btn-sm` | Small variant modifier (add to any btn) |
| `.btn-icon` | Icon-only button (36x36px square) |

### Tooltip Pattern

Reference: `src/Brmble.Web/src/components/Tooltip/Tooltip.tsx`

```tsx
import { Tooltip } from '../Tooltip/Tooltip';

<Tooltip content="Help text">
  <button>Hover me</button>
</Tooltip>

<Tooltip content={dynamicText} position="bottom">
  <span className="info-icon">?</span>
</Tooltip>

// Small buttons near edges — use align to prevent overflow
<Tooltip content="Leave Voice" position="bottom" align="start">
  <button className="btn btn-icon">...</button>
</Tooltip>

<Tooltip content="Settings" position="bottom" align="end">
  <button className="btn btn-icon">...</button>
</Tooltip>
```

Props:

| Prop | Type | Default | Description |
|---|---|---|---|
| `content` | `string` | required | Tooltip text (supports multi-line via `\n`) |
| `children` | `ReactElement` | required | Trigger element |
| `position` | `'top' \| 'bottom' \| 'left' \| 'right'` | `'top'` | Preferred position (auto-flips on overflow) |
| `align` | `'start' \| 'center' \| 'end'` | `'center'` | Anchor alignment relative to trigger. For top/bottom: horizontal (start=left edge, end=right edge). For left/right: vertical (start=top edge, end=bottom edge). Use `start` for left/top-edge elements, `end` for right/bottom-edge elements |
| `delay` | `number` | `400` | Hover delay in ms |

Rules:
1. **Never use `title` attribute** -- always use `<Tooltip>` for hover text
2. Tooltip uses theme tokens (`--bg-deep`, `--text-primary`, `--border-subtle`, `--radius-sm`) -- no hardcoded colors
3. Empty `content` renders children only (no tooltip)
4. Multi-line text uses `\n` -- CSS handles line breaks via `white-space: pre-line`
5. Tooltip renders via portal (`document.body`) to escape overflow containers
6. Accessible: `role="tooltip"`, `aria-describedby`, Escape key dismissal
7. For small trigger elements (e.g. `btn-icon`) near window edges, use `align="start"` or `align="end"` to prevent the tooltip from overflowing off-screen
8. **Disabled elements** don't fire mouse/focus events -- wrap them in a `<span>` or `<div>` and attach the Tooltip to the wrapper instead
9. In settings tabs, do not create raw `?` tooltip markup. Use `SettingsHelp`.

### Select Pattern

Reference: `src/Brmble.Web/src/components/Select/Select.tsx`, `Select.css`

```tsx
import { Select } from '../Select';

const options = [
  { value: 'option1', label: 'Option One' },
  { value: 'option2', label: 'Option Two' },
];

<Select
  value={selectedValue}
  onChange={setSelectedValue}
  options={options}
/>

// Disabled select (e.g. locked setting)
<Select value={val} onChange={setVal} options={opts} disabled />

// With placeholder for unset state
<Select value="" onChange={setVal} options={opts} placeholder="Choose..." />
```

Props:

| Prop | Type | Default | Description |
|---|---|---|---|
| `value` | `string` | required | Currently selected option value |
| `onChange` | `(value: string) => void` | required | Selection change callback |
| `options` | `SelectOption[]` | required | Array of `{ value, label }` objects |
| `disabled` | `boolean` | `false` | Disables the trigger button |
| `className` | `string` | `''` | Additional CSS classes on the wrapper |
| `placeholder` | `string` | `undefined` | Shown when no option matches `value` |
| `ariaLabel` | `string` | `undefined` | Accessible name for the trigger when there is no visible `<label>` |

#### DOM Structure

```
div.brmble-select
  button.brmble-select-trigger[role="combobox"]
    span  (selected label or placeholder)

// Portal to document.body (when open):
div.brmble-select-dropdown[role="listbox"]
  button.brmble-select-option[role="option"]  (one per option)
```

#### Keyboard Navigation

| Key | Action |
|---|---|
| `ArrowDown` / `ArrowUp` | Move highlight (wraps around) |
| `Home` / `End` | Jump to first / last option |
| `Enter` / `Space` | Select highlighted option |
| `Escape` | Close dropdown, return focus to trigger |
| Any letter | Type-ahead: jump to first matching option |

Rules:
1. **Always use `<Select>` instead of native `<select>`** -- native selects don't respect theme tokens
2. Dropdown renders via portal (`document.body`, or the active `document.fullscreenElement` when one is present so it stays visible over a fullscreen screen-share tile) to escape overflow containers -- follows the same pattern as ContextMenu and Tooltip
3. Position auto-flips above trigger if there isn't enough space below
4. Clicking outside or pressing Escape dismisses the dropdown
5. Full ARIA: `role="combobox"` on trigger, `role="listbox"` on dropdown, `role="option"` on items, `aria-expanded`, `aria-activedescendant`
6. Trigger and dropdown use theme tokens (`--bg-primary`, `--glass-border`, `--radius-md`, `--shadow-elevated`) -- no hardcoded values
7. **Disabled selects** with tooltips: wrap `<Select>` in a wrapper and attach `<Tooltip>` to the wrapper, since disabled buttons don't fire mouse events

---

### Screenshare Viewer Controls

Reference: `src/Brmble.Web/src/components/ScreenShareGrid/ScreenShareTile.tsx`, `ScreenShareTile.css`

Watched screen-share tiles expose viewer-side controls in the top-right `--controls` overlay, shown on hover for non-thumbnail tiles only. The overlay contains, left-to-right: a receive-quality `<Select>` (Auto / High / Medium / Low, defaulting to Auto) followed by the fullscreen button.

Rules:
1. **Reuse `<Select>`** for the quality dropdown — never a native select. Its portal dropdown escapes the tile's overflow, so it renders correctly inside the overlay.
2. **Stop click propagation**: wrap the `<Select>` in `.screen-share-tile-quality-select-wrapper` with `onClick={(e) => e.stopPropagation()}` so opening the dropdown doesn't toggle tile focus. Wrap that wrapper in a `<Tooltip>` explaining the control (viewers otherwise can't tell it controls *received* quality).
3. **Controls are viewer-only**: broadcaster encode settings (resolution, FPS, content type) live in the Screen Share settings tab, not on the tile.
4. Quality maps to LiveKit `RemoteTrackPublication.setVideoQuality`; `Auto` pins to HIGH and lets adaptive stream pick the best simulcast layer. Only render the control when an `onViewerQualityChange` handler is supplied.
5. All spacing/sizing uses tokens (`--space-*`, `--radius-*`) — no hardcoded values.

---

## 5. Theme Compatibility

### Core Principle

Every theme defines the same 73 tokens. If your UI only uses tokens, it automatically works across all 8 themes.

### Creating New Themes

Follow `_template.css` "3 Decisions" framework:
1. **Base Hue** -- HSL degree that tints all neutral surfaces
2. **Primary Accent** -- single hero hex color
3. **Text Warmth** -- warm / cool / tinted

### Retro Terminal Deviations

Retro Terminal (`retro-terminal.css`) breaks several assumptions that other themes share. Account for these:

| Property | Most Themes | Retro Terminal |
|---|---|---|
| Glass blur | `blur(6-12px)` | `blur(0px)` -- no blur at all |
| Border radius | `4-18px` range | `0-4px` range (near-zero) |
| Display font | Serif (Cormorant Garamond, etc.) | Monospace (VT323) -- wider characters |
| Body font | Sans-serif (Outfit, etc.) | Monospace (IBM Plex Mono) -- wider characters |
| `--heading-section-color` | `var(--accent-secondary)` | `var(--accent-primary)` (green) |
| `--heading-label-color` | `var(--text-muted)` | `var(--accent-primary-glow)` (green glow) |
| Mesh background | Radial gradients | `none` |

**Implications:**
- Do not rely on glass blur for readability -- content must be legible on flat backgrounds
- Do not assume rounded corners -- layouts must work with sharp edges
- Layouts must handle wider monospace characters without overflow

### Visual Testing Rule

**Check new UI against at minimum Classic and Retro Terminal themes before shipping.**

---

## 6. Typography

| Token | Use | Classic | Retro Terminal |
|---|---|---|---|
| `var(--font-display)` | Headings, avatars, large display text | Cormorant Garamond | VT323 |
| `var(--font-body)` | All body text, chat, settings, UI labels | Outfit | IBM Plex Mono |
| `var(--font-mono)` | Code blocks, badges, technical readouts | JetBrains Mono | JetBrains Mono |

**Rule: Never set `font-family` directly in component CSS. Always use the token.**

---

## 7. Interaction States

### Chat Message Delivery

Pending and failed sends are shown inside the existing `MessageBubble`:

- Pending bubbles use `message-bubble--pending` at reduced opacity (`0.6`) and show the inline `Sending…` label.
- Failed bubbles show the `Failed to send` overlay with a `Dismiss` action. Keep the error text visible alongside the action so failure is not conveyed by color alone.
- Keep the inline send label as ordinary readable text. Do not make every pending bubble a separate live region; concurrent sends would cause repeated screen-reader announcements. The label remains available when reading the message history.

Reuse these states and styles for chat delivery feedback rather than introducing a notification or another message component.

### Hover

- Background: use `--bg-hover` / `--bg-hover-light` / `--bg-hover-strong` for background changes
- Timing: `transition: var(--transition-fast)` (150ms)
- Prefer background changes + subtle transforms over border changes

### Active / Pressed

- `transform: scale(0.95)` for tactile feel
- Accent color swap (e.g. primary to secondary) for emphasis

### Focus

- Use `:focus-visible` only -- no focus rings on mouse click
- Dual-ring box-shadow pattern:
  ```css
  box-shadow: 0 0 0 2px var(--bg-deep), 0 0 0 4px var(--accent-primary);
  ```
- This is already set globally in `index.css` -- only override if a component needs different behavior

### Transition Tokens

| Token | Duration | Use |
|---|---|---|
| `--transition-fast` | 150ms | Hover states, micro-interactions |
| `--transition-normal` | 250ms | Modals, panel transitions |
| `--transition-slow` | 400ms | Page transitions |

---

## 8. Spatial Rules

### Spacing Scale

Use `--space-*` tokens for all padding, margin, and gap values.

| Token | Value |
|---|---|
| `--space-2xs` | 4px |
| `--space-xs` | 8px |
| `--space-sm` | 12px |
| `--space-md` | 16px |
| `--space-lg` | 24px |
| `--space-xl` | 32px |
| `--space-2xl` | 48px |
| `--space-3xl` | 64px |

### Border Radius Scale

Use `--radius-*` tokens. Do not assume rounded corners exist (Retro Terminal is near-zero).

| Token | Classic | Retro Terminal |
|---|---|---|
| `--radius-xs` | 4px | 0px |
| `--radius-sm` | 6px | 0px |
| `--radius-md` | 8px | 2px |
| `--radius-lg` | 12px | 2px |
| `--radius-xl` | 16px | 4px |
| `--radius-full` | 50% | 50% |

### Negative Space

Intentional negative space is a design principle. Let content breathe. Do not pack elements tightly. Use `--space-md` (16px) or larger as default component padding. Use `--space-sm` (12px) minimum between related items within a group.

---

## 9. Logo & Brand Assets

### Source File

`src/Brmble.Web/src/assets/brmble-logo.svg` — 1024x1024 viewBox, 35 paths, `currentColor` fill.

### BrmbleLogo Component

Reference: `src/Brmble.Web/src/components/Header/BrmbleLogo.tsx`, `BrmbleLogo.css`

```tsx
<BrmbleLogo size={32} />              // Header (hover animation)
<BrmbleLogo size={192} heartbeat />   // Welcome screen (continuous pulse)
```

Props:
| Prop | Type | Default | Use |
|---|---|---|---|
| `size` | `number` | `32` | Width/height in px |
| `heartbeat` | `boolean` | `false` | Enable continuous pulse animation |
| `className` | `string` | `''` | Additional CSS classes |

### Ring Architecture

Paths are grouped into 4 concentric rings by distance from center (512,512):

| Ring | Class | Paths | Movement | Gradient |
|---|---|---|---|---|
| Center | `.logo-ring-center` | 1 | None (fixed) | Yes |
| Inner | `.logo-ring-inner` | 6 | Smallest | Yes |
| Middle | `.logo-ring-middle` | 10 | Moderate | Yes |
| Outer | `.logo-ring-outer` | 18 | Largest | Yes |

Each path has `--dx`/`--dy` CSS custom properties (unit vector from center to path start point) used for directional translation.

### Animation Modes

**Hover** (default): Rings translate outward along their `--dx`/`--dy` vectors. All elements receive the same gradient transition from `--text-primary` to `--accent-secondary`.

**Heartbeat** (`heartbeat` prop): Continuous double-beat pulse (*thump-thump* ... rest). Duration controlled by `--animation-heartbeat` token. All elements share the same uniform gradient pulse.

### SVG Gradient ID Collisions

Multiple `<BrmbleLogo>` instances on the same page cause SVG gradient `id` collisions. The component solves this with a `useState`-based instance counter generating unique prefixes, passed to CSS via `--grad-center`, `--grad-inner`, `--grad-middle`, `--grad-outer` custom properties.

**Rule: Never use bare string IDs for SVG gradients/filters/clips. Always generate unique IDs per component instance.**

---

## 10. Animation & Motion

### Token Categories

| Category | Tokens | Use |
|---|---|---|
| Transitions | `--transition-fast/normal/slow` | Hover states, modals, page transitions |
| Entrance | `--animation-fast/normal/slow`, `--stagger-step` | One-shot slide/fade-in |
| Continuous | `--animation-blink` through `--animation-heartbeat` | Looping UI animations |

### Rules

1. **All animation durations must use tokens.** If no existing token fits, add a new one to `:root` in `index.css` and to the `prefers-reduced-motion` override block.
2. **`prefers-reduced-motion` must be respected.** Continuous animations in `index.css` are zeroed out globally. Component-level `@keyframes` should also have a `prefers-reduced-motion: reduce` fallback that sets `animation: none`.
3. **Hover animations use CSS transitions** via `transition` property with `--transition-*` tokens. Do not use `@keyframes` for hover effects.
4. **Continuous animations use `@keyframes`** with `--animation-*` tokens for duration. Always set `will-change` on animated properties.
5. **`color-mix(in srgb, ...)`** is the preferred method for intermediate color blends between theme tokens (e.g. 60% of `--text-primary` mixed with 40% of `--accent-secondary`).

### SVG Fill Transitions

SVG `fill` cannot transition between `currentColor` and `url(#gradient)`. The workaround:

1. Define gradient `<stop>` elements whose `stop-color` starts as `--text-primary` (visually identical to `currentColor`)
2. Transition the `stop-color` to the target color on hover/animation
3. Apply the gradient `fill` via CSS custom property: `fill: var(--grad-inner)`

This gives the appearance of transitioning from solid to gradient.

---

## 11. Icon System

Reference: `src/Brmble.Web/src/components/Icon/Icon.tsx`

Brmble uses a centralized `<Icon>` component backed by a name-to-SVG-paths map. All standard UI icons live in one file, ensuring consistency and deduplication.

### Usage

```tsx
import { Icon } from '../Icon/Icon';

<Icon name="mic" />              // 16px default
<Icon name="mic" size={28} />    // Custom size
<Icon name="mic-off" size={14} className="status-icon" />
```

### Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `name` | `IconName` | required | Icon key from the icon map |
| `size` | `number` | `16` | Width & height in px |
| `className` | `string` | — | Additional CSS class |
| `style` | `CSSProperties` | — | Inline styles |
| `...rest` | `SVGProps` | — | Any valid SVG attribute |

The component sets `aria-hidden="true"` automatically. Color inherits from `currentColor` (theme-compatible by default).

### Available Icons (by category)

| Category | Icons | Notes |
|---|---|---|
| **Voice** | `mic`, `mic-off`, `headphones`, `headphones-off`, `phone-off` | Audio & call controls |
| **Media** | `monitor`, `monitor-off`, `minimize-2`, `maximize-2` | Screen share & fullscreen |
| **Chat** | `message-square`, `message-circle` | Message bubble variants |
| **Server** | `server`, `globe`, `folder`, `lock`, `unlock`, `key-round`, `shield`, `star`, `ban`, `triangle-right` | Infrastructure, moderation, and restricted channel access states (`lock` denied, `unlock` allowed, `key-round` password-protected) |
| **UI — Actions** | `x`, `search`, `plus`, `check`, `send`, `upload`, `refresh-cw`, `arrow-right`, `pencil`, `eye`, `eye-off`, `chevron-up`, `chevron-down`, `chevron-left`, `chevron-right`, `info`, `info-filled` | Generic interactive icons |
| **UI — Objects** | `user`, `settings`, `save`, `palette`, `moon`, `crown` | Profiles, preferences, idle indicator, and Captain identity |
| **Window** | `window-minimize`, `window-maximize`, `window-close` | Title bar controls (custom viewBox) |
| **Brmblegotchi — Actions** | `gotchi-food`, `gotchi-play`, `gotchi-clean` | Pet interaction buttons |
| **Brmblegotchi — Stats** | `gotchi-hunger`, `gotchi-happiness`, `gotchi-cleanliness` | Pet stat indicators |
| **Games** | `swords`, `game-deathroll`, `game-rps`, `rps-rock`, `rps-paper`, `rps-scissors` | `swords` = the "Challenge to a duel" menu parent and the actionable duel activity badge; `game-*` are per-game avatars/menu icons keyed by `gameType` (see `utils/games.ts`); `rps-*` are the RPS choice-button icons (object metaphors) |

Brmblegotchi icons are prefixed `gotchi-` and shared across all pet themes (`original`, `dino`, `cat`). If a pet theme needs unique icons, add them under a sub-header like `/* ── gotchi · dino ── */` in the icon map.

### Adding a New Icon

1. **Find the icon** on [Lucide Icons](https://lucide.dev/icons). Search by name or keyword, click the icon, and copy the SVG markup.
2. **Strip the outer `<svg>` wrapper.** Lucide gives you a full `<svg>` tag with attributes like `xmlns`, `width`, `height`, `viewBox`, `fill`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`. Remove the outer `<svg>…</svg>` and keep only the inner elements (`<path>`, `<circle>`, `<line>`, `<polyline>`, `<rect>`, `<polygon>`). Also strip any `stroke`, `fill`, `stroke-width`, `stroke-linecap`, `stroke-linejoin` attributes from the inner elements — the `<Icon>` component applies these globally.
3. **Open `src/Brmble.Web/src/components/Icon/Icon.tsx`** and add an entry to the `iconPaths` map in the appropriate category group:
   ```tsx
   'my-icon': {
     paths: (
       <>
         <path d="..." />
         <circle cx="12" cy="12" r="3" />
       </>
     ),
   },
   ```
4. **Use it:** `<Icon name="my-icon" size={20} />`
5. **Update the icon table** in this guide (section 11 → "Available Icons (by category)") so the new icon appears in the correct category row.

#### Icon Conventions

| Rule | Detail |
|---|---|
| ViewBox | `0 0 24 24` (omit `viewBox` field — it's the default). Only set for non-standard icons (e.g. `check` uses `0 0 16 16`) |
| Style | Feather/Lucide conventions: stroke-based, `currentColor`, strokeWidth 2, round caps/joins |
| Fill icons | Set `fill: true` on the definition (e.g. `triangle-right`). Stroke attributes are omitted automatically |
| Hybrid stroke+fill | Some icons mix stroke outlines with filled sub-elements. Keep the definition as stroke-based (no `fill: true` at the top level) and add `fill="currentColor" stroke="none"` on the specific element that needs filling (e.g. `gotchi-play` has a stroked `<circle>` with a filled `<polygon>`, and `info-filled` has a filled `<circle>` dot). |
| Naming | Use Lucide names. Pair toggleable icons with `-off` suffix (`mic` / `mic-off`) |
| Grouping | Place related icons adjacent in the map with a comment header (`/* ── Mic ── */`) |
| Category banners | Major sections use a 3-line box comment. Format: `// ╔══…══╗` / `// ║  CATEGORY NAME  ║` / `// ╚══…══╝` with optional description lines between the name and bottom border. See existing banners in Icon.tsx (VOICE, MEDIA, CHAT, etc.) |
| No emoji | Never use emoji characters for icons in the UI. Always use `<Icon>` |

### When NOT to Use `<Icon>`

- **BrmbleLogo** — Complex animated multi-ring SVG. Use the dedicated `<BrmbleLogo>` component.
- **MumbleIcon / BrmbleIcon** — Large brand logos (50+ paths). Keep as local inline SVGs in their host component.
- **Complex illustrations** — Use `<img>` tag referencing a static asset in `src/assets/`.

---

## 12. Inline SVG Guidelines (Legacy)

> **Note:** New icons should use the `<Icon>` component (section 11). These rules apply to the remaining inline SVGs (brand logos, complex illustrations) that are too large or unique for the icon map.

### When to Use Inline SVG (Instead of `<Icon>`)

- **Logo** (35 paths, animated): Dedicated React component (`BrmbleLogo`)
- **Complex illustrations**: Use `<img>` tag referencing static asset
- **Brand icons** (MumbleIcon, BrmbleIcon): Multi-path logos kept local to their host component

### Rules

1. **Always use `currentColor`** for fill/stroke on theme-aware SVGs. Never hardcode colors.
2. **Use `aria-label`** on decorative/branded SVGs. Use `aria-hidden="true"` on purely decorative icons adjacent to text labels.
3. **Component-specific dimensions** (icon sizes, avatar sizes, button sizes) that don't map to spacing tokens should use local CSS custom properties for documentation and reuse:
   ```css
   .my-component {
     --icon-size: 28px;
     width: var(--icon-size);
     height: var(--icon-size);
   }
   ```
4. **`overflow: visible`** must be set on SVGs with hover/animation effects that translate elements outside the viewBox.

---

## 13. Notification Pattern

### Base Component

All notifications use the shared `<Notification>` base component (`src/Brmble.Web/src/components/Notification/`). Never create standalone notification/toast components with their own positioning/animation/styling — always wrap with `<Notification>`.

Brmble does **not** have a separate toast system. Do not add `Toast` components, bottom-right toasts, or bottom-center toasts. Use top-right notifications and `useNotificationQueue`.

### Status Types

The `status` prop drives icon, color, ARIA role, and auto-dismiss behavior:

| Status | Icon | Color tokens | ARIA role | Auto-dismiss |
|---|---|---|---|---|
| `info` | `info` | `--accent-info-*` | `role="status"` | 5s |
| `success` | `check-circle` | `--accent-success-*` | `role="status"` | 5s |
| `warning` | `alert-triangle` | `--accent-warning-*` | `role="status"` | No (persist) |
| `error` | `alert-circle` | `--accent-danger-*` | `role="alert"` | No (persist) |

### Decision Checklist (answer all before building a notification)

1. **What status applies?** `info` = supplemental, `success` = action confirmed, `warning` = needs attention, `error` = something failed
2. **What position?** `top-right`. Brmble no longer supports toast positions.
3. **Should it auto-dismiss?** Default from status, but can override with `duration` prop
4. **Does it need a dismiss button?** Persistent notifications: yes. Blocking with no fallback: no dismiss.
5. **What actions does it need?** Max 1 primary action. Action must be reachable elsewhere in UI since notifications can be missed.
6. **What title + detail?** Title = what happened (short, one line). Detail = context or next step (optional).
7. **What lifecycle model?** Choose one: stable singleton, replacement, or historical/multi-entry. This determines the ID and cleanup strategy.
8. **Should users be able to disable it?** Repeatable informational top-right notifications should usually respect Notifications -> `Disable optional notifications` and a category toggle. Critical warnings, errors, recovery, updates, and one-time confirmations usually stay ungated.

### Props

```tsx
interface NotificationProps {
  status: 'info' | 'success' | 'warning' | 'error';
  position: 'top-right';
  title: React.ReactNode;         // Bold headline — what happened. Keep to one line.
  detail?: React.ReactNode;       // Secondary text — context, next step, or explanation.
  actions?: React.ReactNode;      // Action buttons rendered below the message.
  visible: boolean;
  duration?: number | null;       // null = never. Defaults: info/success = 5000, warning/error = null
  onDismiss?: () => void;         // When provided, close button (×) renders
  onExited?: () => void;          // After exit animation completes
  pauseOnHover?: boolean;         // Default: true. Pauses auto-dismiss on hover (WCAG 2.2.1)
  className?: string;             // For consumer-specific styling
}
```

### Content Structure

Every notification uses a **title + detail** pattern:

- **Title** = what happened. Short, scannable, fits one line. Bold weight.
- **Detail** = context or next step. Smaller, secondary color. Optional — omit if the title says it all.
- **Multi-line detail** = two or more bare `<div>`s inside a fragment. No wrapper class and no `<br/>`: they sit inside `.notification__detail` and inherit its size, color and line height.

The status icon aligns vertically with the title line.

| When writing… | Do | Don't |
|---|---|---|
| Title | `Certificate missing` | `Profile "X" has no certificate file` |
| Title | `Update available` | `Update available: v1.2.3` |
| Detail | `Profile "X" has no certificate.` | (cram everything into one line) |
| Detail | `Press Update to install v1.2.3.` | (repeat info from title) |

### Behavioral Rules

- **Auto-dismiss:** `info`/`success` auto-dismiss at 5s; `warning`/`error` persist. Timer pauses on hover.
- **Errors and actionable notifications must never auto-dismiss.**
- **Max 3** visible top-right notifications. Excess queued. Notifications are deduplicated by `id`; matching status/message alone does not deduplicate them.
- **Action buttons:** Max 1 primary per notification. Every labeled button must perform a distinct action (e.g. "Update", "Import", "Settings"). Close button is separate from action buttons.
- **Dismissal is `×` only.** Never add a text button ("Dismiss", "Later", "Close") that duplicates the `×` close button. The `×` is the universal dismiss affordance — text buttons are reserved for meaningful actions. This keeps the UI clean and avoids redundancy.
- Top-right notifications render inside a `.notification-stack` container in `App.tsx`.

### Optional Notification Settings

Before adding a repeatable top-right notification, decide whether it belongs behind the Notifications settings tab. Optional notifications are user-controllable pop-up notices that can repeat during normal use and are not required for account recovery, safety, or error handling.

Use optional notification settings for repeatable informational events such as screen share invitations, screen share status updates, idle reminders, or channel move notices. Do not gate critical warnings, errors, update prompts, certificate recovery, kicked/banned notices, service outage warnings, or one-time confirmations unless there is a specific product decision to make them optional.

Optional notifications must check the effective setting before registering with `useNotificationQueue`; disabled notifications should not leave stale entries visible or queued.

### Queue & Priority (`useNotificationQueue`)

Top-right notifications are managed by the `useNotificationQueue` hook (`src/Brmble.Web/src/hooks/useNotificationQueue.ts`). This keeps the stack readable by limiting visible notifications and ensuring critical ones are always shown.

**Priority order** (highest first):

| Priority | Status | Numeric |
|---|---|---|
| Highest | `error` | 3 |
| | `warning` | 2 |
| | `info` | 1 |
| Lowest | `success` | 0 |

**Rules:**
- Max **3** notifications visible simultaneously. Excess entries are queued.
- Within the same priority, **arrival order** wins (first registered shows first).
- When a higher-priority notification registers, it **preempts** the lowest-priority visible one.
- When a notification is dismissed or exits, the next queued entry **re-appears** automatically.
- `register(id, status)` — call when notification data exists (e.g. broken profile detected, update available, server imported).
- `unregister(id)` — call from `onExited` (after exit animation), not from `onDismiss`. This ensures the exit animation completes before the slot is freed.
- `onExited` only fires if the component survives the exit animation. A notification behind a render gate — `{data && q.isVisible(id) && <Notification visible={true} … />}` — unmounts the moment `data` clears, before the exit timer is ever scheduled, so its `onExited` is unreachable. Such a notification must unregister from the same effect that registers it (`if (show) register(id, status); else unregister(id)`), or it leaks its queue slot.
- `isVisible(id)` — pass as the `visible` prop to `<Notification>`.

### Queue Lifecycle Checklist

Before adding a top-right notification, decide and document the lifecycle model:

- **Stable singleton:** One logical notification exists at a time. Use a stable ID (`update`, `copy`, `idle-auto-leave`) and unregister that same ID when it is no longer relevant.
- **Replacement:** Repeated events should overwrite the previous notification. Use generated IDs only if you unregister the previous ID before registering the next one. Example: repeated channel-move notifications should replace the last move notification, not accumulate forever.
- **Historical/multi-entry:** Repeated events should remain separate because each entry matters. Use generated IDs, but prove every generated ID is eventually unregistered. Example: imported server notifications may show one notification per imported server.

Generated IDs require extra care:

- Matching title/detail/status does **not** deduplicate notifications; only the `id` matters.
- If a notification clears React state in `onDismiss`, do not assume `onExited` will run afterward. Either keep the component mounted with `visible={false}` until exit, or explicitly unregister the queue ID in the same dismissal path.
- For replacement notifications, unregister the previous ID before setting/registering the next generated ID.
- Add a repeated-event test for any generated-ID top-right notification. The test must emit at least **4** events, or otherwise prove stale entries cannot fill the max-3 queue and block future notifications.

**Integration pattern in App.tsx:**
```tsx
const q = useNotificationQueue();

// Register when data arrives
useEffect(() => {
  if (hasBrokenCert) q.register('broken-cert', 'warning');
  else q.unregister('broken-cert');
}, [hasBrokenCert]);

// Render
<Notification
  visible={q.isVisible('broken-cert')}
  onExited={() => q.unregister('broken-cert')}
  ...
/>
```

### Accessibility

- **ARIA:** `info`/`success`/`warning` use `role="status"` (`aria-live="polite"`); `error` uses `role="alert"` (`aria-live="assertive"`)
- **Icons:** Status icon always rendered — never rely on color alone (WCAG 1.4.1)
- **Keyboard:** Close button is keyboard accessible. `Esc` dismisses focused notification.
- **Motion:** `prefers-reduced-motion: reduce` disables slide animation, keeps opacity fade only.

### When NOT to Use Notification

- **Blocking decisions** requiring immediate response → use `confirm()` modal
- **Form validation errors** → use inline error text near the field (`.profiles-form-error` pattern)
- **Passive status indicators** → use inline badges/dots, not notifications

### Token Reference

All four semantic accent families must be defined in every theme:

| Family | Variants |
|---|---|
| `--accent-info-*` | base, `-text`, `-subtle`, `-border`, `-bg` |
| `--accent-success-*` | base, `-text`, `-subtle`, `-border`, `-bg`, `-glow` |
| `--accent-warning-*` | base, `-text`, `-subtle`, `-border`, `-bg` |
| `--accent-danger-*` | base, `-text`, `-subtle`, `-border`, `-bg`, `-strong` |

See `src/Brmble.Web/src/themes/_template.css` for guidance values per token.

### Example: Adding a New Notification

```tsx
// A "server unreachable" error notification
<Notification
  status="error"
  position="top-right"
  visible={visible}
  onDismiss={handleDismiss}
  title="Server unreachable"
  detail="Could not reach the server. Check your connection."
  actions={
    <button className="btn btn-sm btn-primary" onClick={handleRetry}>Retry</button>
  }
/>
```

### Existing Notifications

| Component | Status | Position | Auto-dismiss | Title | Detail |
|---|---|---|---|---|---|
| `UpdateNotification` | `info` | `top-right` | No | `Update available` | `Press Update to install v{version}.` |
| `BrokenCertNotification` | `warning` | `top-right` | No | `Certificate missing` | Profile name, switched-to info, recovery instructions |
| `game-command-error` (App) | `error` | `top-right` | No | `Ready check failed` / `Rematch response failed` / `Rematch request failed` | Server `reason` for the rejected duel command |
| `spectate-error` (App) | `error` | `top-right` | No | `Cannot watch this channel` | Why the server refused the spectator subscription |

#### Chat context action failures

A rejected message context-menu mutation (for example, server-authorized
message deletion) renders one localized `role="alert"` row directly above the
chat composer. Use `.chat-action-error`, danger tokens, a labeled dismiss
button, and the server-provided human-readable message. Clear the row before
retrying and after success. Do not use `window.alert`, add a feature-specific
modal, or create a second toast system.
