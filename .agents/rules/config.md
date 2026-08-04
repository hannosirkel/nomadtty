# Antigravity — Configuration Rules
<!-- adapter; canonical source: docs/ai/engineering-rules.md -->
<!-- last updated: 2026-08-04 -->

| Variable | Default | Files |
|----------|---------|-------|
| `TTYD_PORT` | `47821` | install.sh, ttyd.service, docker-entrypoint.sh, nginx/ttyd.conf |
| `NOMADTTY_HOST` | `_` | install.sh, docker-entrypoint.sh, nginx/ttyd.conf |
| `SESSION_MANAGER_MANAGE_ALL_TMUX_SESSIONS` | `0` | `server/session-manager.js`; set to `1` to discover/manage the service user's existing tmux sessions |
| `SESSION_MANAGER_PRESERVE_TMUX_ON_SHUTDOWN` | `0` | `server/session-manager.js`; set to `1` to retain tmux on shutdown; use both variables for durable restarts |

- Anything that differs between deployments → env var. Never hardcode.
- Adding a new config param: update nginx + systemd + entrypoint + install.sh + README atomically.
- Close is destructive for every listed session, including a discovered tmux session.
- sub_filter injection order: viewport meta → WS hook → kb.js. Total < 500 B.
- Never use `sed s///` on nginx lines with JS, URLs, or `&&`. Use heredoc rewrites.
