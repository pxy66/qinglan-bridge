# 公网部署指南

目标：拿到一个**固定域名、任何人打开就能用**的地址，不依赖你的电脑开机。

项目已经改造成云上可跑的形态：只监听 `PORT`、绑定 `0.0.0.0`、零第三方依赖、
带 `/api/health` 健康检查、收到 `SIGTERM` 会先把数据落盘。

---

## 方案 A：Render（免费，推荐先用这个）

免费额度够一个教学演示站点长期跑；缺点是 15 分钟没人访问会休眠，下次打开等 30～50 秒。
免费套餐的磁盘是**临时**的，重启会回到初始演示数据 —— 见下面「数据持久化」。

### 第 1 步：把代码放到 GitHub（约 2 分钟）

1. 打开 https://github.com/new ，Repository name 填 `qinglan-bridge`，
   选 **Public**（Render 免费版要能读到仓库），不要勾选任何初始化文件，点 **Create repository**。
2. 复制页面上的仓库地址（形如 `https://github.com/你的用户名/qinglan-bridge.git`）。
3. 在本机执行（地址换成你自己的）：

```bash
cd qinglan-bridge
git remote add origin https://github.com/你的用户名/qinglan-bridge.git
git push -u origin main
```

> 本目录已经是一个初始化好、且提交过一次的 git 仓库，直接 push 即可。
> 如果提示要登录，用 GitHub 的用户名 + Personal Access Token 当密码
> （Settings → Developer settings → Personal access tokens → Tokens(classic) → 勾 `repo`）。

### 第 2 步：在 Render 创建服务（约 3 分钟）

1. 打开 https://dashboard.render.com/ ，用 GitHub 账号登录。
2. 点 **New +** → **Blueprint** → 选中刚推上去的 `qinglan-bridge` 仓库 → **Connect**。
3. Render 会自动读出仓库里的 `render.yaml`，直接点 **Apply**。
4. 等 2～3 分钟，状态变绿后页面顶部就是你的地址：
   `https://qinglan-bridge-xxxx.onrender.com`

完事。这个地址可以发给任何人，手机电脑都能开。

> 仓库里有 `render.yaml`，所以端口、启动命令、健康检查都已经配好，不用手填。
> 想手动建也行：New + → Web Service → 选仓库 → Runtime `Node` →
> Build `npm install` → Start `node server.js` → Plan `Free`。

### 第 3 步（可选）：接自己的大模型

Render → 你的服务 → **Environment** → Add Environment Variable：

| Key | Value |
| --- | --- |
| `AI_API_KEY` | 你的 DeepSeek / 通义 / 智谱 key |
| `AI_BASE_URL` | `https://api.deepseek.com/v1`（按厂商改） |
| `AI_MODEL` | `deepseek-chat` |

保存后会自动重启。不配也能跑，用内置的本地知识引擎。

---

## 数据持久化（重要）

免费云主机的本地磁盘是临时的：**重新部署或平台重启，数据会回到初始演示状态**。
问答平台丢了用户提问很致命，三种解法按省心程度排：

### 1）Supabase 免费库（推荐，零成本、重启不丢）

代码里已经内置了适配（`lib/remote.js`，纯 HTTP，无第三方依赖）：

1. 去 https://supabase.com 注册，新建一个免费项目。
2. 打开 **SQL Editor**，执行：

```sql
create table if not exists bridge_store (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
alter table bridge_store enable row level security;
-- 只允许服务端 key 读写；不要给 anon 开策略
```

3. 项目 **Settings → API** 里复制 `Project URL` 和 `service_role` key。
4. 在 Render 的 Environment 里加：

| Key | Value |
| --- | --- |
| `SUPABASE_URL` | `https://xxxx.supabase.co` |
| `SUPABASE_KEY` | `service_role` 那一串（服务端专用，不要外泄） |

重启后 `/api/health` 的 `storage` 会显示 `remote+file`，表示本地写 + 远端备份都生效；
容器重启会先从远端把数据拉回来。

### 2）Render 付费磁盘（$7/月）

服务 → **Disks** → Add Disk，Mount Path 填 `/var/data`，然后在 Environment 加
`DATA_DIR=/var/data`。数据就落在盘上，重启不丢。

### 3）Fly.io（免费额度含 1GB 卷，但需要绑卡）

仓库里已带 `Dockerfile` 和 `fly.toml`：

```bash
# 安装 CLI：https://fly.io/docs/flyctl/install/
fly auth login
fly launch --no-deploy --copy-config
fly volumes create bridge_data --size 1 --region sin
fly deploy
```

`fly.toml` 里已经把卷挂到 `/data` 并把 `DATA_DIR` 指过去，数据持久。

---

## 方案 B：自己的云服务器（阿里云 / 腾讯云轻量）

最稳、也最便宜（新用户一年几十块），适合正式给班级/学院用：

```bash
# 服务器上装好 Node 18+ 后
git clone <你的仓库地址> qinglan-bridge
cd qinglan-bridge
PORT=80 node server.js        # 先手工跑一遍确认能开
```

长期跑用 pm2 或 systemd：

```bash
npm i -g pm2
pm2 start server.js --name qinglan-bridge
pm2 save && pm2 startup
```

再用 Nginx 反代 80/443 并配 HTTPS（Let's Encrypt 一条 `certbot --nginx` 搞定）。
数据就在 `qinglan-bridge/data/db.json`，记得定期备份这个文件。

---

## 上线前建议处理的几件事

- **关掉演示账号入口**：登录弹窗里有「一键教师演示账号」，正式运营时把
  `public/app.js` 里那一段按钮去掉，避免任何人一键变教师。
- **改掉演示密码**：`data/db.json` 里种子教师的密码都是 `123456`，正式环境请换成真实账号。
- **加访问统计/限流**：公开站点会有人刷注册和提问，流量上来后建议加 IP 限流
  （在 `server.js` 的 `api()` 入口加一个简单的计数即可）。
- **备份**：`data/db.json` 或 Supabase 里的 `payload` 就是全部数据，定期导出一份。

---

## 部署后自检

```bash
curl https://你的域名/api/health
# {"ok":true,"questions":6,"storage":"remote+file",...}
```

首页能开、`/api/health` 返回 `ok:true`、随便提一个问题 AI 有回答 → 就是通了。

---

## 上线之后怎么改内容

改东西分两类，别混在一起。

### 一、改代码（文案、页面、样式、AI 逻辑）

改完推一次就好，Render 会自动重新部署（`render.yaml` 里 `autoDeploy: true`）：

1. 本地改文件，浏览器刷新 `http://localhost:4173` 立刻能看到效果
2. 双击 **`update-online.cmd`** —— 自动提交并推送到 GitHub
3. Render 1～3 分钟内构建完成，线上自动变成新版

`update-online.cmd` 里已经写好了代理（GitHub 直连不通，必须走本机代理 7897）；
端口变了就右键编辑那一行，凭证过期它会提示你怎么处理。

### 二、改站内数据（问题、回答、用户）

**不用碰代码**，直接在网页上提问、回答、采纳，数据自己存。

### 对照表

| 想改什么 | 改哪个文件 | 怎么生效 |
| --- | --- | --- |
| 首页文案、按钮、页面结构 | `public/app.js` | 刷新即见，push 后线上生效 |
| 配色、字号、间距 | `public/styles.css` | 同上，记得改 `index.html` 里的 `?v=` |
| AI 怎么组织答案、置信度算法 | `lib/ai.js` | 重启服务 |
| 初始示例问题、教师经验 | `lib/seed.js` | **只对空数据库生效** |
| 新接口、新功能 | `server.js` | 重启服务 |
| 模型 key、Supabase 配置 | Render 环境变量 | 保存后自动重启 |

### 三个容易踩的坑

1. **改 `seed.js` 没反应**：种子数据只在数据库为空时生成。已有数据不会被覆盖。
   要让新种子生效，本地删 `data/db.json`，线上删 Supabase 里 `bridge_store` 那一行。
2. **改完 CSS/JS 但线上还是旧的**：浏览器缓存。把 `public/index.html` 里
   `?v=20251205a` 改成新日期，push 上去即可。
3. **别在线上直接改 `data/db.json`**：免费盘重启就没了。接了 Supabase 之后所有写入自动同步，
   改数据请通过网页操作，或者改完远端那一行。

### 想在本地先看效果

```bash
cd qinglan-bridge
node server.js        # 打开 http://localhost:4173
```

本地和线上是同一份代码，本地看着对，push 上去就是对的。

### 让 push 自动触发部署（推荐做一次）

默认情况下 push 到 GitHub 后，Render 不一定会自己重新构建，需要手动点一次部署。
两种方式任选其一：

**方式 A：打开自动部署**

Render 控制台 → 选中 `qinglan-bridge` → Settings → Build & Deploy → Auto-Deploy 选 `Yes`。
之后每次 `git push` 都会自动构建，最省事。

**方式 B：用 Deploy Hook**

Render 控制台 → Settings → Deploy Hook，复制那串 URL，
粘贴到项目根目录的 `deploy-hook.txt`（一行，只放 URL，文件名必须是这个）。
之后双击 `update-online.cmd` 会依次完成：推送 GitHub → 调 hook 触发部署。

不管用哪种，部署完成后线上地址刷新（Ctrl+F5）即可看到新版本。
