package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	openai "github.com/sashabaranov/go-openai"
)

const (
	maxFilterBodyBytes = 1 << 20 // 1 MB
	openAITimeout      = 30 * time.Second
	sessionCheckTimeout = 5 * time.Second
)

// sessionClient never follows redirects so we can detect a login redirect.
var sessionClient = &http.Client{
	Timeout: sessionCheckTimeout,
	CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

// verifySession makes a GET request to the upstream root with the caller's
// cookies. Miniflux redirects authenticated sessions to an app page (e.g.
// /categories) and returns 200 for the login page when unauthenticated.
func verifySession(upstreamURL string, r *http.Request) bool {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, upstreamURL+"/", nil)
	if err != nil {
		return false
	}
	for _, c := range r.Cookies() {
		req.AddCookie(c)
	}
	resp, err := sessionClient.Do(req)
	if err != nil {
		return false
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	// Authenticated: Miniflux redirects to an app page (302).
	// Unauthenticated: Miniflux serves the login page directly (200).
	if resp.StatusCode == http.StatusFound || resp.StatusCode == http.StatusMovedPermanently {
		loc := resp.Header.Get("Location")
		return loc != "" && loc != "/login" && loc != upstreamURL+"/login"
	}
	return false
}

type Entry struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Feed  string `json:"feed"`
}

type filterRequest struct {
	Entries []Entry `json:"entries"`
}

type filterResponse struct {
	MatchingIDs []string `json:"matching_ids"`
}

func filterHandler(cfg *Config) http.HandlerFunc {
	client := openai.NewClient(cfg.OpenAIKey)

	return func(w http.ResponseWriter, r *http.Request) {
		if !verifySession(cfg.UpstreamURL, r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxFilterBodyBytes)
		var req filterRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}

		if len(req.Entries) == 0 {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(filterResponse{MatchingIDs: []string{}})
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), openAITimeout)
		defer cancel()
		ids, err := filterWithOpenAI(ctx, client, cfg.OpenAIModel, cfg.Interests, req.Entries)
		if err != nil {
			http.Error(w, fmt.Sprintf("filter error: %v", err), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(filterResponse{MatchingIDs: ids})
	}
}

func filterWithOpenAI(ctx context.Context, client *openai.Client, model string, interests []string, entries []Entry) ([]string, error) {
	entriesJSON, err := json.Marshal(entries)
	if err != nil {
		return nil, err
	}

	systemPrompt := fmt.Sprintf(
		`You are a content filter. The user is interested in: %s.

Given a list of RSS feed entries (each with id, title, feed name), return only the IDs of entries that are relevant to the user's interests. Be inclusive — if an entry might plausibly be interesting, include it.

Respond with valid JSON only, no markdown, in this exact format:
{"matching_ids": ["id1", "id2"]}`,
		strings.Join(interests, ", "),
	)

	resp, err := client.CreateChatCompletion(ctx, openai.ChatCompletionRequest{
		Model: model,
		Messages: []openai.ChatCompletionMessage{
			{Role: openai.ChatMessageRoleSystem, Content: systemPrompt},
			{Role: openai.ChatMessageRoleUser, Content: string(entriesJSON)},
		},
		ResponseFormat: &openai.ChatCompletionResponseFormat{
			Type: openai.ChatCompletionResponseFormatTypeJSONObject,
		},
	})
	if err != nil {
		return nil, fmt.Errorf("openai call failed: %w", err)
	}

	if len(resp.Choices) == 0 {
		return nil, fmt.Errorf("no choices in openai response")
	}

	var result filterResponse
	if err := json.Unmarshal([]byte(resp.Choices[0].Message.Content), &result); err != nil {
		return nil, fmt.Errorf("parsing openai response: %w", err)
	}

	// Only return IDs that were actually in the input — guards against hallucinated IDs.
	validIDs := make(map[string]struct{}, len(entries))
	for _, e := range entries {
		validIDs[e.ID] = struct{}{}
	}
	filtered := result.MatchingIDs[:0]
	for _, id := range result.MatchingIDs {
		if _, ok := validIDs[id]; ok {
			filtered = append(filtered, id)
		}
	}
	return filtered, nil
}
