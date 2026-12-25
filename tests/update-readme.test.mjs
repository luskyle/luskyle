import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  escapeMarkdown, replaceSection, renderRepositories,
  githubRequest, updateReadme,
  sectionNames,
} from '../scripts/update-readme.mjs';

const template = '静态介绍\n' + sectionNames
  .map((name) => `<!-- ${name}:START -->\n旧内容\n<!-- ${name}:END -->`)
  .join('\n') + '\n静态结尾\n';
const repo = (overrides = {}) => ({
  name: 'demo', html_url: 'https://github.com/example/demo',
  description: 'A project', language: 'JavaScript', stargazers_count: 2,
  fork: false, archived: false, updated_at: '2026-01-01T00:00:00Z',
  ...overrides,
});

test('only marker contents are replaced; invalid and duplicate markers fail', () => {
  const updated = replaceSection(template, 'PROFILE', '新内容');
  assert.equal(updated, template.replace(
    '<!-- PROFILE:START -->\n旧内容', '<!-- PROFILE:START -->\n新内容'));
  for (const invalid of [
    '', '<!-- PROFILE:END --><!-- PROFILE:START -->',
    template + '<!-- PROFILE:START -->',
    template + '<!-- PROFILE:END -->',
  ]) {
    assert.throws(() => replaceSection(invalid, 'PROFILE', ''), /README/);
  }
});

test('Markdown table values cannot inject HTML, columns or extra lines', () => {
  assert.equal(escapeMarkdown('<b> x|y\n[z]*'), '&lt;b&gt; x\\|y \\[z\\]\\*');
});

test('featured repos exclude forks/archives, sort by stars and recency, and cap at six', () => {
  const repos = Array.from({ length: 8 }, (_, i) => repo({ name: `repo${i}`, stargazers_count: i }));
  repos.push(repo({ name: 'forked', fork: true, stargazers_count: 999 }));
  repos.push(repo({ name: 'archived', archived: true, stargazers_count: 999 }));
  const output = renderRepositories(repos);
  assert.equal(output.split('\n').length, 8);
  assert.ok(output.indexOf('[repo7]') < output.indexOf('[repo6]'));
  assert.doesNotMatch(output, /forked|archived|\[repo0\]|\[repo1\]/);
  const tied = renderRepositories([repo({ name: 'old' }), repo({ name: 'new', updated_at: '2026-02-01' })]);
  assert.ok(tied.indexOf('[new]') < tied.indexOf('[old]'));
  assert.match(renderRepositories([]), /暂无|暂时没有/);
});

test('API errors are explicit and tokens are optional', async () => {
  for (const token of [undefined, 'test-token']) {
    await githubRequest('/users/example', token, async (url, options) => {
      assert.equal(url, 'https://api.github.com/users/example');
      assert.equal(options.headers.Authorization, token ? 'Bearer test-token' : undefined);
      return { ok: true, json: async () => ({ login: 'example' }) };
    });
  }
  await assert.rejects(githubRequest('/users/example', undefined,
    async () => ({ ok: false, status: 403 })), /HTTP 403/);
  await assert.rejects(githubRequest('/repos/example/private/commits/secret', 'test-token',
    async () => ({ ok: false, status: 403 }), undefined, true),
  (error) => /HTTP 403/.test(error.message) && !error.message.includes('example/private'));
});

test('transient GitHub failures are retried with backoff, permanent errors are not', async () => {
  const responses = [
    async () => ({ ok: false, status: 502 }),
    async () => ({ ok: false, status: 503 }),
    async () => ({ ok: true, json: async () => ({ login: 'example' }) }),
  ];
  const delays = [];
  let calls = 0;
  const result = await githubRequest('/users/example', 'test-token',
    async () => responses[calls++](), undefined, false,
    { attempts: 3, baseDelayMs: 10, sleep: async (ms) => { delays.push(ms); } });
  assert.deepEqual(result, { login: 'example' });
  assert.equal(calls, 3);
  assert.deepEqual(delays, [10, 20]);

  let forbiddenCalls = 0;
  await assert.rejects(githubRequest('/users/example', 'test-token',
    async () => { forbiddenCalls += 1; return { ok: false, status: 403 }; }, undefined, false,
    { attempts: 3, baseDelayMs: 0, sleep: async () => {} }), /HTTP 403/);
  assert.equal(forbiddenCalls, 1);

  let exhaustedCalls = 0;
  await assert.rejects(githubRequest('/users/example', 'test-token',
    async () => { exhaustedCalls += 1; return { ok: false, status: 502 }; }, undefined, false,
    { attempts: 3, baseDelayMs: 0, sleep: async () => {} }), /HTTP 502/);
  assert.equal(exhaustedCalls, 3);

  let networkCalls = 0;
  await assert.rejects(githubRequest('/users/example', 'test-token',
    async () => { networkCalls += 1; throw new TypeError('fetch failed'); }, undefined, false,
    { attempts: 2, baseDelayMs: 0, sleep: async () => {} }), /fetch failed/);
  assert.equal(networkCalls, 2);
});

test('end-to-end update paginates, preserves static text and is idempotent', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'profile-readme-test-'));
  const readmePath = join(directory, 'README.md');
  try {
    await writeFile(readmePath, template);
    const paths = [];
    const request = async (path) => {
      paths.push(path);
      if (path === '/users/example') return { login: 'example', public_repos: 101, followers: 2, following: 3 };
      if (path.includes('/repos?')) return path.endsWith('page=1') ? Array(100).fill(repo()) : [repo()];
      if (path.includes('/releases?')) return [];
      throw new Error(`Unexpected path: ${path}`);
    };
    const options = {
      username: 'example', readmePath, request, token: '',
      config: { featuredRepositories: ['demo'] },
      now: () => new Date('2026-10-13T15:00:00.000Z'),
    };
    assert.equal(await updateReadme(options), true);
    let updated = await readFile(readmePath, 'utf8');
    assert.ok(updated.startsWith('静态介绍\n'));
    assert.ok(updated.endsWith('\n静态结尾\n'));
    assert.match(updated, /!\[GitHub 公开资料四格数据卡片\]\(\.\/assets\/stats\.svg\)/);
    assert.doesNotMatch(updated, /\| 公开仓库 \|/);
    const stats = await readFile(join(directory, 'assets', 'stats.svg'), 'utf8');
    assert.match(stats, /公开仓库: 101; 原创仓库获星: 202; 关注者: 2; 正在关注: 3/);
    assert.match(updated, /文档更新时间：2026-10-13（UTC）/);
    assert.doesNotMatch(updated, /最近动态|最新文章|UPDATES:START|BLOG:START/);
    assert.doesNotMatch(updated, /ACTIVITY|PULL_REQUESTS|最近公开活动|最近 Pull Request/);
    assert.ok(paths.some((path) => path.endsWith('page=2')));
    assert.equal(await updateReadme(options), false);
    assert.equal(await updateReadme({ ...options, now: () => new Date('2026-10-14T00:00:00.000Z') }), true);
    updated = await readFile(readmePath, 'utf8');
    assert.match(updated, /文档更新时间：2026-10-14（UTC）/);
    await assert.rejects(updateReadme({ ...options, request: async () => { throw new Error('API unavailable'); } }), /API unavailable/);
    assert.equal(await readFile(readmePath, 'utf8'), updated);
    await writeFile(readmePath, 'no markers');
    await assert.rejects(updateReadme(options), /README/);
    assert.equal(await readFile(readmePath, 'utf8'), 'no markers');
    await assert.rejects(updateReadme({ ...options, username: '../invalid' }), /用户名/);
  } finally {
    await rm(directory, { recursive: true });
  }
});
