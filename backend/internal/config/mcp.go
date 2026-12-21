package config

import (
	"fmt"
	"log/slog"
	"net/url"
	"strconv"
	"strings"
	"unicode"

	"demo-site/backend/internal/modelproof"
)

type MCP struct {
	Enabled            bool
	PublicURL, Issuer  string
	DesktopOneIDURL    string
	Username, Password string
	EnableReset        bool
	PublicDemoLogin    bool
	MaxConcurrent      int
	ModelProof         *modelproof.Verifier
}

func (c MCP) BaseURL() string          { return strings.TrimSuffix(c.PublicURL, "/mcp") }
func (c MCP) MetadataURL() string      { return c.BaseURL() + "/.well-known/oauth-protected-resource/mcp" }
func (c MCP) ConnectURL() string       { return c.BaseURL() + "/api/v1/mcp/connect" }
func (c MCP) AuthorizationURL() string { return c.BaseURL() + "/api/v1/mcp/oauth/authorize" }
func (c MCP) TokenURL() string         { return c.BaseURL() + "/oauth/token" }

// DesktopLink only uses registered schemes. The address parameter is unnamed.
func (c MCP) DesktopLink(brand string, modelProof bool) (name, href string) {
	if _, ok := desktopNames[brand]; !ok {
		brand = "cutej"
	}
	target, mode := c.PublicURL, "mcp"
	if c.DesktopOneIDURL != "" {
		target, mode = c.DesktopOneIDURL, "oneid"
	}
	href = brand + "://use/mcp?" + url.QueryEscape(target) + "&authMode=" + mode
	if modelProof {
		href += "&modelProof=true"
	}
	return desktopNames[brand], href
}

func loadMCP(origins []string, desktopBrand string) (MCP, error) {
	c := MCP{PublicURL: value("AWCP_MCP_PUBLIC_URL", "http://127.0.0.1:2181/mcp"), Username: value("AWCP_MCP_USERNAME", "demo"), Password: value("AWCP_MCP_PASSWORD", "demo")}
	var err error
	if c.Enabled, err = strconv.ParseBool(value("AWCP_MCP_ENABLED", "true")); err != nil {
		return c, fmt.Errorf("AWCP_MCP_ENABLED must be boolean")
	}
	if !c.Enabled {
		return c, nil
	}
	// OneID must be explicitly configured. The embedded service uses MCP OAuth.
	c.DesktopOneIDURL = value("DEMO_SITE_DESKTOP_MCP_ONEID_URL", "")
	if raw := c.DesktopOneIDURL; raw != "" {
		u, err := trustedURL(raw)
		_, link := c.DesktopLink(desktopBrand, true)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || strings.HasSuffix(u.Host, ":") ||
			(u.Port() != "" && u.Port() != "443") || strings.ContainsAny(raw, "?#") || strings.Contains(u.Path, "\\") ||
			strings.IndexFunc(u.Path, unicode.IsControl) >= 0 || len(raw) > 8192 || len(link) > 16384 {
			return c, fmt.Errorf("DEMO_SITE_DESKTOP_MCP_ONEID_URL must be an HTTPS endpoint on port 443 without credentials, query or fragment")
		}
	}
	if path := value("AWCP_MCP_MODEL_PROOF_CONFIG", ""); path != "" {
		c.ModelProof, err = modelproof.Load(path)
		if err != nil {
			slog.Warn("invalid AWCP_MCP_MODEL_PROOF_CONFIG or RSA public keys")
		}
	}
	if c.PublicDemoLogin, err = strconv.ParseBool(value("AWCP_MCP_PUBLIC_DEMO_LOGIN", "false")); err != nil {
		return c, fmt.Errorf("AWCP_MCP_PUBLIC_DEMO_LOGIN must be boolean")
	}
	if c.PublicDemoLogin && (c.Username != "demo" || c.Password != "demo") {
		return c, fmt.Errorf("public demo login requires username and password demo")
	}
	if c.EnableReset, err = strconv.ParseBool(value("AWCP_MCP_RESET_ENABLED", "false")); err != nil {
		return c, fmt.Errorf("AWCP_MCP_RESET_ENABLED must be boolean")
	}
	if c.MaxConcurrent, err = strconv.Atoi(value("AWCP_MCP_MAX_CONCURRENT", "8")); err != nil || c.MaxConcurrent < 1 || c.MaxConcurrent > 64 {
		return c, fmt.Errorf("AWCP_MCP_MAX_CONCURRENT must be 1..64")
	}
	u, err := trustedURL(c.PublicURL)
	if err != nil || u.Path != "/mcp" {
		return c, fmt.Errorf("AWCP_MCP_PUBLIC_URL must be HTTPS ending in /mcp (HTTP allowed on loopback)")
	}
	if !c.PublicDemoLogin && !loopback(u.Hostname()) && (c.Password == "demo" || len(c.Password) < 8) {
		return c, fmt.Errorf("set AWCP_MCP_PASSWORD (at least 8 characters) for a public demo")
	}
	if len(c.Username) > 128 || len(c.Password) > 1024 {
		return c, fmt.Errorf("MCP credentials too long")
	}
	c.Issuer = c.BaseURL()
	for _, origin := range origins {
		if origin == c.BaseURL() {
			return c, nil
		}
	}
	return c, fmt.Errorf("MCP public origin must be present in AWCP_ALLOWED_ORIGINS")
}
func loopback(host string) bool { return host == "127.0.0.1" || host == "localhost" || host == "::1" }
func trustedURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.RawPath != "" || strings.Contains(u.Path, "..") {
		return nil, fmt.Errorf("invalid URL")
	}
	if u.Scheme != "https" && !(u.Scheme == "http" && loopback(u.Hostname())) {
		return nil, fmt.Errorf("HTTPS required")
	}
	return u, nil
}
