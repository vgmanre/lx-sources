/*!
 * @name         拾光桥接音源
 * @description  连接自建 musicdl 桥接服务（部署在云服务器）｜多平台聚合｜仅供学习交流，请支持正版
 * @version      v1.0.0
 * @author       拾光音乐研究
 * @homepage     https://github.com/vgmr-99/sgmusic
 * @license      仅供学习交流，请支持正版。脚本只请求你自部署的桥接服务，不直连任何音乐平台。
 */

const { EVENT_NAMES, request, on, send } = globalThis.lx;

// ==================== 用户配置区域（导入后必改） ====================
// 1) BRIDGE_URL：你的服务器地址，例如 https://api.example.com  或  http://1.2.3.4:8719
// 2) BRIDGE_KEY：服务器启动时设置的 BRIDGE_TOKEN（两边必须一致）
const BRIDGE_URL = 'http://111.230.238.223:8719';
const BRIDGE_KEY = '48c6e644867c9f2b3c84589828b4d423a392481c610cf314';

const REQUEST_TIMEOUT = 12000;   // musicdl 兜底路径较慢，超时给足

// ==================== 常量定义 ====================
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

const MSG = {
    unsupportedSource: (s) => `不支持的音乐源: ${s}`,
    unsupportedAction: (a) => `不支持的操作: ${a}`,
    incompleteParams: '参数不完整',
    notConfigured: '请先在脚本顶部 USER CONFIG 配置 BRIDGE_URL（你的服务器地址）',
    httpError: (s, b) => `桥接服务错误 HTTP ${s}${b ? '｜' + b : ''}`,
    invalidUrl: '桥接服务未返回有效链接',
};

// ==================== 工具函数 ====================
function joinUrl(base, path) {
    return base.replace(/\/+$/, '') + path;
}

// 桥接服务的响应体可能是字符串或对象，统一安全解析
function safeParse(body) {
    if (typeof body === 'string') {
        try { return JSON.parse(body); } catch (e) { return body; }
    }
    return body;
}

const httpFetch = (url, options = {}) => new Promise((resolve, reject) => {
    request(url, { timeout: REQUEST_TIMEOUT, ...options }, (err, resp) => {
        if (err) return reject(err instanceof Error ? err : new Error(String(err)));
        resolve({ statusCode: resp.statusCode, body: safeParse(resp.body) });
    });
});

// ==================== 核心取流 ====================
async function fetchMusicUrl(platform, musicInfo, quality) {
    if (!/^https?:\/\/.+/.test(BRIDGE_URL.trim())) throw new Error(MSG.notConfigured);
    const id = musicInfo.hash || musicInfo.songmid || musicInfo.id || musicInfo.rid || '';
    if (!id) throw new Error('缺少歌曲标识');
    const params = {
        source: platform,
        songmid: id,
        name: musicInfo.name || '',
        singer: musicInfo.singer || '',
        quality: quality,
    };
    if (BRIDGE_KEY) params.key = BRIDGE_KEY;
    const qs = Object.keys(params)
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
        .join('&');
    const resp = await httpFetch(`${joinUrl(BRIDGE_URL, '/musicUrl')}?${qs}`);
    const b = resp.body;
    if (typeof b !== 'object' || b === null) {
        throw new Error(MSG.httpError(resp.statusCode, String(resp.body).slice(0, 100)));
    }
    if (resp.statusCode !== 200 || !b.url) {
        throw new Error(MSG.httpError(resp.statusCode, b.detail || b.msg || ''));
    }
    if (typeof b.url !== 'string' || !/^https?:\/\/.+/.test(b.url)) throw new Error(MSG.invalidUrl);
    // LX 契约：musicUrl 必须返回 URL 字符串本身
    return b.url;
}

// ==================== 事件层 ====================
on(EVENT_NAMES.request, async ({ action, source, info }) => {
    if (!source || !MUSIC_QUALITIES[source]) throw new Error(MSG.unsupportedSource(source));
    if (action === 'musicUrl') {
        if (!info?.musicInfo || !info.type) throw new Error(MSG.incompleteParams);
        return fetchMusicUrl(source, info.musicInfo, info.type);
    }
    if (action === 'lyric' || action === 'pic') return null;
    throw new Error(MSG.unsupportedAction(action));
});

// ==================== 启动层 ====================
(async () => {
    const sources = {};
    Object.keys(MUSIC_QUALITIES).forEach((p) => {
        sources[p] = {
            name: PLATFORM_NAMES[p] + '(桥)',
            type: 'music',
            actions: ['musicUrl'],
            qualitys: MUSIC_QUALITIES[p],
        };
    });
    send(EVENT_NAMES.inited, { status: true, openDevTools: false, sources });
    console.log('[TimbreBridge] v1.0.0 就绪，桥接地址: ' + (BRIDGE_URL || '未配置'));
})();
