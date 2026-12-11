# 魏宇 · AI 产品与数据策略作品集

西交利物浦大学 · 数据科学与大数据技术本科（全英文授课 · 2028 届）

**一周内可到岗，可连续实习至少 3 个月（寒假每周 5 天线下全勤，学期中每周 3 天线下 + 远程协同）**

[**四页作品集 PDF**](portfolio/yu-wei-portfolio.pdf) · [在线图文案例](portfolio/yu-wei-portfolio.source.md) · [QuantLab 免登录交互演示](https://edmund45501.softr.app/about?try=1&lang=zh) · [**全线产品需求文档（PRD 目录）**](prds/README.md)

## 10 秒代码级验货直达栏

| 模块 | 可核验入口 |
| --- | --- |
| ProofVault | [v1.1.2 发布记录](https://github.com/suiyisuixing/ProofVault/releases/tag/v1.1.2) · [FastMCP 三个只读工具](https://github.com/suiyisuixing/ProofVault/blob/39483290396b955dfe4bfa192fa6a6b297ae635d/mcp_agent/mcp_server.py) · [LangGraph 条件分流](https://github.com/suiyisuixing/ProofVault/blob/39483290396b955dfe4bfa192fa6a6b297ae635d/mcp_agent/langgraph_workflow.py) · [14 项测试](https://github.com/suiyisuixing/ProofVault/blob/39483290396b955dfe4bfa192fa6a6b297ae635d/mcp_agent/test_mcp_langgraph.py) |
| QuantLab | [Q32 期间口径错例](evals/quantlab-12case-paired/README.md#q32-静默错例) · [score.mjs](evals/quantlab-12case-paired/score.mjs) · [LLM-as-Judge 校准代码与状态](evals/llm-judge-calibration/) |
| Film DB | [19.2% 双分母 SQL](https://github.com/suiyisuixing/film-database-system/blob/main/sql/09_validation_checks.sql) · [DAX 度量、对账与看板](powerbi-dax-governance/) |
| 源码抽样 | [ServeTrace 限流、ClassNote AI 录音与索引源码](code-samples/) · [Dify / RAGFlow / WrenAI 补丁目录说明](oss-patches/) |

## 核心项目与数据案例

| 案例入口 | 项目定位与本人职责 | 核心问题判断与验证结果 | 规格 / 源码 |
| --- | --- | --- | --- |
| **[01 · QuantLab](cases/quantlab.md)** | 7 人课程团队（2026.09 至今）<br>负责回测引擎、AI 教练流程、评测集与交互改版 | 将大模型策划解读与 **1,211 交易日确定性引擎**解耦；排查留出期（`17.86% < 20.10%`）与全期顶表（`48.87% > 48.49%`）回撤排序反转断层；构建 **60 题评测集**并抽样盲审 12 道首答（V1 内容盲审 **8/12**；历史 V1、旧 V2 严格机评 **4/12 → 6/12**）；落地 10 位组外试用者 4 项交互改进。 | [QuantLab PRD](prds/quantlab-prd.md) |
| **[02 · ClassNote AI](cases/classnote-ai.md)** | 个人桌面产品（2026.05 – 2026.11）<br>macOS DMG 安装版实测交付 | 面向全英课堂弱网与切屏割裂，设计本地 `faster-whisper` 5 档模型实验室（默认零上传）；复盘缺模型致无字幕故障后确立**核心录音优先原则**，上线课前预检、三状态独立提示与先录后转；中断续录找回 **76.8 分钟**有效课堂音频。 | [ClassNote PRD](prds/classnote-ai-prd.md) |
| **[03 · AppliedAI & ServeTrace](cases/appliedai-platform.md)** | 个人 AI 平台原型（2026.11）<br>权限问答、工具契约与调用网关 | 选定**检索层前置 ACL**，双检索后端（FTS5 + Chroma）均通过 9 组同题双身份正反对照（未授权 `0/9`、授权 `9/9`），接入本地 Qwen3.5-27B 跑通引用溯源与拒答；真实模型沙箱通过 **10/10 路由与 2/2 跨步传值**；自建网关落地 `HTTP 429` 限流与 `request_id` 耗时拆分。 | [AppliedAI PRD](prds/appliedai-servetrace-prd.md) |
| **[04 · 数据策略与 SQL 治理](cases/data-analysis.md)** | 个人分析与数据治理实践<br>阈值损益敏感性与 3NF 清洗核验 | 剔除银行外呼事后泄漏字段 `duration`（留出集 `ROC-AUC 0.770`），测算 9 组成本/价值比下的阈值净值翻转点与固定坐席 **Top-100 排序（81.0% 命中，6.6x Lift）**；PostgreSQL 清洗入库 **38,006 行**、隔离 99 条异常外键，拆分稀疏评分双分母并沉淀 12 条核验 SQL。 | [Film DB 源码](https://github.com/suiyisuixing/film-database-system) |
| **[05 · 百万级评论聚合与耗时剖析](cases/bigdata-hdfs-spark.md)** | 4 人小组项目（2026.10 – 2026.11）<br>集群部署、网络排障与报告主笔 | 4 台异构节点部署 HDFS + Spark Standalone 聚合 **462.46 万条** Parquet 评论，双环境 6 轮 54 类计数 CSV 与基准 SQL 逐字节一致；排查防火墙端口拦截，剖析双去重三路 `Expand` 与无线高延迟下 Stage 2 Shuffle 耗时放大（`2.19s → 17.91s`）。 | [案例与阶段数据](cases/bigdata-hdfs-spark.md) |

## English Overview (For Global / MNC Reviewers)

**Yu Wei (魏宇)** · BEng in Data Science and Big Data Technology, Xi'an Jiaotong-Liverpool University (English-taught, Class of 2028). Available within one week for at least three months, with five on-site days per week during winter break and three on-site days plus remote collaboration during term.

- **QuantLab ([Case 01](cases/quantlab.md) · [Live Demo](https://edmund45501.softr.app/about?try=1&lang=en))**: Decoupled LLM JSON plan drafting from a deterministic 1,211-day ETF backtest engine (`5 bps` fees). Built a **60-case evaluation benchmark** (`score.mjs`), ran 12-case paired first-answer evaluations (**4/12 → 6/12 strict passes** for historical V1 and V2; **8/12 receipts** each), and shipped 4 UX improvements driven by 10 external testers.
- **AppliedAI & ServeTrace ([Case 03](cases/appliedai-platform.md))**: Implemented pre-retrieval ACL isolation across SQLite FTS5 & Chroma (`0/9` unauthorized leakage, `9/9` authorized recall), JSON Schema tool-calling contracts (**10/10 single-step routing, 2/2 two-step value passing** on live `deepseek-chat`), and an OpenAI-compatible FastAPI/Redis gateway (`HTTP 429` + `Retry-After`, prompt-redacted telemetry).
- **ClassNote AI ([Case 02](cases/classnote-ai.md))**: Shipped an installable local-first **macOS DMG** bilingual lecture workbench (`faster-whisper`), decoupling audio recording from ASR/translation failures with pre-flight model checks and recovering **76.8 minutes** of interrupted lecture audio.
- **Analytics & SQL Governance ([Case 04](cases/data-analysis.md))**: Leakage-free outbound targeting threshold & Top-K capacity analysis (`81.0%` precision@100, `6.6x Lift`) and PostgreSQL 3NF dirty-data quarantine (`38,006` clean rows, `99` quarantined rows, 12 validation SQL scripts).

更新于 2026 年 12 月 11 日
