---
name: gong
description: >
  Use when the user asks about Gong calls, customer conversations, sales recordings,
  meeting transcripts, company deal history, or anything related to Gong.io data.
  Triggers on keywords: Gong, call recording, transcript, customer call, sales call, demo call.
---

# Gong CLI

Query Gong call data via `opencli gong`. All commands are read-only. Use `--format json` when piping output for further processing.

## Commands

| Command | Usage | Description |
|---------|-------|-------------|
| List calls | `opencli gong calls --limit 10` | Recent calls. Columns: rank, title, duration, date, participant, company, deal, url |
| View call | `opencli gong call <id>` | Call transcript. Get `<id>` from call URL. Columns: speaker, time, text |
| Search | `opencli gong search "query" --limit 10` | Search by keyword. Columns: rank, title, duration, date, participant, company, url |
| List companies | `opencli gong companies --limit 10` | Deduplicated company list. Columns: rank, name, calls, last_call_date, last_call_title |
| Company calls | `opencli gong company "name" --limit 10` | Calls for a specific company. Columns: rank, title, duration, date, participant, deal, url |

## Output Formats

All commands support `--format`: `table` (default), `json`, `yaml`, `csv`, `md`, `plain`.

## Typical Workflows

- Find a specific call: `opencli gong search "keyword"` then get call ID from url then `opencli gong call <id>`
- Research a customer: `opencli gong company "Company Name"` then review relevant calls
- Recent activity: `opencli gong calls --limit 20` for an overview
