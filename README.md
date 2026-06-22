# 标书澄明

面向企业投标团队的 AI 标书制作流程原型：静态 SEO 官网 + React 控制台 + Express API + 严格任务门禁 + 可版本化模型提示词 + DOCX 原件装配。

## 本地运行

```bash
npm install
npm run dev
```

- 官网：<http://localhost:4321>
- 控制台：<http://localhost:5174>
- API：<http://localhost:8787/api/health>
- 首次使用请在工作台注册自己的账号。

## 模型配置

后端使用 DeepSeek 生成与复核商务标/技术标，图片和扫描页使用豆包视觉模型，政策检索使用火山方舟 Web Search。复制 `.env.example` 为本地 `.env`，只在本机或部署平台 Secret 中设置：

```bash
MODEL_PROVIDER=deepseek
DEEPSEEK_API_KEY=你的密钥
DEEPSEEK_MODEL=deepseek-v4-pro
ARK_API_KEY=你的火山方舟密钥
ARK_VISION_MODEL=doubao-1-5-vision-pro-32k-250115
ARK_SEARCH_MODEL=doubao-seed-2-0-lite-260215
```

未配置 `DEEPSEEK_API_KEY` 时，招标分析、商务标和技术标任务会被明确阻断；未配置 `ARK_API_KEY` 时，图片识别和联网研究同样不会执行。系统不生成任何替代结果。不要把 `.env` 提交到版本库。

## 严格流水线

1. 招标文件原生解析；图片、扫描 PDF 或低质量文本自动转视觉识别。
2. 展示分析结果和缺失资料清单；低置信度内容可人工确认，未提供或未确认的资料不会交给模型，最终 DOCX 仅保留标题并留空正文。
3. 自动区分三类要求：响应函、承诺函、服务/技术方案等由系统生成；报价、期限等只填写事实；证照、合同、证书和截图才上传原件。
4. 商务标生成并经过独立复核；失败时阻断后续任务。
5. 按投标目的和政策名称联网检索，只有带 URL 的证据才能进入技术标。
6. 技术标生成并复核，然后装配 DOCX。
7. 营业执照/截图保留原图；合同类历史业绩按扫描页逐页、独页嵌入。
8. 身份证按人员拆分为正面（人像面）和反面（国徽面）两个图片槽位，豆包校验面别后才允许通过。
9. 除独立营业执照和每张身份证正反面外，所有证明材料默认支持上传多份；每份独立识别并全部保留到 DOCX。

任务按用户严格 FIFO 执行：可创建多个任务，但同一用户同时只运行一个任务。

## 常用公司资料

- 每个用户可以保存多家公司资料，并一键设为默认公司。
- 新建投标项目时可直接选择常用公司；默认预选当前常用公司。
- 项目创建时会保存公司资料快照。之后编辑或切换默认公司，不会污染已有项目与标书。
- 公司资料按登录用户隔离，不能跨用户查询或调用。

## 常用命令

```bash
npm run build
npm test
npm run typecheck
```

## 当前 Mock 范围

- 支付：点击套餐后直接入账，不连接真实支付渠道。
- 招标分析、商务标、技术标：只使用 DeepSeek 真实接口，缺少配置或调用失败时任务失败。
- 图片识别与政策研究：只使用火山方舟真实接口，研究结果没有可追溯 URL 时任务失败。
- 存储：本地 JSON 与按用户/项目隔离的本地文件目录，仅用于原型；生产环境应替换为数据库和私有对象存储。

架构与生产化边界见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，提示词见 [packages/prompts/src/index.ts](packages/prompts/src/index.ts)，SEO 上线清单见 [docs/SEO.md](docs/SEO.md)。
