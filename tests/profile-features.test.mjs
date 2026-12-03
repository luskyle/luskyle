import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { XMLValidator } from 'fast-xml-parser';
import {
  validateConfig, renderFeatured, renderRecent, renderReleases,
  fetchCalendar, fetchContributionData, parseFeed, fetchArticles, updateReadme, sectionNames,
  fetchPinnedRepositories, renderPinnedRepositories, fetchFileChangeSizes,
} from '../scripts/update-readme.mjs';
import {
  escapeXml, renderStats, renderAssets, contributionStreaks, renderSnake, renderWeeklyCommits, renderWeeklyChanges, renderWeeklyRatios, renderDailyRatios,
} from '../scripts/charts.mjs';

const config = {
  featuredRepositories: ['demo'],
};
const repository = {
  name: 'demo', html_url: 'https://github.com/example/demo', description: 'Tools <&> | notes',
  language: 'C++', stargazers_count: 3, forks_count: 1, fork: false, archived: false,
  updated_at: '2026-10-10T00:00:00Z', pushed_at: '2026-10-09T00:00:00Z',
};
const user = {
  login: 'example', name: 'Example <&>', public_repos: 1, followers: 2, following: 3,
  email: 'public@example.com', blog: 'https://example.com',
};
const calendar = {
  totalContributions: 9,
  weeks: [{ contributionDays: [
    { date: '2026-10-05', contributionCount: 2 },
    { date: '2026-10-06', contributionCount: 3 },
    { date: '2026-10-07', contributionCount: 0 },
    { date: '2026-10-08', contributionCount: 1 },
    { date: '2026-10-09', contributionCount: 1 },
    { date: '2026-10-10', contributionCount: 2 },
    { date: '2026-10-11', contributionCount: 0 },
  ] }],
};
const oid = 'a'.repeat(40);
const oldOid = 'b'.repeat(40);
const graphql = async (body) => body?.query.includes('file0: object') ? ({
  data: { node: {
    file0: { __typename: 'Blob', byteSize: 100 },
    file1: { __typename: 'Blob', byteSize: 25 },
  } },
}) : body?.variables?.repository ? ({
  data: { node: { defaultBranchRef: { target: { history: {
    nodes: [{ oid, committedDate: '2026-10-06T12:00:00Z', additions: 20, deletions: 4 }],
    pageInfo: { hasNextPage: false, endCursor: null },
  } } } } },
}) : ({
  data: { user: { id: 'user-id', contributionsCollection: {
    contributionCalendar: calendar,
    commitContributionsByRepository: [{
      repository: { id: 'repo-id', nameWithOwner: 'example/demo', isPrivate: false },
      contributions: { nodes: [
        { occurredAt: '2026-10-06T00:00:00Z', commitCount: 2 },
        { occurredAt: '2026-09-06T00:00:00Z', commitCount: 3 },
      ] },
    }],
  } } },
});

test('profile configuration validates arrays, safe repo names and HTTPS feeds', () => {
  assert.deepEqual(validateConfig(config), config);
  for (const invalid of [
    { featuredRepositories: null }, { featuredRepositories: ['../secret'] },
    { featuredSource: 'unknown' }, { includePrivateContributions: 'true' },
  ]) {
    assert.throws(() => validateConfig({ ...config, ...invalid }));
  }
});

const pinnedNode = (overrides = {}) => ({
  name: 'demo', nameWithOwner: 'example/demo', url: 'https://github.com/example/demo',
  description: 'Pinned <&> project', primaryLanguage: { name: 'C++' },
  stargazerCount: 3, forkCount: 1, isPrivate: false, ...overrides,
});
const pinnedResult = (nodes) => ({ data: { user: { pinnedItems: { nodes } } } });

test('pinned repositories preserve order and include other owners and fork/archive pins', async () => {
  const nodes = [
    pinnedNode({ nameWithOwner: 'other/demo', url: 'https://github.com/other/demo', isFork: true, isArchived: true }),
    pinnedNode(),
    pinnedNode({ name: 'private', nameWithOwner: 'example/private', isPrivate: true }),
    pinnedNode({ name: 'docs', nameWithOwner: 'example/docs', primaryLanguage: null, description: null }),
  ];
  const repos = await fetchPinnedRepositories('example', 'fixture-token', async (body) => {
    assert.deepEqual(body.variables, { login: 'example' });
    assert.match(body.query, /first: 6, types: REPOSITORY/);
    return pinnedResult(nodes);
  });
  assert.deepEqual(repos.map((repo) => repo.full_name), ['other/demo', 'example/demo', 'example/docs']);
  assert.equal(repos[0].language, 'C++');
  assert.equal(repos[2].language, null);
  const output = renderPinnedRepositories(repos);
  assert.ok(output.startsWith('| 精选项目 |'));
  assert.ok(output.indexOf('[other/demo]') < output.indexOf('[example/demo]'));
  assert.ok(output.includes('&lt;&amp;&gt;'));
  assert.match(output, /\| 精选项目 \| 简介 \| 语言 \| Stars \| Forks \|/);
  assert.match(output, /\| C\+\+ \| 3 \| 1 \|/);
  assert.doesNotMatch(output, /example\/private/);
  assert.match(output, /资料 \/ 文档/);
});

test('empty pins are distinct from missing token, GraphQL errors and malformed responses', async () => {
  assert.deepEqual(await fetchPinnedRepositories('example', 'fixture-token', async () => pinnedResult([])), []);
  assert.match(renderPinnedRepositories([]), /暂无公开置顶仓库/);
  await assert.rejects(fetchPinnedRepositories('example', '', () => {
    throw new Error('Must not request');
  }), /需要 GITHUB_TOKEN/);
  for (const result of [
    {}, { data: { user: null } }, pinnedResult([null]),
    pinnedResult([pinnedNode({ isPrivate: undefined })]),
  ]) {
    await assert.rejects(fetchPinnedRepositories('example', 'fixture-token', async () => result), /有效的置顶/);
  }
  await assert.rejects(fetchPinnedRepositories('example', 'fixture-token', async () => ({
    ...pinnedResult([pinnedNode()]), errors: [{ message: 'Denied' }],
  })), /置顶仓库请求失败：Denied/);
});

test('featured table resolves configured repos and escapes Markdown', () => {
  const output = renderFeatured([repository], ['DEMO']);
  assert.match(output, /https:\/\/github.com\/example\/demo/);
  assert.ok(output.includes('&lt;&amp;&gt; \\| notes'));
  assert.match(output, /\| 精选项目 \| 简介 \| 语言 \| Stars \| Forks \|/);
  assert.match(output, /\| C\+\+ \| 3 \| 1 \|/);
  assert.equal(output.split('\n').length, 3);
  assert.throws(() => renderFeatured([repository], ['missing']), /不存在/);
  assert.match(renderFeatured([], []), /尚未配置/);
});

test('recent projects sort by push time, not metadata update time, and exclude forks/archives', () => {
  const repos = [
    repository,
    { ...repository, name: 'newer', updated_at: '2020-01-01', pushed_at: '2026-10-12' },
    { ...repository, name: 'fork', fork: true, pushed_at: '2026-10-13' },
    { ...repository, name: 'archive', archived: true, pushed_at: '2026-10-14' },
    { ...repository, name: 'never', pushed_at: null },
    { ...repository, name: 'third', pushed_at: '2026-10-08' },
    { ...repository, name: 'fourth', pushed_at: '2026-10-07' },
  ];
  const output = renderRecent(repos);
  assert.ok(output.indexOf('[newer]') < output.indexOf('[demo]'));
  assert.doesNotMatch(output, /\[fork\]|\[archive\]|\[never\]|\[fourth\]/);
  assert.match(renderRecent([]), /暂无/);
});

test('release list excludes drafts and prereleases, sorts and caps at five', () => {
  const release = { repository: 'demo', tag_name: 'v1', html_url: 'https://github.com/example/demo/releases/tag/v1',
    published_at: '2026-10-10T00:00:00Z', draft: false, prerelease: false };
  const output = renderReleases([
    { ...release, tag_name: 'draft', draft: true },
    { ...release, tag_name: 'beta', prerelease: true },
    ...Array.from({ length: 7 }, (_, i) => ({ ...release, tag_name: `v${i}`, published_at: `2026-10-${10 + i}` })),
  ]);
  assert.equal(output.split('\n').length, 5);
  assert.ok(output.indexOf('[v6]') < output.indexOf('[v5]'));
  assert.doesNotMatch(output, /draft|beta|\[v0\]/);
  assert.match(renderReleases([]), /暂无/);
});

test('contribution API never substitutes events for contributions or hides GraphQL errors', async () => {
  assert.equal(await fetchCalendar('example', '', () => { throw new Error('Must not request'); }), null);
  assert.deepEqual(await fetchCalendar('example', 'fixture-token', async (body) => {
    if (!body.variables.repository) assert.deepEqual(body.variables, { login: 'example' });
    return graphql(body);
  }), calendar);
  await assert.rejects(fetchCalendar('example', 'fixture-token', async () => ({
    errors: [{ message: 'Denied' }],
  })), /Denied/);
  await assert.rejects(fetchCalendar('example', 'fixture-token', async () => ({ data: { user: null } })), /未返回/);
  await assert.rejects(fetchCalendar('example', 'fixture-token', async () => ({
    data: { user: { contributionsCollection: {
      contributionCalendar: { ...calendar, totalContributions: 557 },
      commitContributionsByRepository: [],
    } } },
  })), /与每日合计 9 不一致/);
  const stats = await fetchContributionData('example', 'fixture-token', async (body) => {
    if (!body.variables.repository) assert.match(body.query, /commitContributionsByRepository\(maxRepositories: 100\)/);
    return graphql(body);
  });
  assert.equal(stats.commits[0].commitCount, 2);
  assert.equal(stats.changes[0].additions, 20);
  await assert.rejects(fetchContributionData('example', 'fixture-token', async () => ({
    data: { user: { contributionsCollection: {
      contributionCalendar: calendar,
      commitContributionsByRepository: [{ contributions: { nodes: [{ occurredAt: 'invalid', commitCount: -1 }] } }],
    } } },
  })), /无效的提交贡献记录/);
});

test('commit change history paginates private repositories only when enabled and rejects incomplete results', async () => {
  const collection = await graphql();
  collection.data.user.contributionsCollection.commitContributionsByRepository.push({
    repository: { id: 'private-id', nameWithOwner: 'example/private', isPrivate: true }, contributions: { nodes: [] },
  });
  const calls = [];
  const fetchPages = async (body) => {
    if (body.query.includes('viewer { repositories')) {
      const second = body.variables.cursor === 'private-next';
      return { data: { viewer: { repositories: {
        nodes: second
          ? [{ id: 'hidden-id', nameWithOwner: 'example/hidden', isPrivate: true },
            { id: 'empty-id', nameWithOwner: 'example/empty', isPrivate: true }]
          : [{ id: 'private-id', nameWithOwner: 'example/private', isPrivate: true }],
        pageInfo: { hasNextPage: !second, endCursor: second ? null : 'private-next' },
      } } } };
    }
    if (!body.variables.repository) return collection;
    calls.push(body.variables);
    if (body.variables.repository === 'empty-id') return { data: { node: { defaultBranchRef: null } } };
    const second = body.variables.cursor === 'next';
    return { data: { node: { defaultBranchRef: { target: { history: {
      nodes: [{ oid, committedDate: '2026-10-06T12:00:00Z', additions: second ? 7 : 20, deletions: 3 }],
      pageInfo: { hasNextPage: !second, endCursor: 'next' },
    } } } } } };
  };
  const result = await fetchContributionData('example', 'token', fetchPages);
  assert.equal(result.changes.length, 2);
  assert.deepEqual(calls.map((call) => call.cursor), [null, 'next']);
  assert.ok(calls.every((call) => call.repository === 'repo-id' && call.author === 'user-id'));
  assert.equal(calls[0].since, '2026-10-05T00:00:00Z');
  assert.equal(calls[0].until, '2026-10-11T23:59:59Z');
  calls.length = 0;
  const withPrivate = await fetchContributionData('example', 'token', fetchPages, true);
  assert.equal(withPrivate.changes.length, 6);
  assert.deepEqual(calls.map((call) => [call.repository, call.cursor]), [
    ['repo-id', null], ['repo-id', 'next'], ['private-id', null], ['private-id', 'next'],
    ['hidden-id', null], ['hidden-id', 'next'], ['empty-id', null],
  ]);
  assert.deepEqual(withPrivate.commits.slice(-2), [
    { occurredAt: '2026-10-06T12:00:00Z', commitCount: 1 },
    { occurredAt: '2026-10-06T12:00:00Z', commitCount: 1 },
  ]);
  await assert.rejects(fetchContributionData('example', 'token', async (body) => {
    if (body.variables.repository === 'private-id') return { errors: [{ message: 'example/private' }] };
    return fetchPages(body);
  }, true), (error) => /私有仓库查询失败/.test(error.message) && !error.message.includes('example/private'));
  await assert.rejects(fetchContributionData('example', 'token', async (body) =>
    body.query.includes('viewer { repositories')
      ? { errors: [{ message: 'example/private denied' }] }
      : fetchPages(body), true),
  (error) => /私有仓库列表请求失败/.test(error.message) && !error.message.includes('example/private'));
  await assert.rejects(fetchContributionData('example', 'token', async (body) =>
    body.query.includes('viewer { repositories')
      ? { data: { viewer: { repositories: {
        nodes: [], pageInfo: { hasNextPage: true, endCursor: 'same' },
      } } } }
      : fetchPages(body), true), /私有仓库分页游标/);
  await assert.rejects(fetchContributionData('example', 'token', async (body) =>
    body.variables.repository ? { data: { node: null } } : collection), /无效的提交改动量/);
  await assert.rejects(fetchContributionData('example', 'token', async (body) => {
    if (!body.variables.repository) return collection;
    return { data: { node: { defaultBranchRef: { target: { history: {
      nodes: [], pageInfo: { hasNextPage: true, endCursor: 'same' },
    } } } } } };
  }), /分页游标/);
});

test('file sizes use added and removed blobs, paginate and handle large commits', async () => {
  const changes = (await fetchContributionData('example', 'token', graphql)).changes;
  const calls = [];
  const files = await fetchFileChangeSizes(changes, async (path) => {
    calls.push(path);
    if (path.endsWith('page=1')) return { files: [
      { status: 'added', sha: oid, filename: 'added' }, { status: 'removed', sha: oldOid, filename: 'removed' },
      ...Array.from({ length: 98 }, () => ({ status: 'modified', sha: oid })),
    ] };
    return { files: [{ status: 'renamed', sha: oid }] };
  }, graphql);
  assert.equal(calls.length, 2);
  assert.equal(files[0].addedBytes, 100);
  assert.equal(files[0].removedBytes, 25);
  await assert.rejects(fetchFileChangeSizes(changes,
    async () => ({ files: Array.from({ length: 100 }, () => ({ status: 'modified', sha: oid })) }),
    graphql), /无法读取超大提交/);
  await assert.rejects(fetchFileChangeSizes(changes,
    async () => ({ files: [{ status: 'added', sha: oid, filename: 'added' }] }),
    async () => ({ data: { node: { file0: null } } })), /有效的文件大小/);
  const submodule = await fetchFileChangeSizes(changes,
    async (path) => path.includes('/contents/')
      ? { type: 'submodule', sha: oid }
      : { files: [{ status: 'added', sha: oid, filename: 'module' }] },
    async () => ({ data: { node: { file0: null } } }));
  assert.equal(submodule[0].addedBytes, 0);
  const bigCommit = { files: Array.from({ length: 100 }, () => ({ status: 'modified', sha: oid })),
    commit: { tree: { sha: oid } }, parents: [{ sha: oldOid }] };
  const treeRequest = async (path) => {
    if (path.includes('/git/trees/')) return {
      truncated: false,
      tree: path.includes(oid)
        ? [{ type: 'blob', path: 'added', size: 12 }, { type: 'blob', path: 'same', size: 99 }]
        : [{ type: 'blob', path: 'removed', size: 7 }, { type: 'blob', path: 'same', size: 10 }],
    };
    if (path.includes(`/commits/${oldOid}`)) return { commit: { tree: { sha: oldOid } } };
    return bigCommit;
  };
  const large = await fetchFileChangeSizes(changes, treeRequest, graphql);
  assert.equal(large[0].addedBytes, 12);
  assert.equal(large[0].removedBytes, 7);
  await assert.rejects(fetchFileChangeSizes(changes, async (path) =>
    path.includes('/git/trees/') ? { truncated: true, tree: [] } : treeRequest(path), graphql), /无法完整读取文件树/);
});

test('private change statistics use the contribution token without exposing repository details', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'profile-private-test-'));
  const readmePath = join(directory, 'README.md');
  const originalFetch = globalThis.fetch;
  const template = sectionNames.map((name) => `<!-- ${name}:START -->\nold\n<!-- ${name}:END -->`).join('\n');
  try {
    await writeFile(readmePath, template);
    const collection = await graphql();
    const request = async (path) => {
      if (path === '/users/example') return user;
      if (path.includes('/repos?')) return [repository];
      if (path.includes('/releases?')) return [];
      throw new Error('Public API should not fetch contribution details');
    };
    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push({ url, authorization: options.headers.Authorization });
      if (url.endsWith('/graphql')) {
        const body = JSON.parse(options.body);
        const result = body.query.includes('viewer { repositories')
          ? { data: { viewer: { repositories: {
            nodes: [{ id: 'private-id', nameWithOwner: 'example/private', isPrivate: true }],
            pageInfo: { hasNextPage: false, endCursor: null },
          } } } }
          : body.variables.repository ? await graphql(body) : collection;
        return { ok: true, json: async () => result };
      }
      return { ok: true, json: async () => ({ files: [
        { status: 'added', sha: oid, filename: 'secret-file' },
      ] }) };
    };
    const options = {
      username: 'example', token: 'public-token', contributionsToken: 'contribution-token',
      readmePath, config: { ...config, includePrivateContributions: true }, request,
    };
    await assert.rejects(updateReadme({ ...options, contributionsToken: '' }), /需要单独配置 CONTRIBUTIONS_TOKEN/);
    assert.equal(await updateReadme(options), true);
    assert.equal(calls.filter((call) => call.url.includes('/commits/')).length, 2);
    assert.ok(calls.some((call) => call.url.endsWith('/graphql')));
    assert.ok(calls.every((call) => call.authorization === 'Bearer contribution-token'));
    assert.ok(calls.some((call) => call.url.includes('/example/private/commits/')));
    const chart = await readFile(join(directory, 'assets', 'daily-ratios.svg'), 'utf8');
    assert.match(chart, /公开及可访问的私有仓库/);
    assert.match(chart, /2026-10-06 当天：提交 2 次；新增文件 200 字节；删除文件 0 字节；新增 40 行；删除 8 行/);
    assert.doesNotMatch(chart, /example\/private|secret-file|private-id|contribution-token|aaaaaaaaaa/);
    const weekly = await readFile(join(directory, 'assets', 'commits.svg'), 'utf8');
    assert.match(weekly, /2026-10-04 当周：3 次提交/);
    assert.match(weekly, /补充的可访问私有仓库/);
    assert.doesNotMatch(weekly, /example\/private|private-id/);
    const readme = await readFile(readmePath, 'utf8');
    globalThis.fetch = async () => ({ ok: false, status: 403 });
    await assert.rejects(updateReadme(options), (error) =>
      /HTTP 403/.test(error.message) && !error.message.includes('example/private'));
    assert.equal(await readFile(readmePath, 'utf8'), readme);
    assert.equal(await readFile(join(directory, 'assets', 'daily-ratios.svg'), 'utf8'), chart);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(directory, { recursive: true });
  }
});

test('RSS and Atom parse single/multiple entries with dates and alternate links', () => {
  const rss = '<rss version="2.0"><channel><item><title>A &amp; B</title><link>https://example.com/a</link><pubDate>Mon, 12 Oct 2026 00:00:00 GMT</pubDate></item></channel></rss>';
  assert.deepEqual(parseFeed(rss), [{
    title: 'A & B', link: 'https://example.com/a', timestamp: Date.parse('2026-10-12T00:00:00Z'),
  }]);
  const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom</title><link rel="self" href="https://example.com/feed"/><link rel="alternate" href="https://example.com/atom"/><updated>2026-10-11T00:00:00Z</updated></entry><entry><title>No date</title><link href="https://example.com/b"/></entry></feed>';
  const entries = parseFeed(atom);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].link, 'https://example.com/atom');
  assert.equal(entries[1].timestamp, null);
  assert.deepEqual(parseFeed('<rss version="2.0"><channel/></rss>'), []);
  assert.deepEqual(parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"/>'), []);
});

test('RSS errors, unsafe links and malformed XML are reported', async () => {
  for (const xml of [
    '<!DOCTYPE rss><rss/>',
    '<rss><channel>',
    '<html/>',
    '<rss><channel><item><title>Unsafe</title><link>javascript:alert(1)</link></item></channel></rss>',
    '<rss><channel><item><title>Missing</title></item></channel></rss>',
    '<rss><channel><item><title>Date</title><link>https://example.com</link><pubDate>nonsense</pubDate></item></channel></rss>',
  ]) assert.throws(() => parseFeed(xml));
  await assert.rejects(fetchArticles(['https://example.com/rss'],
    async () => ({ ok: false, status: 500 })), /HTTP 500/);
  await assert.rejects(fetchArticles(['https://example.com/rss'],
    async () => ({ ok: true, text: async () => 'x'.repeat(2_000_001) })), /2 MB/);
});

test('articles merge across feeds, deduplicate, sort and cap at five', async () => {
  const xml = '<rss><channel>' + Array.from({ length: 7 }, (_, i) =>
    `<item><title>Post ${i}</title><link>https://example.com/${i}</link><pubDate>2026-10-${10 + i}T00:00:00Z</pubDate></item>`).join('') + '</channel></rss>';
  const articles = await fetchArticles(['https://example.com/a', 'https://example.com/b'],
    async () => ({ ok: true, text: async () => xml }));
  assert.equal(articles.length, 5);
  assert.equal(articles[0].title, 'Post 6');
  assert.equal(new Set(articles.map((article) => article.link)).size, 5);
});

test('streaks include yesterday when today is empty and reset after a gap', () => {
  assert.deepEqual(contributionStreaks(calendar), { current: 3, longest: 3 });
  assert.deepEqual(contributionStreaks({ weeks: [] }), { current: 0, longest: 0 });
  const copy = structuredClone(calendar);
  copy.weeks[0].contributionDays.at(-1).contributionCount = 1;
  assert.deepEqual(contributionStreaks(copy), { current: 4, longest: 4 });
  copy.weeks[0].contributionDays.at(-1).contributionCount = 0;
  copy.weeks[0].contributionDays.at(-2).contributionCount = 0;
  assert.equal(contributionStreaks(copy).current, 0);
});

test('generated SVGs include a dated contribution snake and weekly commit chart', () => {
  const stats = { commits: [
    { occurredAt: '2026-10-04T00:00:00Z', commitCount: 2 },
    { occurredAt: '2026-10-06T00:00:00Z', commitCount: 3 },
  ] };
  const assets = renderAssets(user, [repository], calendar, stats.commits);
  assert.equal(Object.keys(assets).length, 6);
  for (const [name, content] of Object.entries(assets)) {
    assert.equal(XMLValidator.validate(content), true, name);
    assert.match(content, /<title id="title">/);
    assert.match(content, /<desc id="desc">/);
    assert.doesNotMatch(content, /<script|<foreignObject|<image|<iframe/);
    assert.ok(!content.includes('Example <&>'));
  }
  assert.match(assets['snake.svg'], /animateMotion/);
  assert.match(assets['snake.svg'], /2026-10-05 — 2026-10-11/);
  assert.match(assets['commits.svg'], /周 T 图/);
  assert.match(assets['stats.svg'], /GitHub 概览/);
  assert.match(assets['commits.svg'], /2026-10-05 — 2026-10-11/);
  assert.match(assets['commits.svg'], /2026-10-04 当周：5 次提交/);
  assert.match(assets['commits.svg'], /T：贡献图中的每周默认分支提交次数/);
  assert.match(assets['stats.svg'], /公开资料 · 获星数统计原创仓库，包含已归档仓库/);
  assert.equal(XMLValidator.validate(assets['commits.svg']), true);
  assert.match(assets['snake.svg'], /animateMotion/);
  assert.equal(escapeXml('<"&\'>'), '&lt;&quot;&amp;&apos;&gt;');
  assert.doesNotMatch(renderSnake({ totalContributions: 0, weeks: [] }), /animateMotion/);
});

test('daily ratio chart groups UTC dates separately, includes empty days and clips outside dates', () => {
  const output = renderDailyRatios([
    { committedDate: '2026-10-04T23:59:59Z', additions: 999, deletions: 1, addedBytes: 999, removedBytes: 1 },
    { committedDate: '2026-10-06T12:00:00Z', additions: 20, deletions: 4, addedBytes: 100, removedBytes: 25 },
    { committedDate: '2026-10-07T00:00:00Z', additions: 5, deletions: 0, addedBytes: 10, removedBytes: 0 },
    { committedDate: '2026-10-08T00:00:00Z', additions: 2, deletions: 8, addedBytes: 10, removedBytes: 50 },
    { committedDate: '2026-10-09T00:00:00Z', additions: 0, deletions: 7, addedBytes: 0, removedBytes: 25 },
  ], calendar);
  assert.ok(output.includes(`2026-10-06 当天：提交 1 次；新增文件 100 字节；删除文件 25 字节；新增 20 行；删除 4 行；Q1 ${Math.log10(100) - Math.log10(25)}；Q2 ${Math.log10(20) - Math.log10(4)}`));
  assert.ok(output.includes(`2026-10-07 当天：提交 1 次；新增文件 10 字节；删除文件 0 字节；新增 5 行；删除 0 行；Q1 1；Q2 ${Math.log10(5)}`));
  assert.ok(output.includes(`2026-10-08 当天：提交 1 次；新增文件 10 字节；删除文件 50 字节；新增 2 行；删除 8 行；Q1 ${Math.log10(10) - Math.log10(50)}；Q2 ${Math.log10(2) - Math.log10(8)}`));
  assert.ok(output.includes(`2026-10-09 当天：提交 1 次；新增文件 0 字节；删除文件 25 字节；新增 0 行；删除 7 行；Q1 ${-Math.log10(25)}；Q2 ${-Math.log10(7)}`));
  assert.match(output, /2026-10-05 当天：提交 0 次；新增文件 0 字节；删除文件 0 字节；新增 0 行；删除 0 行；Q1 0；Q2 0/);
  assert.doesNotMatch(output, /2026-10-04 当天/);
  assert.match(output, /按 UTC 日期统计/);
  assert.equal(XMLValidator.validate(output), true);
  const monthBoundary = renderDailyRatios([
    { committedDate: '2025-12-20T23:59:59Z', additions: 9999, deletions: 0, addedBytes: 9999, removedBytes: 0 },
    { committedDate: '2025-12-21T00:00:00Z', additions: 10, deletions: 0, addedBytes: 10, removedBytes: 0 },
    { committedDate: '2026-01-03T23:59:59Z', additions: 0, deletions: 10, addedBytes: 0, removedBytes: 10 },
    { committedDate: '2026-01-04T00:00:00Z', additions: 9999, deletions: 0, addedBytes: 9999, removedBytes: 0 },
  ], { weeks: [{ contributionDays: [
    { date: '2025-11-30' }, { date: '2026-01-03' },
  ] }] });
  assert.equal((monthBoundary.match(/fill="#34d399"><title>\d{4}-\d{2}-\d{2} 当天/g) ?? []).length, 14);
  assert.match(monthBoundary, /2025-12-21 当天/);
  assert.match(monthBoundary, /2026-01-03 当天/);
  assert.doesNotMatch(monthBoundary, /2025-12-20 当天/);
  assert.doesNotMatch(monthBoundary, /9999/);
  assert.match(monthBoundary, /2025-12-21 当天：提交 1 次；新增文件 10 字节/);
  assert.match(monthBoundary, /2026-01-03 当天：提交 1 次；新增文件 0 字节；删除文件 10 字节/);
  assert.match(monthBoundary, />12-31<\/text>/);
  assert.match(monthBoundary, />01-01<\/text>/);
  const singleDay = renderDailyRatios([], { weeks: [{ contributionDays: [
    { date: '2026-10-11', contributionCount: 0 },
  ] }] });
  assert.match(singleDay, /2026-10-11 当天：提交 0 次/);
  assert.doesNotMatch(singleDay, /NaN|Infinity/);
});

test('daily chart keeps a shared scale and displays individual dates across months', () => {
  const dates = ['2026-10-31', '2026-11-01'];
  const dailyCalendar = { weeks: [{ contributionDays: dates.map((date) => ({ date })) }] };
  const output = renderDailyRatios(
    dates.map((date) => ({ committedDate: `${date}T00:00:00Z`, additions: 2, deletions: 1, addedBytes: 10, removedBytes: 5 })),
    dailyCalendar,
  );
  assert.match(output, /纵轴线性显示 Q 原值/);
  const points = [...output.matchAll(/<circle cx="[^"]+" cy="([^"]+)" r="3" fill="#34d399"><title>(2026-(?:10-31|11-01)) 当天/g)];
  assert.equal(points.length, 2);
  assert.deepEqual(points.map((point) => point[2]), dates);
  assert.equal(points[0][1], points[1][1]);
  assert.equal(XMLValidator.validate(output), true);
});

test('weekly change chart sums additions and deletions separately and clips dates', () => {
  const output = renderWeeklyChanges([
    { committedDate: '2026-10-06T00:00:00Z', additions: 100, deletions: 20 },
    { committedDate: '2026-10-07T00:00:00Z', additions: 3, deletions: 9 },
    { committedDate: '2026-10-04T00:00:00Z', additions: 999, deletions: 999 },
    { committedDate: '2026-10-11T00:00:00Z', additions: 1, deletions: 2 },
  ], calendar);
  assert.match(output, /2026-10-04 当周：新增 103 行，删除 29 行/);
  assert.match(output, /2026-10-11 当周：新增 1 行，删除 2 行/);
  assert.doesNotMatch(output, /999/);
  assert.match(output, /行数不代表工作量或质量/);
  assert.equal(XMLValidator.validate(output), true);
});

test('weekly Q chart aggregates changes independently of T', () => {
  const output = renderWeeklyRatios([
    { committedDate: '2026-10-06T00:00:00Z', additions: 20, deletions: 4, addedBytes: 100, removedBytes: 25 },
    { committedDate: '2026-10-07T00:00:00Z', additions: 10, deletions: 6, addedBytes: 50, removedBytes: 25 },
    { committedDate: '2026-10-11T00:00:00Z', additions: 5, deletions: 0, addedBytes: 10, removedBytes: 0 },
  ], calendar);
  assert.ok(output.includes(`2026-10-04 当周：提交 2 次；新增文件 150 字节；删除文件 50 字节；新增 30 行；删除 10 行；Q1 ${Math.log10(150) - Math.log10(50)}；Q2 ${Math.log10(30) - Math.log10(10)}`));
  assert.ok(output.includes(`2026-10-11 当周：提交 1 次；新增文件 10 字节；删除文件 0 字节；新增 5 行；删除 0 行；Q1 1；Q2 ${Math.log10(5)}`));
  const removed = renderWeeklyRatios([
    { committedDate: '2026-10-06T00:00:00Z', additions: 0, deletions: 7, addedBytes: 0, removedBytes: 25 },
  ], calendar);
  assert.ok(removed.includes(`2026-10-04 当周：提交 1 次；新增文件 0 字节；删除文件 25 字节；新增 0 行；删除 7 行；Q1 ${-Math.log10(25)}；Q2 ${-Math.log10(7)}`));
  assert.match(removed, /2026-10-11 当周：提交 0 次；新增文件 0 字节；删除文件 0 字节；新增 0 行；删除 0 行；Q1 0；Q2 0/);
  const greaterDeletion = renderWeeklyRatios([
    { committedDate: '2026-10-06T00:00:00Z', additions: 2, deletions: 8, addedBytes: 10, removedBytes: 50 },
  ], calendar);
  assert.ok(greaterDeletion.includes(`Q1 ${Math.log10(10) - Math.log10(50)}；Q2 ${Math.log10(2) - Math.log10(8)}`));
  assert.match(output, /<title id="title">周 Q 图<\/title>/);
  assert.match(output, /Q1：新增与删除文件字节数的对数差/);
  assert.match(output, /Q2：新增与删除行数的对数差/);
  assert.doesNotMatch(output, /ratio-frequency|T 提交次数|T \d+ 次/);
  assert.doesNotMatch(output, /NaN|Infinity/);
  assert.equal(XMLValidator.validate(output), true);
});

test('Q chart labels axis with original peak values', () => {
  const output = renderWeeklyRatios([
    { committedDate: '2026-10-06T00:00:00Z', additions: 0, deletions: 0, addedBytes: 1000000, removedBytes: 1 },
  ], calendar);
  assert.match(output, /<text x="4" y="104" font-size="10" fill="#94a3b8">6<\/text>/);
  assert.match(output, /<circle cx="64" cy="100" r="3" fill="#34d399">/);
  assert.match(output, /Q1 6；Q2 0/);
  assert.match(output, /纵轴线性显示 Q 原值/);
});

test('Q charts calculate values when either or both sides equal one', () => {
  const ratioCalendar = { weeks: [{ contributionDays: [{ date: '2026-10-05' }, { date: '2026-10-27' }] }] };
  const commits = [
    { committedDate: '2026-10-06T00:00:00Z', additions: 2, deletions: 4, addedBytes: 2, removedBytes: 4 },
    { committedDate: '2026-10-14T00:00:00Z', additions: 1, deletions: 1, addedBytes: 2, removedBytes: 1 },
    { committedDate: '2026-10-20T00:00:00Z', additions: 0, deletions: 1, addedBytes: 1, removedBytes: 1 },
    { committedDate: '2026-10-27T00:00:00Z', additions: 1, deletions: 4, addedBytes: 1, removedBytes: 4 },
  ];
  for (const render of [renderWeeklyRatios, renderDailyRatios]) {
    const output = render(commits, ratioCalendar);
    assert.ok(output.includes(`新增文件 2 字节；删除文件 1 字节；新增 1 行；删除 1 行；Q1 ${Math.log10(2)}；Q2 0`));
    assert.match(output, /新增文件 1 字节；删除文件 1 字节；新增 0 行；删除 1 行；Q1 0；Q2 0/);
    assert.ok(output.includes(`新增文件 1 字节；删除文件 4 字节；新增 1 行；删除 4 行；Q1 ${-Math.log10(4)}；Q2 ${-Math.log10(4)}`));
    assert.doesNotMatch(output, /未定义/);
    assert.doesNotMatch(output, /ratio-frequency|T 提交次数/);
    assert.equal(XMLValidator.validate(output), true);
    assert.doesNotMatch(output, /NaN|Infinity/);
  }
});

test('Q charts use a linear raw scale for positive and negative values', () => {
  const ratioCalendar = { weeks: [{ contributionDays: [{ date: '2026-10-05' }, { date: '2026-11-02' }] }] };
  const commits = [
    { committedDate: '2026-10-06T00:00:00Z', additions: 0, deletions: 100, addedBytes: 0, removedBytes: 100 },
    { committedDate: '2026-10-13T00:00:00Z', additions: 1, deletions: 10, addedBytes: 1, removedBytes: 10 },
    { committedDate: '2026-10-20T00:00:00Z', additions: 10, deletions: 1, addedBytes: 10, removedBytes: 1 },
    { committedDate: '2026-10-27T00:00:00Z', additions: 100, deletions: 1, addedBytes: 100, removedBytes: 1 },
  ];
  for (const [render, radius, dates] of [
    [renderWeeklyRatios, 3, ['2026-10-04', '2026-10-11', '2026-10-18', '2026-10-25']],
    [renderDailyRatios, 3, ['2026-10-20', '2026-10-22', '2026-10-25', '2026-10-27']],
  ]) {
    const input = render === renderDailyRatios
      ? commits.map((commit, index) => ({ ...commit, committedDate: `${dates[index]}T00:00:00Z` }))
      : commits;
    const output = render(input, ratioCalendar);
    const yFor = (date, q) => Number(output.match(new RegExp(
      `<circle cx="[^"]+" cy="([^"]+)" r="${radius}" fill="#34d399"><title>${date} [^<]+Q1 ${q}；`,
    ))[1]);
    const lower = yFor(dates[0], '-2');
    const negative = yFor(dates[1], '-1');
    const positive = yFor(dates[2], '1');
    const upper = yFor(dates[3], '2');
    const zero = Number(output.match(/<path d="M\d+ ([\d.]+)H\d+" stroke="#94a3b8"\/>/)[1]);
    assert.ok(Math.abs((negative - zero) - (zero - positive)) < 1e-9);
    assert.ok(Math.abs((lower - negative) - (negative - zero)) < 1e-9);
    assert.ok(Math.abs((positive - upper) - (zero - positive)) < 1e-9);
    assert.match(output, />-1<\/text>/);
    assert.match(output, />0<\/text>/);
    assert.match(output, />1<\/text>/);
    assert.equal(XMLValidator.validate(output), true);
    assert.doesNotMatch(output, /NaN|Infinity/);
  }
});

test('ratio charts plot negative values below zero and fill areas to the zero line', () => {
  const commits = [
    { committedDate: '2026-10-06T00:00:00Z', additions: 0, deletions: 10, addedBytes: 10, removedBytes: 0 },
  ];
  for (const [render, radius] of [[renderWeeklyRatios, 3], [renderDailyRatios, 3]]) {
    const output = render(commits, calendar);
    assert.match(output, /新增文件 10 字节；删除文件 0 字节；新增 0 行；删除 10 行；Q1 1；Q2 -1/);
    assert.doesNotMatch(output, /NaN|Infinity/);
    assert.equal(XMLValidator.validate(output), true);
    const zero = Number(output.match(/<path d="M\d+ ([\d.]+)H\d+" stroke="#94a3b8"\/>/)[1]);
    const negative = Number(output.match(new RegExp(`<circle cx="[^"]+" cy="([^"]+)" r="${radius}" fill="#fbbf24"><title>2026-10-0[46] [^<]+Q2 -1`))[1]);
    const positive = Number(output.match(new RegExp(`<circle cx="[^"]+" cy="([^"]+)" r="${radius}" fill="#34d399"><title>2026-10-0[46] [^<]+Q1 1`))[1]);
    assert.ok(negative > zero && positive < zero);
    assert.match(output, new RegExp(`L[\\d.]+,${zero} L[\\d.]+,${zero} Z`));
  }
});

test('ratio chart uses smooth curves and separate colored areas without covering markers', () => {
  const output = renderWeeklyRatios([
    { committedDate: '2026-10-06T00:00:00Z', additions: 20, deletions: 4, addedBytes: 100, removedBytes: 25 },
  ], calendar);
  for (const [key, color] of [
    ['sizeRatio', '#34d399'], ['lineRatio', '#fbbf24'],
  ]) {
    assert.match(output, new RegExp(`<linearGradient id="ratio-${key}"[^>]*><stop offset="0" stop-color="${color}"`));
    assert.match(output, new RegExp(`<path d="M[^"]+ C[^"]+ L[^"]+ Z" fill="url\\(#ratio-${key}\\)"/>`));
    assert.match(output, new RegExp(`<path d="M[^"]+ C[^"]+" fill="none" stroke="${color}"`));
  }
  assert.ok(output.lastIndexOf('fill="url(#ratio-') < output.indexOf('<circle'));
  const singleWeek = renderWeeklyRatios([], { weeks: [{ contributionDays: [
    { date: '2026-10-11', contributionCount: 0 },
  ] }] });
  assert.equal(XMLValidator.validate(singleWeek), true);
  assert.doesNotMatch(singleWeek, /NaN|Infinity/);
});

test('stat cards preserve original star totals and support zero and large counts', () => {
  const output = renderStats({ public_repos: 3, followers: 4, following: 0 }, [
    { ...repository, stargazers_count: 2 },
    { ...repository, archived: true, stargazers_count: 3 },
    { ...repository, fork: true, stargazers_count: 100 },
  ]);
  assert.match(output, /公开仓库: 3; 原创仓库获星: 5; 关注者: 4; 正在关注: 0/);
  for (const label of ['公开仓库', '原创仓库获星', '关注者', '正在关注']) {
    assert.ok(output.includes(`>${label}</text>`));
  }
  assert.equal((output.match(/<path transform=/g) ?? []).length, 4);
  assert.equal(XMLValidator.validate(output), true);
  const large = renderStats({ public_repos: 1_000_000_000, followers: 0, following: 0 }, []);
  assert.doesNotMatch(large, /NaN|Infinity/);
  assert.match(large, />1000000000<\/text>/);
});

test('weekly commit chart includes empty weeks and covers the calendar date range', () => {
  const output = renderWeeklyCommits([
    { occurredAt: '2025-11-02T00:00:00Z', commitCount: 0 },
    { occurredAt: '2026-10-11T00:00:00Z', commitCount: 5 },
  ], { weeks: [{ contributionDays: [
    { date: '2025-11-02', contributionCount: 0 },
    { date: '2026-10-11', contributionCount: 0 },
  ] }] });
  assert.equal(XMLValidator.validate(output), true);
  assert.match(output, /2026-10-11 当周：5 次提交/);
  assert.match(output, /2025-11-02 当周：0 次提交/);
  assert.match(output, /2025-11-02 — 2026-10-11/);
  assert.match(output, /r="2\.5"/);
});

test('weekly chart smoothly connects peaks and zero weeks with a filled area', () => {
  const output = renderWeeklyCommits([
    { occurredAt: '2026-10-11T00:00:00Z', commitCount: 10 },
  ], { weeks: [{ contributionDays: [
    { date: '2026-10-04', contributionCount: 0 },
    { date: '2026-10-18', contributionCount: 0 },
  ] }] });
  const line = 'M54,238 C274.5,238 274.5,82 495,82 C715.5,82 715.5,238 936,238';
  assert.ok(output.includes(`d="${line}" fill="none"`));
  assert.ok(output.includes(`d="${line} L936,238 L54,238 Z" fill="url(#commit-area)"`));
  assert.match(output, /stop-color="#a78bfa".*stop-color="#34d399"/);
  assert.match(output, /2026-10-11 当周：10 次提交/);
  assert.equal(XMLValidator.validate(output), true);

  const singleWeek = renderWeeklyCommits([], { weeks: [{ contributionDays: [
    { date: '2026-10-11', contributionCount: 0 },
  ] }] });
  assert.match(singleWeek, /2026-10-11 当周：0 次提交/);
  assert.doesNotMatch(singleWeek, /NaN|Infinity/);
  assert.equal(XMLValidator.validate(singleWeek), true);
});

test('full update writes every section and chart; repeated update is unchanged; failure preserves files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'profile-features-test-'));
  const readmePath = join(directory, 'README.md');
  const template = 'STATIC INTRO\n### T、Q 的定义与计算\n规则说明保留\n' + sectionNames.map((name) =>
    `<!-- ${name}:START -->\nold\n<!-- ${name}:END -->`).join('\n') + '\nSTATIC END\n';
  try {
    await writeFile(readmePath, template);
    const request = async (path) => {
      if (path === '/users/example') return user;
      if (path.includes('/repos?')) return [repository];
      if (path.includes('/releases?')) return [];
      if (path.includes('/commits/')) return { files: [
        { status: 'added', sha: oid, filename: 'added' }, { status: 'removed', sha: oldOid, filename: 'removed' },
      ] };
      throw new Error(`Unexpected request ${path}`);
    };
    const options = { username: 'example', token: 'fixture-token', readmePath, config, request, contributionRequest: request, graphql };
    assert.equal(await updateReadme(options), true);
    const result = await readFile(readmePath, 'utf8');
    assert.ok(result.startsWith('STATIC INTRO\n### T、Q 的定义与计算\n规则说明保留\n'));
    assert.ok(result.endsWith('\nSTATIC END\n'));
    assert.doesNotMatch(result, /\nold\n/);
    assert.match(result, /snake\.svg/);
    assert.match(result, /commits\.svg/);
    assert.doesNotMatch(result, /changes\.svg/);
    assert.match(result, /ratios\.svg/);
    assert.match(result, /daily-ratios\.svg/);
    assert.match(result, /!\[周 T 图\]\(\.\/assets\/commits\.svg\)/);
    assert.match(result, /!\[周 Q 图\]\(\.\/assets\/ratios\.svg\)/);
    assert.doesNotMatch(result, /最近公开活动|公开活动数量|语言分布|最近 Pull Request|开源贡献/);
    assert.doesNotMatch(result, /最近动态|最新文章|UPDATES:START|BLOG:START/);
    assert.doesNotMatch(result, /ABOUT:|关注方向|正在做|正在学/);
    assert.doesNotMatch(result, /<details>|<summary>/);
    assert.match(result, /mailto:public%40example\.com/);
    assert.match(result, /https:\/\/example\.com/);
    const assetNames = await readdir(join(directory, 'assets'));
    assert.equal(assetNames.length, 6);
    const previousAssets = await Promise.all(assetNames.map((name) =>
      readFile(join(directory, 'assets', name), 'utf8')));
    assert.match(await readFile(join(directory, 'assets', 'changes.svg'), 'utf8'),
      /2026-10-04 当周：新增 20 行，删除 4 行/);
    assert.equal(await updateReadme(options), false);
    await assert.rejects(updateReadme({ ...options, graphql: async () => ({ errors: [{ message: 'Failed' }] }) }), /Failed/);
    await assert.rejects(updateReadme({ ...options, graphql: async (body) =>
      body.variables.repository ? { errors: [{ message: 'History unavailable' }] } : graphql(body),
    }), /History unavailable/);
    assert.equal(await readFile(readmePath, 'utf8'), result);
    assert.deepEqual(await Promise.all(assetNames.map((name) =>
      readFile(join(directory, 'assets', name), 'utf8'))), previousAssets);
    let contributionRequested = false;
    assert.equal(await updateReadme({
      ...options, token: '', contributionsToken: 'dedicated-fixture-token',
      graphql: async (body) => { contributionRequested = true; return graphql(body); },
    }), false);
    assert.equal(contributionRequested, true);
    const pinnedOptions = {
      ...options, config: { ...config, featuredSource: 'pinned', featuredRepositories: ['missing'] },
      pinnedGraphql: async () => pinnedResult([pinnedNode({ nameWithOwner: 'other/demo' }), pinnedNode()]),
    };
    assert.equal(await updateReadme(pinnedOptions), true);
    const pinnedReadme = await readFile(readmePath, 'utf8');
    assert.ok(pinnedReadme.indexOf('[other/demo]') < pinnedReadme.indexOf('[example/demo]'));
    assert.equal(await updateReadme(pinnedOptions), false);
    await assert.rejects(updateReadme({
      ...pinnedOptions, pinnedGraphql: async () => ({ errors: [{ message: 'Pins unavailable' }] }),
    }), /Pins unavailable/);
    assert.equal(await readFile(readmePath, 'utf8'), pinnedReadme);
    assert.deepEqual(await Promise.all(assetNames.map((name) =>
      readFile(join(directory, 'assets', name), 'utf8'))), previousAssets);
    assert.equal(await updateReadme({
      ...pinnedOptions, pinnedGraphql: async () => pinnedResult([]),
    }), true);
    assert.match(await readFile(readmePath, 'utf8'), /暂无公开置顶仓库/);
  } finally {
    await rm(directory, { recursive: true });
  }
});
