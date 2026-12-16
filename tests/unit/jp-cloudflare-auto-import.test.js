import { describe, expect, it } from 'vitest';
import {
    buildNodeUrl,
    endpointKey,
    nextJpNumber,
    parseJapanReport,
    selectUniqueCandidates,
} from '../../scripts/import-jp-cloudflare-nodes.mjs';

const report = `
> 生成时间：2026-12-16 13:01:38 CST

## JP（4 个）
| 排名 | 国家编号 | IP | 端口 | 初测速度 (Mbps) | 复测速度 (Mbps) | 平均速度 (Mbps) |
|---:|:---:|:---|---:|---:|---:|---:|
| 1 | JP01 | \`1.1.1.1\` | 443 | 8.00 | 6.00 | 7.00 |
| 2 | JP02 | \`2.2.2.2\` | 8443 | 6.00 | 6.00 | 6.00 |
| 3 | JP03 | \`3.3.3.3\` | 443 | 5.00 | 5.00 | 5.00 |
| 4 | JP04 | \`4.4.4.4\` | 2053 | 4.00 | 4.00 | 4.00 |

## KR（1 个）
| 1 | KR01 | \`5.5.5.5\` | 443 | 1.00 | 1.00 | 1.00 |
`;

describe('Japan Cloudflare node import helpers', () => {
    it('parses only JP rows and sorts by average speed', () => {
        const parsed = parseJapanReport(report);

        expect(parsed.generatedDate).toBe('2026-12-16');
        expect(parsed.candidates.map(({ rank }) => rank)).toEqual([1, 2, 3, 4]);
        expect(parsed.candidates.map(({ ip }) => ip)).toEqual([
            '1.1.1.1',
            '2.2.2.2',
            '3.3.3.3',
            '4.4.4.4',
        ]);
    });

    it('skips duplicate IP:port pairs and fills from the next ranked candidates', () => {
        const { candidates } = parseJapanReport(report);
        const selected = selectUniqueCandidates(
            candidates,
            [
                { url: 'vless://uuid@1.1.1.1:443#old' },
                { url: 'trojan://secret@2.2.2.2:8443#old' },
            ],
            3
        );

        expect(selected.map(({ rank }) => rank)).toEqual([3, 4]);
    });

    it('continues numbering from the largest existing JP suffix', () => {
        expect(
            nextJpNumber([
                { name: 'JP-12', url: 'vless://uuid@1.1.1.1:443#node' },
                { name: 'legacy', url: 'vless://uuid@2.2.2.2:443#JP-103' },
            ])
        ).toBe(104);
    });

    it('changes only the endpoint and label in the VLESS template', () => {
        const template =
            'vless\\://uuid@example.com:8443?encryption=none&security=tls&sni=cm.example.net&fp=chrome&alpn=http/1.1&insecure=0&allowInsecure=0&ech=crypto.cloudflare.com%2Bhttps%3A%2F%2Fdns.alidns.com%2Fdns-query&type=ws&host=cm.example.net&path=%2Fdanfeng%3Fed%3D2560#JP-103';
        const result = buildNodeUrl(template, { ip: '9.8.7.6', port: 2053, number: 104 });
        const url = new URL(result);

        expect(endpointKey(result)).toBe('9.8.7.6:2053');
        expect(url.hostname).toBe('9.8.7.6');
        expect(url.port).toBe('2053');
        expect(url.hash).toBe('#JP-104');
        expect(url.search).toBe(
            '?encryption=none&security=tls&sni=cm.example.net&fp=chrome&alpn=http/1.1&insecure=0&allowInsecure=0&ech=crypto.cloudflare.com%2Bhttps%3A%2F%2Fdns.alidns.com%2Fdns-query&type=ws&host=cm.example.net&path=%2Fdanfeng%3Fed%3D2560'
        );
    });
});
