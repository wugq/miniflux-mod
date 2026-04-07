package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	openai "github.com/sashabaranov/go-openai"
)

const maxTranslateBodyBytes = 4 << 20 // 4 MB

type translateRequest struct {
	Text string `json:"text"`
}

type translateResponse struct {
	TranslatedText string `json:"translated_text"`
}

func translateHandler(cfg *Config) http.HandlerFunc {
	client := openai.NewClient(cfg.OpenAIKey)

	return func(w http.ResponseWriter, r *http.Request) {
		if !verifySession(cfg.UpstreamURL, r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxTranslateBodyBytes)
		var req translateRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}

		if strings.TrimSpace(req.Text) == "" {
			http.Error(w, "text is required", http.StatusBadRequest)
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), openAITimeout)
		defer cancel()

		translated, err := translateWithOpenAI(ctx, client, cfg.OpenAIModel, cfg.TranslateLang, req.Text)
		if err != nil {
			http.Error(w, fmt.Sprintf("translate error: %v", err), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(translateResponse{TranslatedText: translated})
	}
}

func translateWithOpenAI(ctx context.Context, client *openai.Client, model, lang, text string) (string, error) {
	systemPrompt := fmt.Sprintf(
		`You are a translator. Translate the following text to %s.
Return only the translated text — no markdown, no code fences, no explanation.`, lang)

	resp, err := client.CreateChatCompletion(ctx, openai.ChatCompletionRequest{
		Model: model,
		Messages: []openai.ChatCompletionMessage{
			{Role: openai.ChatMessageRoleSystem, Content: systemPrompt},
			{Role: openai.ChatMessageRoleUser, Content: text},
		},
	})
	if err != nil {
		return "", fmt.Errorf("openai call failed: %w", err)
	}

	if len(resp.Choices) == 0 {
		return "", fmt.Errorf("no choices in openai response")
	}

	return resp.Choices[0].Message.Content, nil
}
