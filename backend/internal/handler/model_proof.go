package handler

import (
	"net/http"

	"demo-site/backend/internal/model"
)

func (s *Server) respondModelProofSettings(w http.ResponseWriter, settings model.ModelProofSettings) {
	respond(w, http.StatusOK, struct {
		model.ModelProofSettings
		TrustConfigured bool `json:"trustConfigured"`
		AdminConfigured bool `json:"adminConfigured"`
	}{settings, s.Config.MCP.ModelProof != nil, len(s.Config.MCP.ProofAdminHash) == 32})
}

func (s *Server) modelProofSettings(w http.ResponseWriter, r *http.Request) {
	value, err := s.Sessions.Store.ModelProofSettings(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.respondModelProofSettings(w, value)
}

func (s *Server) updateModelProofSettings(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Enabled         *bool  `json:"enabled"`
		ExpectedVersion int64  `json:"expectedVersion"`
		AdminKey        string `json:"adminKey"`
	}
	if err := decode(w, r, &input); err != nil {
		s.fail(w, r, err)
		return
	}
	if input.Enabled == nil {
		s.fail(w, r, model.Invalid("enabled", "缺少开关状态。"))
		return
	}
	value, err := s.Sessions.UpdateModelProofSettings(r.Context(), s.Config.MCP, token(r), r.Header.Get("X-Demo-Generation"), input.AdminKey, *input.Enabled, input.ExpectedVersion)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.respondModelProofSettings(w, value)
}
