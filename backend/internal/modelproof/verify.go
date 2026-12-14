// Package modelproof verifies Transit Hub model proofs offline.
package modelproof

import (
	"bytes"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

type Verifier struct {
	issuer, audience string
	keys             map[string]*rsa.PublicKey
	allowed          map[string][]string
}

var (
	ErrConfig  = errors.New("invalid MCP model proof trust configuration")
	ErrInvalid = errors.New("invalid model proof")
	ErrDenied  = errors.New("model not allowed")
)

func Load(path string) (*Verifier, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, ErrConfig
	}
	defer f.Close()
	var cfg struct {
		Issuer     string              `json:"issuer"`
		Audience   string              `json:"audience"`
		PublicKeys map[string]string   `json:"public_keys"`
		Allowed    map[string][]string `json:"allowed_models"`
	}
	dec := json.NewDecoder(f)
	dec.DisallowUnknownFields()
	if dec.Decode(&cfg) != nil || dec.Decode(new(any)) != io.EOF || cfg.Issuer == "" || cfg.Audience == "" || len(cfg.PublicKeys) == 0 || len(cfg.Allowed) == 0 {
		return nil, ErrConfig
	}
	for provider, models := range cfg.Allowed {
		if provider == "" || len(models) == 0 || slices.Contains(models, "") {
			return nil, ErrConfig
		}
	}
	keys := make(map[string]*rsa.PublicKey)
	for kid, file := range cfg.PublicKeys {
		if !filepath.IsAbs(file) {
			file = filepath.Join(filepath.Dir(path), file)
		}
		raw, err := os.ReadFile(file)
		if err != nil || kid == "" {
			return nil, ErrConfig
		}
		block, rest := pem.Decode(raw)
		if block == nil || block.Type != "PUBLIC KEY" || len(bytes.TrimSpace(rest)) != 0 {
			return nil, ErrConfig
		}
		pk, err := x509.ParsePKIXPublicKey(block.Bytes)
		key, ok := pk.(*rsa.PublicKey)
		if err != nil || !ok || key.N.BitLen() < 2048 {
			return nil, ErrConfig
		}
		keys[kid] = key
	}
	return &Verifier{cfg.Issuer, cfg.Audience, keys, cfg.Allowed}, nil
}

// Admission contains only the fields needed by the replay store.
type Admission struct {
	ID        string
	ExpiresAt int64
}

// Hub v1 uses flat objects. Decode exact field names once each, avoiding
// encoding/json's case-insensitive struct matches and last-value-wins keys.
func decodeFields(raw []byte, fields map[string]any, optional ...string) bool {
	if !json.Valid(raw) || !validUnicode(raw) {
		return false
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if start, err := d.Token(); err != nil || start != json.Delim('{') {
		return false
	}
	for d.More() {
		name, err := d.Token()
		key, ok := name.(string)
		if err != nil || !ok || fields[key] == nil || d.Decode(fields[key]) != nil {
			return false
		}
		delete(fields, key)
	}
	for _, key := range optional {
		delete(fields, key)
	}
	return len(fields) == 0
}

func (v *Verifier) Verify(token, tool string, args []byte, now time.Time) (Admission, error) {
	if v == nil || len(token) > 32<<10 || strings.ContainsAny(token, "\r\n") {
		return Admission{}, ErrInvalid
	}
	head, tail, ok := strings.Cut(token, ".")
	body, signature, signed := strings.Cut(tail, ".")
	if !ok || !signed {
		return Admission{}, ErrInvalid
	}
	encoding := base64.RawURLEncoding.Strict()
	raw, err := encoding.DecodeString(head)
	var alg, typ, kid string
	if err != nil || !decodeFields(raw, map[string]any{"alg": &alg, "typ": &typ, "kid": &kid}) ||
		alg != "RS256" || typ != "model-proof+jwt" {
		return Admission{}, ErrInvalid
	}
	key := v.keys[kid]
	sig, err := encoding.DecodeString(signature)
	hash := sha256.Sum256([]byte(head + "." + body))
	if err != nil || key == nil || rsa.VerifyPKCS1v15(key, crypto.SHA256, hash[:], sig) != nil {
		return Admission{}, ErrInvalid
	}
	payload, err := encoding.DecodeString(body)
	var admission Admission
	var publicModel json.RawMessage
	var version, choice int
	var issued int64
	var issuer, audience, provider, model, requestID, responseID, callID, name, digest string
	if err != nil || !decodeFields(payload, map[string]any{
		"v": &version, "iss": &issuer, "aud": &audience, "iat": &issued,
		"exp": &admission.ExpiresAt, "jti": &admission.ID, "provider": &provider, "model": &model,
		"request_id": &requestID, "response_id": &responseID, "call_id": &callID, "choice_index": &choice,
		"tool": &name, "args_sha256": &digest, "public_model": &publicModel,
	}, "choice_index", "public_model") {
		return Admission{}, ErrInvalid
	}
	// Older v1 proofs omit this signed trace field. Never use it for admission.
	if publicModel != nil {
		var alias string
		if json.Unmarshal(publicModel, &alias) != nil || alias == "" {
			return Admission{}, ErrInvalid
		}
	}
	if version != 1 || issuer != v.issuer || audience != v.audience || name != tool ||
		issued <= 0 || issued > now.Unix() || admission.ExpiresAt <= now.Unix() || admission.ExpiresAt-issued > 600 ||
		admission.ID == "" || requestID == "" || responseID == "" || callID == "" || choice < 0 {
		return Admission{}, ErrInvalid
	}
	if !slices.Contains(v.allowed[provider], model) {
		return Admission{}, ErrDenied
	}
	actual, err := argumentDigest(args)
	if err != nil || digest != actual {
		return Admission{}, ErrInvalid
	}
	return admission, nil
}
