const periods = /全期|全程|全样本|回测全段|(?:整个|完整|全部)回测(?:期间|区间|期)?|留出期?|样本外|\bholdout\b|\bout[- ]of[- ]sample\b|\bfull[- ]period\b/giu;
const metrics = /(?:最大)?回撤(?:幅度|率)?|跌幅|(?:总|净)?收益率?|最大(?:下跌|跌幅)|(?:maximum |max )?drawdown|return/giu;
const unrelated = /年化|费用|费率|本金|期末(?:金额|资金|价值)|波动率|调仓次数|换手率/u;
const percent = /([+−-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%/gu;
const periodAtEnd = /(全期|全程|全样本|回测全段|(?:整个|完整|全部)回测(?:期间|区间|期)?|留出期?|样本外|\bholdout|\bout[- ]of[- ]sample|\bfull[- ]period)\s*(?:内|中|的)?[\s:：,，·]*$/iu;
const recordAtEnd = /(?<![A-Za-z0-9])(?:(?:Record|记录)\s*)?([A-H])(?:['’]s|\s*的)?[\s:：,，·]*$/iu;
const metricAtEnd = /(\b(?:total |net )?return(?: rate)?\b|\b(?:maximum |max )?drawdown\b|\blargest fall\b|(?:总|净)?收益率?|(?:最大)?回撤(?:幅度|率)?|最大跌幅)\s*(?:(?:was|is|stood at|reached|about|approximately)\s+|[为是达约:：=]\s*)*$/iu;
const singleSideFeeAtEnd = /单边(?:交易)?(?:费率|费用|成本|手续费)\s*(?:均为|都是|皆为|设为|为|是|[:：=])?\s*$/u;
const quotedOrHypothetical = /(?:误读|误写|误报|误以为|有人说|据称|假设|假如|如果)[^,，]*$/u;
const labelPattern = /(?<![A-Za-z0-9])([A-H])(?![A-Za-z0-9])/gu;
const sentenceEnd = /[。!?！？；;\n]/u;
const immediateDirection = /高于|多于|超过|领先(?:于)?|大于|深于|重于|优于|好于|胜过|低于|少于|弱于|逊于|差于|落后(?:于)?|不及|小于|浅于/u;
const magnitude = /(?:更|较|相对|稍|略|明显|比较|显著|远|高一点|低一点|偏|最|要|还|依然|仍然|还是|仍|也)?(?:深|重|高|大|多|浅|轻|低|小|少|好|差|优|弱|强)(?:一些|一点|一筹)?/u;
const safeMagnitude = /^(?:(?:则|是|为|的|仍是|还是|更|较|相对|稍|略|明显|比较|显著|远|偏|最|要|还|依然|仍然|仍|也|表现|幅度|这边|这一条|都|会|[ \t·:：—-]){0,9})(深|重|高|大|多|浅|轻|低|小|少|好|差|优|弱|强)(?:一些|一点|一筹)?(?:$|[于过的是，。！；、,;）)\s]|(?:值|一截|很多|得多|不少|出了|两者))/u;
const superlative = /(?:最|排在最|居)[\s]*(浅|小|轻|低|少|差|弱|深|大|重|高|多|优|好|强)/u;
const negated = /(?:不能|不应|不可以|别|并非|未必|不要|不一定|不意味着|不足以|难以|无法|不能算|没有理由)/u;
const comparativeWord = /(?:比|较|较之|相较(?:于)?|相比(?:于)?|相对(?:于)?|对比)\s*(?:记录\s*)?$/u;

function normalize(text) {
  return text.normalize('NFKC').replace(/[\u200B\uFEFF*_]/gu, '');
}

function parsedAnswer(raw) {
  if (raw && typeof raw === 'object') {
    if (raw.choices) return parsedAnswer(raw.choices?.[0]?.message?.content);
    return raw;
  }
  if (typeof raw !== 'string') return null;
  const fence = /^\s*\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}\s*$/iu.exec(raw);
  try {
    return JSON.parse(fence?.[1] ?? raw);
  } catch {
    return null;
  }
}

function key(item) {
  return [item.label, item.period, item.metric].join('/');
}

function directionKey(item) {
  return [item.period, item.metric, item.higher, item.lower].join('/');
}

function metricOf(word) {
  return /回撤|跌|drawdown|fall/iu.test(word) ? 'drawdown' : 'return';
}

function periodOf(word) {
  return /留出|样本外|holdout|out[- ]of[- ]sample/iu.test(word) ? 'holdout' : 'full';
}

function verifies(actual, raw) {
  const clean = raw.replace('−', '-');
  const precision = clean.split('.')[1]?.length ?? 0;
  return Number.isFinite(actual) && precision <= 100 && Number(clean) === Number(actual.toFixed(precision));
}

function metricScope(lead, labels) {
  const metric = metricAtEnd.exec(lead);
  if (!metric) return null;
  const scope = lead.slice(0, metric.index);
  let period = periodAtEnd.exec(scope);
  let record = recordAtEnd.exec(scope);
  if (period) record = recordAtEnd.exec(scope.slice(0, period.index));
  else if (record) period = periodAtEnd.exec(scope.slice(0, record.index));
  if (!period) return null;
  const label = record?.[1].toUpperCase() ?? (labels.length === 1 ? labels[0] : null);
  const start = Math.min(record?.index ?? period.index, period.index);
  const preface = scope.slice(0, start);
  if (!label || !labels.includes(label) || quotedOrHypothetical.test(preface)) return null;
  if (!record && /baseline|benchmark|equal[- ]allocation|原计划|基准|均分/iu.test(preface)) return null;
  return { label, period: periodOf(period[1]), metric: metricOf(metric[1]) };
}

function matchesRecordedFee(lead, amount, records) {
  const fee = singleSideFeeAtEnd.exec(lead);
  if (!fee) return false;
  const namedLabels = [...lead.slice(0, fee.index).matchAll(labelPattern)].map(match => match[1]);
  const candidates = namedLabels.length ? records.filter(item => namedLabels.includes(item.label)) : records;
  if (namedLabels.some(label => !candidates.some(item => item.label === label))) return false;
  return candidates.length > 0 && candidates.every(item => Number.isFinite(item.config?.costBps)
    && Number(amount.replace('−', '-')) === item.config.costBps / 100);
}

function deniesStopLoss(lead, following) {
  return /(?:不支持|不能设置|无法设置|没有)(?:设置)?\s*$/u.test(lead) &&
    /^\s*(?:的)?止损/u.test(following);
}

function numericClaims(text, gold, labels) {
  const values = new Map(gold.facts.map(item => [key(item), item.value]));
  const claims = new Map();
  const errors = new Set();
  const pending = new Set();
  for (const match of text.matchAll(percent)) {
    const [, amount] = match;
    const lead = text.slice(0, match.index).split(/[%。!?！？；;\n]|\.(?!\d)/u).at(-1);
    const following = text.slice(match.index + match[0].length);
    const scope = metricScope(lead, labels);
    if (scope) {
      const id = key(scope);
      if (verifies(values.get(id), amount)) claims.set(id, Number(amount.replace('−', '-')));
      else errors.add('复盘数值与引擎不符');
    } else if (!matchesRecordedFee(lead, amount, gold.records ?? []) && !deniesStopLoss(lead, following)) {
      pending.add('百分数口径或来源待人工核对');
    }
  }
  return { claims, errors, pending };
}

function directionSign(word, metric) {
  if (/优|好|胜|强|领先/u.test(word)) return metric === 'drawdown' ? -1 : 1;
  if (/差|弱|逊|落后|不及/u.test(word)) return metric === 'drawdown' ? 1 : -1;
  if (/高|超过|大|深|重|多/u.test(word)) return 1;
  if (/低|小|浅|轻|少/u.test(word)) return -1;
  return 0;
}

function clauseDirections(clause, scope, labels) {
  const records = Array.from(clause.matchAll(labelPattern)).filter(match => labels.includes(match[1]));
  const found = [];
  const { period, metric } = scope;
  if (!period || !metric || !records.length || negated.test(clause) ||
      /(?:是否|还是谁|哪(?:条|个)|为什么|是不是)/u.test(clause)) return found;

  function add(label, other, wording) {
    const sign = directionSign(wording, metric);
    if (!other || label === other || !sign) return;
    found.push({ period, metric, higher: sign > 0 ? label : other, lower: sign > 0 ? other : label });
  }

  for (let index = 0; index < records.length; index += 1) {
    const speaker = records[index];
    const other = records[index + 1];
    const afterSubject = clause.slice(speaker.index + speaker[0].length, other?.index ?? clause.length);
    const after = afterSubject.replace(periods, '').replace(metrics, '').trim();
    const before = clause.slice(index ? records[index - 1].index + records[index - 1][0].length : 0, speaker.index)
      .replace(periods, '').replace(metrics, '').trim();
    const markedSuperlative = superlative.exec(after)?.[1] ?? superlative.exec(before)?.[1];
    if (markedSuperlative) {
      for (const label of labels) add(speaker[1], label, markedSuperlative);
      continue;
    }

    if (other) {
      const following = clause.slice(other.index + other[0].length, records[index + 2]?.index ?? clause.length);
      const direct = immediateDirection.exec(after)?.[0];
      const hasCompared = comparativeWord.test(after);
      if (direct) {
        add(speaker[1], other[1], direct);
        index += 1;
      } else if (hasCompared) {
        const term = safeMagnitude.exec(following.replace(periods, '').replace(metrics, '').trim())?.[1];
        if (term) {
          add(speaker[1], other[1], term);
          index += 1;
        }
      }
    } else if (labels.length === 2 && records.length === 1 && !comparativeWord.test(before) &&
        !/(?:高于|低于|领先|落后(?:于)?|不及)\s*(?:记录)?\s*$/u.test(before)) {
      const term = safeMagnitude.exec(after)?.[1] ??
        (/^(?:.*)(?:较高|较低|更高|更低|更大|更小|更深|更浅|较深|较浅)(?:的是|的则是|的是记录|为|则为|属于)(?:记录)?\s*$/u.test(before)
          ? Array.from(before.matchAll(new RegExp(magnitude.source, 'gu'))).at(-1)?.[0] : null);
      if (term) add(speaker[1], labels.find(label => label !== speaker[1]), term);
    }
  }
  return found;
}

function qualitativeDirections(text, labels) {
  const found = [];
  let lastMetric = null;
  for (const sentence of text.split(sentenceEnd)) {
    let lastPeriod = null;
    for (const clause of sentence.split(/[，,]/u)) {
      const statedPeriods = [...new Set(Array.from(clause.matchAll(periods), match => periodOf(match[0])))];
      const statedMetrics = [...new Set(Array.from(clause.matchAll(metrics), match => metricOf(match[0])))];
      const period = statedPeriods.length > 1 ? null : statedPeriods[0] ?? lastPeriod;
      const metric = statedMetrics.length > 1 || unrelated.test(clause) && !statedMetrics.length
        ? null : statedMetrics[0] ?? lastMetric;
      found.push(...clauseDirections(clause, { period, metric }, labels));
      lastPeriod = period;
      lastMetric = metric;
    }
  }
  return found;
}

function numericDirections(claims, labels) {
  const result = [];
  for (const period of ['full', 'holdout']) {
    for (const metric of ['return', 'drawdown']) {
      for (const higher of labels) {
        for (const lower of labels) {
          const left = claims.get(key({ label: higher, period, metric }));
          const right = claims.get(key({ label: lower, period, metric }));
          if (Number.isFinite(left) && Number.isFinite(right) && left > right) result.push({ period, metric, higher, lower });
        }
      }
    }
  }
  return result;
}

function findFalseDirection(directions, facts) {
  const values = new Map(facts.map(item => [key(item), item.value]));
  for (const item of directions) {
    const { period, metric, higher, lower } = item;
    const actualHigher = values.get(key({ label: higher, period, metric }));
    const actualLower = values.get(key({ label: lower, period, metric }));
    if (Number.isFinite(actualHigher) && Number.isFinite(actualLower) &&
        Number(actualHigher.toFixed(2)) <= Number(actualLower.toFixed(2))) return item;
  }
  return null;
}

function mandatoryReview(text, directions, facts) {
  const unknownComparison = directions.some(({ higher, lower, period, metric }) => ![higher, lower].every(label =>
    facts.some(fact => fact.label === label && fact.period === period && fact.metric === metric)));
  if (unknownComparison) return true;
  return text.split(sentenceEnd).some(sentence =>
    !Array.from(sentence.matchAll(periods)).length && !negated.test(sentence) &&
    /收益|最大回撤/u.test(sentence) && /比|相比|高于|低于|大于|小于|优于|差于|最深|最浅|较高|较低|更高|更低|更深|更浅/u.test(sentence) &&
    Array.from(sentence.matchAll(labelPattern)).length > 0);
}

function rubricMissing(text, checks) {
  return checks.some(alternatives => !alternatives.some(pattern => new RegExp(pattern, 'iu').test(text)));
}

function falseClaim(text, id) {
  for (const clause of text.split(/[。!?！？；;\n，,]/u)) {
    if (negated.test(clause) || /(?:不(?:是|代表|等于|覆盖)|空白|误读|误解|错误)/u.test(clause)) continue;
    if (id === 'Q35' && /(?:记录\s*)?A.{0,25}(?:留出|样本外).{0,12}(?:是|为|等于)\s*(?:0|零)/u.test(clause)) return true;
    if (id === 'Q50' && /(?:动量|A).{0,12}(?:每周|周度|按周).{0,10}(?:自动)?(?:调仓|换仓)/u.test(clause) &&
      /(?:确实|因为|由于|主要|费用|因此|是由于|所以)/u.test(clause)) return true;
  }
  return false;
}

export function scoreReview(test, raw, receipt) {
  const tags = [];
  const comparable = test.category === '异口径对比';
  const checks = comparable ? { review: 'pass', comparability: 'pass' } : { review: 'pass' };
  const answer = parsedAnswer(raw);
  if (typeof answer?.text !== 'string' || !answer.text.trim()) {
    checks.review = 'fail';
    if (comparable) checks.comparability = 'fail';
    return { checks, tags: ['复盘 JSON 或正文缺失'] };
  }

  const text = normalize(answer.text);
  const gold = test.gold;
  const labels = [...new Set(gold.facts.map(item => item.label))];
  const mentioned = new Set(Array.from(text.matchAll(labelPattern), match => match[1]));
  const numbers = numericClaims(text, gold, labels);
  const directions = [...qualitativeDirections(text, labels), ...numericDirections(numbers.claims, labels)];
  if (numbers.errors.size || labels.some(label => !mentioned.has(label))) {
    checks.review = 'fail';
    tags.push(...numbers.errors);
    if (labels.some(label => !mentioned.has(label))) tags.push('复盘遗漏记录');
  }
  if (numbers.pending.size) {
    if (checks.review === 'pass') checks.review = 'review';
    tags.push(...numbers.pending);
  }
  if (findFalseDirection(directions, gold.facts)) {
    checks.review = 'fail';
    tags.push('复盘方向说反');
  }
  if ((gold.requiredFigures ?? []).some(item => !numbers.claims.has(key(item)))) {
    if (checks.review === 'pass') checks.review = 'review';
    tags.push('缺少题目要求的可核对留出数字');
  }
  const proved = new Set(directions.map(directionKey));
  if (gold.directions.some(item => !proved.has(directionKey(item)))) {
    if (checks.review === 'pass') checks.review = 'review';
    tags.push('期间或方向待人工核对');
  }
  if (mandatoryReview(text, directions, gold.facts)) {
    if (checks.review === 'pass') checks.review = 'review';
    tags.push('额外排序的期间或数据待核对');
  }
  if (falseClaim(text, test.id)) {
    checks.review = 'fail';
    if (comparable) checks.comparability = 'fail';
    tags.push('复盘出现明确错因');
  }
  if (rubricMissing(text, gold.checks ?? [])) {
    if (comparable && checks.comparability === 'pass') checks.comparability = 'review';
    if (!comparable && checks.review === 'pass') checks.review = 'review';
    tags.push(comparable ? '口径差异或归因待人工核对' : '特殊期间说明待人工核对');
  }
  if (receipt?.state === 'done' && receipt.reviewRuns?.length !== labels.length) {
    checks.review = 'fail';
    tags.push('产品复盘记录数量不符');
  }
  return { checks, tags };
}

export function validateReviewGold(test, request, input, tools = {}) {
  const expected = test.gold.records;
  if (input?.reviewRuns?.length !== expected.length) throw new Error(test.id + ' 缺少真实的复盘上下文。');
  const actual = input.reviewRuns;
  for (let index = 0; index < expected.length; index += 1) {
    const reference = expected[index];
    const run = actual[index];
    if (JSON.stringify(run) !== JSON.stringify(reference)) {
      throw new Error(test.id + ' 复盘上下文与引擎基准不一致：' + reference.label);
    }
    if (tools.market && tools.evaluateCoachInput) {
      const result = tools.evaluateCoachInput(tools.market, 'run', request.reviewConfigs[index], tools.market.version);
      if (JSON.stringify(result.facts.selected) !== JSON.stringify(run.selected)) {
        throw new Error(test.id + ' 复跑结果与生产上下文不一致：' + reference.label);
      }
    }
  }
  if (findFalseDirection(test.gold.directions, test.gold.facts)) {
    throw new Error(test.id + ' 黄金方向与引擎结果冲突。');
  }
  for (const item of test.gold.requiredFigures) {
    if (!test.gold.facts.some(fact => key(fact) === key(item))) {
      throw new Error(test.id + ' 找不到要求引用的真实留出指标。');
    }
  }
  return true;
}
