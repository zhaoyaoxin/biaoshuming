# 官网 SEO 与百度收录上线清单

## 当前实现

`apps/site` 使用 Astro 静态构建。首页、产品页和指南页的标题、正文、链接、图片替代文本和 JSON-LD 都直接存在于构建后的 HTML 中；JavaScript 仅负责导航和进入视口动画，关闭后不影响内容读取。

这比“必须手写纯 HTML”更准确：关键是爬虫首次响应就能获得完整、语义明确、可导航的 HTML，而不是依赖浏览器执行 JavaScript 后才出现正文。

已经包含：

- 每页独立的 `title`、description、canonical、Open Graph。
- `lang=zh-CN`、语义化标题层级、真实 `<a href>` 内链。
- `robots.txt` 与构建时 sitemap。
- SoftwareApplication / Organization JSON-LD。
- 首页主图固定宽高、描述性 alt、首屏优先加载。
- `/guides/` 下的可持续扩展内容页。
- 控制台 `noindex,nofollow`，避免私有与重复页面进入索引。

## 上线前必须修改

1. 将 `apps/site/astro.config.mjs` 的示例域名替换为真实 HTTPS 域名。
2. 同步修改 `robots.txt` 的 Sitemap URL。
3. 从百度搜索资源平台下载真实验证文件，替换并重命名 `baidu_verify_placeholder.html`。
4. 在环境变量中设置 `PUBLIC_APP_URL` 为正式控制台域名。
5. 配置站点 301 规则，统一 `www`、HTTPS 和尾斜杠。
6. 提交 sitemap，并在内容发布后使用普通收录/API 提交能力（以平台当期规则为准）。

## 持续内容策略

- 每个页面只解决一个明确搜索意图，例如“技术标和商务标区别”“投标文件检查清单”。
- 内容必须由懂投标业务的人复核，显示更新时间和适用边界。
- 建立招标类型、行业和地区专题页时，要提供真正不同的内容，避免模板化批量页。
- 从高价值指南自然链接到产品功能；不要隐藏文字、关键词堆砌或制造虚假案例。
- 监控抓取、索引、死链、首屏速度和自然搜索转化。

搜索平台规则会变化，上线时应以百度搜索资源平台当期文档为准。
