# MkDocs AI 阅读助手代理（Cloudflare Worker）

静态站点不能直接保存 API 密钥，本目录提供一个部署在 Cloudflare Worker 上的轻量代理：
密钥保存在 Worker 的服务端环境变量中，浏览器端只访问 Worker 地址，因此站点打开即可使用 AI 摘要与问答，无需读者填写密钥。

## 一、准备

1. 注册 Cloudflare 账号（免费套餐即可）：https://dash.cloudflare.com/sign-up
2. 在 DeepSeek 开放平台申请 API Key，并确认账户有可用额度：https://platform.deepseek.com/
3. 本机安装 Node.js 18 及以上版本，无需全局安装 wrangler，可直接使用 `npx wrangler`。

## 二、部署步骤

在本目录（`ai-proxy`）下打开终端，依次执行：

```powershell
# 1. 登录 Cloudflare（会打开浏览器授权）
npx wrangler login

# 2. 写入 DeepSeek API Key（按提示粘贴，密钥不会进入代码仓库）
npx wrangler secret put DEEPSEEK_API_KEY

# 3. 部署 Worker
npx wrangler deploy
```

部署成功后终端会输出访问地址，例如：

```
https://mkdocs-ai-proxy.<你的子域>.workers.dev
```

浏览器访问 `https://mkdocs-ai-proxy.<你的子域>.workers.dev/health`，若返回 `{"ok":true,...}` 说明代理正常。

## 三、把地址填入站点配置

打开项目根目录的 `docs/js/ai-config.js`，把 `apiBase` 改为 Worker 地址（末尾不要加 `/chat/completions`），例如：

```js
window.MKDOCS_AI_CONFIG = {
  enabled: true,
  apiBase: 'https://mkdocs-ai-proxy.<你的子域>.workers.dev',
  model: 'deepseek-chat',
  timeoutMs: 30000
};
```

然后重新构建站点：

```powershell
python -m mkdocs build --clean
```

此后任何电脑访问站点，点击“生成页面摘要”或“提问”都会通过 Worker 调用 DeepSeek，读者无需填写 API Key。

## 四、安全与额度建议

- `DEEPSEEK_API_KEY` 只保存在 Cloudflare 服务端，不要写入 `wrangler.toml`、`ai-config.js` 或任何仓库文件。
- 正式展示前，建议把 `wrangler.toml` 的 `ALLOWED_ORIGINS` 从 `*` 改为你的站点域名和本机地址，例如：
  `ALLOWED_ORIGINS = "https://ryan-oyr.github.io,http://localhost:8000,http://127.0.0.1:8765"`，修改后重新执行 `npx wrangler deploy`。
- 在 DeepSeek 平台设置较小的可用额度或消费提醒，避免 Worker 地址外泄后被他人消耗额度。
- 本地可直接通过 `python -m mkdocs serve` 验证；若 30 秒内未返回，前端会按设计自动降级为本地摘要，不影响页面阅读。

## 五、本地测试 Worker（可选）

```powershell
# 本地模拟运行，需要在 .dev.vars 中写入 DEEPSEEK_API_KEY=sk-xxx（不要提交到仓库）
npx wrangler dev
```

此时 `apiBase` 可临时设为 `http://127.0.0.1:8787` 进行联调。