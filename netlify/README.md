# Netlify AI 代理（国内可直连）

- 站点地址：https://oyr-mkdocs-ai.netlify.app
- 接口地址：`https://oyr-mkdocs-ai.netlify.app/chat/completions`（由 `netlify.toml` 重写到 `netlify/functions/chat.mjs`）
- 健康检查：https://oyr-mkdocs-ai.netlify.app/health

函数默认转发到已保存 DeepSeek 密钥的 Cloudflare Worker：
`https://mkdocs-ai-proxy.oyrmkdocs.workers.dev/chat/completions`。
若之后在 Netlify 环境变量中配置 `DEEPSEEK_API_KEY`，函数会直接调用 DeepSeek，无需经过 Worker。

重新部署命令：

```powershell
cd C:\Users\华为\Desktop\软件工程\mkdocs
npx netlify-cli@17 deploy --prod --dir "netlify/dist" --functions "netlify/functions"
```

> 注意：API Key 不要写入仓库文件；当前密钥保存在 Cloudflare Worker Secret 中。