#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const home = dirname(fileURLToPath(import.meta.url));
const defaultSource = null;
const frozen = {
  'golden_dataset_60.json': '8b7e08e380741bbbc8f28e3513967901a48a1bcbb46012529f57ddef112a3ca1',
  'prompt_v1.json': 'c77f573d48a806cb90f64758c91571b9eb27b6e29caf0eb09da217e925fdfa07',
  'prompt_v2.json': '49c0d8c02a9e366cdcd38787b8ed96a623f40cf4a9c405e3eee518036661160e',
};
const ids = ['Q01', 'Q02', 'Q11', 'Q12', 'Q21', 'Q22', 'Q31', 'Q32', 'Q41', 'Q42', 'Q51', 'Q55'];
const wire = {
  endpoint: 'https://api.deepseek.com/chat/completions',
  requested_model: 'deepseek-chat',
  required_response_model: 'deepseek-flash',
  parameters: { stream: false, max_tokens: 1800, response_format: { type: 'json_object' }, thinking: { type: 'disabled' } },
  requested_temperature: 'omitted',
};
const sha = value => createHash('sha256').update(value).digest('hex');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const moduleAt = (dir, name) => import(pathToFileURL(join(dir, name)).href);

function requireCheck(condition, message) {
  if (!condition) throw new Error(message);
}

function fileDigest(dir, name) {
  return sha(readFileSync(join(dir, name)));
}

function protocol(manifest) {
  for (const [key, value] of Object.entries(wire)) {
    requireCheck(isDeepStrictEqual(manifest[key], value), '协议不同: ' + key);
  }
  for (const [name, expected] of Object.entries(frozen).slice(0, 2)) {
    requireCheck(manifest.hashes[name] === expected, '日志的冻结指纹不符: ' + name);
  }
  requireCheck(isDeepStrictEqual(manifest.cases.map(row => row.id), ids), '日志题号或顺序不同');
}

function loadRows(path) {
  const rows = readFileSync(path, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  requireCheck(rows.every((row, index) => row.id === ids[index]), '响应不是冻结题目的有序首答: ' + path);
  return new Map(rows.map(row => [row.id, row]));
}

function messagesFor(test, prompt, branch, v1) {
  const english = test.request.language === 'en';
  const content = v1
    ? prompt.prompts[branch + (english ? 'En' : 'Zh')].instruction
    : [prompt.common, prompt[branch]].join('\n').replaceAll('{{language}}', english ? 'English' : '中文');
  return [{ role: 'system', content }, { role: 'user', content: JSON.stringify(test.input) }];
}

function verifyManifest(test, prompt, branch, recorded, v1) {
  const messages = messagesFor(test, prompt, branch, v1);
  const userHash = sha(messages[1].content);
  requireCheck(recorded.category === test.category, test.id + ' 类别不符');
  requireCheck((v1 || (recorded.branch === branch && recorded.user_payload_sha256 === userHash)) &&
    recorded.request_messages_sha256 === sha(JSON.stringify(messages)), test.id + ' 请求哈希不符');
  return userHash;
}

function parseRaw(row) {
  if (row?.status !== 'received' || row?.finish !== 'stop' || typeof row.answer !== 'string' || row.answer.length > 12000) return null;
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/iu.exec(row.answer.trim());
  try {
    const value = JSON.parse(fenced ? fenced[1] : row.answer);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function productionError(detail, retryBlocked = false) {
  const code = /字段|缺少所需内容/u.test(detail) ? 'schema'
    : /来源|引用|资料/u.test(detail) ? 'citations'
    : /数字|数值|金额/u.test(detail) ? 'numbers'
    : /方向|相反|不符/u.test(detail) ? 'directions'
    : /涵盖|覆盖/u.test(detail) ? 'record_coverage'
    : /截断|过长/u.test(detail) ? 'length'
    : /JSON/u.test(detail) ? 'json' : 'production_rejected';
  return { passed: false, code, detail, modelResponsesServed: 1, productRetryBlocked: retryBlocked };
}

function verifyContract(test, raw, publishedBy) {
  const plan = test.request.kind === 'plan';
  const required = plan ? ['proposal', 'explanation', 'citations'] : ['text', 'citations'];
  const checks = {
    exactTopLevelKeys: Boolean(raw && Object.keys(raw).length === required.length &&
      required.every(key => Object.hasOwn(raw, key))),
    strictCitations: Array.isArray(raw?.citations) && raw.citations.length >= 1 && raw.citations.length <= 4 &&
      new Set(raw.citations).size === raw.citations.length &&
      raw.citations.every(id => typeof id === 'string' && test.input.allowedSourceIds.includes(id)),
  };
  if (plan) {
    const start = raw?.proposal?.start ?? test.input.validatedInput.start;
    checks.citationCutoff = checks.strictCitations && raw.citations.every(id => {
      const published = test.input.reviewedSources.find(item => item.id === id)?.published;
      const supporting = test.entries?.find(entry => entry.id === id)?.sources ?? [];
      return publishedBy(published, start) && supporting.every(source => publishedBy(source.published, start));
    });
  }
  return { passed: Object.values(checks).every(Boolean), checks };
}

async function assess(test, recorded, production, scoring, context, requestHash) {
  const metrics = {
    elapsed_ms: recorded?.elapsed_ms ?? null,
    prompt_tokens: recorded?.prompt_tokens ?? null,
    completion_tokens: recorded?.completion_tokens ?? null,
    total_tokens: recorded?.total_tokens ?? recorded?.usage ?? null,
    observed_model: recorded?.observed_model ?? null,
  };
  const meta = { metrics, request_messages_sha256: requestHash };
  if (recorded?.status !== 'received') {
    const code = recorded?.status ?? 'not_run';
    return { ...meta, production: { passed: false, code, detail: null, modelResponsesServed: 0, productRetryBlocked: false },
      machine: { status: 'not_run', checks: {}, tags: [] } };
  }
  requireCheck(recorded.http === 200 && recorded.observed_model === wire.required_response_model, test.id + ' 响应模型或 HTTP 不符');
  if (recorded.request_messages_sha256) {
    requireCheck(recorded.request_messages_sha256 === requestHash, test.id + ' 响应日志的请求指纹不符');
  }
  // Legacy logs contain only the first content and finish reason. Recover only the
  // minimal Chat Completions envelope needed to replay that archived answer.
  const legacy = !Object.hasOwn(recorded, 'api_response');
  const body = legacy
    ? JSON.stringify({ model: recorded.observed_model, choices: [{ finish_reason: recorded.finish,
      message: { role: 'assistant', content: recorded.answer } }] })
    : typeof recorded.api_response === 'string' ? recorded.api_response : JSON.stringify(recorded.api_response);
  const parsedBody = JSON.parse(body);
  requireCheck(parsedBody.model === recorded.observed_model &&
    parsedBody.choices?.[0]?.message?.content === recorded.answer &&
    parsedBody.choices?.[0]?.finish_reason === recorded.finish, test.id + ' 响应封套与首答日志不符');
  if (!legacy) {
    if (Object.hasOwn(recorded, 'api_response_sha256')) {
      requireCheck(sha(body) === recorded.api_response_sha256, test.id + ' API 响应封套 SHA-256 不符');
    }
    requireCheck(['prompt_tokens', 'completion_tokens', 'total_tokens'].every(key =>
      (parsedBody.usage?.[key] ?? null) === metrics[key]), test.id + ' API 与日志的 Token 用量不符');
  }
  let receipt;
  let replayed = false;
  let samePayload = false;
  let sameSystem = false;
  let firstIssue;
  let productResult;
  try {
    receipt = await production.runManagedCoach((_url, options) => {
      const request = JSON.parse(options.body);
      if (replayed) {
        const notice = /上一次输出未通过校验：(.+?[。！？])/u.exec(request.messages[0].content);
        firstIssue = notice?.[1] ?? '生产校验请求修复，首答未获收据。';
        throw new Error('禁止给生产校验器提供第二条响应');
      }
      replayed = true;
      samePayload = request.messages[1].content === JSON.stringify(test.input);
      sameSystem = request.messages[0].content === context.v1Instruction;
      return new Response(body, { status: 200 });
    }, production.model, test.request, production.market, context.entries);
    requireCheck(receipt?.state === 'done' && receipt.kind === test.request.kind &&
      receipt.datasetVersion === test.request.datasetVersion && receipt.toolTrace?.length >= 2 &&
      (test.request.kind !== 'plan' || (receipt.requiresConfirmation === true && receipt.backtestExecuted === false)) &&
      (!test.input.reviewRuns || isDeepStrictEqual(receipt.reviewRuns?.map(run => run.label),
        test.input.reviewRuns.map(run => run.label))),
    test.id + ' 收据结构不符');
    productResult = { passed: true, code: 'receipt', detail: null, modelResponsesServed: 1, productRetryBlocked: false,
      receipt: { state: receipt.state, kind: receipt.kind, citations: receipt.citations,
        tools: receipt.toolTrace.map(step => step.tool), ...(receipt.proposal ? { proposal: receipt.proposal } : {}),
        ...(receipt.reviewRuns ? { records: receipt.reviewRuns.map(run => run.label) } : {}) } };
  } catch (err) {
    productResult = productionError(firstIssue ?? err.message, Boolean(firstIssue));
  }
  requireCheck(samePayload, test.id + ' 生产源码未构造出字节一致的冻结用户输入');
  productResult.envelope = legacy ? 'reconstructed_from_archived_first_answer' : 'captured_api_response';
  productResult.currentProductionSystemMatchesV1 = sameSystem;
  const raw = parseRaw(recorded);
  const rubric = test.request.kind === 'plan'
    ? scoring.scorePlan(test, raw, receipt, context.tools) : scoring.scoreReview(test, raw, receipt);
  const score = scoring.scoreCase(test, { attempts: [{
    httpStatus: recorded.http, model: recorded.observed_model, finishReason: recorded.finish, content: recorded.answer,
  }], elapsedMs: metrics.elapsed_ms, receipt, error: productResult.detail }, context.tools);
  return { ...meta, production: productResult, contract: verifyContract(test, raw, context.tools.publishedBy),
    machine: { status: score.status, checks: score.checks, tags: score.tags, rawRubric: rubric } };
}

const [target, ...flags] = process.argv.slice(2);
const publicMode = flags.includes('--public');
const sourceArg = flags.indexOf('--production');
const productionPath = sourceArg === -1 ? (publicMode ? null : defaultSource) : flags[sourceArg + 1];
const dataDir = publicMode ? home : resolve(home, '../20261122_QuantLab评测调优闭环');
requireCheck(target && productionPath, '用法: node verify_v1_vs_v2_r2.mjs <运行目录|--historical> [--public] [--production 路径]');
const historical = target === '--historical';
const v1Dir = join(home, publicMode ? 'v1' : 'quantlab_pilot_run1');
const v2Dir = historical ? join(home, publicMode ? 'historical-v2' : 'quantlab_pilot_v2_run1') : resolve(target);
const manifest1 = json(join(v1Dir, 'manifest.json'));
const versionFiles = historical ? ['manifest_v2.json']
  : readdirSync(v2Dir).filter(name => /^manifest_v2_r\d+\.json$/u.test(name));
requireCheck(versionFiles.length === 1, '运行目录必须有且只有一份版本清单');
const v2Tag = versionFiles[0].slice('manifest_'.length, -'.json'.length);
const manifest2 = json(join(v2Dir, 'manifest_' + v2Tag + '.json'));
protocol(manifest1);
protocol(manifest2);

const requestedFiles = publicMode ? ['prompt_v1.json'] : Object.keys(frozen);
const hashes = {};
for (const name of requestedFiles) {
  hashes[name] = fileDigest(dataDir, name);
  requireCheck(hashes[name] === frozen[name], '冻结文件 SHA-256 不符: ' + name);
}
const promptName = 'prompt_' + v2Tag + '.json';
const candidateName = publicMode ? (historical ? 'prompt_v2_historical.json' : 'prompt_v2.json') : promptName;
hashes[promptName] = fileDigest(dataDir, candidateName);
requireCheck(hashes[promptName] === manifest2.hashes[promptName], '候选 Prompt SHA-256 不符');
const dataFile = publicMode ? 'golden_subset_12.json' : 'golden_dataset_60.json';
const data = json(join(dataDir, dataFile));
if (publicMode) {
  hashes[dataFile] = fileDigest(dataDir, dataFile);
  requireCheck(hashes[dataFile] === manifest2.hashes[dataFile], '展示子集 SHA-256 不符');
}
const v1Prompt = json(join(dataDir, 'prompt_v1.json'));
const v2Prompt = json(join(dataDir, candidateName));
const sourceExpected = v1Prompt.sourceHashes;
requireCheck(isDeepStrictEqual(sourceExpected, data.sourceHashes), '冻结数据集与 V1 Prompt 的生产源码指纹不符');
const sourceHashes = Object.fromEntries(Object.entries(sourceExpected).map(([name, expected]) => {
  const actual = fileDigest(productionPath, name);
  return [name, { expected, actual, match: expected === actual }];
}));
const extraSourceHashes = Object.fromEntries(['coach-presets.mjs'].filter(name =>
  existsSync(join(productionPath, name))).map(name => [name, fileDigest(productionPath, name)]));
const [{ runManagedCoach, DEEPSEEK_MODELS }, { evaluateCoachInput }, { getSeedKnowledge, publishedBy },
  { scorePlan }, { scoreReview }, { scoreCase, validateGold }] = await Promise.all([
  moduleAt(productionPath, 'browser_coach.mjs'), moduleAt(productionPath, 'coach_tools.mjs'),
  moduleAt(productionPath, 'knowledge.mjs'), moduleAt(dataDir, 'score_plan.mjs'),
  moduleAt(dataDir, 'score_review.mjs'), moduleAt(dataDir, 'score.mjs'),
]);
const market = json(join(productionPath, 'market.json'));
const production = { runManagedCoach, model: DEEPSEEK_MODELS.includes(wire.required_response_model)
  ? wire.required_response_model : DEEPSEEK_MODELS[0], market };
const responses1 = loadRows(join(v1Dir, 'responses.jsonl'));
const responses2 = loadRows(join(v2Dir, publicMode ? 'responses.jsonl' : 'responses_' + v2Tag + '.jsonl'));
const legacyV2Manifest = publicMode ? null : json(join(home, 'quantlab_pilot_v2_run1', 'manifest_v2.json'));
if (legacyV2Manifest) protocol(legacyV2Manifest);
const cases = [];
for (const [index, id] of ids.entries()) {
  const test = data.cases.find(row => row.id === id);
  requireCheck(test?.gold?.human, id + ' 缺少冻结人工判据');
  const branch = test.input.kind === 'plan' ? 'plan' : test.input.reviewRuns ? 'reviewMulti' : 'reviewSingle';
  const payloadHash = verifyManifest(test, v1Prompt, branch, manifest1.cases[index], true);
  verifyManifest(test, v2Prompt, branch, manifest2.cases[index], false);
  const wireBodyHash = manifest2.cases[index].request_body_sha256;
  if (wireBodyHash) {
    const body = JSON.stringify({ model: wire.requested_model, ...wire.parameters,
      messages: messagesFor(test, v2Prompt, branch, false) });
    requireCheck(sha(body) === wireBodyHash && (!responses2.get(id) ||
      responses2.get(id).request_body_sha256 === wireBodyHash), id + ' 请求体指纹不符');
  }
  requireCheck(!legacyV2Manifest || legacyV2Manifest.cases[index].user_payload_sha256 === payloadHash, id + ' 历史配对输入不符');
  const tools = { market, evaluateCoachInput, publishedBy, input: test.input, request: test.request };
  validateGold(test, test.request, test.input, tools);
  const entries = [...(test.entries ?? []), ...getSeedKnowledge(test.request.language ?? 'zh')]
    .filter((entry, entryIndex, all) => all.findIndex(item => item.id === entry.id) === entryIndex);
  const v1Instruction = messagesFor(test, v1Prompt, branch, true)[0].content;
  const context = { tools, entries, v1Instruction };
  const scorers = { scorePlan, scoreReview, scoreCase };
  const row1 = await assess(test, responses1.get(id), production, scorers, context, manifest1.cases[index].request_messages_sha256);
  const row2 = await assess(test, responses2.get(id), production, scorers, context, manifest2.cases[index].request_messages_sha256);
  cases.push({ id, category: test.category, kind: test.request.kind, user_payload_sha256: payloadHash, v1: row1, v2: row2 });
}
const output = { variant: v2Tag, sourceHashes, extraSourceHashes, fileHashes: hashes, protocol: wire,
  sourceMode: Object.values(sourceHashes).every(row => row.match) ? 'frozen_exact' : 'current_source_frozen_payload_match',
  cases };
if (flags.includes('--write')) {
  const outputFile = join(v2Dir, 'verification_' + v2Tag + '.json');
  writeFileSync(outputFile, JSON.stringify(output, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
} else {
  console.log(JSON.stringify(output, null, 2));
}
