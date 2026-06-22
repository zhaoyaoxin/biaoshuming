# 标书澄明：项目架构

## 1. 系统边界

本仓库把公开官网、登录后应用、API 和模型提示词拆开：

```text
apps/site       Astro 静态官网，构建产物为完整 HTML
apps/app        React 登录后控制台，不参与公开内容 SEO
apps/api        Express API、JSON 本地数据、文件解析、额度和任务队列
packages/prompts 生产模型接入时复用的提示词编排
docs            架构、接入和 SEO 上线说明
```

## 2. 核心数据流

```mermaid
flowchart LR
  A[招标文件 PDF/DOCX] --> B[文本与版面解析]
  B --> C[分块与章节索引]
  C --> D[全局结构分析]
  D --> E[技术标/商务标/资格目录]
  D --> F[文书生成/事实填写/原件上传三类清单]
  G[用户主动材料] --> H[项目材料总表]
  F --> H
  D --> I[政策与资料研究计划]
  I --> J[权威来源证据卡]
  E --> K[章节生成队列]
  H --> K
  J --> K
  K --> L[一致性与合规审查]
  L --> M[人工复核与导出]
```

## 3. 任务队列

任务队列在 `apps/api/src/queue.ts` 中实现，同一用户最多一个 `running` 任务，其他任务为 `queued`，按创建时间执行。额度在入队时扣除。

生产环境建议替换为 Redis + BullMQ：

- `groupKey = tenantId:userId`，每个用户并发为 1。
- API 只创建任务；worker 负责文件解析、模型调用、重试和进度事件。
- 使用幂等键防止支付回调、按钮连点和 worker 重启造成重复扣费。
- 任务保存模型、提示词版本、输入材料版本和输出哈希，支持审计与复现。
- WebSocket 或 Server-Sent Events 推送进度，轮询作为降级方案。

## 4. 模型接入

`apps/api/src/llm/provider.ts` 定义供应商无关接口并实现 DeepSeek provider。当前默认模型为 `deepseek-v4-pro`，通过 `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL` 配置。未设置密钥或调用失败时任务直接失败并退回额度，不提供 Mock 回退。

DeepSeek 调用使用 `POST /chat/completions` 和 `response_format: {"type":"json_object"}`。返回结果仍由 Zod 在服务端校验；JSON Output 不是业务 Schema 校验的替代品。

推荐分阶段调用，不把整份文件一次塞给模型：

1. 文档解析：PDF 版面、OCR、表格和页码。
2. 分块分析：识别章节角色、要求、表格和引用。
3. 全局归并：输出严格 JSON 的响应蓝图。
4. 商务标：只使用企业确认事实和材料索引，生成后独立审查。
5. 资料研究：商务标通过后，使用火山方舟 Web Search 获取带 URL 的证据。
6. 技术标：只使用招标要求、企业材料和已检索证据，生成后独立审查。
7. DOCX 装配：两份草稿都通过后，插入原始图片和合同扫描页。

运行提示词位于 `apps/api/src/llm/`，完整协议见 `docs/PROMPT_PROTOCOL.md`。每次调用均附加 JSON Schema，并由 Zod 再次验证。

## 5. 文件与安全

当前文件保存到按用户/项目隔离的本地目录，数据库仅保存相对存储键；API 不返回服务器绝对路径。图片使用豆包视觉模型，扫描 PDF/DOCX 在需要时逐页渲染。正式生产环境至少应补齐：

- 对象存储租户隔离、短期签名 URL、服务端加密和生命周期清理。
- OCR/解析 worker 与 API 分离，限制文件类型、大小、页数并进行恶意文件扫描。
- 敏感字段加密；日志禁止记录证照、身份证、联系人和文件正文。
- 明确模型供应商的数据保留、训练使用和境内数据要求。
- RBAC、组织/项目权限、下载水印、操作审计和批量导出审批。
- 不依赖提示词抵抗文档注入；工具权限、域名白名单和输出校验必须在代码层强制执行。

## 6. 支付与额度

当前购买接口立即写入 mock 已支付订单。正式支付流程应为：创建待支付订单 -> 支付渠道 -> 服务端验签回调 -> 幂等入账 -> 对账/退款。前端支付成功页不能直接增加额度。

## 7. 后续生产化优先级

1. PostgreSQL + Redis/BullMQ，替换 JSON store 和进程内队列。
2. 对象存储、OCR/版面解析与 Word/PDF 导出服务。
3. 法规/标准/政府站点检索工具与引用证据库；DeepSeek provider 和 JSON Schema 校验已经完成首版。
4. 组织权限、审计、支付回调、发票与企业套餐。
5. 评测集：要求召回率、评分项覆盖率、虚构率、引用准确率和格式一致率。

DOCX 附件保真和版式规则见 `docs/DOCX_EXPORT.md`。
