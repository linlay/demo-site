# demo-site MCP 白名单：MCP server 的职责与配置

本文只讲两件事：MCP server 怎么接受白名单配置，以及一次工具调用里白名单是怎么被判断的。

## 1. MCP server 在链路上承担什么

整条链路有三方：

- **Transit Hub**：记录这次调用最终路由到哪个渠道、哪个上游模型，并签发模型证明。
- **Platform**：把证明原样带进 `tools/call` 的 `params._meta.model_proof`。
- **demo-site MCP server**：决定这次调用放不放行。

MCP server 不签发证明，也不修改白名单，只做本地准入判断：

1. 读全站开关。
2. 验签并核对证明字段。
3. 判定渠道与上游模型是否在白名单内。
4. 核对证明绑定的工具名与参数。
5. 登记一次性使用，防止重放。
6. 全部通过才执行工具。

原有的 Bearer 令牌、OAuth scope、业务角色、空间与数据版本、幂等规则照旧独立执行，白名单只是额外一道门槛。

## 2. 白名单配置怎么被接受

白名单写在信任配置 JSON 的 `allowed_models` 里：

```json
{
  "issuer": "transit-hub",
  "public_keys": { "our-llm": "hub-public.pem" },
  "allowed_models": {
    "our-llm": ["deepseek-v4.1-flash", "glm-5.3", "glm-5.3-flash"]
  }
}
```

- `allowed_models`：白名单本体。键是签发渠道 `provider`，值是这个渠道下允许的上游模型名。
- `public_keys`：`kid` → 公钥文件，用来验签。公钥是 RSA、至少 2048 位的 SPKI PEM。
- `issuer`：签发方，必须与证明里的 `iss` 一致。

接受规则：

- 文件路径由环境变量 `AWCP_MCP_MODEL_PROOF_CONFIG` 指定，MCP server 启动时读一次，**改名单要重启进程**。
- 字段是固定的：多出未知字段（例如遗留的 `audience`、`tools`）会让整份配置失效；`issuer`、`public_keys`、`allowed_models` 都不能为空，每个渠道至少列一个模型。
- 加载失败不会让服务退出，只视为「未配置」：此时不能开启校验；如果开关已经是开启状态，则拒绝所有工具调用。
- 白名单是否生效由全站开关决定（开发设置 → MCP 模型校验）。开关存在数据库里，默认关闭，下一次调用即生效，不需要重启；关闭时不做任何证明检查。

## 3. 白名单路径：一次 tools/call 怎么走

```mermaid
flowchart LR
  U["上游模型<br/>渠道 + 上游模型名"] --> H["Transit Hub<br/>记录路由并签发证明"]
  H --> P["Platform<br/>透传 tools/call + model_proof"]
  C["白名单配置<br/>allowed_models"] --> M
  S["全站开关<br/>数据库"] --> M
  P --> M["demo-site MCP server<br/>开关 → 验签 → 白名单 → 参数 → 防重放"]
  M --> T["执行工具"]
  M --> D["拒绝 model-proof.*"]
```

| 步骤 | 谁 | 做什么 | 不通过时 |
| --- | --- | --- | --- |
| 1 | 上游模型 → Transit Hub | 记录最终成功路由的 `provider` 和上游 `model`，写进证明并签名 | — |
| 2 | Platform | 按调用标识取到证明，放进 `params._meta.model_proof` 原样转发 | — |
| 3 | MCP server | 读全站开关；关闭则直接放行 | 读不到开关：`unavailable` |
| 4 | MCP server | 验签（RS256、按 `kid` 取公钥），核对 `iss`、工具名、有效期（最长 600 秒） | `unconfigured` / `required` / `invalid` |
| 5 | MCP server | **白名单**：`allowed_models[provider]` 必须包含 `model` | `denied` |
| 6 | MCP server | 证明里的参数摘要必须与本次调用的参数一致 | `invalid` |
| 7 | MCP server | 以证明标识登记一次性使用 | `replayed` |
| 8 | MCP server | 执行工具 | — |

白名单判定的三条口径：

- 精确匹配、区分大小写，按「渠道 + 上游模型」这一对判断。
- 跨渠道的同名模型不算命中：只有 `our-llm` 下的三个模型放行，`our-llm-exchange` 下的同名模型一律拒绝。
- 证明里的公开模型名 `public_model` 只用于追踪，不能代替上游模型名通过白名单。

被拒绝时返回 `isError`，错误码带 `model-proof.` 前缀：`required`、`invalid`、`denied`、`replayed`、`unconfigured`、`unavailable`。

## 4. 边界

- 名单不支持通配或前缀，写错大小写等于拒绝。
- 名单改动需要重启；只有开关是动态的。
- 证明不绑定站点或用户，本站的防重放挡不住跨站重放。
- 开关对所有访客开放，这是演示站设计，不是权限控制。

协议细节与验证记录见 [MCP 模型校验](mcp-model-proof.md)。
