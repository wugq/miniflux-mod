package main

import (
	"fmt"
	"os"

	"gopkg.in/yaml.v3"
)

type Config struct {
	UpstreamURL string   `yaml:"upstream_url"`
	Port        int      `yaml:"port"`
	OpenAIKey   string   `yaml:"openai_api_key"`
	OpenAIModel string   `yaml:"openai_model"`
	Interests     []string `yaml:"interests"`
	TranslateLang string   `yaml:"translate_language"`
}

func LoadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("reading config: %w", err)
	}
	var cfg Config
	if err := yaml.Unmarshal(data, &cfg); err != nil {
		return nil, fmt.Errorf("parsing config: %w", err)
	}
	if cfg.UpstreamURL == "" {
		return nil, fmt.Errorf("upstream_url is required")
	}
	if cfg.Port == 0 {
		cfg.Port = 9090
	}
	if cfg.OpenAIModel == "" {
		cfg.OpenAIModel = "gpt-4o-mini"
	}
	if cfg.TranslateLang == "" {
		cfg.TranslateLang = "English"
	}
	return &cfg, nil
}
