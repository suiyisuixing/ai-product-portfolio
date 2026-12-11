# ServeTrace 与 ClassNote AI 源码切片

从作品集根目录运行。样例与测试只依赖 Python 标准库。

```bash
python3 -m unittest discover -s code-samples -p 'test_*.py' -v
```

| 文件 | 可核查行为 | 源码出处 |
| --- | --- | --- |
| [rate_limit.py](servetrace/rate_limit.py) | 按调用方维护时间队列，窗口内达到上限后返回剩余额度与等待时长。切片保留进程内算法，Redis、HTTP 429 和响应头由原项目集成测试覆盖。 | [ServeTrace · app/rate_limit.py](https://github.com/suiyisuixing/ServeTrace/blob/c8677c35421e3dc4132aa53907c38438834ddede/app/rate_limit.py) · [原 HTTP 测试](https://github.com/suiyisuixing/ServeTrace/blob/c8677c35421e3dc4132aa53907c38438834ddede/tests/test_rate_limit.py) |
| [audio_streaming.py](classnote/audio_streaming.py) | 先追加 PCM，再生成带时标的 WAV 分片。恢复从已提交字节数开始补出尾段。 | [ClassNote · core/audio_streaming.py](https://github.com/suiyisuixing/classnote-ai/blob/830a7028bf83495787cd384fc55656c40e01ce6d/core/audio_streaming.py) · [原音频测试](https://github.com/suiyisuixing/classnote-ai/blob/830a7028bf83495787cd384fc55656c40e01ce6d/tests/test_realtime_engine.py) |
| [note_links.py](classnote/note_links.py) | 用 bytearray 标记代码区。每个掩码元素对应原文中的一个 Python 字符位置，替换目标时保留标题、标签与正文。 | [ClassNote · services/note_links.py](https://github.com/suiyisuixing/classnote-ai/blob/830a7028bf83495787cd384fc55656c40e01ce6d/services/note_links.py) · [原链接测试](https://github.com/suiyisuixing/classnote-ai/blob/830a7028bf83495787cd384fc55656c40e01ce6d/tests/test_workspace_storage.py) |
| [scope.py](classnote/scope.py) | 读取课程、索引版本、代数和所选资料哈希形成范围签名。原调用链在生成前捕获签名，在交付结果前重新核对，写入时在事务内再次检查并校验回答自带的范围签名。 | [ClassNote · services/knowledge/scope.py](https://github.com/suiyisuixing/classnote-ai/blob/830a7028bf83495787cd384fc55656c40e01ce6d/services/knowledge/scope.py) · [保存调用链](https://github.com/suiyisuixing/classnote-ai/blob/830a7028bf83495787cd384fc55656c40e01ce6d/application/workspace_sources.py#L453-L490) · [写入事务](https://github.com/suiyisuixing/classnote-ai/blob/830a7028bf83495787cd384fc55656c40e01ce6d/application/knowledge_workspace_service.py#L409-L420) |

音频和链接模块直接取自上表的提交。限流切片保留时间队列所需的类和导入。范围切片把项目里的取消异常定义放在同一文件，以便独立运行。[切片测试](test_code_samples.py) 用固定时钟、合成 PCM、Markdown 示例和内存 SQLite 核对算法行为。[ClassNote AI MIT 许可证](classnote/LICENSE)
