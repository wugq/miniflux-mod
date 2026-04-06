package main

import (
	"embed"
	"fmt"
	"log"
	"net/http"
)

//go:embed static/inject.js static/inject.css
var staticFiles embed.FS

func main() {
	cfg, err := LoadConfig("config.yaml")
	if err != nil {
		log.Fatalf("failed to load config: %v", err)
	}

	mux := http.NewServeMux()

	mux.HandleFunc("POST /_proxy/filter", filterHandler(cfg))

	mux.HandleFunc("GET /_proxy/inject.js", func(w http.ResponseWriter, r *http.Request) {
		data, _ := staticFiles.ReadFile("static/inject.js")
		w.Header().Set("Content-Type", "application/javascript")
		w.Write(data)
	})

	mux.HandleFunc("GET /_proxy/inject.css", func(w http.ResponseWriter, r *http.Request) {
		data, _ := staticFiles.ReadFile("static/inject.css")
		w.Header().Set("Content-Type", "text/css")
		w.Write(data)
	})

	proxy := buildReverseProxy(cfg)
	mux.Handle("/", proxy)

	addr := fmt.Sprintf(":%d", cfg.Port)
	log.Printf("miniflx-mod proxy listening on %s → %s", addr, cfg.UpstreamURL)
	log.Fatal(http.ListenAndServe(addr, mux))
}
