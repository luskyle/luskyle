export function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
}

function svg(title, description, width, height, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">
<title id="title">${escapeXml(title)}</title><desc id="desc">${escapeXml(description)}</desc>
<rect width="${width}" height="${height}" rx="20" fill="#0f172a"/>
<g font-family="Arial, sans-serif" fill="#e2e8f0">${body}</g>
</svg>\n`;
}

function text(x, y, value, size = 14, fill = '#e2e8f0') {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}">${escapeXml(value)}</text>`;
}

export function renderStats(user, repositories) {
  const stars = repositories.filter((repo) => !repo.fork)
    .reduce((sum, repo) => sum + repo.stargazers_count, 0);
  const entries = [
    ['公开仓库', user.public_repos, '#38bdf8', 'REPOSITORIES', 'M4 3h12v18H4zM8 7h4M8 11h4M8 15h4M16 8h4v13h-4'],
    ['原创仓库获星', stars, '#a78bfa', 'STARS', 'm12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'],
    ['关注者', user.followers, '#34d399', 'FOLLOWERS', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M17 4a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.87'],
    ['正在关注', user.following, '#fbbf24', 'FOLLOWING', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M17 8h6M20 5v6'],
  ];
  const cards = entries.map(([label, value, color, caption, icon], index) => {
    const x = 24 + index * 232;
    const valueSize = Math.min(38, 170 / Math.max(1, String(value).length) / 0.65);
    return `<g transform="translate(${x} 76)">` +
      `<rect width="216" height="142" rx="16" fill="url(#stats-card)" stroke="#31435d"/>` +
      `<rect x="18" width="48" height="3" rx="1.5" fill="${color}" fill-opacity=".85"/>` +
      `<rect x="158" y="17" width="40" height="40" rx="12" fill="${color}" fill-opacity=".10" stroke="${color}" stroke-opacity=".22"/>` +
      `<path transform="translate(166 25)" d="${icon}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>` +
      text(18, 35, label, 14, '#dbe7f5') +
      `<text x="18" y="55" font-size="9" letter-spacing="1.1" fill="#8194ad">${caption}</text>` +
      `<text x="18" y="111" font-size="${valueSize}" font-weight="600" fill="#f8fafc">${escapeXml(value)}</text>` +
      `<path d="M18 127H198" stroke="#33465e" stroke-opacity=".8"/>` +
      `</g>`;
  }).join('');
  return svg('GitHub 概览', entries.map(([label, value]) => `${label}: ${value}`).join('; '),
    960, 242,
    `<defs><linearGradient id="stats-card" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#1b2c43"/><stop offset="1" stop-color="#121e30"/>` +
    `</linearGradient></defs>` +
    `<g font-family="Microsoft YaHei, Noto Sans CJK SC, Arial, sans-serif">` +
    `<circle cx="29" cy="28" r="4" fill="#38bdf8"/>` +
    text(42, 35, 'GitHub 概览', 21, '#f8fafc') +
    text(24, 57, '公开资料 · 获星数统计原创仓库，包含已归档仓库', 12, '#94a3b8') +
    `<text x="936" y="34" text-anchor="end" font-size="10" letter-spacing="1.4" fill="#8194ad">PUBLIC PROFILE</text>` +
    cards + `</g>`);
}

export function flattenDays(calendar) {
  return calendar.weeks.flatMap((week) => week.contributionDays);
}

export function contributionStreaks(calendar) {
  const days = flattenDays(calendar);
  let longest = 0;
  let running = 0;
  for (const day of days) {
    running = day.contributionCount > 0 ? running + 1 : 0;
    longest = Math.max(longest, running);
  }
  // Today can still receive contributions; yesterday's streak remains active.
  let index = days.length - 1;
  if (index >= 0 && days[index].contributionCount === 0) index -= 1;
  let current = 0;
  while (index >= 0 && days[index--].contributionCount > 0) current += 1;
  return { current, longest };
}

export function renderSnake(calendar) {
  const days = flattenDays(calendar);
  const maximum = Math.max(1, ...days.map((day) => day.contributionCount));
  const width = Math.max(640, calendar.weeks.length * 16 + 70);
  const points = [];
  const cells = calendar.weeks.map((week, column) =>
    week.contributionDays.map((day) => {
      const x = 35 + column * 16;
      const y = 85 + new Date(`${day.date}T00:00:00Z`).getUTCDay() * 16;
      const level = day.contributionCount === 0 ? 0 : Math.min(4, Math.ceil(day.contributionCount / maximum * 4));
      if (level > 0) points.push([x + 6, y + 6]);
      return `<rect x="${x}" y="${y}" width="12" height="12" rx="3" fill="${['#1e293b', '#064e3b', '#059669', '#34d399', '#a7f3d0'][level]}"><title>${escapeXml(day.date)}: ${day.contributionCount} contributions</title></rect>`;
    }).join('')).join('');
  const { current, longest } = contributionStreaks(calendar);
  const title = 'Contribution Snake';
  const path = points.slice(-40).map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
  const animation = points.length > 1
    ? Array.from({ length: 6 }, (_, index) =>
      `<circle r="${index === 5 ? 5 : 3.5}" fill="${index === 5 ? '#fbbf24' : '#38bdf8'}" opacity="${0.3 + index * 0.14}"><animateMotion begin="-${index * 0.12}s" dur="16s" repeatCount="indefinite" path="${path}"/></circle>`).join('')
    : '';
  const dateRange = `${days[0]?.date ?? ''} — ${days.at(-1)?.date ?? ''}`;
  return svg(title, `${calendar.totalContributions} token-visible contributions. Current streak ${current} days; longest ${longest} days. Date range: ${dateRange}. Private contributions depend on token access. Animation follows recent active cells, not commit order.`,
    width, 245, text(24, 35, title, 21) +
    text(24, 60, `${calendar.totalContributions} token-visible contributions · current ${current}d · longest ${longest}d`, 13, '#94a3b8') +
    cells + animation + text(24, 225, `${dateRange} · animated contribution history`, 12, '#94a3b8'));
}

function calendarWeeks(calendar) {
  const days = flattenDays(calendar);
  const today = new Date().toISOString().slice(0, 10);
  const firstDate = days[0]?.date ?? today;
  const lastDate = days.at(-1)?.date ?? today;
  const startOfWeek = (date) => {
    const value = new Date(`${date.slice(0, 10)}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() - value.getUTCDay());
    return value.toISOString().slice(0, 10);
  };
  const firstWeek = new Date(`${startOfWeek(firstDate)}T00:00:00Z`);
  const lastWeek = new Date(`${startOfWeek(lastDate)}T00:00:00Z`);
  const weekCount = Math.round((lastWeek - firstWeek) / 604_800_000) + 1;
  const weeks = Array.from({ length: weekCount }, (_, index) => {
    const date = new Date(firstWeek);
    date.setUTCDate(date.getUTCDate() + index * 7);
    return date.toISOString().slice(0, 10);
  });
  return { firstDate, lastDate, weeks, startOfWeek };
}

function smoothLine(points) {
  return points.map(([x, y], index) => {
    if (index === 0) return `M${x},${y}`;
    const [previousX, previousY] = points[index - 1];
    const midpointX = (previousX + x) / 2;
    return `C${midpointX},${previousY} ${midpointX},${y} ${x},${y}`;
  }).join(' ');
}

export function renderWeeklyCommits(contributions, calendar, includePrivate = false) {
  const { firstDate, lastDate, weeks, startOfWeek } = calendarWeeks(calendar);
  const totals = new Map(weeks.map((week) => [week, 0]));
  for (const contribution of contributions) {
    const week = startOfWeek(contribution.occurredAt);
    if (totals.has(week)) totals.set(week, totals.get(week) + contribution.commitCount);
  }
  const values = weeks.map((week) => totals.get(week));
  const max = Math.max(1, ...values);
  const width = 960;
  const left = 54;
  const right = width - 24;
  const top = 82;
  const bottom = 238;
  const points = values.map((value, index) => {
    const x = values.length === 1 ? (left + right) / 2 : left + index * (right - left) / (values.length - 1);
    const y = bottom - value / max * (bottom - top);
    return [x, y];
  });
  const grid = Array.from({ length: 4 }, (_, index) => {
    const y = top + index * (bottom - top) / 3;
    const value = Math.round(max * (3 - index) / 3);
    return `<path d="M${left} ${y}H${right}" stroke="#334155" stroke-width="1"/>` +
      text(16, y + 4, value, 10, '#94a3b8');
  }).join('');
  const line = smoothLine(points);
  const area = `${line} L${points.at(-1)[0]},${bottom} L${points[0][0]},${bottom} Z`;
  const markers = points.map(([x, y], index) =>
    `<circle cx="${x}" cy="${y}" r="2.5" fill="#38bdf8"><title>${weeks[index]} 当周：${values[index]} 次提交</title></circle>`).join('');
  const labels = weeks.map((week, index) => {
    const month = week.slice(0, 7);
    if (index > 0 && month === weeks[index - 1].slice(0, 7)) return '';
    const [x] = points[index];
    return text(x, 263, month, 10, '#94a3b8');
  }).join('');
  const scope = includePrivate
    ? '贡献图提交次数及补充的可访问私有仓库默认分支提交'
    : '贡献图中的每周默认分支提交次数';
  return svg('周 T 图',
    `T 是 GitHub ${scope}，贡献图仓库最多 100 个，补充提交按 UTC 提交时间计数。${firstDate} 至 ${lastDate}。`,
    width, 286,
    text(24, 35, '周 T 图', 21) +
    text(24, 59, `T：${scope} · ${firstDate} — ${lastDate}`, 12, '#94a3b8') +
    `<defs><linearGradient id="commit-area" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#a78bfa" stop-opacity=".55"/><stop offset="1" stop-color="#34d399" stop-opacity=".08"/>` +
    `</linearGradient></defs>` +
    grid + `<path d="${area}" fill="url(#commit-area)"/>` +
    `<path d="${line}" fill="none" stroke="#38bdf8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` +
    markers + labels);
}

export function renderWeeklyChanges(commits, calendar, includePrivate = false) {
  const { firstDate, lastDate, weeks, startOfWeek } = calendarWeeks(calendar);
  const totals = new Map(weeks.map((week) => [week, { additions: 0, deletions: 0 }]));
  for (const commit of commits) {
    const date = commit.committedDate.slice(0, 10);
    if (date < firstDate || date > lastDate) continue;
    const total = totals.get(startOfWeek(date));
    if (total) {
      total.additions += commit.additions;
      total.deletions += commit.deletions;
    }
  }
  const values = weeks.map((week) => totals.get(week));
  const max = Math.max(1, ...values.map(({ additions, deletions }) => additions + deletions));
  const left = 64;
  const right = 936;
  const top = 82;
  const bottom = 238;
  const step = (right - left) / weeks.length;
  const barWidth = Math.min(20, step * 0.75);
  const grid = Array.from({ length: 4 }, (_, index) => {
    const y = top + index * (bottom - top) / 3;
    return `<path d="M${left} ${y}H${right}" stroke="#334155"/>` +
      text(4, y + 4, Math.round(max * (3 - index) / 3), 10, '#94a3b8');
  }).join('');
  const bars = values.map(({ additions, deletions }, index) => {
    const x = left + index * step + (step - barWidth) / 2;
    const addedHeight = additions / max * (bottom - top);
    const deletedHeight = deletions / max * (bottom - top);
    return `<g><title>${weeks[index]} 当周：新增 ${additions} 行，删除 ${deletions} 行</title>` +
      `<rect x="${x}" y="${bottom - addedHeight}" width="${barWidth}" height="${addedHeight}" fill="#34d399"/>` +
      `<rect x="${x}" y="${bottom - addedHeight - deletedHeight}" width="${barWidth}" height="${deletedHeight}" fill="#f87171"/></g>`;
  }).join('');
  const labels = weeks.map((week, index) => {
    if (index > 0 && week.slice(0, 7) === weeks[index - 1].slice(0, 7)) return '';
    return text(left + index * step, 263, week.slice(0, 7), 10, '#94a3b8');
  }).join('');
  const scope = includePrivate ? '公开及可访问的私有仓库' : '公开仓库';
  return svg('每周提交改动量',
    `${scope}默认分支中，按提交时间统计作者的新增和删除行数；贡献列表最多 100 个仓库。${firstDate} 至 ${lastDate}。行数不代表工作量或质量。`,
    960, 286, text(24, 35, '每周提交改动量', 21) +
    text(24, 59, `${scope} · 新增 / 删除行数 · ${firstDate} — ${lastDate}`, 12, '#94a3b8') +
    text(720, 59, '■ 新增', 12, '#34d399') + text(810, 59, '■ 删除', 12, '#f87171') +
    grid + bars + labels);
}

const ratioSeries = [
  ['sizeRatio', '#34d399'],
  ['lineRatio', '#fbbf24'],
];

function ratioTooltip(period, value, daily) {
  return `${period} ${daily ? '当天' : '当周'}：提交 ${value.count} 次；` +
    `新增文件 ${value.addedBytes} 字节；删除文件 ${value.removedBytes} 字节；` +
    `新增 ${value.additions} 行；删除 ${value.deletions} 行；Q1 ${value.sizeRatio}；Q2 ${value.lineRatio}`;
}

function ratioGradients() {
  return ratioSeries.map(([key, color]) =>
    `<linearGradient id="ratio-${key}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${color}" stop-opacity=".3"/>` +
    `<stop offset="1" stop-color="${color}" stop-opacity=".03"/></linearGradient>`).join('');
}

function ratioAxis(max, top, bottom, left, right, labelX, fontSize) {
  const y = (value) => bottom - (value + max) / (2 * max) * (bottom - top);
  const ticks = [-max, -max / 2, 0, max / 2, max];
  const grid = ticks.map((value) => {
    const position = y(value);
    return `<path d="M${left} ${position}H${right}" stroke="${value === 0 ? '#94a3b8' : '#334155'}"/>` +
      text(labelX, position + 4, value, fontSize, '#94a3b8');
  }).join('');
  return { y, grid };
}

function ratioPaths(entries, key, color, y, radius, daily) {
  const points = entries.map(({ x, value }) => [x, y(value[key])]);
  const line = smoothLine(points);
  const area = `${line} L${points.at(-1)[0]},${y(0)} L${points[0][0]},${y(0)} Z`;
  const markers = entries.map(({ x, date, value }) =>
    `<circle cx="${x}" cy="${y(value[key])}" r="${radius}" fill="${color}">` +
    `<title>${ratioTooltip(date, value, daily)}</title></circle>`).join('');
  return {
    area: `<path d="${area}" fill="url(#ratio-${key})"/>`,
    line: `<path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>${markers}`,
  };
}

function renderDailyRatioChart(periods, values, firstDate, lastDate, max, scope) {
  const left = 64;
  const right = 920;
  const top = 100;
  const bottom = 256;
  const x = (index) => periods.length === 1 ? (left + right) / 2 : left + index * (right - left) / (periods.length - 1);
  const { y, grid } = ratioAxis(max, top, bottom, left, right, 4, 10);
  const entries = values.map((value, index) => ({ value, date: periods[index], x: x(index) }));
  const series = ratioSeries.map(([key, color]) => ratioPaths(entries, key, color, y, 3, true));
  const labels = periods.map((date, index) => text(x(index) - 13, 280, date.slice(5), 10, '#94a3b8')).join('');
  const description = `最近 14 天（不足时显示可用日期），按 UTC 日期统计，${firstDate} 至 ${lastDate}。纵轴线性显示 Q 原值，仅统计${scope}默认分支。Q1 是新增和删除文件字节数的以 10 为底的对数差；Q2 是新增和删除行数的以 10 为底的对数差。零量的对数项按零处理；对数差不代表工作量。`;
  return svg('近两周日 Q 图', description, 960, 310,
    text(24, 35, '近两周日 Q 图', 21) +
    text(24, 58, `${scope} · UTC 日期 · 纵轴 Q 原值 · ${firstDate} — ${lastDate}`, 12, '#94a3b8') +
    text(24, 79, '■ Q1 文件大小对数差', 12, '#34d399') +
    text(260, 79, '■ Q2 行数对数差', 12, '#fbbf24') +
    `<defs>${ratioGradients()}</defs>` + grid +
    series.map((item) => item.area).join('') + series.map((item) => item.line).join('') + labels);
}

function renderRatios(commits, calendar, daily, includePrivate) {
  const { firstDate: calendarFirstDate, lastDate, weeks, startOfWeek } = calendarWeeks(calendar);
  const recentStart = new Date(Date.parse(`${lastDate}T00:00:00Z`) - 13 * 86_400_000).toISOString().slice(0, 10);
  const firstDate = daily && recentStart > calendarFirstDate ? recentStart : calendarFirstDate;
  const periods = daily ? Array.from({
    length: Math.round((Date.parse(`${lastDate}T00:00:00Z`) - Date.parse(`${firstDate}T00:00:00Z`)) / 86_400_000) + 1,
  }, (_, index) => new Date(Date.parse(`${firstDate}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10)) : weeks;
  const periodFor = daily ? (date) => date.slice(0, 10) : startOfWeek;
  const totals = new Map(periods.map((period) => [period, {
    count: 0, addedBytes: 0, removedBytes: 0, additions: 0, deletions: 0,
  }]));
  for (const commit of commits) {
    const date = commit.committedDate.slice(0, 10);
    if (date < firstDate || date > lastDate) continue;
    const total = totals.get(periodFor(date));
    if (!total) continue;
    total.count += 1;
    for (const key of ['addedBytes', 'removedBytes', 'additions', 'deletions']) total[key] += commit[key];
  }
  const values = periods.map((period) => {
    const total = totals.get(period);
    const ratio = (added, removed) => (added === 0 ? 0 : Math.log10(added)) - (removed === 0 ? 0 : Math.log10(removed));
    return {
      ...total,
      sizeRatio: ratio(total.addedBytes, total.removedBytes),
      lineRatio: ratio(total.additions, total.deletions),
    };
  });
  const max = Math.ceil(Math.max(1, ...values.flatMap(({ sizeRatio, lineRatio }) =>
    [Math.abs(sizeRatio), Math.abs(lineRatio)])));
  const scope = includePrivate ? '公开及可访问的私有仓库' : '公开仓库';
  if (daily) return renderDailyRatioChart(periods, values, firstDate, lastDate, max, scope);
  const left = 64;
  const right = 936;
  const top = 100;
  const bottom = 256;
  const x = (index) => periods.length === 1 ? (left + right) / 2 : left + index * (right - left) / (periods.length - 1);
  const { y, grid } = ratioAxis(max, top, bottom, left, right, 4, 10);
  const entries = values.map((value, index) => ({ value, date: periods[index], x: x(index) }));
  const series = ratioSeries.map(([key, color]) => ratioPaths(entries, key, color, y, 3, false));
  const monthLabels = periods.flatMap((period, index) =>
    index > 0 && period.slice(0, 7) === periods[index - 1].slice(0, 7)
      ? [] : [{ month: period.slice(0, 7), position: x(index) }]);
  const labels = monthLabels.map((label, index) => {
    return text(label.position, 280, label.month, 10, '#94a3b8');
  }).join('');
  const title = '周 Q 图';
  return svg(title,
    `周日开始，${firstDate} 至 ${lastDate}。Q 为${scope}默认分支新增和删除量的对数差。Q1 是新增和删除文件字节数的以 10 为底的对数差；Q2 是新增和删除行数的以 10 为底的对数差。零量的对数项按零处理；纵轴线性显示 Q 原值，对数差不代表工作量。`,
    960, 310, text(24, 35, title, 21) +
    text(24, 58, `Q：${scope}默认分支增删量的对数差 · ${firstDate} — ${lastDate}`, 12, '#94a3b8') +
    text(24, 79, '■ Q1：新增与删除文件字节数的对数差', 12, '#34d399') +
    text(430, 79, '■ Q2：新增与删除行数的对数差', 12, '#fbbf24') +
    `<defs>${ratioGradients()}</defs>` + grid +
    series.map((item) => item.area).join('') + series.map((item) => item.line).join('') + labels);
}

export function renderWeeklyRatios(commits, calendar, includePrivate = false) {
  return renderRatios(commits, calendar, false, includePrivate);
}

export function renderDailyRatios(commits, calendar, includePrivate = false) {
  return renderRatios(commits, calendar, true, includePrivate);
}

export function renderAssets(user, repositories, calendar, weeklyCommits, changes = [], includePrivate = false) {
  return {
    'stats.svg': renderStats(user, repositories),
    ...(calendar ? {
      'commits.svg': renderWeeklyCommits(weeklyCommits, calendar, includePrivate),
      'changes.svg': renderWeeklyChanges(changes, calendar, includePrivate),
      'ratios.svg': renderWeeklyRatios(changes, calendar, includePrivate),
      'daily-ratios.svg': renderDailyRatios(changes, calendar, includePrivate),
      'snake.svg': renderSnake(calendar),
    } : {}),
  };
}
