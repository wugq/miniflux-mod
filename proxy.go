package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strings"
)

var htmlNonceRe = regexp.MustCompile(`nonce="([^"]+)"`)

// extractNonce pulls the CSP nonce from the first nonce="..." attribute in the HTML body.
// Miniflux embeds CSP as a <meta> tag and stamps all its own scripts/links with the same nonce.
func extractNonce(body []byte) string {
	if m := htmlNonceRe.FindSubmatch(body); len(m) > 1 {
		return string(m[1])
	}
	return ""
}

type injectingTransport struct {
	wrapped http.RoundTripper
}

func (t *injectingTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	resp, err := t.wrapped.RoundTrip(req)
	if err != nil {
		return nil, err
	}

	ct := resp.Header.Get("Content-Type")
	if !strings.Contains(ct, "text/html") {
		return resp, nil
	}

	body, err := readBody(resp)
	if err != nil {
		return nil, err
	}

	// Both the stylesheet and script must carry the page's CSP nonce.
	nonce := extractNonce(body)
	var linkTag, scriptTag string
	if nonce != "" {
		linkTag   = fmt.Sprintf(`<link rel="stylesheet" nonce="%s" href="/_proxy/inject.css">`, nonce)
		scriptTag = fmt.Sprintf(`<script nonce="%s" src="/_proxy/inject.js"></script>`, nonce)
	} else {
		linkTag   = `<link rel="stylesheet" href="/_proxy/inject.css">`
		scriptTag = `<script src="/_proxy/inject.js"></script>`
	}

	html := string(body)
	html = strings.Replace(html, "</head>", linkTag+"\n</head>", 1)
	modified := strings.Replace(html, "</body>", scriptTag+"\n</body>", 1)

	resp.Body = io.NopCloser(strings.NewReader(modified))
	resp.ContentLength = int64(len(modified))
	resp.Header.Del("Content-Encoding")
	resp.Header.Set("Content-Length", fmt.Sprintf("%d", len(modified)))

	return resp, nil
}

func readBody(resp *http.Response) ([]byte, error) {
	defer resp.Body.Close()
	var buf bytes.Buffer
	if _, err := io.Copy(&buf, resp.Body); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func buildReverseProxy(cfg *Config) http.Handler {
	upstream, err := url.Parse(cfg.UpstreamURL)
	if err != nil {
		panic("invalid upstream_url: " + err.Error())
	}

	proxy := httputil.NewSingleHostReverseProxy(upstream)
	proxy.Transport = &injectingTransport{wrapped: http.DefaultTransport}

	originalDirector := proxy.Director
	proxy.Director = func(req *http.Request) {
		originalDirector(req)
		req.Host = upstream.Host
		// Force uncompressed response so we can inject into HTML.
		// Without this, the upstream may return brotli/zstd which we can't decode.
		req.Header.Del("Accept-Encoding")
	}

	return proxy
}
