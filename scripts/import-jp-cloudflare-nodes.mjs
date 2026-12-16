import { appendFile } from 'node:fs/promises';
import { isIPv4 } from 'node:net';
import { pathToFileURL } from 'node:url';

export const SOURCE_URL =
    'https://raw.githubusercontent.com/hc990275/yx/main/CF%E4%BC%98%E9%80%89%E7%BB%93%E6%9E%9C.md';
export const SOURCE_REMARKS = 'Auto-imported from hc990275/yx CF Japan optimized list';
const TIME_ZONE = 'Asia/Shanghai';
const MIN_REPORT_AGE_MS = 60 * 60 * 1000;

export function parseJapanReport(markdown) {
    const generatedMatch = String(markdown).match(
        /^>\s*生成时间：(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s+CST\s*$/m
    );
    if (!generatedMatch) throw new Error('优选结果中没有可识别的生成时间');

    const generatedAt = new Date(`${generatedMatch[1]}T${generatedMatch[2]}+08:00`);
    if (Number.isNaN(generatedAt.getTime())) throw new Error('优选结果生成时间无效');

    const lines = String(markdown).split(/\r?\n/);
    const sectionStart = lines.findIndex((line) => /^##\s+JP(?:\s|（|\()/u.test(line));
    if (sectionStart < 0) throw new Error('优选结果中没有 JP 地区表格');
    const sectionEnd = lines.findIndex(
        (line, index) => index > sectionStart && /^##\s+/u.test(line)
    );
    const section = lines.slice(sectionStart + 1, sectionEnd < 0 ? undefined : sectionEnd);
    const candidates = [];

    for (const line of section) {
        if (!/^\s*\|/u.test(line)) continue;
        const cells = line
            .split('|')
            .slice(1, -1)
            .map((cell) => cell.trim());
        if (cells.length < 7 || !/^\d+$/u.test(cells[0]) || !/^JP\d+$/iu.test(cells[1]))
            continue;

        const ip = cells[2].replaceAll('`', '').trim();
        const port = Number(cells[3]);
        const averageMbps = Number(cells[6]);
        if (!isIPv4(ip) || !Number.isInteger(port) || port < 1 || port > 65535) continue;
        if (!Number.isFinite(averageMbps)) continue;

        candidates.push({ rank: Number(cells[0]), ip, port, averageMbps });
    }

    if (!candidates.length) throw new Error('JP 地区表格中没有有效节点');
    return {
        generatedAt,
        generatedDate: generatedMatch[1],
        candidates: candidates.sort(
            (left, right) => right.averageMbps - left.averageMbps || left.rank - right.rank
        ),
    };
}

export function endpointKey(value) {
    try {
        const url = new URL(String(value || '').replace(/^([a-z][a-z0-9+.-]*)\\:\/\//iu, '$1://'));
        const host = url.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
        const port = url.port || (url.protocol === 'https:' ? '443' : '');
        return host && port ? `${host}:${port}` : '';
    } catch {
        return '';
    }
}

function decodeFragment(value) {
    try {
        return decodeURIComponent(new URL(value).hash.slice(1));
    } catch {
        return String(value || '');
    }
}

export function nextJpNumber(nodes) {
    let maxNumber = 0;
    for (const node of nodes) {
        const searchable = `${node?.name || ''} ${decodeFragment(node?.url || '')}`;
        for (const match of searchable.matchAll(/(?:^|[^a-z0-9])JP[-_ ]?(\d+)(?=$|[^0-9])/giu)) {
            maxNumber = Math.max(maxNumber, Number(match[1]) || 0);
        }
    }
    return maxNumber + 1;
}

export function selectUniqueCandidates(candidates, nodes, limit = 3) {
    const knownEndpoints = new Set(nodes.map((node) => endpointKey(node.url)).filter(Boolean));
    const selected = [];
    for (const candidate of candidates) {
        const key = `${candidate.ip}:${candidate.port}`;
        if (knownEndpoints.has(key)) continue;
        knownEndpoints.add(key);
        selected.push(candidate);
        if (selected.length === limit) break;
    }
    return selected;
}

export function buildNodeUrl(template, { ip, port, number }) {
    const normalizedTemplate = String(template || '').trim().replace(
        /^([a-z][a-z0-9+.-]*)\\:\/\//iu,
        '$1://'
    );
    const url = new URL(normalizedTemplate);
    if (url.protocol !== 'vless:') throw new Error('VLESS_TEMPLATE 必须是 vless:// 链接');
    if (!url.username || !url.hostname || !url.port)
        throw new Error('VLESS_TEMPLATE 必须包含 UUID、IP 和端口');
    url.hostname = ip;
    url.port = String(port);
    url.hash = `JP-${number}`;
    return url.toString();
}

function shanghaiDate(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
}

async function appendSummary(lines) {
    const summaryPath = process.env.GITHUB_STEP_SUMMARY;
    if (summaryPath) await appendFile(summaryPath, `${lines.join('\n')}\n`, 'utf8');
}

async function fetchJson(baseUrl, token, path, options = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...options.headers,
        },
        signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.success !== true) {
        const message = payload?.error?.message || `HTTP ${response.status}`;
        throw new Error(`MiSub API ${path} 失败：${message}`);
    }
    return payload.data;
}

async function getAllManualNodes(baseUrl, token) {
    const nodes = [];
    for (let page = 1; page <= 100; page += 1) {
        const result = await fetchJson(
            baseUrl,
            token,
            `/manual-nodes?page=${page}&pageSize=200`
        );
        if (!Array.isArray(result)) throw new Error('MiSub manual-nodes API 返回格式无效');
        nodes.push(...result);
        if (result.length < 200) return nodes;
    }
    throw new Error('手动节点超过 API 分页上限，停止导入以避免不完整去重');
}

async function main() {
    const baseUrl = String(process.env.MISUB_BASE_URL || '').trim().replace(/\/+$/u, '');
    const token = String(process.env.MISUB_API_TOKEN || '').trim();
    const template = String(process.env.VLESS_TEMPLATE || '').trim();
    const profileId = String(process.env.MISUB_PROFILE_ID || '').trim();
    if (!baseUrl || !token || !template)
        throw new Error('请配置 MISUB_BASE_URL、MISUB_API_TOKEN 和 VLESS_TEMPLATE');
    if (!/^https:\/\//iu.test(baseUrl)) throw new Error('MISUB_BASE_URL 必须使用 HTTPS');

    const sourceResponse = await fetch(SOURCE_URL, {
        headers: { 'User-Agent': 'MiSub-JP-optimized-node-import' },
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
    });
    if (!sourceResponse.ok) throw new Error(`获取优选结果失败：HTTP ${sourceResponse.status}`);
    const report = parseJapanReport(await sourceResponse.text());
    const today = shanghaiDate();
    const ageMs = Date.now() - report.generatedAt.getTime();
    if (report.generatedDate !== today || ageMs < MIN_REPORT_AGE_MS) {
        const reason =
            report.generatedDate !== today
                ? `报告日期 ${report.generatedDate} 不是上海时间今天 ${today}`
                : '报告生成不足 1 小时，等待源站最后一轮更新稳定后再导入';
        console.log(`跳过导入：${reason}。`);
        await appendSummary([
            '# 日本优选节点自动导入',
            '',
            `- ${reason}`,
            `- 报告生成时间（上海时间）：${report.generatedAt.toLocaleString('zh-CN', { timeZone: TIME_ZONE })}`,
        ]);
        return;
    }

    const existingNodes = await getAllManualNodes(baseUrl, token);
    const selected = selectUniqueCandidates(report.candidates, existingNodes, 3);
    let serial = nextJpNumber(existingNodes);
    const createdNodes = [];
    for (const candidate of selected) {
        const name = `JP-${serial}`;
        const url = buildNodeUrl(template, { ...candidate, number: serial });
        const created = await fetchJson(baseUrl, token, '/manual-nodes', {
            method: 'POST',
            body: JSON.stringify({
                name,
                url,
                group: 'JP',
                remarks: SOURCE_REMARKS,
            }),
        });
        if (!created?.id) throw new Error(`MiSub 未返回新节点 ${name} 的 ID`);
        const stored = { ...created, remarks: created.remarks || SOURCE_REMARKS };
        existingNodes.push(stored);
        createdNodes.push({ name, ...candidate, id: created.id });
        serial += 1;
    }

    let attachedCount = 0;
    if (profileId) {
        const profile = await fetchJson(
            baseUrl,
            token,
            `/profiles/${encodeURIComponent(profileId)}`
        );
        const currentIds = new Set(profile?.manualNodeIds || []);
        const managedIds = existingNodes
            .filter((node) => node.remarks === SOURCE_REMARKS)
            .map((node) => node.id)
            .filter((id) => id && !currentIds.has(id));
        if (managedIds.length) {
            await fetchJson(baseUrl, token, `/profiles/${encodeURIComponent(profileId)}/manual-nodes`, {
                method: 'POST',
                body: JSON.stringify({ manualNodeIds: managedIds }),
            });
            attachedCount = managedIds.length;
        }
    }

    const summary = [
        '# 日本优选节点自动导入',
        '',
        `- 报告生成时间（上海时间）：${report.generatedAt.toLocaleString('zh-CN', { timeZone: TIME_ZONE })}`,
        `- 本次新增：${createdNodes.length} 个`,
        '- 按平均速度排名检查候选，并按 IP+端口去重；最多新增 3 个。',
        ...(profileId ? [`- 追加到 profile：${profileId}（本次新绑定 ${attachedCount} 个）`] : []),
        '',
        ...(createdNodes.length
            ? createdNodes.map(
                  (node) => `- ${node.name}: ${node.ip}:${node.port}, ${node.averageMbps} Mbps`
              )
            : ['- 没有新节点：日本候选均已存在。']),
    ];
    console.log(summary.join('\n'));
    await appendSummary(summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((error) => {
        console.error(error?.stack || error);
        process.exitCode = 1;
    });
}
