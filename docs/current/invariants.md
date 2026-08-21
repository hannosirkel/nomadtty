# Hard invariants

Break one of these and the product breaks. Every entry cites the
[mistake](./mistakes.md) that produced it. Change one only with a new entry in
[`docs/decisions/`](../decisions/).

[`AGENTS.md`](../../AGENTS.md) holds the nine an agent breaks in its first hour.
This file holds the rest and does not repeat those nine. Read both before you
change `src/kb.js`, `server/mcp/**`, or `server/session-manager.js`.

## Terminal and PTY

- Session-manager-spawned ttyd processes render via DOM, not WebGL or canvas
  (`TTYD_RENDERER_TYPE`) — canvas breaks at real mobile devicePixelRatio, webgl breaks
  headless. See mistakes.md [2026-07-29-012], [2026-07-29-014] and decision-log.md.
- tmux capture ranges anchoring on "the end of real content" use `#{cursor_y}`, never
  `#{pane_height}`. See mistakes.md [2026-07-29-008].
- The terminal's touch-scroll gesture drives real tmux copy-mode server-side (`src/kb.js`'s
  "Hist" toggle → `POST /api/sessions/:id/copy-scroll` → `server/mcp/tmux.js`'s
  `enterCopyMode`/`scrollCopyMode`) — it must NEVER dispatch a synthetic WheelEvent on
  `.xterm` or otherwise touch xterm.js's own (nonexistent, under tmux) client-side
  scrollback; that leaks Up/Down-arrow key escapes into the PTY as real input. See
  mistakes.md [2026-07-29-018].
- Every MCP "send" tool (`sendLiteral`/`sendEnter`/`sendNamedKeys`/`sendHexKeys` in
  `server/mcp/tmux.js`) MUST keep calling `exitCopyModeIfActive()` first — removing it
  reopens a real hang risk, not just a correctness bug: `tmux send-keys -l`/a plain named
  key targeting a pane already in copy-mode was found to hang indefinitely with a real
  client attached. See mistakes.md [2026-07-29-024] and decision-log.md.

## Browser UI

- Any function that both dispatches an event and is registered as that same event's own
  listener needs an explicit re-entrancy guard. See mistakes.md [2026-07-29-011].
- A capture-phase keydown listener that transforms/claims an event must call
  `stopPropagation()`, not just `preventDefault()`, or a bundled library's own listener
  (e.g. xterm.js's) can still independently act on the same untransformed event. See
  mistakes.md [2026-07-29-016].
- Any fixed-position overlay UI element sharing a screen region with a scrollable
  container (e.g. `#back-btn` over `#kb`'s toolbar row) must have its footprint reserved
  as padding/margin in that container, not just checked at one scroll position. See
  mistakes.md [2026-07-29-017].
- Any element that fires its action directly from `touchend` (not from the browser's own
  click synthesis) must measure gesture distance and suppress the action past a small
  drag threshold, or a scroll/swipe gesture will register as a tap. See mistakes.md
  [2026-07-29-019] (`src/kb.js`'s `#kb`-level touch-drag guard).

## Verification

- Before calling a screenshot/rendering task "done," actually look at the resulting image —
  a clean console does not guarantee correct pixels. See mistakes.md [2026-07-29-012].

## nginx

- The sub_filter replacement string must stay < 500 B. See mistakes.md [2026-06-20-004].
  The Session Manager injects the toolbar today; the limit applies to any vhost that
  reintroduces `sub_filter`.
