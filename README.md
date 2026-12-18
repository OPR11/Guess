# 你是谁？

固定双人、实时互猜身份小游戏。静态网页托管于 GitHub Pages；游戏逻辑、权限与 DeepSeek 调用在 Supabase Edge Functions 中执行。

## 首次部署

1. 在 Supabase Authentication 的 **Users** 中创建两名用户；记录各自的 UUID，并在 `supabase/functions/_shared/game.ts` 的 `PLAYERS` 中填入 UUID 和昵称。
2. 将 `supabase/functions` 部署到项目 `zcqqwvpwtxuwsnvochoq`，并执行迁移。
3. 在仓库 Secrets 添加 `SUPABASE_URL` 和 `SUPABASE_ANON_KEY`，推送 `main` 后由 GitHub Actions 发布。
4. 在 Supabase Secrets 保持 `DEEPSEEK_API_KEY`；可选添加 `DEEPSEEK_BASE_URL`（默认官方地址）。

本仓库绝不保存 API key、服务角色 key 或账号密码。

## 本地预览

将 `config.example.js` 复制为 `config.js`，填入项目 URL 和 publishable key，随后用任意静态 HTTP 服务打开根目录。

## 结构

- `index.html`、`app.js`、`styles.css`：无构建步骤的移动端前端
- `supabase/migrations`：数据库、RLS 与 RPC 迁移
- `supabase/functions`：受保护的游戏 API 与 DeepSeek 调用
- `.github/workflows/deploy-pages.yml`：GitHub Pages 部署
