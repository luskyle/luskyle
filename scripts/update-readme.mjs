import { readFile, writeFile, rename, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { renderAssets } from './charts.mjs';

const defaultReadme = fileURLToPath(new URL('../README.md', import.meta.url));
const defaultConfig = fileURLToPath(new URL('../profile.config.json', import.meta.url));
export const sectionNames = [
  'PROFILE', 'REPOSITORIES', 'FEATURED', 'RECENT', 'RELEASES',
  'CONTRIBUTIONS', 'COMMITS', 'CONTACT', 'DOCUMENT_UPDATED',
];

export function escapeMarkdown(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]{}|]/g, '\\$&');
}

export function replaceSection(readme, name, content) {
  const start = `<!-- ${name}:START -->`;
  const end = `<!-- ${name}:END -->`;
  const startIndex = readme.indexOf(start);
  const endIndex = readme.indexOf(end);
  if (
    startIndex === -1 || endIndex === -1 ||
    readme.indexOf(start, startIndex + start.length) !== -1 ||
    readme.indexOf(end, endIndex + end.length) !== -1 ||
    endIndex < startIndex + start.length
  ) {
    throw new Error(`README 必须包含唯一且顺序正确的 ${start} / ${end}`);
  }
  return `${readme.slice(0, startIndex + start.length)}\n${content}\n${readme.slice(endIndex)}`;
}

export function renderRepositories(repositories, limit = 6) {
  const featured = repositories
    .filter((repo) => !repo.fork && !repo.archived)
    .sort((a, b) => b.stargazers_count - a.stargazers_count ||
      b.updated_at.localeCompare(a.updated_at) || a.name.localeCompare(b.name))
    .slice(0, limit);
  if (!featured.length) return '暂时没有可展示的公开原创仓库。';
  return [
    '| 仓库 | 简介 | 语言 | Stars |',
    '| --- | --- | --- | ---: |',
    ...featured.map((repo) =>
      `| [${escapeMarkdown(repo.name)}](${repo.html_url}) | ${escapeMarkdown(repo.description) || '—'} | ${escapeMarkdown(repo.language) || '—'} | ${repo.stargazers_count} |`),
  ].join('\n');
}

const retryableStatuses = new Set([500, 502, 503, 504]);
const maxRequestAttempts = 3;
const retryBaseDelayMs = 1000;

export async function githubRequest(path, token, fetchImpl = fetch, body, redactPath = false,
  { attempts = maxRequestAttempts, baseDelayMs = retryBaseDelayMs, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'profile-readme-updater',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  for (let attempt = 1; ; attempt += 1) {
    const retry = async () => {
      if (attempt >= attempts) return false;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
      return true;
    };
    let response;
    try {
      response = await fetchImpl(`https://api.github.com${path}`, {
        headers,
        signal: AbortSignal.timeout(30_000),
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      if (await retry()) continue;
      throw error;
    }
    if (!response.ok) {
      if (retryableStatuses.has(response.status) && await retry()) continue;
      throw new Error(`GitHub API ${redactPath ? '贡献数据请求' : path} 返回 HTTP ${response.status}；请检查用户名、Token 和 API 限额。`);
    }
    return response.json();
  }
}

export function validateConfig(config) {
  if (config.includePrivateContributions !== undefined && typeof config.includePrivateContributions !== 'boolean') {
    throw new Error('includePrivateContributions 必须是布尔值。');
  }
  if (config.featuredSource !== undefined && !['manual', 'pinned'].includes(config.featuredSource)) {
    throw new Error('featuredSource 必须是 manual 或 pinned。');
  }
  if (!Array.isArray(config.featuredRepositories) || !config.featuredRepositories.every((value) => typeof value === 'string')) {
    throw new Error('配置 featuredRepositories 必须是字符串数组。');
  }
  if (!config.featuredRepositories.every((name) => /^[a-z\d_.-]+$/i.test(name))) {
    throw new Error('精选仓库名称无效。');
  }
  return config;
}

function renderFeaturedTable(repositories) {
  return [
    '| 精选项目 | 简介 | 语言 | Stars | Forks |',
    '| --- | --- | --- | ---: | ---: |',
    ...repositories.map((repo) =>
      `| [${escapeMarkdown(repo.full_name || repo.name)}](${repo.html_url}) | ${escapeMarkdown(repo.description) || '暂未填写仓库简介。'} | ${escapeMarkdown(repo.language) || '资料 / 文档'} | ${repo.stargazers_count} | ${repo.forks_count ?? 0} |`),
  ].join('\n');
}

export function renderFeatured(repositories, names) {
  if (!names.length) return '尚未配置精选项目。';
  return renderFeaturedTable(names.map((name) => {
    const repo = repositories.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (!repo) throw new Error(`精选仓库 ${name} 不存在或不是此账号的公开仓库。`);
    return repo;
  }));
}

export async function fetchPinnedRepositories(username, token, graphql = (body) => githubRequest('/graphql', token, fetch, body)) {
  if (!token) throw new Error('读取 GitHub 置顶仓库需要 GITHUB_TOKEN。');
  const result = await graphql({
    query: 'query($login: String!) { user(login: $login) { pinnedItems(first: 6, types: REPOSITORY) { nodes { ... on Repository { name nameWithOwner url description primaryLanguage { name } stargazerCount forkCount isPrivate } } } } }',
    variables: { login: username },
  });
  if (result.errors?.length) {
    throw new Error(`置顶仓库请求失败：${result.errors.map((error) => error.message).join('; ')}`);
  }
  const nodes = result.data?.user?.pinnedItems?.nodes;
  if (!Array.isArray(nodes) || nodes.some((node) => !node || typeof node.isPrivate !== 'boolean' ||
    typeof node.nameWithOwner !== 'string' || typeof node.url !== 'string' ||
    !Number.isInteger(node.stargazerCount) || !Number.isInteger(node.forkCount))) {
    throw new Error('GitHub GraphQL 未返回有效的置顶仓库列表。');
  }
  return nodes.filter((repo) => !repo.isPrivate).map((repo) => ({
    name: repo.name,
    full_name: repo.nameWithOwner,
    html_url: repo.url,
    description: repo.description,
    language: repo.primaryLanguage?.name ?? null,
    stargazers_count: repo.stargazerCount,
    forks_count: repo.forkCount,
  }));
}

export function renderPinnedRepositories(repositories) {
  return repositories.length
    ? renderFeaturedTable(repositories)
    : 'GitHub 主页暂无公开置顶仓库。可在主页 Customize your pins 中设置。';
}

export function renderRecent(repositories) {
  const recent = repositories.filter((repo) => !repo.fork && !repo.archived && repo.pushed_at)
    .sort((a, b) => b.pushed_at.localeCompare(a.pushed_at) || a.name.localeCompare(b.name))
    .slice(0, 3);
  return recent.length ? recent.map((repo) =>
    `- **[${escapeMarkdown(repo.name)}](${repo.html_url})** · 最近推送 ${repo.pushed_at.slice(0, 10)}\n  ${escapeMarkdown(repo.description) || '暂未填写仓库简介。'}`).join('\n')
    : '暂无可展示的近期维护项目。';
}

export function renderReleases(releases) {
  const recent = releases.filter((release) => !release.draft && !release.prerelease && release.published_at)
    .sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, 5);
  return recent.length ? recent.map((release) =>
    `- ${release.published_at.slice(0, 10)} · **${escapeMarkdown(release.repository)}** · [${escapeMarkdown(release.tag_name)}](${release.html_url})`).join('\n')
    : '公开原创仓库暂无正式 Release。';
}

export async function fetchContributionData(username, token, graphql = (body) => githubRequest('/graphql', token, fetch, body), includePrivate = false) {
  if (!token) return null;
  const data = await graphql({
    query: 'query($login: String!) { user(login: $login) { id contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } commitContributionsByRepository(maxRepositories: 100) { repository { id nameWithOwner isPrivate } contributions(first: 100) { nodes { occurredAt commitCount } } } } } }',
    variables: { login: username },
  });
  if (data.errors?.length) throw new Error(`贡献数据请求失败：${data.errors.map((error) => error.message).join('; ')}`);
  const collection = data.data?.user?.contributionsCollection;
  const calendar = collection?.contributionCalendar;
  if (!calendar) throw new Error('GitHub GraphQL 未返回贡献日历。');
  const dailyTotal = calendar.weeks.flatMap((week) => week.contributionDays)
    .reduce((sum, day) => sum + day.contributionCount, 0);
  if (dailyTotal !== calendar.totalContributions) {
    throw new Error(`贡献日历总数 ${calendar.totalContributions} 与每日合计 ${dailyTotal} 不一致。`);
  }
  const repositories = collection.commitContributionsByRepository;
  if (!Array.isArray(repositories)) throw new Error('GitHub GraphQL 未返回每周提交统计。');
  const commits = repositories.flatMap((repository) => {
    if (!Array.isArray(repository.contributions?.nodes)) {
      throw new Error('GitHub GraphQL 返回了无效的提交贡献记录。');
    }
    return repository.contributions.nodes;
  });
  for (const contribution of commits) {
    if (
      typeof contribution.occurredAt !== 'string' ||
      !Number.isFinite(Date.parse(contribution.occurredAt)) ||
      !Number.isInteger(contribution.commitCount) ||
      contribution.commitCount < 0
    ) {
      throw new Error('GitHub GraphQL 返回了无效的提交贡献记录。');
    }
  }
  const authorId = data.data.user.id;
  if (typeof authorId !== 'string' || !authorId) throw new Error('GitHub GraphQL 未返回有效的用户 ID。');
  const days = calendar.weeks.flatMap((week) => week.contributionDays);
  if (!days.length) throw new Error('GitHub GraphQL 返回的贡献日历为空。');
  const since = `${days[0].date}T00:00:00Z`;
  const until = `${days.at(-1).date}T23:59:59Z`;
  const historyRepositories = repositories.map(({ repository }) => ({ repository, discoveredPrivate: false }));
  if (includePrivate) {
    const knownIds = new Set(historyRepositories.map(({ repository }) => repository?.id));
    const seenCursors = new Set();
    let cursor = null;
    do {
      const result = await graphql({
        query: 'query($cursor: String) { viewer { repositories(first: 100, after: $cursor, privacy: PRIVATE, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) { nodes { id nameWithOwner isPrivate } pageInfo { hasNextPage endCursor } } } }',
        variables: { cursor },
      });
      if (result.errors?.length) throw new Error('私有仓库列表请求失败，请检查权限和 API 限额。');
      const page = result.data?.viewer?.repositories;
      if (!Array.isArray(page?.nodes) || typeof page.pageInfo?.hasNextPage !== 'boolean' ||
        page.nodes.some((repository) => !repository || typeof repository.id !== 'string' || !repository.id ||
          typeof repository.nameWithOwner !== 'string' ||
          !/^[a-z\d_.-]+\/[a-z\d_.-]+$/i.test(repository.nameWithOwner) || repository.isPrivate !== true)) {
        throw new Error('GitHub GraphQL 返回了无效的私有仓库列表。');
      }
      for (const repository of page.nodes) {
        if (!knownIds.has(repository.id)) {
          historyRepositories.push({ repository, discoveredPrivate: true });
          knownIds.add(repository.id);
        }
      }
      if (!page.pageInfo.hasNextPage) break;
      cursor = page.pageInfo.endCursor;
      if (typeof cursor !== 'string' || !cursor || seenCursors.has(cursor)) {
        throw new Error('GitHub GraphQL 返回了无效的私有仓库分页游标。');
      }
      seenCursors.add(cursor);
    } while (true);
  }
  const changes = [];
  for (const { repository, discoveredPrivate } of historyRepositories) {
    if (!repository || typeof repository.id !== 'string' || typeof repository.nameWithOwner !== 'string' ||
      !/^[a-z\d_.-]+\/[a-z\d_.-]+$/i.test(repository.nameWithOwner) || typeof repository.isPrivate !== 'boolean') {
      throw new Error('GitHub GraphQL 返回了无效的贡献仓库。');
    }
    if (repository.isPrivate && !includePrivate) continue;
    let cursor = null;
    const seenCursors = new Set();
    do {
      const historyResult = await graphql({
        query: 'query($repository: ID!, $author: ID!, $since: GitTimestamp!, $until: GitTimestamp!, $cursor: String) { node(id: $repository) { ... on Repository { defaultBranchRef { target { ... on Commit { history(first: 25, after: $cursor, author: { id: $author }, since: $since, until: $until) { nodes { oid committedDate additions deletions } pageInfo { hasNextPage endCursor } } } } } } } }',
        variables: { repository: repository.id, author: authorId, since, until, cursor },
      });
      if (historyResult.errors?.length) {
        const detail = repository.isPrivate ? '私有仓库查询失败，请检查权限和 API 限额。' : historyResult.errors.map((error) => error.message).join('; ');
        throw new Error(`提交改动量请求失败：${detail}`);
      }
      if (discoveredPrivate && historyResult.data?.node?.defaultBranchRef === null) break;
      const history = historyResult.data?.node?.defaultBranchRef?.target?.history;
      if (!Array.isArray(history?.nodes) || typeof history.pageInfo?.hasNextPage !== 'boolean' ||
        history.nodes.some((commit) => !commit || typeof commit.committedDate !== 'string' ||
          !/^[a-f\d]{40}$/i.test(commit.oid) ||
          !Number.isFinite(Date.parse(commit.committedDate)) ||
          !Number.isSafeInteger(commit.additions) || commit.additions < 0 ||
          !Number.isSafeInteger(commit.deletions) || commit.deletions < 0)) {
        throw new Error('GitHub GraphQL 返回了无效的提交改动量记录。');
      }
      changes.push(...history.nodes.map((commit) => ({ ...commit, repository })));
      if (discoveredPrivate) {
        commits.push(...history.nodes.map((commit) => ({ occurredAt: commit.committedDate, commitCount: 1 })));
      }
      if (!history.pageInfo.hasNextPage) break;
      cursor = history.pageInfo.endCursor;
      if (typeof cursor !== 'string' || !cursor || seenCursors.has(cursor)) {
        throw new Error('GitHub GraphQL 返回了无效的提交历史分页游标。');
      }
      seenCursors.add(cursor);
    } while (true);
  }
  return { calendar, commits, changes };
}

export async function fetchFileChangeSizes(changes, request, graphql) {
  const fileLists = new Array(changes.length);
  const treeTotals = new Array(changes.length);
  let next = 0;
  const identifier = (repository, oid) => repository.isPrivate ? '私有仓库' : `${repository.nameWithOwner} ${oid}`;
  async function treeFiles(repository, tree) {
    const result = await request(`/repos/${repository.nameWithOwner}/git/trees/${tree}?recursive=1`);
    if (result.truncated !== false || !Array.isArray(result.tree) ||
      result.tree.some((entry) => entry.type === 'blob' &&
        (typeof entry.path !== 'string' || !Number.isSafeInteger(entry.size) || entry.size < 0))) {
      throw new Error(`无法完整读取文件树：${identifier(repository, tree)}。`);
    }
    return new Map(result.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.size]));
  }
  async function worker() {
    while (next < changes.length) {
      const index = next++;
      const { repository, oid } = changes[index];
      const files = [];
      let firstPage;
      for (let page = 1; page <= 30; page += 1) {
        const result = await request(`/repos/${repository.nameWithOwner}/commits/${oid}?per_page=100&page=${page}`);
        if (page === 1) firstPage = result;
        if (!Array.isArray(result.files) || result.files.some((file) =>
          typeof file.status !== 'string' ||
          (['added', 'removed'].includes(file.status) &&
            (!/^[a-f\d]{40}$/i.test(file.sha) || typeof file.filename !== 'string' || !file.filename)))) {
          throw new Error(`GitHub API 返回了无效的提交文件清单：${identifier(repository, oid)} 第 ${page} 页。`);
        }
        files.push(...result.files.filter((file) => file.status === 'added' || file.status === 'removed')
          .map((file) => ({ ...file, ref: file.status === 'added' ? oid : firstPage.parents?.[0]?.sha })));
        if (result.files.length < 100) break;
        if (page === 30) {
          const tree = firstPage.commit?.tree?.sha;
          const parents = firstPage.parents;
          if (!/^[a-f\d]{40}$/i.test(tree) || !Array.isArray(parents) ||
            parents.some((parent) => !/^[a-f\d]{40}$/i.test(parent.sha))) {
            throw new Error(`无法读取超大提交的文件树：${identifier(repository, oid)}。`);
          }
          const current = await treeFiles(repository, tree);
          let previous = new Map();
          if (parents.length) {
            const parent = await request(`/repos/${repository.nameWithOwner}/commits/${parents[0].sha}?per_page=1&page=1`);
            const parentTree = parent.commit?.tree?.sha;
            if (!/^[a-f\d]{40}$/i.test(parentTree)) {
              throw new Error(`无法读取超大提交父版本的文件树：${identifier(repository, oid)}。`);
            }
            previous = await treeFiles(repository, parentTree);
          }
          let addedBytes = 0;
          let removedBytes = 0;
          for (const [path, size] of current) if (!previous.has(path)) addedBytes += size;
          for (const [path, size] of previous) if (!current.has(path)) removedBytes += size;
          treeTotals[index] = { addedBytes, removedBytes };
          break;
        }
      }
      fileLists[index] = treeTotals[index] ? [] : files;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, changes.length) }, () => worker()));
  const objectsByRepository = new Map();
  for (let index = 0; index < changes.length; index += 1) {
    const repository = changes[index].repository;
    if (!objectsByRepository.has(repository.id)) objectsByRepository.set(repository.id, new Map());
    const objects = objectsByRepository.get(repository.id);
    for (const file of fileLists[index]) objects.set(file.sha, { ...file, repository });
  }
  const sizesByRepository = new Map();
  for (const [repository, objectMap] of objectsByRepository) {
    const objects = [...objectMap.keys()];
    const repositoryInfo = objectMap.values().next().value?.repository;
    const sizes = new Map();
    sizesByRepository.set(repository, sizes);
    for (let offset = 0; offset < objects.length; offset += 100) {
      const batch = objects.slice(offset, offset + 100);
      const fields = batch.map((oid, index) =>
        `file${index}: object(oid: "${oid}") { __typename ... on Blob { byteSize } }`).join(' ');
      const result = await graphql({
        query: `query($repository: ID!) { node(id: $repository) { ... on Repository { ${fields} } } }`,
        variables: { repository },
      });
      if (result.errors?.length) {
        const detail = repositoryInfo.isPrivate ? '私有仓库查询失败，请检查权限和 API 限额。' : result.errors.map((error) => error.message).join('; ');
        throw new Error(`文件大小请求失败：${detail}`);
      }
      for (const [index, oid] of batch.entries()) {
        const object = result.data?.node?.[`file${index}`];
        if (object === null) {
          const file = objectMap.get(oid);
          if (!/^[a-f\d]{40}$/i.test(file.ref)) {
            throw new Error(`无法验证缺失的文件对象：${identifier(file.repository, oid)}。`);
          }
          const path = file.filename.split('/').map(encodeURIComponent).join('/');
          const contents = await request(`/repos/${file.repository.nameWithOwner}/contents/${path}?ref=${file.ref}`);
          if (contents?.type === 'submodule' && contents.sha === oid) {
            sizes.set(oid, 0);
            continue;
          }
        }
        if (object?.__typename !== 'Blob' || !Number.isSafeInteger(object.byteSize) || object.byteSize < 0) {
          throw new Error(`GitHub GraphQL 未返回有效的文件大小：${identifier(objectMap.get(oid).repository, oid)} (${object?.__typename ?? 'null'})；子模块等非文件对象不受支持。`);
        }
        sizes.set(oid, object.byteSize);
      }
    }
  }
  return changes.map((commit, index) => {
    if (treeTotals[index]) return { ...commit, ...treeTotals[index] };
    const sizes = sizesByRepository.get(commit.repository.id);
    let addedBytes = 0;
    let removedBytes = 0;
    for (const file of fileLists[index]) {
      if (file.status === 'added') addedBytes += sizes.get(file.sha);
      else removedBytes += sizes.get(file.sha);
    }
    return { ...commit, addedBytes, removedBytes };
  });
}

export async function fetchCalendar(username, token, graphql) {
  const data = await fetchContributionData(username, token, graphql);
  return data?.calendar ?? null;
}

export function parseFeed(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('RSS 不允许 DTD 或实体声明。');
  const validation = XMLValidator.validate(xml);
  if (validation !== true) throw new Error(`RSS XML 无效：${validation.err.msg}`);
  const parsed = new XMLParser({ ignoreAttributes: false, trimValues: true }).parse(xml);
  const atom = Object.hasOwn(parsed, 'feed');
  const raw = atom ? parsed.feed.entry : parsed.rss?.channel?.item;
  if (!atom && !Object.hasOwn(parsed.rss ?? {}, 'channel')) throw new Error('仅支持 RSS 2.0 或 Atom 源。');
  const items = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  return items.map((item) => {
    const links = Array.isArray(item.link) ? item.link : [item.link];
    const link = atom
      ? links.find((entry) => entry && (!entry['@_rel'] || entry['@_rel'] === 'alternate'))?.['@_href']
      : item.link;
    const title = typeof item.title === 'object' ? item.title['#text'] : item.title;
    const date = item.pubDate || item.published || item.updated;
    const timestamp = date ? Date.parse(date) : null;
    if (!title || typeof link !== 'string' || !['https:', 'http:'].includes(new URL(link).protocol)) {
      throw new Error('RSS 文章缺少有效标题或 HTTP(S) 链接。');
    }
    if (date && !Number.isFinite(timestamp)) throw new Error('RSS 文章日期无效。');
    return { title: String(title), link: new URL(link).href, timestamp };
  });
}

export async function fetchArticles(feeds, fetchImpl = fetch) {
  const articles = [];
  for (const feed of feeds) {
    const response = await fetchImpl(feed, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`RSS 请求失败：HTTP ${response.status} (${feed})`);
    const xml = await response.text();
    if (Buffer.byteLength(xml) > 2_000_000) throw new Error('RSS 源超过 2 MB 限制。');
    articles.push(...parseFeed(xml));
  }
  const unique = [...new Map(articles.map((article) => [article.link, article])).values()];
  return unique.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)).slice(0, 5);
}

async function writeChanged(path, content) {
  let previous;
  try {
    previous = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (previous === content) return false;
  const temporaryPath = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, content, { encoding: 'utf8', flag: 'wx' });
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
  return true;
}

export async function updateReadme({
  username = process.env.PROFILE_USERNAME || process.env.GITHUB_REPOSITORY_OWNER || 'luskyle',
  token = process.env.GITHUB_TOKEN,
  readmePath = defaultReadme,
  contributionsToken = process.env.CONTRIBUTIONS_TOKEN,
  request = (path) => githubRequest(path, token),
  contributionRequest,
  configPath = defaultConfig,
  config,
  graphql,
  pinnedGraphql,
  now = () => new Date(),
} = {}) {
  if (!/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username)) {
    throw new Error('PROFILE_USERNAME 不是有效的 GitHub 用户名。');
  }
  config = validateConfig(config ?? JSON.parse(await readFile(configPath, 'utf8')));
  if (config.includePrivateContributions && !contributionsToken) {
    throw new Error('统计私有仓库需要单独配置 CONTRIBUTIONS_TOKEN。');
  }
  const effectiveContributionsToken = contributionsToken || token;
  contributionRequest ??= (path) => githubRequest(path, effectiveContributionsToken, fetch, undefined, true);
  const readme = await readFile(readmePath, 'utf8');
  // Validate markers before making API requests or changing the file.
  for (const name of sectionNames) {
    replaceSection(readme, name, '');
  }
  const user = await request(`/users/${username}`);
  const repositories = [];
  for (let page = 1; ; page += 1) {
    const batch = await request(`/users/${username}/repos?type=owner&per_page=100&page=${page}`);
    repositories.push(...batch);
    if (batch.length < 100) break;
  }
  const releases = [];
  for (const repo of repositories.filter((item) => !item.fork)) {
    const batch = await request(`/repos/${username}/${encodeURIComponent(repo.name)}/releases?per_page=5`);
    releases.push(...batch.map((release) => ({ ...release, repository: repo.name })));
  }
  const contributionData = await fetchContributionData(username, effectiveContributionsToken, graphql, config.includePrivateContributions);
  const calendar = contributionData?.calendar ?? null;
  const changes = calendar
    ? await fetchFileChangeSizes(contributionData.changes, contributionRequest,
      graphql ?? ((body) => githubRequest('/graphql', effectiveContributionsToken, fetch, body)))
    : [];
  const pinned = config.featuredSource === 'pinned'
    ? await fetchPinnedRepositories(username, token, pinnedGraphql)
    : null;
  const sections = {
    PROFILE: '![GitHub 公开资料四格数据卡片](./assets/stats.svg)',
    REPOSITORIES: renderRepositories(repositories),
    FEATURED: pinned === null
      ? renderFeatured(repositories, config.featuredRepositories)
      : renderPinnedRepositories(pinned),
    RECENT: renderRecent(repositories),
    RELEASES: renderReleases(releases),
    CONTRIBUTIONS: calendar
      ? '![过去一年贡献蛇动画](./assets/snake.svg)'
      : '未配置 `GITHUB_TOKEN` 或 `CONTRIBUTIONS_TOKEN`，无法生成贡献蛇动画。工作流会使用自带 Token 自动生成；本地请通过环境变量提供 Token。',
    COMMITS: calendar
      ? '![周 T 图](./assets/commits.svg)\n\n![周 Q 图](./assets/ratios.svg)\n\n![近两周日 Q 图](./assets/daily-ratios.svg)'
      : '未配置 `GITHUB_TOKEN` 或 `CONTRIBUTIONS_TOKEN`，无法生成每周提交统计图。',
    CONTACT: `[GitHub · ${escapeMarkdown(user.login)}](https://github.com/${user.login})` +
      (user.email ? ` · [公开邮箱](mailto:${encodeURIComponent(user.email)})` : '') +
      (user.blog && /^https?:\/\//i.test(user.blog) ? ` · [个人网站](<${new URL(user.blog).href}>)` : ''),
    DOCUMENT_UPDATED: `文档更新时间：${now().toISOString().slice(0, 10)}（UTC）`,
  };
  let updated = readme;
  for (const [name, content] of Object.entries(sections)) updated = replaceSection(updated, name, content);
  const assets = renderAssets(user, repositories, calendar, contributionData?.commits ?? [], changes, config.includePrivateContributions);
  const assetsPath = join(dirname(readmePath), 'assets');
  await mkdir(assetsPath, { recursive: true });
  let changed = false;
  for (const [name, content] of Object.entries(assets)) {
    changed = await writeChanged(join(assetsPath, name), content) || changed;
  }
  return await writeChanged(readmePath, updated) || changed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const changed = await updateReadme();
    console.log(changed ? 'README 动态区域已更新。' : '数据未变化，无需更新。');
  } catch (error) {
    console.error('README 更新失败：', error);
    process.exitCode = 1;
  }
}
