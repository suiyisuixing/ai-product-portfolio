# QuantLab 裁判校准

按题号配对 V1 与历史 V2 的 24 条原始首答。两批公开响应日志均逐字节匹配 11 月 27 日的历史日志。人工盲审档案通过首答原文和终止状态匹配出 V1 的 12 条判定（8 通过、4 失败），以首答 SHA-256 固定对应关系。历史 V2 留有规则判分和逐题诊断，目前未找到与首答绑定的独立人工盲审判定，其 12 条标签留空。

| 组别 | 裁判可见信息 |
| --- | --- |
| A 裸评 | 同一条用户问题及历史模型首答 |
| B 锚点裁判 | 同一问题和首答，加冻结的条件与期望结果、六槽 ETF 顺序、原引擎全期／样本内／2025 留出期真值和逐项核查清单 |

两组都看不到人工标签和规则判分。B 的复盘指标来自配对评测中冻结的原引擎输入，计划题使用冻结配置与口径。两组使用同一 DeepSeek 模型和调用参数，逐条交替改变调用先后。仅对 A、B 都返回有效判定且已有人工盲审的共同样本计算统计，报告有效样本数。模型版本不一致时没有可比较的结果。即使以后跑齐 48 次，现有人工标签只支持 V1 的 12 条一致性统计。A 与 B 的差异包含锚点和核查清单的联合效应，不能单独归因到某一项。

```bash
python3 evals/llm-judge-calibration/calibrate.py --output /tmp/mac-upgrade-quantlab-judge-offline
pytest -q evals/llm-judge-calibration/test_kappa.py
```

将有效 DeepSeek 凭据加载进运行进程的 `DEEPSEEK_API_KEY`、`PILOT_API_KEY` 或 `QUANTLAB_API_KEY` 后，可一键跑在线 A/B。该命令请求 24 条首答各两次，并把结果写进指定输出目录。新增人工盲审请单独写 JSON，按 `human_labels.json` 中的 `labels` 行结构填入独立盲审编号、样本 ID、首答哈希和判定，再传入 `--human-labels`。样本 ID 形如 `V2-Q32`。

```bash
python3 evals/llm-judge-calibration/calibrate.py --run --output /tmp/mac-upgrade-quantlab-judge-live
```

Exact Agreement 为 `(TP + TN) / N`。Kappa 为 `(p_o - p_e) / (1 - p_e)`，其中 `p_o` 为实际一致比例，`p_e` 由两边各自的通过／失败边际比例相乘后求和。误放率为 `FP / (FP + TN)`，误杀率为 `FN / (FN + TP)`。CSV 保存精确分数，分母为零时留空。当前 CSV 记录凭据阻塞与首答、人工标签覆盖，供补录后的在线运行替换。
