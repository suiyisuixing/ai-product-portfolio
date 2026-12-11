# Film DB 评分覆盖与双分母对账

全量归档中，**952 / 4,949 部电影有评论记录，覆盖率为 19.24%**。同样是 4,945 条已入库评论，除以全部电影得到 1.00 条/部，除以有评论电影得到 5.19 条/部。3,997 部电影没有评论记录。本次 4,945 条有效评论均有评分，按评论覆盖与按非空评分覆盖的电影数同为 952。

[一页看板 PDF](dashboard.pdf) · [高清 PNG](dashboard.png) · [5 条 DAX 度量](measures.dax) · [对账表](reconciliation.csv) · [双分母 SQL](reconcile.sql)

## Power BI 模型

| 表 | 粒度和字段 |
| --- | --- |
| `DimFilm` | 每部电影一行，`FilmID` 唯一且非空，`ReleaseYear` 可空 |
| `FactReview` | 每条入库评论一行，`ReviewID` 唯一，`FilmID` 非空并引用电影 |

在 Power BI 中将 `DimFilm[FilmID]` 设为一端、`FactReview[FilmID]` 设为多端，激活从电影到评论的单向关系。把 [DAX 文件](measures.dax)中的五个表达式逐条添加为度量。只从电影维表拖发布年份或分组字段作为看板筛选项。这样，同一部电影的多条评论会增加 `COUNTROWS`，但在 `DISTINCTCOUNT(FactReview[FilmID])` 中只算一部。没有评论的电影仍保留在目录分母中。同一数据源的多条记录代表多条已接受的评论表行，数据源保留其原始粒度。

| 度量 | 目录总计 |
| --- | ---: |
| Film Count | 4,949 |
| Reviewed Film Count | 952 |
| Film Review Coverage | 952 ÷ 4,949 = 19.24% |
| Reviews per Catalog Film | 4,945 ÷ 4,949 = 1.00 |
| Reviews per Reviewed Film | 4,945 ÷ 952 = 5.19 |

未知年份组有 42 部电影、0 条评论。该组覆盖率为 0%，每部目录电影评论数为 0，每部有评论电影的评论数为 `BLANK()`。总计在全样本上下文重新计算，不对分组比率取平均。参见 [DISTINCTCOUNT](https://learn.microsoft.com/en-us/dax/distinctcount-function-dax)、[DIVIDE](https://learn.microsoft.com/en-us/dax/divide-function-dax) 和 [Power BI 星型模型](https://learn.microsoft.com/en-us/power-bi/guidance/star-schema)。

## 数据来源与复跑

在隔离的 PostgreSQL 18.6 数据库导入四份全量归档工作簿已有的 CSV 导出，实跑 [Film Database System](https://github.com/suiyisuixing/film-database-system) 的建表、入暂存、入正式表和约束 SQL。用 PostgreSQL 和 Python 各自对发布年份的六个分组及全量计算三项计数、三项比率，**7 个上下文共 42 个值一致**。本仓只发布汇总对账表。完整工作簿和行级导出保存在本地。

| 本次数据指纹 | SHA-256 |
| --- | --- |
| `films.csv` | `902629d156a364ebd9c13264585a3c669d4e874d9d8ee3f0c74079aa8f618421` |
| `review.csv` | `51461f76fca86a36e15ff64f7aa9eb26720ca9dda1c6733838383230b5a4b9e6` |
| Film DB `sql/05_cleaning.sql` | `b80404c8f4a7edc3413cce323c6684b1e97d68d47491fdfec27592d3b1b850ac` |

使用已清洗的 Film DB 数据库复跑。第一、二行的输出也可导入 Power BI，分别改名为 `DimFilm` 和 `FactReview`，将 `film_id`、`review_id`、`release_year` 对应改为 `FilmID`、`ReviewID`、`ReleaseYear`。

```bash
psql -X --csv -c 'SELECT film_id, release_year FROM films ORDER BY film_id' > dim-film.csv
psql -X --csv -c 'SELECT review_id, film_id FROM reviews ORDER BY review_id' > fact-review.csv
psql -X --csv -f reconcile.sql > sql.csv
python verify_reconciliation.py dim-film.csv fact-review.csv sql.csv reconciliation.csv
python -m pytest -q test_reconcile.py
```

无需原始数据也可运行末行测试，核对公开汇总和零分母行为。看板为 Python/ReportLab 输出的静态预览，公式和模型配置供 Power BI Desktop 复建。本次验证包含 PostgreSQL 与 Python 的口径对账，Power BI Desktop 引擎没有运行。

```bash
python render_dashboard.py reconciliation.csv dashboard.pdf
pdftoppm -r 220 -png -singlefile dashboard.pdf dashboard
```
