<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/banner-light.svg" />
  <img alt="Hermes Web Banner" src="./docs/assets/banner-dark.svg" width="100%" />
</picture>

<br />

<p>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=0B1220" alt="React 19" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.7" /></a>
  <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 6" /></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" /></a>
  <img src="https://img.shields.io/badge/Hermes_Gateway-v1.0.0+-10B981?style=flat-square" alt="Hermes Gateway v1.0.0" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square" alt="MIT License" /></a>
</p>

<p>
  <strong>一个高密度、高美感、面向真实生产流水的自托管多智能体 Web 工作台</strong><br />
  交错式实时执行时间线 · 对话中途排队与即时打断 · 多智能体群聊 · 工作区文件与 Git 差异 · 全套配置与观测中心
</p>

<p>
  <a href="#-界面一览">界面一览</a> •
  <a href="#-核心特性">核心特性</a> •
  <a href="#-系统架构">系统架构</a> •
  <a href="#-快速开始">快速开始</a> •
  <a href="#-生产部署">生产部署</a> •
  <a href="#-快捷键一览">快捷键</a> •
  <a href="#-参考项目与致谢">参考项目</a>
</p>

</div>

---

## ✨ 界面一览

<div align="center">
  <img src="./docs/assets/workspace-preview.svg" alt="Hermes Web Three-Column Workbench Preview" width="100%" />
</div>

> 三栏自适应架构：**左侧**快速切换智能体 / 多人讨论群 / 历史会话与全局 `⌘K` 检索；**中央**提供沉浸式交错执行时间线、排队托盘与磨砂玻璃输入栏；**右侧**实时展示上下文窗口占用、缓存命中率、对话目录、工作区文件与生成产物。

---

## 🚀 核心特性

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧭 交错式实时执行时间线（<code>TurnProcess</code>）</h3>
      <p>彻底告别“黑盒干等”。Agent 在思考与多步工具调用之间穿插输出简洁的阶段播报，工具按语义自动分组折叠，内联展示代码/文件变更 Diff，结束后平滑收起为可回溯摘要。</p>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ 对话中途排队、插队与即时打断</h3>
      <p>回复进行中依然可以随时发送新指令：<code>Enter</code> 加入 FIFO 待发送队列并在本轮结束后自动续发；<code>⌘/Ctrl + Enter</code> 立即打断当前生成并发送；点击停止后未发消息安全停泊保留。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🤖 多智能体隔离与群聊协同</h3>
      <p>每个智能体拥有独立工作区、人设（<code>SOUL.md</code>）、模型配置与专属外观；支持拉入 2–6 位智能体组建多智能体群聊（<code>@提及</code> 协作），新对话自动触发 AI 摘要命名。</p>
    </td>
    <td width="50%" valign="top">
      <h3>🧰 一体化工作区与运维工具箱</h3>
      <p>内置拖拽任务看板（Kanban）、工作区目录与 Git Diff 浏览器、定时任务与工作流编排（Cron）、Token 消耗与费用统计图表、持久记忆图谱以及实时日志流。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>⚙️ Hermes 1.0.0 全能力与统一配置中心</h3>
      <p>完整适配 <strong>Hermes Agent v1.0.0 (The Olympus Release)</strong>：新增定时收件箱（<code>/inbox</code>）、Prompt Cache 实时保活倒计时、子代理 Git Worktree 分支指示、MCP 单工具实时热开关、群聊中途动态增减成员与“等待队友”状态条、<code>plugin.card</code> 插件卡片、GitHub PR / Linear 实时状态胶囊及一键档案备份导出。</p>
    </td>
    <td width="50%" valign="top">
      <h3>🎨 极简三栏美学与多套主题色板</h3>
      <p>延续清爽克制的极简三栏工作台：内置 <strong>极简白 / 暖纸白 / 极简黑 / 月光灰</strong> 4 套外观色板、灵动 SVG 智能体头像、可收起极窄图标栏，以及点击工作区文件/产物时自动激活的右侧分屏预览（支持 HTML / Markdown / Git Diff）。</p>
    </td>
  </tr>
</table>

<details>
<summary><strong>查看完整功能矩阵</strong></summary>

| 分类 | 功能明细 |
| :--- | :--- |
| **对话引擎** | 流式 Markdown + GFM + KaTeX 数学公式 + Highlight.js 语法高亮；块级记忆化渲染避免长文卡顿；`MEDIA:` 协议内联图片/音频/文档预览与一键下载 |
| **过程透明化** | PI-Desktop 风格 `TurnProcess` 时间线、思考链折叠预览、工具分组聚合、文件修改内联变更卡片（`InlineChangesCard`）、危险操作审批横幅（智能 / 手动 / 关闭三档） |
| **流程控制** | `QueueTray` 中途队列管理（支持单条提前发送、删除、清空）、单轮消息编辑重发与重新生成（`session.mutate rewind`）、`/side` 不污染主上下文的侧边追问抽屉 |
| **多端与效率** | 全局命令面板（`⌘K`）、会话内关键词高亮搜索（`⌘F`）、自定义 Prompt 模板库、一键导出 `.md` 完整会话记录、后台任务完成桌面通知与动态标签页状态标题 |
| **开发与观测** | 拖拽式任务看板（`@dnd-kit`）、文件树与 Git 状态面板、Cron 定时任务管理、Recharts 多维度 Token/缓存/成本分析、跨会话持久记忆管理、网关实时日志查看 |
| **本地开发代理** | 内置 Vite 插件 `vite-plugin-hermes-proxy.ts`，自动桥接 `__Host-*` Cookie 与裸字节流 TLS/TCP WebSocket 隧道，本地 `localhost:5173` 直连远端 HTTPS 网关零跨域报错 |

</details>

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    subgraph Browser["Hermes Web (React 19 + Vite 6 + Tailwind v4)"]
        UI["三栏工作台 / 工具箱 / 配置中心"]
        State["Zustand 状态层<br/>(chat / queue / auth / ui / templates)"]
        Query["TanStack Query 缓存层"]
        Pool["多 Profile WebSocket 连接池<br/>(wsPool)"]
        UI --> State
        UI --> Query
        State <--> Pool
    end

    subgraph Proxy["同源接入层"]
        Nginx["生产环境：Nginx / Caddy<br/>同源托管 /new/ + 透传 /api/*"]
        ViteProxy["开发环境：vite-plugin-hermes-proxy<br/>/__gw/login · /__gw/api/* · /__gw/ws"]
    end

    subgraph Gateway["Self-Hosted Hermes Gateway"]
        Auth["Cookie / Session Token 鉴权"]
        REST["REST API<br/>(Sessions / Files / Cron / Memory / Config)"]
        WS["实时事件流 /api/ws<br/>(thinking · tool · narration · token)"]
    end

    Query -->|HTTP REST| Nginx
    Pool -->|WebSocket| Nginx
    Query -.->|pnpm dev| ViteProxy
    Pool -.->|pnpm dev| ViteProxy
    Nginx --> Auth
    Nginx --> REST
    Nginx --> WS
    ViteProxy -.-> Auth
    ViteProxy -.-> REST
    ViteProxy -.-> WS
```

---

## 📁 目录结构

```text
hermes-web/
├── public/
│   ├── favicon.svg                  # 流光三翼矢量图标
│   └── manifest.webmanifest         # PWA 应用清单
├── docs/assets/                     # README 视觉资产
├── scripts/
│   └── deploy.sh                    # 一键类型检查 + 构建 + SSH 原子部署脚本
├── vite-plugin-hermes-proxy.ts      # 本地开发零跨域 HTTP & WebSocket 隧道插件
├── vite.config.ts                   # 构建分包与 VITE_BASE_PATH 配置
└── src/
    ├── App.tsx                      # 路由与懒加载主入口
    ├── components/
    │   ├── chat/                    # TurnProcess / QueueTray / ChatComposer / GroupComposer / Inspector / SideChatDrawer
    │   ├── layout/                  # AppShell / CommandPalette / GatewayStatusPopover / ModelSwitcherModal
    │   ├── settings/                # CreateBotModal / CreateGroupModal / SettingsModal
    │   └── ui/                      # HermesLogo / MarkdownRenderer / MediaElements / GlassCard / Select / Modal
    ├── pages/
    │   ├── ChatPage.tsx             # 单智能体主对话页
    │   ├── GroupChatsPage.tsx       # 多智能体群聊页
    │   ├── LoginPage.tsx            # 账号密码 / Session Token 双模式登录
    │   ├── tools/                   # Kanban / FilesGit / Cron / Analytics / Memory / Logs
    │   └── settings/                # 9 大统一配置子面板
    ├── stores/                      # authStore / chatStore / queueStore / templatesStore / uiStore
    ├── hooks/                       # useGatewayQueries / useChatAutoScroll
    ├── lib/                         # api / ws / media / fold / profiles / motion / format
    └── types/                       # Hermes Gateway 协议类型定义
```

---

## 🛠️ 快速开始

### 环境要求

- **Node.js** `>= 20`
- **pnpm** `>= 9`
- 一个运行中的自托管 **Hermes Gateway** 实例（推荐 `v0.23+`）

### 本地开发

```bash
# 1. 克隆仓库
git clone https://github.com/383766159/hermes-web.git
cd hermes-web

# 2. 安装依赖
pnpm install

# 3. 配置本地环境变量（填写你的 Hermes 网关地址）
cp .env.example .env.local

# 4. 启动开发服务器（内置无跨域代理插件，默认 http://127.0.0.1:5173）
pnpm dev
```

### 环境变量说明

| 变量名 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `VITE_DEFAULT_GATEWAY_URL` | 否 | `http://127.0.0.1:9119` | 本地开发时登录页预填的 Hermes 网关地址；生产同源部署时自动识别 `window.location.origin` |
| `VITE_BASE_PATH` | 否 | `/new/` | 生产构建静态资源前缀；如需托管在根路径，设为 `/` 后执行 `pnpm build` |
| `DEPLOY_HOST` | 否 | — | `pnpm deploy` 使用的 SSH 主机别名（仅部署脚本使用） |
| `DEPLOY_DIR` | 否 | `/var/www/new` | 远端静态文件发布目录 |
| `DEPLOY_PUBLIC_URL` | 否 | — | 部署完成后提示的线上访问地址 |

### 常用命令

```bash
pnpm dev        # 启动本地开发服务（含 Hermes 网关代理）
pnpm typecheck  # 仅执行 TypeScript 严格类型检查
pnpm build      # 执行类型检查并输出生产构建至 dist/
pnpm preview    # 本地预览 dist/ 构建产物
pnpm deploy     # 构建并原子推送至远端服务器（需配置 DEPLOY_HOST 或传参）
```

---

## 🚢 生产部署

推荐与 Hermes Gateway **同源部署**在同一个域名下（例如 `/new/` 子路径或根路径），浏览器会自动复用 `__Host-*` 安全 Cookie 并直连 `/api/ws`，无需额外代理层。

<details>
<summary><strong>方案一：Nginx 子路径同源托管（<code>/new/</code>）参考配置</strong></summary>

```nginx
server {
    listen 443 ssl http2;
    server_name your-hermes-gateway.example.com;

    # Hermes Web 静态资源（子路径 /new/）
    location = /new {
        return 301 /new/;
    }

    location ^~ /new/ {
        alias /var/www/new/;
        try_files $uri $uri/ /new/index.html;
    }

    # 静态资源长缓存，index.html 禁用缓存确保版本即时生效
    location = /new/index.html {
        alias /var/www/new/index.html;
        add_header Cache-Control "no-store, no-cache, must-revalidate";
    }

    # Hermes Gateway API & WebSocket 反向代理
    location /api/ws {
        proxy_pass http://127.0.0.1:9119;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }

    location / {
        proxy_pass http://127.0.0.1:9119;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

</details>

<details>
<summary><strong>方案二：使用内置脚本一键构建并发布</strong></summary>

```bash
# 方式 A：命令行直接传参
bash scripts/deploy.sh your-ssh-host /var/www/new

# 方式 B：在 .env.local 中配置 DEPLOY_HOST / DEPLOY_DIR 后执行
pnpm deploy

# 如需托管在根路径 /
VITE_BASE_PATH=/ pnpm build
```

</details>

---

## ⌨️ 快捷键一览

| 快捷键 | 作用域 | 功能 |
| :--- | :--- | :--- |
| `⌘ / Ctrl + K` | 全局 | 打开 / 关闭快捷命令面板（切换智能体、搜索会话、切换模型与主题） |
| `⌘ / Ctrl + F` | 对话页 | 打开会话内搜索栏，`Enter` / `Shift + Enter` 跳转匹配结果 |
| `Enter` | 输入框（空闲） | 发送消息 |
| `Enter` | 输入框（生成中） | 将消息加入待发送队列，当前回复结束后自动发送 |
| `⌘ / Ctrl + Enter` | 输入框（生成中） | 立即打断当前回复并发送新消息 |
| `Shift + Enter` | 输入框 | 换行 |
| `/` 或 `@` | 输入框 | 唤起斜杠命令菜单或群聊智能体提及菜单（`Tab` / `Enter` 补全） |
| `⌘ / Ctrl + Enter` | 消息编辑模式 | 提交编辑并从该轮重新生成回复 |
| `Esc` | 全局弹窗 / 搜索 / 抽屉 | 关闭当前浮层或退出编辑 |

---

## 🧩 技术栈

| 领域 | 选型 |
| :--- | :--- |
| **核心框架** | React 19 · TypeScript 5.7 · Vite 6 · React Router 7 |
| **样式与动效** | Tailwind CSS v4 · Motion (`motion/react`) · Lucide Icons · Sonner |
| **状态与数据** | Zustand（持久化状态） · TanStack Query v5 · TanStack Virtual |
| **富文本与可视化** | React Markdown · remark-gfm · remark-math · KaTeX · Highlight.js · Recharts · `@dnd-kit` |

---

## 🙏 参考项目与致谢

本项目的协议对接、架构演进与交互设计站在以下优秀项目与源码的肩膀之上，特此致谢：

| 项目 | 角色与借鉴内容 |
| :--- | :--- |
| **[NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent)** | **上游核心与原版 Web Dashboard**：提供自托管 Hermes Gateway（REST API、`/api/ws` JSON-RPC 2.0 实时事件流、多 Profile 隔离、原生 AI 自动标题生成），以及原版 Web 端的完整功能基准、设置中心体系与中途控制链路。 |
| **Hermes Mobile 官方客户端**（`ai.nousresearch.hermes.mobile`） | **协议与设计基线参照**：参照官方移动端源码中的零轮询 WebSocket 流式事件模型（`message.*` / `thinking.delta` / `tool.*` / `approval.*` 等事件与本地 reducer）、网关连接拓扑、接口映射与基础视觉色板，并在此基础上重构为桌面优先的三栏现代 Web 工作台。 |
| **[Fei2411/DS-Bot](https://github.com/Fei2411/DS-Bot)** | **UI 美学与工作台交互灵感**：借鉴其精致的界面视觉语言与微交互动效、右侧智能体工作台与对话目录（Inspector / TOC）布局、回复导览胶囊、侧边追问抽屉、执行中间态可见性以及对话中途排队/打断的交互设计。 |
| **[vastsa/PI-Desktop](https://github.com/vastsa/PI-Desktop)** | **交错式执行时间线参照**：参考其 `TurnProcess` 交错时间轴架构与实现方式，将 Agent 在工具调用间输出的阶段进度播报、按语义分组折叠的工具调用卡片、内联文件 Diff 变更预览及完成态平滑收起融为一体。 |

---

## 📄 License

本项目基于 [MIT License](./LICENSE) 开源。
