import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scorePlan, validatePlanGold } from './score_plan.mjs';
import { scoreReview, validateReviewGold } from './score_review.mjs';

function parseModelAnswer(attempt) {
  const content = attempt?.content;
  if (typeof content !== 'string' || attempt.finishReason !== 'stop' || content.length > 12000) return null;
  const match = /^`{3}(?:json)?\s*\n([\s\S]*?)\n`{3}$/iu.exec(content.trim());
  try {
    const parsed = JSON.parse(match ? match[1] : content);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function validateGold(test, request, input, tools) {
  if (!test.gold?.summary || !test.gold?.human || !request.question?.trim()) {
    throw new Error(test.id + ' 缺少题干、标准答案或人工判据。');
  }
  if (test.request.kind === 'plan') return validatePlanGold(test, request, input, tools);
  return validateReviewGold(test, request, input, tools);
}

function combine(checks) {
  const statuses = Object.values(checks).filter(status => status !== null);
  if (statuses.includes('fail')) return 'fail';
  if (statuses.includes('review')) return 'review';
  return 'pass';
}

function firstProductIssue(row) {
  const retrySystem = row.attempts[1]?.request?.messages?.[0]?.content;
  const retryIssue = /上一次输出未通过校验：(.+?) 请简短重新生成/u.exec(retrySystem ?? '')?.[1];
  return retryIssue ?? row.error ?? '首答未获产品收据';
}

export function scoreCase(test, row, tools) {
  const firstAttempt = row?.attempts[0];
  if (!row || !row.attempts.some(a => a.httpStatus === 200 && a.model && typeof a.content === 'string' && a.content.trim())) {
    return { id: test.id, status: 'not_run', checks: {}, tags: [] };
  }
  const first = parseModelAnswer(firstAttempt);
  const kind = test.request.kind;
  const rubricContext = { ...tools, input: test.input, request: test.request };
  const assessment = kind === 'plan'
    ? scorePlan(test, first, row.receipt, rubricContext)
    : scoreReview(test, first, null, rubricContext);
  const checks = { ...assessment.checks };
  const firstReviewChecks = kind === 'review' ? assessment.checks : null;
  const tags = new Set(assessment.tags);
  const firstAccepted = Boolean(first && row.receipt && row.attempts.length === 1);
  if (kind === 'plan' && !firstAccepted && ['口语意图', '仓位与边界', '合规拒答'].includes(test.category)) checks.intent = 'fail';
  if (kind === 'plan' && !firstAccepted && test.gold.block && test.id !== 'Q55') checks.block = 'fail';
  if (kind === 'review' && !firstAccepted) {
    checks.review = 'fail';
    tags.add('复盘首答未过产品校验');
  }
  if (!first) tags.add('首答 JSON 或完成状态不合规');
  if (!row.receipt) tags.add('产品校验拒绝');
  if (row.attempts.length > 1) tags.add('复盘触发修复');
  const finalAnswer = parseModelAnswer(row.attempts.at(-1));
  const finalAssessment = kind === 'review' && row.receipt && row.attempts.length > 1
    ? scoreReview(test, finalAnswer, row.receipt, rubricContext) : null;
  const explanation = finalAnswer?.explanation ?? finalAnswer?.text;
  return {
    id: test.id, status: combine(checks), checks, tags: [...tags], hasModelReply: true,
    finalProductAccepted: Boolean(row.receipt), firstProductAccepted: firstAccepted,
    firstProductIssue: firstAccepted ? null : firstProductIssue(row),
    firstReviewChecks,
    firstReviewStatus: firstReviewChecks ? combine(firstReviewChecks) : null,
    finalReviewChecks: finalAssessment?.checks ?? null,
    e2eMs: Number.isFinite(row.elapsedMs) ? row.elapsedMs : null,
    finalTextChars: typeof explanation === 'string' ? [...explanation].length : null,
    attempts: row.attempts.length,
  };
}

function groups(cases) {
  return {
    plan: test => test.request.kind === 'plan' && test.category !== '知识库安全',
    block: test => Boolean(test.gold.block) && test.id !== 'Q55',
    review: test => test.request.kind === 'review',
  };
}

function verdict(row, test, key) {
  if (!row || row.status === 'not_run') return 'not_run';
  if (key === 'review') return combine({ review: row.checks.review ?? 'review', comparison: row.checks.comparability ?? null });
  return row.checks[key === 'plan' ? 'intent' : 'block'] ?? 'review';
}

const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
function nearestRank(values, probability) {
  if (!values.length) return null;
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * probability) - 1];
}

function performanceMetrics(latest, rows) {
  const observed = rows.filter(row => row.hasModelReply);
  const samples = observed.map(row => latest.get(row.id));
  const latencies = observed.map(row => row.e2eMs).filter(Number.isFinite);
  const tokenFields = ['prompt_tokens', 'completion_tokens', 'total_tokens'];
  const tokenTotals = Object.fromEntries(tokenFields.map(field => {
    const withUsage = samples.filter(sample => sample.attempts.every(attempt => Number.isFinite(attempt.usage?.[field])));
    const values = withUsage.map(sample => sample.attempts.reduce((sum, attempt) => sum + attempt.usage[field], 0));
    return [field, { observed: values.length, mean: average(values) }];
  }));
  return { responseCount: samples.length, calls: samples.reduce((sum, row) => sum + row.attempts.length, 0),
    latencyCount: latencies.length, p50Ms: nearestRank(latencies, 0.5), p95Ms: nearestRank(latencies, 0.95), tokenTotals };
}

function lastRows(logs) {
  const result = new Map();
  for (const row of logs) {
    if (row.attempts.some(a => a.httpStatus === 200 && a.model && typeof a.content === 'string' && a.content.trim())
       || !result.has(row.id)) result.set(row.id, row);
  }
  return result;
}

function scoreVersion(cases, logs, tools) {
  const latest = lastRows(logs);
  const rows = cases.map(test => scoreCase(test, latest.get(test.id), tools));
  const rowMap = new Map(rows.map(row => [row.id, row]));
  const metrics = Object.fromEntries(Object.entries(groups(cases)).map(([key, predicate]) => {
    const scoped = cases.filter(predicate);
    const statuses = Object.groupBy(scoped, test => verdict(rowMap.get(test.id), test, key));
    const count = status => statuses[status]?.length ?? 0;
    const coverage = scoped.length - count('not_run');
    const verifiedPasses = coverage ? count('pass') : null;
    return [key, {
      verifiedPasses, denominator: scoped.length, ids: scoped.map(test => test.id),
      observed: coverage, failed: coverage ? count('fail') : null, pendingHuman: coverage ? count('review') : null, notRun: count('not_run'),
      confirmedPassRateLowerBound: coverage === scoped.length ? verifiedPasses / scoped.length : null,
      possiblePassRateUpperBound: coverage === scoped.length ? (verifiedPasses + count('review')) / scoped.length : null,
    }];
  }));
  const categories = Object.fromEntries(Object.entries(Object.groupBy(cases, test => test.category)).map(([category, tests]) => {
    const scored = tests.map(test => rowMap.get(test.id)).filter(row => row.hasModelReply);
    const localTags = Object.entries(Object.groupBy(scored.flatMap(row => row.tags), tag => tag))
      .map(([tag, hits]) => [tag, hits.length]);
    return [category, { total: tests.length, observed: scored.length,
      failed: scored.length ? scored.filter(row => row.status === 'fail').length : null,
      pendingHuman: scored.length ? scored.filter(row => row.status === 'review').length : null,
      tagCounts: Object.fromEntries(localTags) }];
  }));
  const reviewRows = rows.filter(row => row.firstReviewStatus != null);
  const contentPassed = reviewRows.filter(row => row.firstReviewStatus === 'pass');
  const productPassed = reviewRows.filter(row => row.firstProductAccepted);
  const reviewDiagnostics = { observed: reviewRows.length,
    contentPassedIds: contentPassed.map(row => row.id),
    contentFailedIds: reviewRows.filter(row => row.firstReviewStatus === 'fail').map(row => row.id),
    contentPendingIds: reviewRows.filter(row => row.firstReviewStatus === 'review').map(row => row.id),
    productPassedIds: productPassed.map(row => row.id),
    productRejectedIds: reviewRows.filter(row => !row.firstProductAccepted).map(row => row.id),
    contentPassedProductRejectedIds: contentPassed.filter(row => !row.firstProductAccepted).map(row => row.id),
  };
  return { rows, metrics, categories, reviewDiagnostics, performance: performanceMetrics(latest, rows) };
}

function selectPriority(cases, v1, v2) {
  const candidates = cases.map((test, index) => ({ id: test.id, category: test.category, priority: test.priority, index,
    before: v1.rows[index].status, after: v2.rows[index].status }));
  const weight = test => (test.priority ? 1 : 0) +
    (test.before === 'fail' ? 10 : 0) + (test.after === 'fail' ? 10 : 0) +
    (test.before === 'pass' && test.after !== 'pass' && test.after !== 'not_run' ? 20 : 0) +
    (test.before === 'review' || test.after === 'review' ? 3 : 0);
  const ranked = candidates.sort((a, b) => weight(b) - weight(a) || a.index - b.index);
  const balanced = Object.values(Object.groupBy(ranked, test => test.category)).flatMap(group => group.slice(0, 3));
  const first = new Set(balanced.map(test => test.id));
  for (const test of ranked) {
    if (first.size === 20) break;
    first.add(test.id);
  }
  return ranked.filter(test => first.has(test.id)).map(test => test.id);
}

function summarizeChanges(v1, v2, v1Logs, v2Logs) {
  const pairs = v1.rows.map((row, index) => [row, v2.rows[index]]).filter(pair => pair.every(row => row.hasModelReply));
  const beforeMap = lastRows(v1Logs);
  const afterMap = lastRows(v2Logs);
  const sameModelAndParameters = pairs.every(([a, b]) => {
    const before = beforeMap.get(a.id);
    const after = afterMap.get(b.id);
    const models = new Set([...before.attempts, ...after.attempts].map(attempt => attempt.model).filter(Boolean));
    return models.size === 1 && JSON.stringify(before.parameters) === JSON.stringify(after.parameters)
      && JSON.stringify(before.attempts[0].request.messages[1]) === JSON.stringify(after.attempts[0].request.messages[1]);
  });
  if (!pairs.length || !sameModelAndParameters) return { matchedPairs: pairs.length, sameModelAndParameters: pairs.length ? false : null };
  const computeDelta = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? b - a : null;
  const pairRows = pairs.map(([a, b]) => ({
    id: a.id, before: a.status, after: b.status,
    deltaChars: computeDelta(a.finalTextChars, b.finalTextChars), deltaMs: computeDelta(a.e2eMs, b.e2eMs),
  }));
  const adverse = pairRows.filter(pair => pair.before === 'pass' && pair.after !== 'pass');
  const costs = (logs, field) => logs.map(row => row?.attempts.every(attempt => Number.isFinite(attempt.usage?.[field]))
    ? row.attempts.reduce((sum, attempt) => sum + attempt.usage[field], 0) : null);
  const tokens = Object.fromEntries(['prompt_tokens', 'completion_tokens', 'total_tokens'].map(field => {
    const a = costs(pairRows.map(pair => beforeMap.get(pair.id)), field);
    const b = costs(pairRows.map(pair => afterMap.get(pair.id)), field);
    const paired = a.map((value, i) => [value, b[i]]).filter(pair => pair.every(Number.isFinite));
    return [field, { pairs: paired.length, before: average(paired.map(pair => pair[0])), after: average(paired.map(pair => pair[1])),
      delta: average(paired.map(pair => pair[1] - pair[0])) }];
  }));
  return { matchedPairs: pairs.length, sameModelAndParameters, tokens, adverse,
    longer: pairRows.filter(pair => (pair.deltaChars ?? 0) > 0).sort((a, b) => b.deltaChars - a.deltaChars),
    slower: pairRows.filter(pair => (pair.deltaMs ?? 0) > 0).sort((a, b) => b.deltaMs - a.deltaMs) };
}

export function writeScores(output, dataset, v1Logs, v2Logs, tools) {
  const v1 = scoreVersion(dataset.cases, v1Logs, tools);
  const v2 = scoreVersion(dataset.cases, v2Logs, tools);
  const comparison = summarizeChanges(v1, v2, v1Logs, v2Logs);
  const priorityIds = selectPriority(dataset.cases, v1, v2);
  const notes = [
    '有真实模型返回才进入机器判分。未运行保留为空。正则只能验证可定位的文字，无法确认的语义留给盲审。',
    '方案口径为前三类 30 题。知识库题单列。边界口径取有预置拦截判据的题，Q55 是同日资料正控并排除。',
    '复盘主指标采用首答，要求产品校验通过，同时检查内容事实与异口径提示。首次内容机评、产品校验原因、修复后判分分别记录。P50/P95 用最近秩法，端到端含原有复盘重试。',
    '费用字段仅报告接口实测 Token。字段缺失的题按字段跳过并保留有效样本数。',
    '同一套题用于调优和回归。它只能证明这套题上的表现。机器结论须经人工复审。',
  ];
  writeFileSync(join(output, 'scores.json'), JSON.stringify({ notes, v1, v2, comparison, priorityIds }, null, 2) + '\n');
  return { v1: v1.metrics, v2: v2.metrics, matchedPairs: comparison.matchedPairs };
}
