# miniflx-mod

A Go reverse proxy that sits in front of a self-hosted Miniflux RSS reader. It injects JavaScript into the UI to add AI-powered entry filtering based on user-defined interests.

## Architecture

- **Proxy** (`proxy.go`): Intercepts HTML responses from the upstream Miniflux instance, extracts the per-request CSP nonce from the HTML body, and injects `<script nonce="...">` before `</body>`. All non-HTML responses pass through unchanged. `Accept-Encoding` is stripped from upstream requests to prevent brotli/zstd responses that the proxy cannot decode.
- **Filter API** (`filter.go`): `POST /_proxy/filter` — receives entry titles and feed names from the browser, calls the OpenAI API server-side, and returns matching entry IDs.
- **Injected JS** (`static/inject.js`): Embedded into the binary at build time via `//go:embed`. Adds a "Filter by Interests" button to entry list pages and calls the proxy's filter API.
- **Config** (`config.go`): YAML-based configuration for upstream URL, port, OpenAI key, model, and interests.

## Rules

### JavaScript is UI-only
`static/inject.js` is injected into the Miniflux HTML and runs in the browser. Its only responsibilities are DOM manipulation (detecting entries, adding buttons, showing/hiding items) and calling the proxy's internal API endpoints. It must not contain any API keys, secrets, or direct third-party API calls.

### All AI requests go through the server
For security, all OpenAI API calls must be made server-side in `filter.go`. The browser never communicates with OpenAI directly — it only calls `/_proxy/filter` on the same origin. This keeps the API key out of the browser and prevents exposure via client-side code or network inspection.

### CSP nonce handling
Miniflux sets a `<meta http-equiv="Content-Security-Policy">` tag with a per-request nonce and `strict-dynamic`. Any script injected by the proxy must carry the matching `nonce="..."` attribute or it will be blocked. Extract the nonce from the HTML body using the `nonce="..."` pattern before injecting.

### Embedded static files
`static/inject.js` is embedded in the binary with `//go:embed`. Rebuild (`go build`) is required after any change to this file.
