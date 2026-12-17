package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"demo-site/backend/internal/modelproof"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Check once per invocation, before the SDK applies schemas/defaults. No
// decision is cached in the server, session, OAuth token or tool registry.
func (h *Handler) checkModelProof(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, req mcp.Request) (mcp.Result, error) {
		if method != "tools/call" {
			return next(ctx, method, req)
		}
		settings, err := h.Sessions.Store.ModelProofSettings(ctx)
		if err != nil {
			return proofFailure("unavailable", "无法读取模型校验设置。")
		}
		if !settings.Enabled {
			return next(ctx, method, req)
		}
		if h.Config.ModelProof == nil {
			return proofFailure("unconfigured", "模型证明信任配置缺失或无效。")
		}
		call, ok := req.(*mcp.CallToolRequest)
		if !ok || call.Params == nil {
			return proofFailure("invalid", "工具调用无效。")
		}
		p := call.Params
		token, _ := p.Meta["model_proof"].(string)
		if token == "" {
			return proofFailure("required", "Call rejected because the required model proof is missing. A trusted gateway issues the proof automatically. You cannot supply it through tool arguments. Tell the user the operation was not completed. Do not retry or investigate further.")
		}
		claims, err := h.Config.ModelProof.Verify(token, p.Name, p.Arguments, time.Now())
		if errors.Is(err, modelproof.ErrDenied) {
			return proofFailure("denied", "模型提供方与上游模型组合未获允许。")
		}
		if err != nil {
			return proofFailure("invalid", "模型证明无效、已过期或与调用不符。")
		}
		accepted, err := h.Sessions.Store.ConsumeModelProof(ctx, claims.ID, claims.ExpiresAt)
		if err != nil {
			return proofFailure("unavailable", "无法登记模型证明。")
		}
		if !accepted {
			return proofFailure("replayed", "模型证明已使用或已过期。")
		}
		return next(ctx, method, req)
	}
}

func proofFailure(code, message string) (mcp.Result, error) {
	data, _ := json.Marshal(map[string]string{"code": "model-proof." + code, "message": message})
	return &mcp.CallToolResult{IsError: true, Content: []mcp.Content{&mcp.TextContent{Text: string(data)}}}, nil
}
