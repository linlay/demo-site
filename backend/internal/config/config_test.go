package config

import (
	"strings"
	"testing"
)

func TestConfigRejectsInvalidOriginAndSecureHTTP(t *testing.T) {
	t.Setenv("AWCP_MCP_ENABLED", "false")
	for _, origin := range []string{"*", "https://example.test/path", "https://user:password@example.test", "null"} {
		t.Setenv("AWCP_ALLOWED_ORIGINS", origin)
		if _, err := Load(); err == nil {
			t.Fatalf("accepted %q", origin)
		}
	}
	t.Setenv("AWCP_ALLOWED_ORIGINS", "http://127.0.0.1:2180")
	t.Setenv("AWCP_SECURE_COOKIE", "true")
	if _, err := Load(); err == nil {
		t.Fatal("secure cookie with HTTP accepted")
	}
	t.Setenv("AWCP_ALLOWED_ORIGINS", "https://demo.example")
	if _, err := Load(); err != nil {
		t.Fatal(err)
	}
}

func TestConfigDesktopBrand(t *testing.T) {
	t.Setenv("AWCP_MCP_ENABLED", "false")
	t.Setenv("AWCP_ALLOWED_ORIGINS", "http://127.0.0.1:2180")
	t.Setenv("AWCP_SECURE_COOKIE", "false")
	t.Setenv("AWCP_DATA_PROFILE", "acceptance")
	for value, want := range map[string]string{"": "cutej", "cutej": "cutej", "zenmind": "zenmind"} {
		t.Setenv("DEMO_SITE_DESKTOP_BRAND", value)
		got, err := Load()
		if err != nil || got.DesktopBrand != want {
			t.Fatalf("brand %q: got %q, %v; want %q", value, got.DesktopBrand, err, want)
		}
	}
	t.Setenv("DEMO_SITE_DESKTOP_BRAND", "unsupported")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "DEMO_SITE_DESKTOP_BRAND") {
		t.Fatalf("expected invalid brand error, got %v", err)
	}
}
