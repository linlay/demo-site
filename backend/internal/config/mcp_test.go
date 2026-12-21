package config

import (
	"strings"
	"testing"
)

func TestDesktopOneIDEndpointIsExplicit(t *testing.T) {
	t.Setenv("AWCP_MCP_ENABLED", "true")
	t.Setenv("AWCP_MCP_PUBLIC_URL", "https://app.example/mcp")
	t.Setenv("AWCP_MCP_PUBLIC_DEMO_LOGIN", "false")
	t.Setenv("AWCP_MCP_PASSWORD", "demo-test-password")
	t.Setenv("AWCP_ALLOWED_ORIGINS", "https://app.example")
	const key = "DEMO_SITE_DESKTOP_MCP_ONEID_URL"
	for _, raw := range []string{"", "https://gateway.example/team/mcp", "https://gateway.example:443/mcp"} {
		t.Setenv(key, raw)
		c, err := Load()
		if err != nil || c.MCP.DesktopOneIDURL != raw || c.MCP.PublicURL != "https://app.example/mcp" {
			t.Fatalf("endpoint %q: got %q, %v", raw, c.MCP.DesktopOneIDURL, err)
		}
	}
	for _, raw := range []string{
		"http://127.0.0.1/mcp", "https://app.example:8443/mcp", "https://user:pass@app.example/mcp",
		"https://app.example/mcp?token=secret", "https://app.example/mcp#fragment", "https://:443/mcp",
		"cutej://use/mcp", "https://app.example/" + strings.Repeat("a", 8192),
	} {
		t.Setenv(key, raw)
		if _, err := Load(); err == nil || !strings.Contains(err.Error(), key) || strings.Contains(err.Error(), raw) {
			t.Fatal("invalid Desktop endpoint should fail without echoing the URL")
		}
	}
}

func TestMCPDemoConfig(t *testing.T) {
	t.Setenv("AWCP_MCP_PUBLIC_DEMO_LOGIN", "false")
	t.Setenv("AWCP_MCP_ENABLED", "true")
	t.Setenv("AWCP_MCP_PUBLIC_URL", "http://127.0.0.1:2181/mcp")
	t.Setenv("AWCP_MCP_PASSWORD", "demo")
	t.Setenv("AWCP_ALLOWED_ORIGINS", "http://127.0.0.1:2181")
	c, err := Load()
	if err != nil || c.MCP.Issuer != "http://127.0.0.1:2181" {
		t.Fatalf("local: %v", err)
	}
	t.Setenv("AWCP_MCP_PUBLIC_URL", "https://app.example/mcp")
	t.Setenv("AWCP_ALLOWED_ORIGINS", "https://app.example")
	if _, err = Load(); err == nil {
		t.Fatal("default password on public demo")
	}
	t.Setenv("AWCP_MCP_PASSWORD", "demo-test-password")
	if _, err = Load(); err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{"http://app.example/mcp", "https://app.example/mcp/", "https://app.example/mcp?token=x", "https://user:pass@app.example/mcp"} {
		t.Setenv("AWCP_MCP_PUBLIC_URL", raw)
		if _, err = Load(); err == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
}

func TestExplicitPublicDemoLogin(t *testing.T) {
	t.Setenv("AWCP_MCP_ENABLED", "true")
	t.Setenv("AWCP_MCP_PUBLIC_URL", "https://app.example/mcp")
	t.Setenv("AWCP_ALLOWED_ORIGINS", "https://app.example")
	t.Setenv("AWCP_MCP_USERNAME", "demo")
	t.Setenv("AWCP_MCP_PASSWORD", "demo")
	t.Setenv("AWCP_MCP_PUBLIC_DEMO_LOGIN", "true")
	c, err := Load()
	if err != nil || !c.MCP.PublicDemoLogin {
		t.Fatalf("explicit demo mode: %v", err)
	}
	t.Setenv("AWCP_MCP_PASSWORD", "private-password")
	if _, err := Load(); err == nil {
		t.Fatal("accepted private password with public display enabled")
	}
	t.Setenv("AWCP_MCP_PASSWORD", "demo")
	t.Setenv("AWCP_MCP_USERNAME", "other-user")
	if _, err := Load(); err == nil {
		t.Fatal("accepted non-demo username in public demo mode")
	}
	t.Setenv("AWCP_MCP_USERNAME", "demo")
	t.Setenv("AWCP_MCP_PUBLIC_DEMO_LOGIN", "invalid")
	if _, err := Load(); err == nil {
		t.Fatal("accepted invalid demo login flag")
	}
}
