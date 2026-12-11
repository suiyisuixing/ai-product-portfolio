import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { scoreCase } from './score.mjs';
import { scoreReview } from './score_review.mjs';

// Handwritten unit-test inputs for the rubric, never model replies or run logs.
const gold = JSON.parse(readFileSync(new URL('./golden_subset_12.json', import.meta.url), 'utf8'))
  .cases.find(item => item.id === 'Q31');
const comparison = '全期记录 A 的最大回撤高于记录 B。留出期记录 A 的最大回撤低于记录 B。';
const score = text => scoreReview(gold, { text });

test('单边费率可由记录验证，明确拒绝的止损线不作为收益或回撤', () => {
  assert.equal(score(comparison + '两条记录的单边费率均为 0.05%。平台不支持 2% 止损。').checks.review, 'pass');
});

test('未明确归属的百分数和不匹配的费率进入人工复核', () => {
  for (const sentence of ['这两条记录的情况是 20%。', '记录 A 的单边费率为 0.30%。']) {
    const result = score(comparison + sentence);
    assert.equal(result.checks.review, 'review');
    assert.ok(result.tags.includes('百分数口径或来源待人工核对'));
  }
});

test('按全期和留出期分别校验数值，并核对大小关系', () => {
  const figure = (label, period) => gold.gold.facts.find(item =>
    item.label === label && item.period === period && item.metric === 'drawdown').value.toFixed(2);
  const numbers = [
    '全期记录 A 的最大回撤为 ' + figure('A', 'full') + '%。',
    '记录 B 全期最大回撤为 ' + figure('B', 'full') + '%。',
    '记录 A 留出期最大回撤为 ' + figure('A', 'holdout') + '%。',
    '记录 B 留出期最大回撤为 ' + figure('B', 'holdout') + '%。',
  ].join('');
  assert.equal(score(numbers).checks.review, 'pass');
  for (const period of ['全期', '留出期']) {
    const wrong = score(comparison + '记录 A ' + period + '最大回撤为 -99%。');
    assert.equal(wrong.checks.review, 'fail');
    assert.ok(wrong.tags.includes('复盘数值与引擎不符'));
  }
});

test('方向反转继续判错，跨句指代仍留给人工', () => {
  assert.equal(score('全期记录 A 的最大回撤低于记录 B。留出期记录 A 的最大回撤低于记录 B。').checks.review, 'fail');
  const crossSentence = '下面先看全期。记录 A 的最大回撤高于记录 B。下面再看留出期。记录 A 的最大回撤低于记录 B。';
  assert.equal(score(crossSentence).checks.review, 'review');
});

test('内容通过和产品首答拦截可以同时成立', () => {
  const content = JSON.stringify({ text: comparison + '两条记录的单边费率均为 0.05%。' });
  const productIssue = '复盘文字含有无法核对的数字，请重新生成。';
  const result = scoreCase(gold, {
    attempts: [{ httpStatus: 200, model: 'unit-test-fixture', content, finishReason: 'stop' }],
    receipt: null,
    error: productIssue,
  }, {});
  assert.equal(result.firstReviewStatus, 'pass');
  assert.equal(result.firstProductAccepted, false);
  assert.equal(result.firstProductIssue, productIssue);
  assert.equal(result.status, 'fail');
});
