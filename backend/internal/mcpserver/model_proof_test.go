package mcpserver_test

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"demo-site/backend/internal/config"
	"demo-site/backend/internal/handler"
	"demo-site/backend/internal/modelproof"
	"demo-site/backend/internal/repository"
)

func writeProofTestKey(t *testing.T, path string) *rsa.PrivateKey {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}), 0600); err != nil {
		t.Fatal(err)
	}
	return key
}

func proofFixture(t *testing.T) (*modelproof.Verifier, *rsa.PrivateKey) {
	t.Helper()
	dir := t.TempDir()
	key := writeProofTestKey(t, filepath.Join(dir, "hub.pem"))
	path := filepath.Join(dir, "proof.json")
	if err := os.WriteFile(path, []byte(`{"issuer":"transit-hub","public_keys":{"test":"hub.pem"},"allowed_models":{"provider":["upstream"],"other":["different"]}}`), 0600); err != nil {
		t.Fatal(err)
	}
	v, err := modelproof.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	// A leftover audience setting must not silently turn into generic trust.
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	legacy := bytes.Replace(raw, []byte(`{"issuer"`), []byte(`{"audience":"demo","issuer"`), 1)
	if err = os.WriteFile(filepath.Join(dir, "legacy.json"), legacy, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = modelproof.Load(filepath.Join(dir, "legacy.json")); err != modelproof.ErrConfig {
		t.Fatalf("expected legacy trust configuration to fail, got %v", err)
	}
	return v, key
}

func signProof(t *testing.T, key *rsa.PrivateKey, canonical string, overrides map[string]any) string {
	t.Helper()
	now := time.Now().Unix()
	encode := base64.RawURLEncoding.EncodeToString
	digest := sha256.Sum256([]byte(canonical))
	header := map[string]any{"alg": "RS256", "typ": "model-proof+jwt", "kid": "test"}
	claims := map[string]any{"v": 1, "iss": "transit-hub", "iat": now, "exp": now + 60, "jti": rand.Text(),
		"provider": "provider", "model": "upstream", "request_id": "req", "response_id": "resp", "call_id": "call",
		"tool": "context_get", "args_sha256": encode(digest[:])}
	for k, v := range overrides {
		if _, ok := header[k]; ok {
			header[k] = v
		} else if v == nil {
			delete(claims, k)
		} else {
			claims[k] = v
		}
	}
	h, _ := json.Marshal(header)
	c, _ := json.Marshal(claims)
	input := encode(h) + "." + encode(c)
	d := sha256.Sum256([]byte(input))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, d[:])
	if err != nil {
		t.Fatal(err)
	}
	return input + "." + encode(sig)
}

func TestModelProofIntranetUAT(t *testing.T) {
	// Exercise the deployable example with an ephemeral test key and isolated SQLite.
	raw, err := os.ReadFile("../../../deploy/model-proof.intranet-uat.example.json")
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Allowed map[string][]string `json:"allowed_models"`
		Keys    map[string]string   `json:"public_keys"`
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		t.Fatal(err)
	}
	const kid = "our-llm"
	models := []string{"deepseek-v4.1-flash", "glm-5.3", "glm-5.3-flash"}
	slices.Sort(cfg.Allowed["our-llm"])
	if len(cfg.Keys) != 1 || cfg.Keys[kid] != "hub-public.pem" ||
		len(cfg.Allowed) != 1 || !slices.Equal(cfg.Allowed["our-llm"], models) {
		t.Fatal("unexpected intranet UAT key or model allowlist")
	}
	dir := t.TempDir()
	key := writeProofTestKey(t, filepath.Join(dir, "hub-public.pem"))
	path := filepath.Join(dir, "config.json")
	if err := os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
	h, sessions, _ := setup(t)
	h.Config.ModelProof, err = modelproof.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sessions.Store.DB.Exec("UPDATE mcp_model_proof_settings SET enabled=1 WHERE id=1"); err != nil {
		t.Fatal(err)
	}
	check := func(t *testing.T, provider, model, publicModel, want string) {
		t.Helper()
		proof := signProof(t, key, "{}", map[string]any{
			"kid": kid, "provider": provider, "model": model, "public_model": publicModel,
		})
		rec := callWithProof(t, h, "2026-07-28", "full", "tools/call", "context_get", map[string]any{}, proof)
		out := result(t, rec)
		if want == "" {
			if out["isError"] == true || out["structuredContent"] == nil {
				t.Errorf("expected success for %s/%s", provider, model)
			}
		} else if out["isError"] != true || !strings.Contains(rec.Body.String(), want) {
			t.Errorf("expected %s for %s/%s", want, provider, model)
		}
	}
	for _, model := range models {
		t.Run(model, func(t *testing.T) {
			check(t, "our-llm", model, "chat-default", "")
			check(t, "our-llm-exchange", model, model, "model-proof.denied")
		})
	}
	for _, model := range []string{"qwen3.5-9b", "qwen3.8-27b", "hunyuanocr", "qwen3-embedding", "GLM-5.3"} {
		t.Run(model, func(t *testing.T) {
			check(t, "our-llm", model, "glm-5.3", "model-proof.denied")
		})
	}
	t.Run("reject previous key ID", func(t *testing.T) {
		proof := signProof(t, key, "{}", map[string]any{
			"kid": "intranet-uat-v1", "provider": "our-llm", "model": "glm-5.3",
		})
		if _, err := h.Config.ModelProof.Verify(proof, "context_get", []byte("{}"), time.Now()); err != modelproof.ErrInvalid {
			t.Fatalf("unexpected result for mismatched kid: %v", err)
		}
	})
}

func TestModelProofLivePolicy(t *testing.T) {
	h, sessions, _ := setup(t)
	ctx := context.Background()
	session, cookie, err := sessions.Bootstrap(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	trust, key := proofFixture(t)
	cfg := config.Config{Origins: []string{"https://app.example"}, MCP: h.Config}
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	server := handler.New(sessions, cfg, logger)
	update := func(enabled bool, version int, origin, generation, credential string, status int) {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"enabled": enabled, "expectedVersion": version})
		req := httptest.NewRequest("POST", "/api/v1/settings/mcp-model-proof", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		req.Header.Set("X-Demo-Generation", generation)
		req.AddCookie(&http.Cookie{Name: "awcp_demo", Value: credential})
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, req)
		if rec.Code != status {
			t.Fatalf("settings status %d, expected %d", rec.Code, status)
		}
	}
	check := func(enabled, ready bool, version int) {
		t.Helper()
		rec := httptest.NewRecorder()
		server.ServeHTTP(rec, httptest.NewRequest("GET", "/api/v1/settings/mcp-model-proof", nil))
		var value struct {
			Enabled, TrustConfigured bool
			Version                  int
		}
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &value) != nil || value.Enabled != enabled || value.TrustConfigured != ready || bytes.Contains(rec.Body.Bytes(), []byte("adminConfigured")) || value.Version != version {
			t.Fatalf("unexpected settings: %+v", value)
		}
	}
	const origin = "https://app.example"
	const version = "2026-07-28"
	check(false, false, 1)
	update(true, 1, origin, session.Generation, cookie, 409)
	cfg.MCP.ModelProof = trust
	server = handler.New(sessions, cfg, logger)
	check(false, true, 1)
	update(true, 1, "https://other.example", session.Generation, cookie, 403)
	update(true, 1, origin, session.Generation, "", 401)
	update(true, 1, origin, session.Generation, strings.Repeat("f", 64), 401)
	update(true, 1, origin, "stale", cookie, 409)
	update(true, 1, origin, "", cookie, 400)
	invoke := func(tool string, args any, proof, code string) {
		t.Helper()
		rec := callWithProof(t, server, version, "full", "tools/call", tool, args, proof)
		if proof != "" && (strings.Contains(logs.String(), proof) || strings.Contains(rec.Body.String(), proof)) {
			t.Fatal("proof leaked")
		}
		out := result(t, rec)
		if code == "" {
			if out["isError"] == true || out["structuredContent"] == nil {
				t.Fatal("expected tool success", tool)
			}
		} else if out["isError"] != true || !strings.Contains(rec.Body.String(), "model-proof."+code) {
			t.Fatalf("expected model-proof.%s for %s", code, tool)
		}
	}
	empty := map[string]any{}
	invoke("context_get", empty, "malformed", "")
	unused := signProof(t, key, "{}", map[string]any{"choice_index": 0})
	invoke("context_get", empty, unused, "")
	update(true, 1, origin, session.Generation, cookie, 200)
	invoke("context_get", empty, unused, "")
	update(false, 1, origin, session.Generation, cookie, 409)
	check(true, true, 2)
	if rec := call(t, server, version, "", "tools/call", "context_get", empty); rec.Code != 401 {
		t.Fatal("missing auth challenge")
	}
	if rec := call(t, server, version, "read-context", "tools/call", "directory_query", empty); rec.Code != 403 {
		t.Fatal("missing scope challenge")
	}
	list := result(t, call(t, server, version, "full", "tools/list", "", nil))
	for _, tool := range list["tools"].([]any) {
		invoke(tool.(map[string]any)["name"].(string), empty, "", "required")
	}
	now := time.Now().Unix()
	for field, val := range map[string]any{"alg": "none", "typ": "JWT", "kid": "untrusted", "v": 2, "iss": "other", "aud": "other", "iat": now + 30, "exp": now + 800, "tool": "tasks_query", "jti": "", "request_id": "", "call_id": "", "response_id": ""} {
		t.Run(field, func(t *testing.T) {
			invoke("context_get", empty, signProof(t, key, "{}", map[string]any{field: val}), "invalid")
		})
	}
	invoke("context_get", empty, signProof(t, key, "{}", map[string]any{"iat": now - 80, "exp": now - 20}), "invalid")
	for _, blocked := range []map[string]any{{"provider": "other"}, {"model": "different"}, {"model": "alias"}} {
		invoke("context_get", empty, signProof(t, key, "{}", blocked), "denied")
	}
	for _, tc := range []struct {
		name   string
		claims map[string]any
		code   string
	}{
		{"legacy local audience", map[string]any{"aud": "demo"}, "invalid"},
		{"legacy array audience", map[string]any{"aud": []string{"demo"}}, "invalid"},
		{"null audience", map[string]any{"aud": json.RawMessage("null")}, "invalid"},
		{"public alias", map[string]any{"public_model": "chat-default"}, ""},
		{"same model other provider", map[string]any{"public_model": "chat-default", "provider": "other"}, "denied"},
		{"alias cannot authorize", map[string]any{"public_model": "upstream", "model": "different"}, "denied"},
		{"alias cannot replace model", map[string]any{"public_model": "upstream", "model": nil}, "invalid"},
		{"provider case", map[string]any{"public_model": "upstream", "provider": "Provider"}, "denied"},
		{"model case", map[string]any{"public_model": "upstream", "model": "Upstream"}, "denied"},
		{"empty alias", map[string]any{"public_model": ""}, "invalid"},
		{"null alias", map[string]any{"public_model": json.RawMessage("null")}, "invalid"},
		{"numeric alias", map[string]any{"public_model": 42}, "invalid"},
		{"unknown claim", map[string]any{"publicModel": "chat-default"}, "invalid"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			invoke("context_get", empty, signProof(t, key, "{}", tc.claims), tc.code)
		})
	}
	proof := signProof(t, key, "{}", map[string]any{"choice_index": 0, "public_model": "chat-default"})
	parts := strings.Split(proof, ".")
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		t.Fatal(err)
	}
	parts[1] = base64.RawURLEncoding.EncodeToString(bytes.Replace(payload, []byte("chat-default"), []byte("other-alias"), 1))
	invoke("context_get", empty, strings.Join(parts, "."), "invalid")
	i := strings.LastIndex(proof, ".") + 1
	badSig := []byte(proof)
	if badSig[i] == 'A' {
		badSig[i] = 'B'
	} else {
		badSig[i] = 'A'
	}
	invoke("context_get", empty, string(badSig), "invalid")
	invoke("context_get", empty, proof, "")
	invoke("context_get", empty, proof, "replayed")
	query := signProof(t, key, `{"page":1,"query":"a&b"}`, map[string]any{"tool": "directory_query"})
	invoke("directory_query", json.RawMessage(`{"query":"a&b","page":2}`), query, "invalid")
	invoke("directory_query", json.RawMessage(`{"query":"a&b","page":1}`), query, "")
	legacy := result(t, callWithProof(t, server, "2025-11-25", "full", "tools/call", "context_get", empty, signProof(t, key, "{}", nil)))
	if legacy["structuredContent"] == nil {
		t.Fatal("legacy proof failed")
	}
	other := result(t, callWithProof(t, server, version, "other-user", "tools/call", "context_get", empty, signProof(t, key, "{}", nil)))
	if other["isError"] != true {
		t.Fatal("proof granted access to another workspace")
	}
	update(false, 2, origin, session.Generation, cookie, 200)
	invoke("context_get", empty, "", "")
	update(true, 3, origin, session.Generation, cookie, 200)
	invoke("context_get", empty, proof, "replayed")
	check(true, true, 4)
	cfg.MCP.ModelProof = nil
	server = handler.New(sessions, cfg, logger)
	check(true, false, 4)
	invoke("context_get", empty, "", "unconfigured")
	update(false, 4, origin, session.Generation, cookie, 200)
	invoke("context_get", empty, "", "")
	cfg.MCP.ModelProof = trust
	server = handler.New(sessions, cfg, logger)
	update(true, 5, origin, session.Generation, cookie, 200)
	if _, err := sessions.Store.DB.Exec("DROP TABLE mcp_model_proof_uses"); err != nil {
		t.Fatal(err)
	}
	invoke("context_get", empty, signProof(t, key, "{}", nil), "unavailable")
	if _, err := sessions.Store.DB.Exec("DROP TABLE mcp_model_proof_settings"); err != nil {
		t.Fatal(err)
	}
	invoke("context_get", empty, "", "unavailable")
	result(t, call(t, server, version, "full", "tools/list", "", nil))
}

func TestProofAdmissionConcurrentAndPersistent(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "replay.sqlite")
	store, err := repository.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.DB.Close()
	if _, err = store.DB.Exec("UPDATE mcp_model_proof_settings SET enabled=1, version=2"); err != nil {
		t.Fatal(err)
	}
	exp := time.Now().Unix() + 60
	results := make(chan bool, 12)
	for range cap(results) {
		go func() {
			ok, err := store.ConsumeModelProof(ctx, "same", exp)
			if err != nil {
				t.Error(err)
			}
			results <- ok
		}()
	}
	n := 0
	for range cap(results) {
		if <-results {
			n++
		}
	}
	if n != 1 {
		t.Fatalf("%d accepted", n)
	}
	if err = store.DB.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := repository.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.DB.Close()
	value, err := reopened.ModelProofSettings(ctx)
	if err != nil || !value.Enabled || value.Version != 2 {
		t.Fatal("lost policy", err)
	}
	if ok, err := reopened.ConsumeModelProof(ctx, "same", exp); err != nil || ok {
		t.Fatal("lost replay state", err)
	}
	if ok, err := reopened.ConsumeModelProof(ctx, "expired", exp-100); err != nil || ok {
		t.Fatal("expired proof accepted", err)
	}
}
