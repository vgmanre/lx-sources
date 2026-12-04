/*!
 * @name         拾音整合
 * @description  拾音整合1.1｜网易/QQ/酷狗/酷我/咪咕｜主通道直连最优解 + musicdl 精选备用通道自动切换｜仅供学习交流，请支持正版
 * @version      1.1.0
 * @author       拾光音乐
 * @homepage     https://github.com/vgmr-99/sgmusic
 * @license      仅供学习交流，请支持正版。脚本不存储、不分发任何媒体文件，取流结果版权归各平台权利人。
 */

const { EVENT_NAMES, request, on, send } = globalThis.lx;

// ==================== 用户配置 ====================
const USER_CONFIG = {
    requestTimeoutMs: 9000,        // 单通道超时
    raceMaxWaitMs: 15000,          // 并发竞速最长等待
    cacheTtlMs: 6 * 60 * 60 * 1000,
    // 星海后端（酷狗 hash 取流 / 酷我签名中转 / 咪咕）
    xinghai: {
        enabled: true,
        primary: 'yy1.zddyr.top',
        fallbacks: ['zrcdy.dpdns.org', 'yy.zddyr.top'],
    },
    // 各平台主通道（实测最优：星海 Web 端最快最稳，QQ 115ms）
    primaryChannels: {
        wy: 'xinghaiWeb',    // xinghaiWeb | gd
        tx: 'xinghaiWeb',    // xinghaiWeb | vkeys
        kw: 'mobi',          // mobi（139ms）| xinghaiWeb
        kg: 'xinghaiWeb',    // xinghaiWeb（唯一可靠，需 hash）
        mg: 'xinghaiWeb',    // xinghaiWeb | musicdl
    },
};

// ==================== 常量 ====================
const SCRIPT_NAME = '拾音整合';
const SCRIPT_VERSION = '1.1.0';

const PLATFORM_NAMES = {
    wy: '网易云音乐', tx: 'QQ音乐', kw: '酷我音乐', kg: '酷狗音乐', mg: '咪咕音乐',
};

const MUSIC_QUALITIES = {
    wy: ['128k', '320k', 'flac', 'flac24bit', 'hires'],
    tx: ['128k', '320k', 'flac', 'flac24bit', 'hires'],
    kw: ['128k', '320k', 'flac', 'flac24bit'],
    kg: ['128k', '320k', 'flac', 'flac24bit'],
    mg: ['128k', '320k', 'flac'],
};

const QUALITY_ORDER = ['hires', 'flac24bit', 'flac', '320k', '128k'];

// 各通道音质参数映射
const GD_BR = { '128k': '128', '320k': '320', 'flac': '740', 'flac24bit': '999', 'hires': '999' };
const VK_Q = { '128k': '6', '320k': '8', 'flac': '10', 'flac24bit': '11', 'hires': '11' };
const KW_BR = { '128k': '128kmp3', '320k': '320kmp3', 'flac': '2000kflac', 'flac24bit': '4000kflac' };
const XH_SOURCE = { tx: 'qq', kg: 'kg', kw: 'kw', mg: 'migu', wy: 'wy' };

const MSG = {
    unsupported: (s) => `不支持的音乐源: ${s}`,
    unsupportedAction: (a) => `不支持的操作: ${a}`,
    incomplete: '参数不完整',
    missingId: '缺少歌曲标识',
    allFailed: (p, e) => `${p} 主通道与全部备用通道均失败｜${e}`,
    invalidUrl: '返回的播放链接无效',
};

// ==================== 工具 ====================
function isBuffer(o) {
    return o && typeof o === 'object' &&
        ((typeof Buffer !== 'undefined' && Buffer.isBuffer(o)) ||
            (typeof o.constructor === 'function' && o.constructor.name === 'Buffer'));
}

function safeParse(body) {
    if (typeof body === 'string') {
        const t = body.trim();
        if (/^[{["]/.test(t)) { try { return JSON.parse(t); } catch (e) {} }
        return body;
    }
    if (typeof body === 'object' && body !== null) {
        try {
            if (typeof body.toString === 'function' && body.toString() !== '[object Object]') body = body.toString('utf-8');
        } catch (e) {}
        if (typeof body === 'object' && !isBuffer(body)) return body;
    }
    try {
        if (isBuffer(body)) {
            if (globalThis.lx?.utils?.buffer?.bufToString) body = globalThis.lx.utils.buffer.bufToString(body, 'utf-8');
            else if (typeof Buffer !== 'undefined') body = Buffer.from(body).toString('utf-8');
            else body = String(body);
        }
    } catch (e) {}
    if (typeof body === 'string') {
        const t = body.trim();
        if (/^[{["]/.test(t)) { try { return JSON.parse(t); } catch (e) {} }
    }
    return body;
}

function buildQuery(params) {
    return Object.keys(params)
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k] ?? '')}`)
        .join('&');
}

function mapQuality(q, avail) {
    if (avail.includes(q)) return q;
    for (const c of QUALITY_ORDER) if (avail.includes(c)) return c;
    return avail[0] || '128k';
}

const isValidUrl = (u) => typeof u === 'string' && /^https?:\/\/.+/i.test(u.trim());

const httpGet = (url, options = {}) => new Promise((resolve, reject) => {
    request(url, { method: 'GET', timeout: USER_CONFIG.requestTimeoutMs, ...options }, (err, resp) => {
        if (err) return reject(err instanceof Error ? err : new Error(String(err)));
        resolve({ statusCode: resp.statusCode, headers: resp.headers || {}, body: safeParse(resp.body) });
    });
});

// 带重试的 GET（聚合接口偶发 503/空响应，重试 1 次可显著提升成功率）
async function httpGetRetry(url, options = {}, retries = 1) {
    let lastErr;
    for (let i = 0; i <= retries; i++) {
        try {
            const r = await httpGet(url, options);
            if (r.statusCode >= 200 && r.statusCode < 500) return r;
            lastErr = new Error(`HTTP ${r.statusCode}`);
        } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('request failed');
}

const httpPost = (url, body, options = {}) => new Promise((resolve, reject) => {
    request(url, {
        method: 'POST', timeout: USER_CONFIG.requestTimeoutMs,
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    }, (err, resp) => {
        if (err) return reject(err instanceof Error ? err : new Error(String(err)));
        resolve({ statusCode: resp.statusCode, headers: resp.headers || {}, body: safeParse(resp.body) });
    });
});

// ==================== 星海后端（令牌 + 域名容灾） ====================
const XH_HOSTS = [USER_CONFIG.xinghai.primary, ...USER_CONFIG.xinghai.fallbacks];
let xhToken = '';
let xhTokenAt = 0;
const XH_TTL = 4 * 60 * 1000;

async function xhEnsureToken(force = false) {
    if (!force && xhToken && Date.now() - xhTokenAt <= XH_TTL) return;
    for (const host of XH_HOSTS) {
        try {
            const r = await httpGet(`https://${host}/lx/api/token.php?device_id=lx-${Math.random().toString(36).slice(2, 10)}`, {
                headers: { 'User-Agent': 'lx-music' }, timeout: 6000,
            });
            const tk = r.body?.data?.token;
            if (typeof tk === 'string' && tk) {
                xhToken = tk; xhTokenAt = Date.now();
                return;
            }
        } catch (e) { /* try next host */ }
    }
}

function xhNeedRefresh(resp) {
    const a = resp?.body?.auth;
    return !!a && (a.tk_mismatch === true || a.device_id === 'untrusted-token' || !!a.tk_error);
}

async function xhFetch(pathWithQuery, retried = false) {
    await xhEnsureToken();
    if (!xhToken) throw new Error('星海令牌获取失败');
    const headers = { 'User-Agent': 'lx-music', 'X-Token': xhToken, 'X-Client': 'LX-Music-Mobile' };
    let lastErr;
    for (const host of XH_HOSTS) {
        try {
            const r = await httpGet(`https://${host}${pathWithQuery}`, { headers });
            if (!retried && xhNeedRefresh(r)) {
                xhToken = ''; xhTokenAt = 0;
                await xhEnsureToken(true);
                return xhFetch(pathWithQuery, true);
            }
            return r;
        } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('星海后端不可达');
}

// ==================== 星海 Web 端取流（主通道，实测最快最稳） ====================
// 实测：QQ 115ms（5/5 稳定）、网易 1.1s、酷我 885ms（签名中转）
// 接口：GET https://yy1.zddyr.top/web/api/play.php?source=&id=&quality=
// 限制：每 IP 每秒 3 次 / 单日 10000 次（正常听歌足够）
const XH_WEB_HOSTS = ['yy1.zddyr.top', 'zrcdy.dpdns.org', 'yy.zddyr.top'];

async function chXinghaiWeb(platform, info, quality) {
    const id = info.songmid || info.id || info.urlId || info.rid || '';
    const hash = info.hash || info.SQFileHash || info.HQFileHash || info.FileHash || '';
    if (!id && !hash) throw new Error(MSG.missingId);

    // 只拼接「有值」的参数（空串会让 PHP 误判，实测酷狗传空 hash 会 400）
    const parts = [
        `source=${encodeURIComponent(platform)}`,
        `id=${encodeURIComponent(id || hash)}`,
        `quality=${encodeURIComponent(quality)}`,
    ];
    const optional = { name: info.name, singer: info.singer, albumName: info.albumName || info.album, hash, albumId: info.albumId };
    Object.keys(optional).forEach((k) => {
        const v = optional[k];
        if (v === undefined || v === null || String(v) === '') return;
        parts.push(`${k}=${encodeURIComponent(v)}`);
    });

    let lastErr;
    for (const host of XH_WEB_HOSTS) {
        try {
            const r = await httpGetRetry(`https://${host}/web/api/play.php?${parts.join('&')}`, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Referer': `https://${host}/web/`,
                    'Accept': 'application/json, text/plain, */*',
                },
                timeout: 12000,
            }, 1);
            if (r.statusCode === 200) {
                const d = r.body?.data;
                if (r.body?.code === 200 && d?.url) return String(d.url).trim();
                throw new Error(r.body?.msg || '星海Web无链接');
            }
            lastErr = new Error(`星海Web HTTP ${r.statusCode}`);
        } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('星海Web不可达');
}

// 星海后端（LX 脚本协议，需令牌）：作为备用
async function chXinghai(platform, info, quality) {
    const src = XH_SOURCE[platform] || platform;
    const p = { source: src, quality: quality || '' };
    // 平台 ID 字段名不同：酷我用 rid，其余用 songmid/id
    p.songmid = info.songmid || info.id || info.rid || '';
    p.name = info.name || '';
    p.singer = info.singer || '';
    p.albumName = info.albumName || info.album || '';
    p.interval = info.interval || '';
    if (platform === 'kg') {
        // 酷狗：hash 是关键字段（星海按 hash 取流）
        const h = info.hash || info.SQFileHash || info.HQFileHash || info.FileHash || info.songmid;
        p.mainHash = h;
        p.hash = h;
        p.albumId = info.albumId || '';
    }
    const r = await xhFetch(`/lx/api/?${buildQuery(p)}`);
    if (r.statusCode !== 200) throw new Error(`星海后端 HTTP ${r.statusCode}`);
    const d = r.body;
    if (String(d?.code) !== '200' || !d?.url) throw new Error(d?.msg || '星海后端无链接');
    return d.url;
}

// ==================== 主通道（实测最快） ====================
const chGdWangyi = async (info, q) => {
    const id = info.songmid || info.id || info.hash;
    if (!id) throw new Error(MSG.missingId);
    // GD 偶发 503，带 2 次重试
    const r = await httpGetRetry(
        `https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=${encodeURIComponent(id)}&br=${GD_BR[q] || '320'}`,
        { headers: { 'User-Agent': 'lx-music' } }, 2);
    if (r.statusCode === 200 && r.body?.url) return r.body.url;
    throw new Error(`GD失败(${r.statusCode})`);
};

const chVkeysQQ = async (info, q) => {
    const mid = info.songmid || info.id;
    if (!mid) throw new Error(MSG.missingId);
    const r = await httpGetRetry(
        `https://api.vkeys.cn/v2/music/tencent/geturl?mid=${encodeURIComponent(mid)}&quality=${VK_Q[q] || '6'}`,
        { headers: { 'User-Agent': 'lx-music' } }, 1);
    if (r.body?.code === 200 && r.body?.data?.url) return r.body.data.url;
    throw new Error(r.body?.message || `vkeys失败(${r.body?.code})`);
};

const chKuwoMobi = async (info, q) => {
    const rid = info.rid || info.hash || info.songmid || info.id;
    if (!rid) throw new Error(MSG.missingId);
    const br = KW_BR[q];
    if (!br) throw new Error(`酷我不支持音质 ${q}`);
    const r = await httpGet(
        `http://nmobi.kuwo.cn/mobi.s?` + buildQuery({
            f: 'web', user: '0',
            source: 'kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk',
            type: 'convert_url_with_sign', rid, br,
        }), { headers: { 'User-Agent': 'lx-music' } });
    if (r.body?.code === 200 && r.body?.data?.url) return r.body.data.url;
    throw new Error(r.body?.msg || `酷我mobi失败(${r.body?.code})`);
};

// ==================== 备用通道（musicdl 精选，每平台 5 条） ====================
// 说明：这些通道可用性随时间波动，主通道失败时按序尝试，任一成功即返回。
const BACKUP_CHANNELS = {
    wy: [
        { name: 'gd', fn: (info, q) => chGdWangyi(info, q) },
        { name: 'xinghai', fn: (info, q) => chXinghai('wy', info, q) },
        { name: 'lxmusic', fn: async (info, q) => {
            const id = info.songmid || info.id;
            const r = await httpGet(`https://lxmusicapi.onrender.com/url/wy/${encodeURIComponent(id)}/${encodeURIComponent(q)}`, {
                headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-request/2.12.2', 'X-Request-Key': 'share-v3' },
                timeout: 6000,
            });
            if ('无法获取' in String(r.body?.msg || '')) throw new Error('lxmusic无结果');
            return r.body?.url;
        }},
        { name: 'mikus', fn: async (info) => {
            const id = info.songmid || info.id;
            const r = await httpGet(`https://meting.mikus.ink/api?server=netease&type=url&id=${encodeURIComponent(id)}`, {
                headers: { 'User-Agent': 'lx-music' } });
            const t = String(r.body || '').trim();
            if (t.startsWith('http')) return t;
            throw new Error('mikus无结果');
        }},
        { name: 'haitangw', fn: async (info) => {
            const id = info.songmid || info.id;
            const r = await httpPost('https://musicapi.haitangw.net/api/v1/netease/url', { id, quality: '320' });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'rxtool', fn: async (info) => {
            const id = info.songmid || info.id;
            const r = await httpGet(`https://api.rxtool.top/api/netease/music?id=${encodeURIComponent(id)}&br=320`, {
                headers: { 'User-Agent': 'lx-music' } });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'ffapi', fn: async (info) => {
            const id = info.songmid || info.id;
            const r = await httpGet(`https://ffapi.cn/api/netease?id=${encodeURIComponent(id)}&br=320`, {
                headers: { 'User-Agent': 'lx-music' } });
            return r.body?.url || r.body?.data?.url;
        }},
    ],
    tx: [
        { name: 'vkeys', fn: (info, q) => chVkeysQQ(info, q) },
        { name: 'lxmusic', fn: async (info, q) => {
            const mid = info.songmid || info.id;
            const r = await httpGet(`https://lxmusicapi.onrender.com/url/tx/${encodeURIComponent(mid)}/${encodeURIComponent(q)}`, {
                headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-request/2.12.2', 'X-Request-Key': 'share-v3' },
                timeout: 6000,
            });
            if ('无法获取' in String(r.body?.msg || '')) throw new Error('lxmusic无结果');
            return r.body?.url;
        }},
        { name: 'mikus', fn: async (info) => {
            const mid = info.songmid || info.id;
            const r = await httpGet(`https://meting.mikus.ink/api?server=tencent&type=url&id=${encodeURIComponent(mid)}`, {
                headers: { 'User-Agent': 'lx-music' } });
            const t = String(r.body || '').trim();
            if (t.startsWith('http')) return t;
            throw new Error('mikus无结果');
        }},
        { name: 'haitangw', fn: async (info) => {
            const mid = info.songmid || info.id;
            const r = await httpPost('https://musicapi.haitangw.net/api/v1/qq/url', { songmid: mid, quality: '320' });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: '317ak', fn: async (info) => {
            const mid = info.songmid || info.id;
            // musicdl 的 317ak 通道使用 base64 混淆的 ckey（公开于 musicdl 源码）
            const keys = ['charlespikachuWk83NlFKQ0lINVBQSUNKT09YVUg=', 'charlespikachuUUkyNzZXTTgwNzFaT1JKS0JFMTQ='];
            const k = keys[Math.floor(Math.random() * keys.length)];
            const ckey = globalThis.lx?.utils?.buffer
                ? globalThis.lx.utils.buffer.bufToString(globalThis.lx.utils.buffer.from(k.slice(14), 'utf-8'), 'base64')
                : k.slice(14);
            const r = await httpGet(`https://api.317ak.com/api/yinyue/qqyinyue?ckey=${encodeURIComponent(ckey)}&i=${encodeURIComponent(mid)}&br=8&type=json&lrc=1`, {
                headers: { 'User-Agent': 'lx-music' } });
            return r.body?.url;
        }},
        { name: 'xinghai', fn: (info, q) => chXinghai('tx', info, q) },
    ],
    kw: [
        { name: 'xinghaiWeb', fn: (info, q) => chXinghaiWeb('kw', info, q) },
        { name: 'haitangw', fn: async (info) => {
            const id = info.rid || info.hash || info.songmid || info.id;
            const r = await httpPost('https://musicapi.haitangw.net/api/v1/kuwo/url', { id, quality: '320' });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'lxmusic', fn: async (info, q) => {
            const id = info.rid || info.hash || info.songmid || info.id;
            const r = await httpGet(`https://lxmusicapi.onrender.com/url/kw/${encodeURIComponent(id)}/${encodeURIComponent(q)}`, {
                headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-request/2.12.2', 'X-Request-Key': 'share-v3' },
                timeout: 6000,
            });
            if ('无法获取' in String(r.body?.msg || '')) throw new Error('lxmusic无结果');
            return r.body?.url;
        }},
        { name: 'xcloudv', fn: async (info) => {
            const id = info.rid || info.hash || info.songmid || info.id;
            const r = await httpGet(`https://music.xcloudv.top/api?source=kuwo&id=${encodeURIComponent(id)}&br=320`, {
                headers: { 'User-Agent': 'lx-music' } });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'nxinxz', fn: async (info) => {
            const id = info.rid || info.hash || info.songmid || info.id;
            const r = await httpGet(`https://music.nxinxz.com/api?source=kuwo&id=${encodeURIComponent(id)}&br=320`, {
                headers: { 'User-Agent': 'lx-music' } });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'xinghai', fn: (info, q) => chXinghai('kw', info, q) },
    ],
    kg: [
        { name: 'xinghai', fn: (info, q) => chXinghai('kg', info, q) },
        { name: 'baka', fn: async (info) => {
            const hash = info.hash || info.SQFileHash || info.HQFileHash || info.FileHash || info.songmid;
            const r = await httpPost('https://api.baka.plus/kugou', { hash, quality: '128k' });
            return r.body?.url;
        }},
        { name: '90svip', fn: async (info) => {
            const hash = info.hash || info.SQFileHash || info.HQFileHash || info.FileHash || info.songmid;
            const r = await httpGet(`https://music.90svip.cn/api/kugou?hash=${encodeURIComponent(hash)}&br=320`, {
                headers: { 'User-Agent': 'lx-music' } });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'tom', fn: async (info) => {
            const hash = info.hash || info.SQFileHash || info.HQFileHash || info.FileHash || info.songmid;
            const r = await httpGet(`https://music.tom.moe/api/kugou?hash=${encodeURIComponent(hash)}`, {
                headers: { 'User-Agent': 'lx-music' } });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'haitangw', fn: async (info) => {
            const hash = info.hash || info.SQFileHash || info.HQFileHash || info.FileHash || info.songmid;
            const r = await httpPost('https://musicapi.haitangw.net/api/v1/kugou/url', { hash, quality: '320' });
            return r.body?.url || r.body?.data?.url;
        }},
    ],
    mg: [
        { name: 'lxmusic', fn: async (info, q) => {
            const id = info.songmid || info.id || info.copyrightId;
            const r = await httpGet(`https://lxmusicapi.onrender.com/url/mg/${encodeURIComponent(id)}/${encodeURIComponent(q)}`, {
                headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-request/2.12.2', 'X-Request-Key': 'share-v3' },
                timeout: 6000,
            });
            if ('无法获取' in String(r.body?.msg || '')) throw new Error('lxmusic无结果');
            return r.body?.url;
        }},
        { name: 'haitangw', fn: async (info) => {
            const id = info.songmid || info.id || info.copyrightId;
            const r = await httpPost('https://musicapi.haitangw.net/api/v1/migu/url', { id, quality: '320' });
            return r.body?.url || r.body?.data?.url;
        }},
        { name: 'mikus', fn: async (info) => {
            const id = info.songmid || info.id || info.copyrightId;
            const r = await httpGet(`https://meting.mikus.ink/api?server=migu&type=url&id=${encodeURIComponent(id)}`, {
                headers: { 'User-Agent': 'lx-music' } });
            const t = String(r.body || '').trim();
            if (t.startsWith('http')) return t;
            throw new Error('mikus无结果');
        }},
        { name: 'kuwo-mobi-cross', fn: async () => {
            // 咪咕无公开稳定直连；此条为占位，始终失败以快速跳过
            throw new Error('咪咕无其他公开通道');
        }},
    ],
};

// ==================== 通道编排：主通道优先，失败则备用按序 ====================
function primaryChannel(platform) {
    const key = USER_CONFIG.primaryChannels[platform];
    if (key === 'xinghaiWeb') return { name: '星海Web', fn: (info, q) => chXinghaiWeb(platform, info, q) };
    if (platform === 'wy' && key === 'gd') return { name: 'GD', fn: chGdWangyi };
    if (platform === 'tx' && key === 'vkeys') return { name: 'vkeys', fn: chVkeysQQ };
    if (platform === 'kw' && key === 'mobi') return { name: '酷我mobi', fn: chKuwoMobi };
    if (key === 'xinghai') return { name: '星海后端', fn: (info, q) => chXinghai(platform, info, q) };
    return null;
}

// ==================== 缓存 ====================
const urlCache = new Map();
const extraCache = new Map();
const MAX_CACHE = 800;

function cacheGet(key) {
    const e = urlCache.get(key);
    if (!e) return null;
    if (Date.now() - e.t > USER_CONFIG.cacheTtlMs) { urlCache.delete(key); return null; }
    return e.url;
}
function cacheSet(key, url) {
    urlCache.set(key, { url, t: Date.now() });
    if (urlCache.size > MAX_CACHE) urlCache.delete(urlCache.keys().next().value);
}

// ==================== 取流主流程 ====================
async function fetchMusicUrl(platform, info, quality) {
    if (!MUSIC_QUALITIES[platform]) throw new Error(MSG.unsupported(platform));
    if (!info) throw new Error(MSG.incomplete);

    const id = info.hash || info.songmid || info.id || info.rid || '';
    if (!id) throw new Error(MSG.missingId);

    const q = mapQuality(quality, MUSIC_QUALITIES[platform]);
    const cacheKey = `${platform}|${id}|${q}`;
    const hit = cacheGet(cacheKey);
    if (hit) return hit;

    // 构建尝试列表：主通道优先，其后为 musicdl 备用池（按函数引用去重）
    const attempts = [];
    const primary = primaryChannel(platform);
    if (primary) attempts.push(primary);
    for (const ch of (BACKUP_CHANNELS[platform] || [])) {
        if (attempts.some((a) => a.fn === ch.fn)) continue;
        attempts.push(ch);
    }

    // 并发竞速：所有通道同时发起，首个成功立即返回（不等慢通道）
    const errors = [];
    const attemptOne = (ch) => new Promise((resolve) => {
        ch.fn(info, q).then((u) => {
            if (isValidUrl(u)) resolve({ ok: true, url: u.trim(), name: ch.name });
            else { errors.push(`${ch.name}: 链接无效`); resolve(null); }
        }).catch((e) => {
            errors.push(`${ch.name}: ${e?.message || e}`);
            resolve(null);
        });
    });

    const winner = await new Promise((resolve) => {
        let pending = attempts.length;
        if (!pending) return resolve(null);
        attempts.forEach((ch) => {
            attemptOne(ch).then((r) => {
                if (r) return resolve(r);        // 首个成功立即返回
                if (--pending === 0) resolve(null); // 全部失败
            });
        });
    });

    if (winner) {
        cacheSet(cacheKey, winner.url);
        console.log(`[${SCRIPT_NAME}] ${platform}/${q} 命中通道: ${winner.name}`);
        return winner.url;
    }

    throw new Error(MSG.allFailed(PLATFORM_NAMES[platform] || platform, errors.join('；')));
}

// ==================== 事件层 ====================
on(EVENT_NAMES.request, async ({ action, source, info }) => {
    if (!source || !MUSIC_QUALITIES[source]) throw new Error(MSG.unsupported(source));

    if (action === 'musicUrl') {
        if (!info?.musicInfo || !info.type) throw new Error(MSG.incomplete);
        return fetchMusicUrl(source, info.musicInfo, info.type);
    }

    const id = info?.musicInfo?.hash ?? info?.musicInfo?.songmid ?? info?.musicInfo?.id;
    if (action === 'lyric' || action === 'pic') {
        // 本音源专注取流；歌词/封面交由宿主内置能力处理
        return null;
    }
    throw new Error(MSG.unsupportedAction(action));
});

// ==================== 启动层 ====================
(async () => {
    const sources = {};
    Object.keys(MUSIC_QUALITIES).forEach((p) => {
        sources[p] = {
            name: PLATFORM_NAMES[p],
            type: 'music',
            actions: ['musicUrl'],
            qualitys: MUSIC_QUALITIES[p],
        };
    });
    send(EVENT_NAMES.inited, { status: true, openDevTools: false, sources });
    console.log(`[${SCRIPT_NAME}] v${SCRIPT_VERSION} 就绪｜主通道直连 + musicdl 备用池`);
})();
