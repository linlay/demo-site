package service

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"

	"demo-site/backend/internal/config"
	"demo-site/backend/internal/model"
)

func (s *Sessions) UpdateModelProofSettings(ctx context.Context, cfg config.MCP, token, generation, adminKey string, enabled bool, version int64) (model.ModelProofSettings, error) {
	var empty model.ModelProofSettings
	if token == "" {
		return empty, model.Failure(401, "session.expired", "请先建立演示会话。")
	}
	sum := sha256.Sum256([]byte(adminKey))
	if len(adminKey) < 32 || len(adminKey) > 256 || subtle.ConstantTimeCompare(sum[:], cfg.ProofAdminHash) != 1 {
		return empty, model.Failure(403, "model-proof.forbidden", "需要有效的站点管理密钥。")
	}
	if generation == "" || version < 1 {
		return empty, model.Invalid("expectedVersion", "缺少有效的数据或设置版本。")
	}
	if enabled && cfg.ModelProof == nil {
		return empty, model.Failure(409, "model-proof.unconfigured", "模型证明信任配置缺失或无效，无法开启。")
	}
	return s.Store.UpdateModelProofSettings(ctx, tokenHash(token), generation, enabled, version, s.clock())
}
