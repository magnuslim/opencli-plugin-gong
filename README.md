# opencli-plugin-gong

Gong.io CLI adapter for [opencli](https://github.com/jackwener/opencli). Reuses your Chrome login session — no API key required, each user operates under their own Gong permissions.

## Prerequisites

1. [opencli](https://github.com/jackwener/opencli) installed globally (`npm i -g @jackwener/opencli`)
2. opencli Browser Bridge Chrome extension loaded
3. Logged into Gong in Chrome

## Install

```bash
opencli plugin install github:<user>/opencli-plugin-gong
```

## Environment Variables (Required)

```bash
export GONG_BASE_URL=https://us-XXXXX.app.gong.io   # Your Gong instance URL
export GONG_WORKSPACE_ID=123456789                    # Your Gong workspace ID
```

You can find these values from any Gong page URL: `https://us-XXXXX.app.gong.io/...?workspace-id=123456789`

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

## Development

```bash
# Install locally (symlinked)
opencli plugin install file:///path/to/opencli-plugin-gong

# Verify
opencli list | grep gong

# Test
opencli gong calls --limit 3 -v
```
