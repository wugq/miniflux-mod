package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	openai "github.com/sashabaranov/go-openai"
)

const (
	maxFilterBodyBytes = 1 << 20  // 1 MB
	openAITimeout      = 30 * time.Second
)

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

	return result.MatchingIDs, nil
}
