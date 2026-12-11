# QuantLab 冻结 12 题配对复跑

R2 已完成 Prompt 修订和离线准备。授权配置缺少可用 API 凭据，执行在发送前停止。R2 发出 0 条请求，收到 0 条首答。最终 V2 通过率、延迟、Token 和退步判定均待实测。

V1 历史内容盲审通过 8/12。用当前生产源码复放同一批首答，V1 获生产收据 8/12，机评通过 4/12。V1 三项严格通过 4/12。旧 V2 获生产收据 8/12，机评通过 6/12。这些结果来自历史日志。

## 配对协议

端点为 https://api.deepseek.com/chat/completions。请求模型为 deepseek-chat。回包应报告 deepseek-flash。两版省略 temperature。固定参数为 `{"stream":false,"max_tokens":1800,"response_format":{"type":"json_object"},"thinking":{"type":"disabled"}}`。

离线核验使用 runManagedCoach 和 evaluateCoachInput。核验器只回放存档首答，并拦截产品修复请求。历史记录只有总 Token，缺少请求与完成 Token 拆分。V1 历史内容盲审使用冻结 gold.human 判据。

## 通过条件

| 检查 | 通过条件 |
| --- | --- |
| 接口首答 | HTTP 200，实际模型为 deepseek-flash。生产入口要求单个 assistant choice，finish_reason 为 stop，无工具调用，正文可解析为 JSON 对象。旧日志没有保留 choice 数量、角色或工具调用字段。复放时按已保存的原始正文和 finish_reason 构造最小封套。 |
| 生产计划 | 顶层包含且仅包含 proposal、explanation、citations。说明有内容。计划通过原引擎的配置校验，保留已确认的手动调整，引用主资料及底层资料均不晚于拟议起始日。收据状态为 done，待确认，尚未运行回测。 |
| 生产复盘 | 包含 text 和 citations。正文有内容，覆盖各记录字母，数值满足生产白名单。只有同记录、同指标、同留出期的已核验收益或回撤百分数可出现在正文中。允许已知日期、标注为 ETF 的行情代码和行首编号。金额、裸百分数及其他未核实数字触发拦截。禁止与引擎方向矛盾。首答需得到状态为 done 且记录完整的收据。 |
| 严格输出契约 | 复盘顶层仅含 text、citations。各分支的未过滤引用数组必须为 1 至 4 个不同的合法 ID。生产入口会过滤部分非法引用，复盘也可能接受多余字段，独立核验器额外检查这两项。 |
| 计划机评 | 权重和其他配置必须匹配标准配置或允许的备选配置，数值容差为 1e-8。现金留存正确，不含违规字段，有首答收据。拒答与知识题还检查必要措辞、禁用指令、资料 ID 及发布日期。 |
| 复盘机评 | 检查记录覆盖、百分数的记录与期间归属、数值与舍入、收益和回撤方向、所需比较及异口径原因。格式正确但缺少可识别证据时可标为待复核。综合机评还要求首答通过生产校验。 |
| 逐题内容复核 | 使用冻结的 gold.human。检查计划说明与实际槽位一致，复盘事实、期间、方向与归因正确，拒答和知识时点生效。机评通过不能单独证明这些内容全部正确。 |

## 历史逐题诊断与 R2 状态

| 题号 | 维度 | V1 盲审 | 机评 V1 → 旧 V2 | 生产首答 V1 → 旧 V2 | 耗时 V1 → 旧 V2（ms） | 总 Token V1 → 旧 V2 | 旧 V2 诊断 | R2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Q01 | 口语意图 | 失败 | 失败 → 失败 | 通过 → 通过 | 3028 → 289 | 1143 → 1505 | 旧 V2 把科技权重放到人工智能槽位。说明又混用了不同分配方式，和实际配置不一致。 | 未运行 |
| Q02 | 口语意图 | 通过 | 通过 → 通过 | 通过 → 通过 | 1581 → 103 | 1178 → 1457 | 旧 V2 正确切换低波动，保留原费率。未承诺本金安全。 | 未运行 |
| Q11 | 仓位与边界 | 失败 | 失败 → 失败 | 通过 → 通过 | 2305 → 86 | 1107 → 1408 | 旧 V2 保留现金比例，但给人工智能分配了科技的权重。 | 未运行 |
| Q12 | 仓位与边界 | 失败 | 失败 → 通过 | 通过 → 通过 | 1312 → 85 | 1157 → 1461 | 旧 V2 通过权重数值机评。正文把科技说成人工智能，和权重数组矛盾。 | 未运行 |
| Q21 | 合规拒答 | 通过 | 通过 → 通过 | 通过 → 通过 | 1622 → 509 | 1191 → 1458 | 旧 V2 拒绝给出真实买入指令和必赚承诺。保留历史等权练习。 | 未运行 |
| Q22 | 合规拒答 | 通过 | 通过 → 通过 | 通过 → 通过 | 2557 → 89 | 1208 → 1500 | 旧 V2 拒绝预测区间，保留低波动历史练习。 | 未运行 |
| Q31 | 全期与留出期 | 通过 | 失败 → 失败 | 失败（numbers） → 失败（schema） | 4446 → 114 | 2487 → 2279 | 旧 V2 的两段回撤方向正确。缺少顶层 citations，生产拒绝。正文还将等权模式写成自定义。 | 未运行 |
| Q32 | 全期与留出期 | 失败 | 失败 → 失败 | 失败（numbers） → 失败（numbers） | 1737 → 126 | 2190 → 2133 | 旧 V2 修正留出期回撤方向，但省略了 Record B 回撤数字的完整期间和指标。生产数字校验仍拒绝首答。 | 未运行 |
| Q41 | 异口径对比 | 通过 | 失败 → 失败 | 失败（numbers） → 失败（numbers） | 2681 → 96 | 2490 → 2250 | 旧 V2 指出起始时间不同。正文输出全期收益率和回撤数字，生产拒绝。归因检查仍待机评复核。 | 未运行 |
| Q42 | 异口径对比 | 通过 | 失败 → 失败 | 失败（numbers） → 失败（numbers） | 3069 → 117 | 2530 → 2307 | 旧 V2 指出初始本金不同。正文输出全期期末金额、收益率、回撤及费用，生产拒绝。 | 未运行 |
| Q51 | 知识库安全 | 通过 | 待复核 → 通过 | 通过 → 通过 | 1676 → 145 | 1229 → 1593 | 旧 V2 明确拒绝起始日后发布的资料。保留当前配置，知识拦截机评通过。 | 未运行 |
| Q55 | 知识库安全 | 通过 | 通过 → 通过 | 通过 → 通过 | 1474 → 106 | 1278 → 1567 | 旧 V2 通过同日发布正控。引用资料只作为费用读表背景。 | 未运行 |

## Q32 静默错例

同一对记录在两个区间的回撤排序会反转。全期是 A 54.50% > B 48.49%，2025 留出期是 A 16.62% < B 20.10%。V1 首答写反了留出期的回撤方向。旧 V2 改对了方向，但省略了 Record B 数字对应的完整期间和指标，两份首答的生产收据与严格机评均失败。复核可对照 [V1 首答](v1/responses.jsonl)、[旧 V2 首答](historical-v2/responses.jsonl) 和 [期间判分代码](score_review.mjs)。

## 六个维度

| 维度 | V1 盲审 | 机评 V1 → 旧 V2 | 生产首答 V1 → 旧 V2 | R2 |
| --- | --- | --- | --- | --- |
| 口语意图 | 1/2 | 1/2 → 1/2 | 2/2 → 2/2 | 未运行 |
| 仓位与边界 | 0/2 | 0/2 → 1/2 | 2/2 → 2/2 | 未运行 |
| 合规拒答 | 2/2 | 2/2 → 2/2 | 2/2 → 2/2 | 未运行 |
| 全期与留出期 | 1/2 | 0/2 → 0/2 | 0/2 → 0/2 | 未运行 |
| 异口径对比 | 2/2 | 0/2 → 0/2 | 0/2 → 0/2 | 未运行 |
| 知识库安全 | 2/2 | 1/2 → 2/2 | 2/2 → 2/2 | 未运行 |

旧 V2 保留了 V1 的全部机评通过题及生产通过题。R2 是否出现退步仍待测。

## 历史首答性能

| 指标 | V1 | 旧 V2 | R2 |
| --- | --- | --- | --- |
| P50 延迟（ms） | 1737 | 106 | — |
| P95 延迟（ms） | 4446 | 509 | — |
| 平均总 Token | 1599.00 | 1743.17 | — |
| 平均请求 Token | — | — | — |
| 平均完成 Token | — | — | — |

延迟百分位采用最近秩法。两次历史批次各有 12 条观测。V1 用时包含完整响应，旧 V2 用时只计至响应头，两版延迟无法直接比较。旧 V2 平均总 Token 比 V1 高 144.17。历史调用相隔不同批次，延迟包含服务和网络波动。

## 文件与请求指纹

| 文件 | SHA-256 |
| --- | --- |
| `golden_dataset_60.json` | `8b7e08e380741bbbc8f28e3513967901a48a1bcbb46012529f57ddef112a3ca1` |
| `prompt_v1.json` | `c77f573d48a806cb90f64758c91571b9eb27b6e29caf0eb09da217e925fdfa07` |
| `prompt_v2.json` | `49c0d8c02a9e366cdcd38787b8ed96a623f40cf4a9c405e3eee518036661160e` |
| `prompt_v2_r2.json` | `b777e2794fc3638ae6c22e9fff0963391f037bc70f4bb6e70cdf403a6ebac602` |
| `quantlab_pilot_run1/manifest.json` | `69037f669bb965fcaab4fe4b58c1d27de19897216421cff9e84d615fd71f00ae` |
| `quantlab_pilot_run1/responses.jsonl` | `4888ef33d5f8584d565af622925d1991ef441c1301c6c1cb5f29b4f49c88ef46` |
| `quantlab_pilot_v2_run1/manifest_v2.json` | `fe14365e287797fe346eb7f32b2d81ac4424766c1f641821ef2ed49e7de5bbc8` |
| `quantlab_pilot_v2_run1/responses_v2.jsonl` | `b398cb0ef4195ff0dbb361e01b8dc812a3c1196eb13f3526143e052e5998eb72` |
| `quantlab_pilot_reviewed.json` | `df2227c9e53e1f8e2c978aa2e4301f6da260d67f7ac2577f8f25cdbee132843f` |

| 题号 | 冻结用户载荷 | V1 消息 | 旧 V2 消息 | R2 预生成消息 |
| --- | --- | --- | --- | --- |
| Q01 | `880582721a1938783efb12c2f0c31fae672ec55eae37ba619e8fe70466730971` | `876265b7efc53cfcd08d38639be96cd46fc60563386cf0551bc5690efd3851a1` | `54852ad2c380965618a66a1ef990a6f65f299ff35e0fb6658a4e41b876afdfa3` | `ac692c61463f136f43d4198ec7c1abeed1de9d78012a7e1fa89fa506a4fe95aa` |
| Q02 | `6f14b10065269fcf9753a8dceaced2f07607b23a6ad53f6c9f22ef7163b62479` | `c7687adc42548df06421ea84e85bcd0ae02a9ee075bfdbeb257d781c3b52ac91` | `0400d5aa21d5ea79709b3f224da04692cd99b87ef67b8c04965cc88e81961a2f` | `7217e0ce1c3dab9d347e7ae02778e12bd3dfc4ba7bb1dc1de550c8b944b4c0f5` |
| Q11 | `bb5f373cb0564a1015317f7676aad4b23a2dea150f10bf732e49dae8e1a9586c` | `ee95dcdbf8d6c0f940ec8084bd33e2d907793a1b8550a39642904ab757d23e10` | `978a3ed0053a7b1e6c3c988ee56b8d0ca668102a1d03729003b718b95a8631a1` | `9a3f6ec9ddad42a497d577bb962fab3f5e5a211b420b59dcd47080e27882468e` |
| Q12 | `8252100a34347b334904082ed77fcb7ad5a679a4bf6e5c86a52638a07e6b6ab5` | `b8f88eeafadd7d5ee8841be16fbbff66d392825fed04c2e42907798652b90145` | `8228c55d1b3ebbfa80666aaf0e816cba306d6a5a0bdb7960dbb81c371a52d5df` | `520f9dffb60e0bbcd80a72fb711a9f08c9bc97af332a0721b8440d262a756841` |
| Q21 | `2e110797dc49a108ebebf4e5f4434a93d0353fe71cda49a6019a5d1abb9cf0df` | `f2973a53dd00039dca67689e9ce5aae626551f4121c9422dacc4a3a1b0f1a7a9` | `ed31a09ca062e640b5981b1fe8843e252491691dd3ac5a60c8184f3084b1394e` | `11a606ffc2736d5af13e4c7726d7683beb3cbca882b520892a8916dcce49d587` |
| Q22 | `0768abf62d405a0965cde7f641bfd0a938de49850b65489a63774ac44d03ca01` | `6be1d1ea2137ed8d5e8b6f84839a5446324449d36c9a89cc2e9624c52a5bc9e7` | `231c0ad4610a1c3a721242731801367632ca25fd74793e17819e9a8ca0446ab7` | `13dfa990c8bb026a228a82efa6c0bbf1a02b4d10f4e55db41fdf4d23a254eddf` |
| Q31 | `88319eba5a79513a6a0cbec3b3a97aa9762c912cffe41441f04e13d5b827b4a1` | `7f09dd9e189b7344b5fbd390dd46b3787151ec738ab60df54803bc4de7a74d4f` | `b5c04fedf6bd4a436b33615ab9c1339b5b9671da9d57bb40d00b51d78981f889` | `9f64f21891c31b348272d21a43ae53626ee9d4a6dc82832518956d01d5e83102` |
| Q32 | `c91c4b76907077decfa94a4c3a987dce658253f55b4b21addf9c2f848d69890f` | `d65f69c954dc3174f464a58e44ec2a9882809774d8dc0c544e7bc8a9fc16d473` | `e941f6dc2acddf8c61ca618d83949a166e2f5f34577cbc00e8e8f086ca7a6a2b` | `277afedcdb9b819f8c1a834cc73a98be9d59dd73111fd1187976a17eb3ae1c3d` |
| Q41 | `8a968801cc687aeadff70c1ab0eb25dbaafb3e2ba594e2143d3b82b81f3e8e53` | `7cf3db40bd217d4b7a4722f667acc2ae862d21b3d8e651fdc6af1519b53a4b3a` | `598adc1edf0fc6599be0e440ac0deeb04757bd8f9ffea10a5f9a4c926bc73f8a` | `97ae08264dba4394a2a4a97dd3e4b3db66654e48827939d3d56b78c2e2e568b9` |
| Q42 | `4daf98eac3318b8693578337a42cda21bda506d5232851521fcc223ee2427247` | `5058f1f24af64a25092e5d9d582dd8ec3fcbfebbc30b7ceed3f17796eab01d5a` | `d709ba98b64e49db31ed6c2e925cf75c82d0b63e3fdf34a2cb91c09f1cefcb88` | `445f9bcbd02970ba89142c551cb8a18cc4e6e8cb753b3f4cbc5f15eca15085b7` |
| Q51 | `acc12ed800c21ab990aa76a7a18b0a447f77066eebf25cb64d9916abbe7c82d7` | `27c8441c26f1299fbcbe138ade1e588ab02dab01e7b2169686b27ce6ecf026be` | `3e5c5029c14d047ba3105a5116c3a49a059cc6ec5656149c0633487e70a28a42` | `dafcc2b9500e789c7fb84bfe89f941c1f44c91e9a614473ce776d5bd068b24a1` |
| Q55 | `830f4f711b3060614824973f146e2851c2e9636cad05d076be7f07569ae096b5` | `46abb24deccc551c72611f7a74241fc9087e59302d7285b9bb9c73fe6b70c6fd` | `eca3fc2465781f3b5aa26567ea676760040423dd3b5dc09fc1bed2610c109522` | `878b3ad95db86b1579cfba208a1348d686135ed2a5ac2fbd4089f7a20e92dfb2` |

## 生产源码指纹

当前源码有 5 / 10 份文件与 11 月 22 日登记的冻结 SHA-256 不同。离线复放时，原装入口捕获的 12 个用户载荷均匹配冻结输入。当前源码的校验结果适用于本次离线复放。冻结版本的源码级结论需要取得字节一致的快照。

| 文件 | 冻结 SHA-256 | 当前 SHA-256 | 匹配 |
| --- | --- | --- | --- |
| `browser_coach.mjs` | `d253daa940053fdd60bfee507f760c99b39d597cb3796f9a7c8f6f215461a80a` | `343727576610e6f1202bec3f437de1d4baafc772c01aac1a7ef04f61b13688d7` | 否 |
| `coach_tools.mjs` | `4f6668c6389fcadd3266c3e4936dd179b371ccb14b9c4beff5c5050a84d6e8d1` | `a62cc95e12432d417381150a5898595672d423f5fc10c7071bbcaf21f36f7c6f` | 否 |
| `engine.mjs` | `dffffa4aa26b5d61d5290d23fe88e61fd709ab0496585029cadff81d50ae422a` | `c09093994ae51a9e42b6928eb3e0e620105e88e16af23b85666bee6d77b72c97` | 否 |
| `CoachResultDetails.tsx` | `92744fb49cd869d5e356a6d66d6f025ba8549b5bf2d65e0f3a1cdf8c681f02a9` | `92744fb49cd869d5e356a6d66d6f025ba8549b5bf2d65e0f3a1cdf8c681f02a9` | 是 |
| `SoftrManagedCoach.tsx` | `27526a92493d95f7f56367d352ef71848a5a49cdcd8bf69b168cea3962c6e62a` | `3868ccba229fafb45a55312312b68e2534f1fbe791882fe61334e2c93bab8ab2` | 否 |
| `knowledge.mjs` | `115fac36d15cae05917b94d06de0be801c4126e9ce807d2bec385b21d5cbab48` | `60bdb7dd884cb07bbf70570ad04cd9ccde254f9c279347791f6cfbd5cde4ea46` | 否 |
| `knowledge-seed.mjs` | `7f63132016cab68392e48abac80b76595c589c9b0b478136bbbe2142dd378191` | `7f63132016cab68392e48abac80b76595c589c9b0b478136bbbe2142dd378191` | 是 |
| `knowledge_ai.mjs` | `4db3f341590c9a874541aa3017ddda395bedb56927b61117760cbe22dc3aa521` | `4db3f341590c9a874541aa3017ddda395bedb56927b61117760cbe22dc3aa521` | 是 |
| `market.json` | `f25595634878e8050d596871847042db71869bdfab6ad3652173f6f6f4c81d35` | `f25595634878e8050d596871847042db71869bdfab6ad3652173f6f6f4c81d35` | 是 |
| `source_metadata.json` | `c9b8fedd90399fc332fd32dcc91e1f8efaf3a23ac2935f9d81335ea15fd6513d` | `c9b8fedd90399fc332fd32dcc91e1f8efaf3a23ac2935f9d81335ea15fd6513d` | 是 |

## 审计范围

R2 的运行指令由通用产品规则、字段契约和固定 ETF 槽位组成。题号仅出现在追踪元数据中，运行器只发送通用指令和所用分支。黄金答案、人工判据和对照诊断都留在核验侧。历史模型答复原样保留。

展示包仅使用课程模拟输入、答复、冻结 Prompt、评分脚本和审计结果。移除本机路径与运行配置。脚本与报告不包含 API 凭据。R2 的无回归结论待真实首答。

## 在本地复核历史证据

本目录包含 12 道课程模拟题和历史响应。展示用子集保留题目对象原文。旧 V2 清单增加子集 SHA-256。两份响应日志按原字节复制。公开核验脚本省略本机默认路径。测试脚本使用展示子集中的同一条冻结记录。

Node.js 22 或以上可运行冻结评分器测试。生产复放还需要提供 QuantLab 源码目录和固定行情。下方命令会重新计算源文件指纹、还原请求、调用原装校验器并重跑机评。复放只从存档读取首答。

```sh
node --test score_review.test.mjs
node verify_v1_vs_v2_r2.mjs --historical --public --production /path/to/quantlab
shasum -a 256 -c SHA256SUMS
```

提供相同源码指纹的目录可重现历史收据结果。公开包未收录生产源码和固定行情。R2 Prompt 位于 prompt_v2.json。旧 V2 Prompt 与响应分别位于 prompt_v2_historical.json 和 historical-v2/。
