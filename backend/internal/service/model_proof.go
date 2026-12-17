package service

import (
	"context"

	"demo-site/backend/internal/config"
	"demo-site/backend/internal/model"
)

func (s *Sessions) UpdateModelProofSettings(ctx context.Context, cfg config.MCP, token, generation string, enabled bool, version int64) (model.ModelProofSettings, error) {
	var empty model.ModelProofSettings
	if token == "" {
		return empty, model.Failure(401, "session.expired", "请先建立演示会话。")
	}
	if generation == "" || version < 1 {
		return empty, model.Invalid("expectedVersion", "缺少有效的数据或设置版本。")
	}
	if enabled && cfg.ModelProof == nil {
		return empty, model.Failure(409, "model-proof.unconfigured", "模型证明信任配置缺失或无效，无法开启。")
	}
	return s.Store.UpdateModelProofSettings(ctx, tokenHash(token), generation, enabled, version, s.clock())
}
