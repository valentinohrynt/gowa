# Custom GOWA dashboard

The Docker build serves the dashboard from this branch. Its custom source is under
`dashboard/overlay/`, with integration changes in `dashboard/upstream.patch`.
The build verifies and downloads the pinned source of [gowa-ui v1.12.0](https://github.com/aldinokemal/gowa-ui/releases/tag/v1.12.0).
The generated dashboard is a single HTML file. Docker sets `APP_UI_LOCAL_FILE`
to the packaged file. Set that variable to an empty value to use the stock
download and cache behavior. `APP_UI_ENABLED=false` disables the dashboard.

## WhatsApp Automation

Open **Settings → WhatsApp Automation**. The server must have Basic Auth
configured. Settings apply to every paired device. Save only the settings you
want to override. GOWA stores the overrides in `storages/automation.json`, so
the existing Compose bind mount preserves them when a container is replaced.
Restore deployment defaults from the panel to clear the overrides.

Message, call, webhook and Chatwoot behavior changes apply as soon as they are
saved. Presence on connect applies the next time a device connects. The panel
shows which values will take effect after a server restart. Full history
options apply to new pairings. Deployment credentials, listener settings and
database connection details are configured through the server environment.

## API Explorer

The explorer is generated from this branch's `docs/openapi.yaml`. Use the
device selector for account-scoped operations. You can search for chat
read/unread, call logs, pinned messages, contact blocklists, interactive sends
and Chatwoot history sync. The explorer accepts JSON and file uploads and can
download binary responses. Integration callbacks and MCP/OAuth protocol
exchanges use their existing clients.

## Development

Run `node dashboard/prepare.mjs` from the repository root with Node.js 22 or newer.
Then go to `dashboard/.upstream/` and run `npm ci` followed by `npm run dev` or
`npm run build`. Edit the overlay or the integration patch to persist changes.
To serve a local build from the Go process, set `APP_UI_LOCAL_FILE` to the
absolute path of `dashboard/.upstream/dist/index.html`. To build the Docker image from
the repository root, run `docker compose build whatsapp_go`.

If Docker cannot reach GitHub to fetch the dashboard source, run
`node dashboard/prepare.mjs --cache-only` on the host before building. Docker
uses the verified archive in `dashboard/.cache/` when present.
