# demo-site 的 MCP 模型校验

白名单的配置与实现单独整理在 [MCP 白名单：MCP server 的职责与配置](mcp-model-whitelist.md)。

## 操作与范围

启用 MCP 服务后，打开页面右上角的 **开发设置 → MCP 模型校验**。任何已建立演示会话的访客都能点击开关直接更改全站设置。保存后，所有空间、用户和客户端的下一次 `tools/call` 都使用新设置，无需重启、重连或重新获取 OAuth 令牌。已经通过检查的在途调用继续执行。重新打开设置面板可读取最新状态。

| 状态 | 站点行为 |
| --- | --- |
| 关闭（初始值） | 跳过模型证明和白名单检查，即使传入无效证明也不解析或消费它。 |
| 开启 | 每次调用都要有有效的一次性证明，且签发的 provider 与实际 upstream model 组合必须在白名单内。读、写、可选重置工具一并覆盖。 |
| 信任配置缺失或无效 | 关闭时禁止开启。若数据库已保存开启，拒绝工具调用并提示管理员。访客仍可关闭。 |
| 开关读取或防重放写入失败 | 拒绝本次调用。 |

所有状态下，原有 Bearer 验证、OAuth scope、业务角色、空间、版本与幂等规则继续生效。`initialize`、`tools/list` 和授权发现无需模型证明。普通网页业务 API 与主动提供 AWCP 的开关均独立。关闭本站校验不会取消 Platform 连接器已声明的 `requires_model_proof: true`，此时 Platform 仍在缺证时拒绝出站。

## 首次配置

服务在进程启动时读取信任文件，修改信任配置后需要重启进程。日常开关只修改 SQLite。切勿把 Hub 签名私钥放入 demo-site。

### 内网 UAT 信任文件

使用 [内网 UAT 配置示例](../deploy/model-proof.intranet-uat.example.json)。示例仅包含签发方、公钥文件名和白名单。实际公钥由内网 Transit Hub 在部署时提供，采用至少 2048 位的 RSA 公钥和 SPKI PEM 格式（`BEGIN PUBLIC KEY`）。

收到 `mcp-trust-our-llm.zip` 后，核对包内 `mcp-trust/config.json` 与下方示例一致，将它和 `mcp-trust/hub-public.pem` 放入仓库根目录的 `data/model-proof/`。本地可在根目录 `.env` 中写入 `export AWCP_MCP_MODEL_PROOF_CONFIG="../data/model-proof/config.json"`，再运行 `source .env && pnpm run dev`。后端从 `backend/` 启动，信任包和本地环境文件均不提交。使用此配置会替换原有信任列表，已有渠道需要保留时应先核对并合并配置。

```json
{
  "issuer": "transit-hub",
  "public_keys": { "our-llm": "hub-public.pem" },
  "allowed_models": {
    "our-llm": ["deepseek-v4.1-flash", "glm-5.3", "glm-5.3-flash"]
  }
}
```

- `issuer` 必须与 Hub 签发的 `iss` 完全一致。`public_keys` 的键对应 JWS 保护头的 `kid`，文件相对路径从 JSON 所在目录解析。内网 UAT 约定 Hub 签发端的 `kid` 和本站的公钥标识均为 `our-llm`。本例中密钥标识与 provider 同名，前者用于选取公钥，后者与上游模型名共同决定是否放行。轮换时先安装新公钥并重启站点，再切换 Hub 签发的 `kid`，旧证明全部过期后再移除旧公钥。
- 校验开启时，按签名中最终成功路由的 `provider` 和实际 upstream `model` 区分大小写精确匹配。仅允许上述三个组合。即使重试或故障转移到了同名模型，`our-llm-exchange` 也全部拒绝。`our-llm` 下的 `qwen3.5-9b`、`qwen3.8-27b`、`hunyuanocr`、`qwen3-embedding` 等未列出模型均拒绝。

### 协议与部署

通用 v1 不含 `aud`，带任何受众字段的旧证明均拒绝。若存在，`public_model` 必须是已签名的非空字符串，仅供追踪 Hub 公开名。即使它命中白名单，也不能替代缺失或未获允许的 `model`。Platform 的 `modelKey` 只在本地选模型，`modelId` 作为公开名发给 Hub。升级时从本站配置删除 `audience`（未知字段导致信任配置无效），从 Hub 配置删除 `tools`，协调重启并升级 Platform，重新请求证明。旧格式与新格式混用时校验会失败。

证明不绑定站点或用户。若多个站点信任相同签发方、密钥和模型，使用相同工具名和参数，同一证明可能在各站分别使用一次。本站的原子防重放无法防止跨站重放。OAuth 与业务授权仍独立执行。

1. Compose 模板透传信任文件路径。内网部署时，将示例复制为数据卷中的 `model-proof/config.json`，把 Hub 提供的 `hub-public.pem` 放在同一目录，确保容器用户可读。设置 `AWCP_MCP_MODEL_PROOF_CONFIG=/data/model-proof/config.json`。服务重启后，可通过 `GET /api/v1/settings/mcp-model-proof` 确认 `trustConfigured` 为 `true`。该字段仅说明文件加载成功。

2. 确认调用链能产生并传递有效证明后再开启。未完成签发配置的客户端一旦开启校验，每次调用都会被拒绝。

## 实施记录

- `GET /api/v1/settings/mcp-model-proof` 返回 `enabled`、`version`、`trustConfigured`。写入使用同路径 POST，需要受信来源、有效浏览器会话、`X-Demo-Generation` 和 JSON 字段 `enabled`、`expectedVersion`。单独的 MCP 授权不能修改网页设置。版本冲突返回 409，界面回读服务端状态。
- Go SDK 接收中间件逐次读取站点设置。校验开启时，从 `params._meta.model_proof` 读取紧凑 JWS，核对 RS256、受信 kid、`typ=model-proof+jwt`、v1、issuer、`iat <= 当前秒 < exp`、有效期最长 600 秒、调用标识、真实工具名和允许模型对。保持两端时钟同步。
- `args_sha256` 是完整原始 `params.arguments` 对象按 RFC 8785 规范化后计算的 SHA-256，编码为无填充 base64url。无参工具也应传 `{}`。校验先于 SDK 默认值和类型转换。重复键、非法 Unicode、动态模板、超出 Hub 安全范围或会丢失精度的数字被拒绝。本站限制证明长度为 32 KiB、参数嵌套深度为 128。
- 迁移 `012_mcp_model_proof.sql` 创建全站独立设置和防重放表。校验成功后、执行前用 SQLite 事务和唯一键消费 `jti`，仅存标识和过期时间，下一次消费时清理过期项。切换开关、重置空间或进程重启不清空有效记录。后续业务失败也须使用新证明重试，业务幂等键沿用原合同。升级前备份数据库，回退旧二进制需恢复匹配的数据库。
- 证明检查失败返回 MCP `isError: true`，文本内含 `model-proof.required`、`invalid`、`denied`、`replayed`、`unconfigured` 或 `unavailable`（均带 `model-proof.` 前缀）。服务不回显或记录证明。

## 本地验证与外部联调

### 内网 UAT 白名单验证

在 `backend/` 运行 `GOTOOLCHAIN=local GOPROXY=off go test -mod=readonly -count=1 ./internal/mcpserver -run TestModelProofIntranetUAT -v`。测试读取仓库中的 JSON 示例，使用临时测试密钥和隔离的 SQLite，不需要连接运行站点。

本地验证通过。三个允许组合均成功调用 `context_get`。切换至 `our-llm-exchange` 的三个同名组合、四个指定排除模型及大小写不符的上游名均返回 `model-proof.denied`，即使 `public_model` 命中白名单也无法放行。使用旧 `kid` 的证明验签失败。`modelproof`、`mcpserver` 两个包均通过竞态测试及 `go vet`。

另外使用收到的信任包和独立临时 SQLite 验证了实际配置加载，设置接口返回 `trustConfigured=true`。未使用真实 Hub 签发的证明进行端到端调用。

### 既有通用协议验证

2026-12-14 在本地临时 SQLite 和临时 RSA 测试密钥上完成以下验证。

- Go 全量测试、`go vet` 和证明相关的 `-race` 测试通过。覆盖默认关闭、同一授权下在线开启和关闭、所有 13 个已注册工具缺证拒绝、列表可用、设置越权和版本冲突、数据库重开、信任丢失、存储失败、合法签名、新旧 MCP 版本、模型组合、签名篡改、过期、未来签发、超长时效、错误签发方或携带任意 `aud`、错误工具、参数修改与顺序变化。12 个并发请求消费同一标识，仅一次成功。
- 协议边界和计划引用检查、前端 TypeScript、ESLint、90 个测试文件共 260 项测试通过。生产构建成功，Webpack 提示主包和入口体积超出建议值。浏览器在本地生产构建上实测管理员开启、刷新保持和关闭。
- 模型名兼容改造后，后端全量测试与模型证明、MCP 包的竞态检测通过。通用 v1 的追踪字段 `public_model` 可省略。跨渠道同名模型、缺失上游名、公开名代替上游名和签名后篡改公开名均被拒绝。
- 本地按 Chat Completions、Responses、Anthropic Messages 三种协议分别回放请求与响应。用 Platform 生成的请求调用 Hub 测试网关，将返回的 SSE 交给 Platform，再用本站验签代码核验 MCP 收到的 JWS、工具名和参数，三组均通过。测试使用模拟上游与临时密钥。
- 通用证明联调使用临时 RSA 密钥、SQLite、模拟 HTTPS 上游和本地回环服务。三种流式协议分别经 Platform → Hub → Platform → 本站 MCP，验证 `context_get` 和 `directory_query` 的原名、空对象和带参调用。Hub 与本站的 JWS 字节摘要一致，首次执行成功，重复提交均返回 `model-proof.replayed`。

外部联调需 Hub 开启全局签发和目标模型的 `model_proof`、信任实际端点，并使用与本站一致的直接工具原名。通用 `mcp_call` 无法取证。Platform 需请求 `Accept-Model-Proof: v1`，按调用标识匹配证明，保持参数并原样透传 JWS。用同一 MCP 授权依次确认关闭时无证可用、开启后合法调用成功及无证或不允许组合被拒、关闭后无证恢复。
