package modelproof

import (
	"crypto/sha256"
	"encoding/base64"
	"testing"
)

func TestCanonicalArguments(t *testing.T) {
	for _, tc := range []struct{ raw, canonical string }{
		{`{ }`, `{}`},
		{`{ "b":[null,true,false,{},{"b":2,"a":1}], "a": [1.0,-0,1e-6,1e-7,1.5e2] }`, `{"a":[1,0,0.000001,1e-7,150],"b":[null,true,false,{},{"a":1,"b":2}]}`},
		{`{"\ufffd":0,"\ud83d\ude00":1,"\u20ac":2,"\r":3}`, `{"\r":3,"€":2,"😀":1,"�":0}`},
		{`{"x":"\u0000\u000f\r\n\t\b\f\u005c\u0022\/\u0026<>\u2028\u2029"}`, `{"x":"\u0000\u000f\r\n\t\b\f\\\"/&<>` + "\u2028\u2029" + `"}`},
	} {
		got, err := argumentDigest([]byte(tc.raw))
		want := sha256.Sum256([]byte(tc.canonical))
		if err != nil || got != base64.RawURLEncoding.EncodeToString(want[:]) {
			t.Errorf("wrong canonical digest for %s: %v", tc.raw, err)
		}
	}
}

func TestAmbiguousArguments(t *testing.T) {
	for _, raw := range []string{
		"", "null", "[]", "{}{}", `{"x":0,"x":1}`, `{"x":[{"a":1,"\u0061":2}]}`,
		`{"x":9007199254740992}`, `{"x":0.1234567890123456789}`, `{"x":1e-401}`, `{"x":1e400}`,
		`{"a":"\ud800"}`, `{"a":"\udc00"}`, `{"a":"\ud800\ud800"}`, `{"a":"` + "\xff" + `"}`,
		`{"x":"${previousResult.id}"}`, `{"${previousResult.id}":true}`,
	} {
		if _, err := argumentDigest([]byte(raw)); err == nil {
			t.Errorf("accepted %q", raw)
		}
	}
}

func TestStrictProofFields(t *testing.T) {
	for _, raw := range []string{`{"alg":"none","alg":"RS256"}`, `{"ALG":"RS256"}`, `{"alg":"RS256","crit":[]}`, `{}`} {
		var value string
		if decodeFields([]byte(raw), map[string]any{"alg": &value}) {
			t.Errorf("accepted %q", raw)
		}
	}
}
