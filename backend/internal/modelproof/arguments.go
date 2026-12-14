package modelproof

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math"
	"math/big"
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

var errArguments = errors.New("invalid model proof arguments")

// Canonicalize the original object before SDK defaults or typed decoding.
// The Hub signs the RFC 8785 subset with lossless, safe JSON numbers.
func argumentDigest(raw []byte) (string, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || raw[0] != '{' || !json.Valid(raw) || !validUnicode(raw) {
		return "", errArguments
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	canonical, err := appendValue(nil, d, 0)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(canonical)
	return base64.RawURLEncoding.EncodeToString(hash[:]), nil
}

// encoding/json silently replaces malformed Unicode with U+FFFD. Reject it
// before decoding, including isolated UTF-16 escapes in otherwise valid JSON.
func validUnicode(raw []byte) bool {
	if !utf8.Valid(raw) {
		return false
	}
	for i := 0; i < len(raw); i++ {
		if raw[i] != '\\' {
			continue
		}
		i++
		if raw[i] != 'u' {
			continue
		}
		n, _ := strconv.ParseUint(string(raw[i+1:i+5]), 16, 16)
		i += 4
		if utf16.IsSurrogate(rune(n)) {
			if i+6 >= len(raw) || string(raw[i+1:i+3]) != `\u` {
				return false
			}
			low, _ := strconv.ParseUint(string(raw[i+3:i+7]), 16, 16)
			if utf16.DecodeRune(rune(n), rune(low)) == utf8.RuneError {
				return false
			}
			i += 6
		}
	}
	return true
}

func appendValue(dst []byte, d *json.Decoder, depth int) ([]byte, error) {
	// Bound buffering of nested objects before schema validation.
	if depth > 128 {
		return nil, errArguments
	}
	token, err := d.Token()
	if err != nil {
		return nil, errArguments
	}
	switch v := token.(type) {
	case json.Delim:
		dst = append(dst, byte(v))
		if v == '[' {
			for d.More() {
				dst, err = appendValue(dst, d, depth+1)
				if err != nil {
					return nil, err
				}
				if d.More() {
					dst = append(dst, ',')
				}
			}
			_, err = d.Token()
			return append(dst, ']'), err
		}
		type member struct {
			name  string
			order []uint16
			value []byte
		}
		var members []member
		seen := make(map[string]bool)
		for d.More() {
			key, err := d.Token()
			name, ok := key.(string)
			if err != nil || !ok || seen[name] || strings.Contains(name, "${previousResult.") {
				return nil, errArguments
			}
			seen[name] = true
			value, err := appendValue(nil, d, depth+1)
			if err != nil {
				return nil, err
			}
			members = append(members, member{name, utf16.Encode([]rune(name)), value})
		}
		slices.SortFunc(members, func(a, b member) int { return slices.Compare(a.order, b.order) })
		for i, m := range members {
			if i != 0 {
				dst = append(dst, ',')
			}
			dst = append(appendString(dst, m.name), ':')
			dst = append(dst, m.value...)
		}
		_, err = d.Token()
		return append(dst, '}'), err
	case string:
		if strings.Contains(v, "${previousResult.") {
			return nil, errArguments
		}
		return appendString(dst, v), nil
	case json.Number:
		return appendNumber(dst, v)
	case bool:
		return strconv.AppendBool(dst, v), nil
	case nil:
		return append(dst, "null"...), nil
	}
	return nil, errArguments
}

func appendString(dst []byte, s string) []byte {
	// JCS escapes only ASCII controls, quotes and backslashes.
	dst = append(dst, '"')
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch c {
		case '"', '\\':
			dst = append(dst, '\\', c)
		case '\b', '\t', '\n', '\f', '\r':
			dst = append(dst, '\\', "btnfr"[strings.IndexByte("\b\t\n\f\r", c)])
		default:
			if c < 0x20 {
				const hex = "0123456789abcdef"
				dst = append(dst, '\\', 'u', '0', '0', hex[c>>4], hex[c&15])
			} else {
				dst = append(dst, c)
			}
		}
	}
	return append(dst, '"')
}

func appendNumber(dst []byte, n json.Number) ([]byte, error) {
	if len(n) > 64 {
		return nil, errArguments
	}
	if i := strings.IndexAny(string(n), "eE"); i >= 0 {
		e, err := strconv.Atoi(string(n)[i+1:])
		if err != nil || e < -400 || e > 400 {
			return nil, errArguments
		}
	}
	f, err := n.Float64()
	if err != nil || math.Abs(f) > 9007199254740991 {
		return nil, errArguments
	}
	if f == 0 {
		f = 0 // Normalize negative zero.
	}
	wire, _ := json.Marshal(f) // encoding/json uses ECMAScript float formatting.
	before, ok := new(big.Rat).SetString(string(n))
	after, valid := new(big.Rat).SetString(string(wire))
	if !ok || !valid || before.Cmp(after) != 0 {
		return nil, errArguments
	}
	return append(dst, wire...), nil
}
