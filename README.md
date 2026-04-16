# opencli-plugin-gong

Gong.io CLI adapter for [opencli](https://github.com/jackwener/opencli). Reuses your Chrome login session — no API key required, each user operates under their own Gong permissions.

## Prerequisites

1. [opencli](https://github.com/jackwener/opencli) installed globally (`npm i -g @jackwener/opencli`)
2. opencli Browser Bridge Chrome extension loaded
3. Logged into Gong in Chrome

## Install

```bash
opencli plugin install github:magnuslim/opencli-plugin-gong
```

## Configuration

Create `~/.opencli/gong.env`:

```env
# Find these values from any Gong page URL:
# https://us-XXXXX.app.gong.io/...?workspace-id=YOUR_ID
GONG_BASE_URL=https://us-XXXXX.app.gong.io
GONG_WORKSPACE_ID=YOUR_WORKSPACE_ID
```

Environment variables (if set) take priority over the file.

## Commands

```bash
# List recent calls
opencli gong calls --limit 10

# View call transcript
opencli gong call <call-id>

# Search calls
opencli gong search "quarterly review"

# List companies/accounts
opencli gong companies --limit 10

# View company details and associated calls
opencli gong company <company-id>
```

All commands support `--format json|yaml|csv|md|table` for structured output.

## How It Works

Each command navigates to the relevant Gong page using your Chrome browser session and intercepts the API responses that Gong's frontend makes. This means:

- **No API key needed** — uses your existing login session
- **Permission-aware** — you only see what your Gong account has access to
- **Multi-user friendly** — each person uses their own Chrome profile

## AI Agent Setup

A skill file at `skills/gong.md` teaches Claude Code and Codex how to use `opencli gong`. Copy it to the appropriate location for each agent:

- **Claude Code** — copy to `~/.claude/skills/gong/SKILL.md`
- **Codex** — copy to `~/.codex/skills/gong/SKILL.md`

## Development

```bash
# Install locally (symlinked)
opencli plugin install file:///path/to/opencli-plugin-gong

# Verify
opencli list | grep gong

# Test
opencli gong calls --limit 3 -v
```
