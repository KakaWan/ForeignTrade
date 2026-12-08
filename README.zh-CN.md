<div align="center">

# ForeignTrade · 外贸助手

**A local-first workspace for foreign trade customer development.**

管理客户与联系人 · 推导/校验邮箱 · 生成 AI 开发信 · 跟踪跟进

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![SQLite](https://img.shields.io/badge/SQLite-3-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Status](https://img.shields.io/badge/status-early%20development-orange)](https://github.com/KakaWan/ForeignTrade)

[English](README.md) · **简体中文**

[功能](#功能) · [界面预览](#界面预览) · [中英文切换](#中英文切换) · [快速开始](#快速开始) · [配置](#配置) · [Roadmap](#roadmap)

</div>

ForeignTrade 是一个本地运行的外贸客户开发辅助工具，把客户企业、联系人、邮箱、开发信和跟进记录放在同一个工作台里。默认使用 SQLite，数据保存在本机，不需要额外的云服务或账号系统。

适合个人外贸业务员、SOHO 和小团队内部使用。当前版本 `0.1.0`，仍在早期迭代，接口和数据结构可能调整。

> **设计边界**：不包含客户数据采集/爬虫，不支持无节制群发垃圾邮件；内置合规限速与发前送达体检保护邮箱信誉；邮箱校验为启发式结果，不保证 100% 确定性。

## 功能

- **客户与联系人管理** — 企业、联系人、多国家、多主营产品/业务、收藏、多关键词分词搜索、服务端排序、批量操作、重复检测、联系人 ↔ 企业双向跳转。
- **邮箱推导与校验** — 按姓名 + 企业域名生成候选邮箱（保守/标准/全面三组格式、自定义与 AI 生成格式）；支持联系人详情页手动新增/设主邮箱/删除及单条在线校验（DNS MX/SPF/DKIM + SMTP RCPT，限速与垃圾陷阱识别）。
- **专业邮件编辑与 AI 开发信** — 支持 **AI 智能生成（6 步递进模板）** 与 **自定义撰写** 双模式；专业邮件客户端排版（桌面/手机实时预览、`multipart/alternative` 纯文本 + 干净 HTML）、全通配符实时预览与发送自动替换、自定义签名管理、模板编辑器与一键存为模板、独立**草稿箱**、多语言输出（与界面语言独立）。
- **合规 SMTP 发信与防封保护** — 支持 Gmail / Outlook / 腾讯 / 阿里 / 网易等企业邮 SMTP 一键直发、测试连接与自测排版；内置 24 小时/每小时配额、最小发信间隔、同收件人冷却期、发前送达健康度体检（占位符/敏感词/短链/外链/退订规范）及发件域名 MX/SPF/DMARC 体检；同时支持「复制并标记已发送」手动发信闭环。
- **Excel 导入导出** — 支持标准企业/员工模板和「外贸企业」模板；「外贸企业」模板可自动解析公共邮箱/联系人，遇到重复企业时按字段合并，单行异常通过 savepoint 隔离不影响其余行。
- **跟进与交互式看板** — 发信后一键按步骤节奏创建跟进提醒、关联企业/联系人、状态筛选与批量操作；仪表盘 KPI、活跃日历、趋势、国家/产品/状态分布与近 30 天生日均支持点击下钻筛选或一键写生日祝福。
- **中英文界面** — 右上角下拉切换中文 / English，选择保存在本地；语言包结构可扩展。
- **本地优先** — SQLite（WAL + 外键约束）本地存储；数据库与设置可打包备份、恢复、上传和下载。

## 界面预览

> 以下截图使用虚构演示数据；功能截图展示英文界面，应用右上角可切换中文。

![仪表盘](docs/images/dashboard-zh-top.png)

| 客户管理 | 联系人 |
|:---:|:---:|
| ![客户管理](docs/images/companies-en-crop.png) | ![联系人](docs/images/people-en-crop.png) |
| 多国家、业务线、邮箱与批量操作 | 邮箱推导、联系状态与开发进度 |

| AI 开发信 | 跟进提醒 |
|:---:|:---:|
| ![AI 开发信](docs/images/letter-en-crop.png) | ![跟进提醒](docs/images/followups-en-crop.png) |
| 6 步流程、模板通配符与实时预览 | 提醒日期、状态与关联客户 |

## 中英文切换

右上角提供语言下拉框，可在 **中文** 与 **English** 之间切换；选择会保存在浏览器本地存储中，刷新后保持。

![语言切换](docs/images/language-switch-crop.png)

语言包位于 `frontend/src/i18n/locales/`：

- `zh-CN.ts` — 中文（源语言）
- `en-US.ts` — English

新增语言只需创建 `locales/<code>.ts`，导出一个 `LanguagePack`，并在 `frontend/src/i18n/index.tsx` 的 `languagePacks` 数组中注册。语言包以中文源字符串为 key，新增语言时可以复制 `en-US.ts` 并替换译文；缺失的键会自动回退到中文。

> 界面语言（中文 / English）与 AI 开发信输出语言（英语、德语、法语、西班牙语、意大利语、葡萄牙语、荷兰语、俄语、日语、中文）是两套独立设置。

## 快速开始

### 环境要求

- Python 3.11+
- Node.js 18+ 与 npm
- Windows 10/11 可直接使用 `.bat` 脚本；macOS / Linux 使用手动命令

### 一键启动（Windows）

```bat
git clone https://github.com/KakaWan/ForeignTrade.git
cd ForeignTrade

cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
if not exist data mkdir data

cd ..\frontend
npm install
cd ..
start.bat
```

打开 <http://localhost:5173>。首次启动会自动执行数据库迁移，并写入默认邮箱格式、6 封开发信模板和产品目录。

> `start.bat` / `stop.bat` 仅精准停止本项目（端口 `8000` / `5173` 及项目目录进程树），不会影响本机其他 Python / Node 项目。

### 手动启动

后端：

```bash
cd backend
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
mkdir -p data                   # Windows: if not exist data mkdir data
cp .env.example .env            # 可选；Windows: copy .env.example .env
python run.py
```

前端（另开终端）：

```bash
cd frontend
npm install
npm run dev
```

| 服务 | 地址 |
| --- | --- |
| 前端 | <http://localhost:5173> |
| 后端 | <http://localhost:8000> |
| API 文档 | <http://localhost:8000/api/docs> |

### 配置 AI

打开「设置 → AI 配置」，选择 Anthropic 或 OpenAI 兼容协议，填写 API Key、API 地址和模型，点击「测试连接」后保存。配置写入 `backend/config.json`，重启后生效。

也可以复制 `backend/.env.example` 为 `backend/.env`。配置优先级：内置默认值 < 系统环境变量 / `.env` < 设置页保存的 `config.json`。

## 配置

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `AI_PROVIDER` | `anthropic` | `anthropic` 或 `openai` |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | 空 | 对应协议的 API Key |
| `ANTHROPIC_BASE_URL` / `OPENAI_BASE_URL` | 官方地址 | 可替换为兼容网关 |
| `DB_ENGINE` / `DB_URL` | `sqlite` / `sqlite+aiosqlite:///./data/foreigntrade.db` | 默认 SQLite |
| `EMAIL_DEDUCE_MODE` | `disabled` | `disabled` / `manual` / `auto` |
| `EMAIL_VERIFY_MODE` | `manual` | `disabled` / `manual` / `auto` |
| `EMAIL_VERIFY_RATE_LIMIT` | `5` | 每分钟最多校验的邮箱数 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` | 空 / `587` | SMTP 发件服务器与授权码（可在设置页一键选用预设并测试） |
| `SMTP_DAILY_LIMIT` / `SMTP_HOURLY_LIMIT` | `30` / `10` | 24 小时与每小时发信上限（防封保护） |
| `SMTP_MIN_INTERVAL_SECONDS` / `SMTP_RECIPIENT_COOLDOWN_HOURS` | `90` / `24` | 连续发信最小间隔（秒）与同收件人防重发冷却期（小时） |
| `SMTP_APPEND_OPT_OUT` | `true` | 是否默认附带合规 B2B 退订提示 |
| `CORS_ORIGINS` | `["http://localhost:3000", "http://localhost:5173"]` | 允许的前端来源（JSON 数组） |
| `BACKUP_ENABLED` | `false` | 是否开启定时备份 |

完整字段见 [`backend/app/core/config.py`](backend/app/core/config.py)，[`backend/.env.example`](backend/.env.example) 提供了一份带注释的模板。

## 技术栈

| 前端 | 后端 | 数据与集成 |
| --- | --- | --- |
| React 18 · TypeScript · Ant Design 5 · Zustand · Vite · Recharts | FastAPI · SQLAlchemy 2.0 (async) · Alembic · Pydantic 2 | SQLite · dnspython · aiosmtplib · openpyxl · Anthropic / OpenAI-compatible APIs |

<details>
<summary><strong>项目结构</strong></summary>

```text
ForeignTrade/
├─ backend/
│  ├─ app/
│  │  ├─ api/          # 企业、员工、邮箱、开发信、设置、备份等路由
│  │  ├─ core/         # 配置、数据库、缓存、路径
│  │  ├─ models/       # SQLAlchemy 模型
│  │  ├─ schemas/      # Pydantic 模式
│  │  ├─ services/     # 邮箱推导/校验、AI、导入导出、去重、备份
│  │  └─ main.py
│  ├─ migrations/      # Alembic 迁移
│  ├─ tests/           # pytest
│  ├─ .env.example
│  ├─ requirements.txt
│  ├─ run.py
│  └─ run_prod.py
├─ frontend/
│  └─ src/
│     ├─ api/ components/ hooks/ pages/ store/ types/ utils/
│     ├─ i18n/         # 语言包与切换逻辑（locales/zh-CN.ts、en-US.ts）
│     └─ App.tsx
├─ build/ForeignTrade.spec
├─ start.bat / stop.bat / build.bat
└─ README.md / README.zh-CN.md
```

</details>

## 数据与备份

- 开发模式下，数据库位于 `backend/data/foreigntrade.db`，备份位于 `backend/data/backups/`。
- 设置页保存的配置位于 `backend/config.json`；备份 `.zip` 包含数据库和该配置，可能含 API Key，请妥善保管。
- 打包版本中，数据库、配置和备份位于可执行文件所在目录。
- `.env`、`config.json`、数据库、备份和 Excel 数据文件已在 `.gitignore` 中忽略。

## Roadmap

- [x] 客户/联系人管理、多关键词搜索、服务端排序与 Excel 导入导出
- [x] 邮箱推导与前端独立手动校验/管理
- [x] 专业邮件编辑器（AI 6 步 + 自定义）、签名定义、模板管理与草稿箱
- [x] 合规 SMTP 发信、发前送达体检与发件域名 SPF/DMARC 体检
- [x] 跟进提醒闭环、交互式下钻仪表盘与备份恢复
- [x] 中英文界面切换与可扩展语言包
- [ ] 更多界面语言（日语、德语等）
- [ ] 后端错误信息双语化
- [ ] 更多自动化测试与 CI

## 说明

- **单用户、本地运行、无登录鉴权**：默认仅监听 `127.0.0.1`，请勿直接暴露到公网。
- **邮箱校验是启发式的**：catch-all、灰名单、25 端口封禁等都会影响结果，不能保证 100% 准确。
- **SMTP 发信与防封建议**：请使用邮箱服务商专用授权码/应用密码，建议先在「设置 → SMTP 发件与防封」完成 SPF/DMARC 域名体检，并按新号每日 15–30 封逐步预热。
- **PostgreSQL**：代码保留配置分支，但依赖中未包含 `asyncpg`；如需使用请自行安装。
- **数据合规**：请确保客户信息来源合法，并遵守目标地区的隐私与反垃圾邮件法规（如 GDPR、CAN-SPAM）。

## 开发与测试

后端测试（先激活 `backend/venv`）：

```bash
cd backend
python -m pytest
```

前端构建：

```bash
cd frontend
npm run build
```

> 后端测试使用独立内存 SQLite 数据库，不会污染本地生产数据。

## 构建可执行版本（Windows）

需要已安装 Node.js，并已创建 `backend/venv`；首次构建会自动安装 PyInstaller。

```bat
build.bat
```

输出位于 `dist/ForeignTrade/`，双击 `run.bat` 启动，访问 <http://127.0.0.1:8000>（前端静态文件由后端提供）。

> `build.bat` 会自动生成脱敏的 `dist/ForeignTrade/config.json.example`，不会把本地含真实密钥的 `config.json` 或 `.env` 打包进分发目录。

## 贡献

欢迎提交 Issue 和 Pull Request。提交前请尽量运行后端测试与前端构建，并在 PR 中说明改动目的和验证方式。

## 许可证

[Apache License 2.0](LICENSE)

---

[English](README.md) · 简体中文
