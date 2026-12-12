// 酷狗概念版接口层：模拟移动端请求，只访问 *.kugou.com。
// 说明：酷狗没有开放 API，这里用的是移动端公开接口；签名留给需要它的网关接口，
// 当前 MVP 走的是无需签名的 /api/v3 通道。

import { LITE, commonHeaders, commonParams, playbackKey, signAndroid } from "./sign.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
// mobiles.kugou.com 与 mobilecdn 是同一套移动端接口，但证书正确、支持 https。
const MOBILE = "https://mobiles.kugou.com";
const GATEWAY = "https://gateway.kugou.com";
const KRCS = "https://krcs.kugou.com";
const LYRICS = "https://lyrics.kugou.com";

export function fail(code, message, retryable = false) {
  throw Object.assign(new Error(message), { code, retryable });
}

export function session() {
  return host.storage.get("session") || null;
}

export function hasSession() {
  return Boolean(session()?.userid && session()?.token);
}

export function requireSession() {
  const value = session();
  if (!value?.userid || !value?.token) fail("signIn", "请先登录酷狗概念版账号");
  return value;
}

export function resetSession() {
  for (const key of ["session", "account", "vip"]) host.storage.remove(key);
}

async function request(url, { timeout = 15000 } = {}) {
  let response;
  try {
    const init = {
      headers: {
        "User-Agent": UA,
        Accept: "application/json, text/plain, */*",
        Referer: "https://www.kugou.com/",
      },
    };
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) init.signal = AbortSignal.timeout(timeout);
    response = await fetch(url, init);
  } catch (_) {
    fail("failed", "无法连接酷狗服务器，请检查网络后重试", true);
  }
  if (!response.ok) {
    fail("failed", `酷狗服务暂时不可用（HTTP ${response.status}），请稍后重试`, response.status === 429 || response.status >= 500);
  }
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    fail("failed", "酷狗返回了无法识别的响应，请稍后重试", true);
  }
  return data;
}

/** mobilecdn 统一响应：{status:1, errcode:0, data} 或 {status:0, errcode, error} */
function unwrap(data, what) {
  if (data?.status === 1 || data?.errcode === 0 || data?.status === 200) return data;
  const code = data?.errcode ?? data?.status;
  const message = data?.error || data?.errmsg || data?.info || "";
  if (code === 20010 || code === 20011) fail("signIn", "酷狗登录已失效，请重新登录");
  fail("failed", `酷狗${what}失败${message ? `：${String(message).slice(0, 80)}` : `（${code}）`}`, false);
}

async function mobile(path, params = {}, what = "请求") {
  const query = new URLSearchParams({ format: "json", ...params }).toString();
  return unwrap(await request(`${MOBILE}${path}?${query}`), what);
}

export async function searchSongs(keyword, page = 1, pagesize = 30) {
  return mobile("/api/v3/search/song", { keyword, page, pagesize, showtype: 1 }, "搜索");
}

export async function searchAlbums(keyword, page = 1, pagesize = 20) {
  return mobile("/api/v3/search/album", { keyword, page, pagesize }, "搜索专辑");
}

export async function searchSingers(keyword, page = 1, pagesize = 20) {
  return mobile("/api/v3/search/singer", { keyword, page, pagesize }, "搜索歌手");
}

export async function searchSpecials(keyword, page = 1, pagesize = 20) {
  return mobile("/api/v3/search/special", { keyword, page, pagesize }, "搜索歌单");
}

export async function albumInfo(albumid) {
  return mobile("/api/v3/album/info", { albumid }, "获取专辑");
}

export async function albumSongs(albumid, page = 1, pagesize = 100) {
  return mobile("/api/v3/album/song", { albumid, page, pagesize }, "获取专辑歌曲");
}

export async function singerInfo(singerid) {
  return mobile("/api/v3/singer/info", { singerid }, "获取歌手");
}

export async function singerSongs(singerid, page = 1, pagesize = 50) {
  return mobile("/api/v3/singer/song", { singerid, page, pagesize, sort: 1 }, "获取歌手歌曲");
}

export async function singerAlbums(singerid, page = 1, pagesize = 50) {
  return mobile("/api/v3/singer/album", { singerid, page, pagesize }, "获取歌手专辑");
}

export async function specialInfo(specialid) {
  return mobile("/api/v3/special/info", { specialid }, "获取歌单");
}

export async function specialSongs(specialid, page = 1, pagesize = 100) {
  return mobile("/api/v3/special/song", { specialid, page, pagesize }, "获取歌单歌曲");
}

export async function rankList(page = 1, pagesize = 30) {
  return mobile("/api/v3/rank/list", { page, pagesize }, "获取排行榜");
}

export async function rankSongs(rankid, page = 1, pagesize = 100) {
  return mobile("/api/v3/rank/song", { rankid, page, pagesize }, "获取榜单歌曲");
}

/**
 * 播放地址：走概念版（Lite，appid 3116 / pid 411）的 gateway /v5/url，
 * 带登录后的 userid/token，会员曲目才会按账号权限放行。
 */
export async function trackUrl(hash, { userid = "", token = "", quality = "128", albumAudioId = 0 } = {}) {
  const clienttime = Math.floor(Date.now() / 1000);
  const params = {
    ...commonParams({ userid, token }),
    album_id: 0,
    area_code: 1,
    hash: String(hash).toLowerCase(),
    ssa_flag: "is_fromtrack",
    version: LITE.clientver,
    page_id: LITE.pageId,
    quality,
    album_audio_id: Number(albumAudioId) || 0,
    behavior: "play",
    pid: LITE.pid,
    cmd: 26,
    pidversion: 3001,
    IsFreePart: 0,
    ppage_id: LITE.ppageId,
    cdnBackup: 1,
    module: "",
    key: playbackKey(hash, userid),
  };
  params.signature = signAndroid(params);
  const query = Object.keys(params)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join("&");
  let response;
  try {
    response = await fetch(`${GATEWAY}/v5/url?${query}`, {
      headers: { ...commonHeaders(clienttime), "x-router": "trackercdn.kugou.com" },
    });
  } catch (_) {
    fail("failed", "无法连接酷狗播放服务，请检查网络后重试", true);
  }
  if (!response.ok) fail("failed", `酷狗播放服务暂时不可用（HTTP ${response.status}）`, response.status >= 500);
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    fail("failed", "酷狗播放服务返回了无法识别的响应", true);
  }
  const urls = []
    .concat(Array.isArray(data?.url) ? data.url : data?.url ? [data.url] : [])
    .concat(Array.isArray(data?.backupUrl) ? data.backupUrl : data?.backupUrl ? [data.backupUrl] : [])
    .filter((x) => typeof x === "string" && /^https?:\/\//i.test(x));
  // status 1 = 有完整音频；0/2/3/4 或带 fail_process 表示需要会员/购买/无版权，或只给试听片段
  if (Number(data?.status) === 1 && urls.length && !data?.hash_offset) {
    return {
      // 保留接口返回的原始协议：酷狗 CDN（fs*.tx.kugou.com 等）的证书和主机名不匹配，
      // 强行改写成 https 会让播放器的 TLS 校验失败（Hostname mismatch）。
      url: urls[0],
      type: data.extName || "mp3",
      bitRate: Number(data.bitRate) || 0,
      size: Number(data.fileSize) || 0,
    };
  }
  return null;
}

/**
 * 带签名的网关请求：body 原文参与签名，必须和真正发出去的内容完全一致。
 * raw 为真时把响应原样返回、不因 error_code 抛错（领取类接口要自己解释错误码）。
 */
async function signed(url, params, body, method = "POST", { raw = false, headers: extraHeaders = {} } = {}) {
  const clienttime = Math.floor(Date.now() / 1000);
  const query = { ...commonParams(session()), ...params };
  const text = body == null ? "" : JSON.stringify(body);
  query.signature = signAndroid(query, text);
  const search = Object.keys(query)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(query[key])}`)
    .join("&");
  let response;
  try {
    const headers = {
      ...commonHeaders(clienttime),
      "User-Agent": "Android15-1070-11520-46-0-DiscoveryDRADProtocol-wifi",
      ...extraHeaders,
    };
    const init = { method, headers };
    if (text && method !== "GET") {
      headers["Content-Type"] = "application/json";
      init.body = text;
    }
    response = await fetch(`${url}?${search}`, init);
  } catch (_) {
    fail("failed", "无法连接酷狗服务器，请检查网络后重试", true);
  }
  if (!response.ok) fail("failed", `酷狗服务暂时不可用（HTTP ${response.status}）`, response.status >= 500);
  const responseText = await response.text();
  let data;
  try {
    data = JSON.parse(responseText);
  } catch (_) {
    fail("failed", "酷狗返回了无法识别的响应，请稍后重试", true);
  }
  if (raw) return data;
  if (Number(data?.error_code)) {
    if (Number(data.error_code) === 20017 || Number(data.error_code) === 20018) {
      fail("signIn", "酷狗登录已失效，请重新登录");
    }
    fail("failed", `酷狗请求失败（${data.error_code}）`, false);
  }
  return data;
}

function signedPost(url, params, body) {
  return signed(url, params, body);
}

/** 每日推荐（概念版 everydayrec）。 */
export async function dailyRecommendation(params = {}, body = null) {
  requireSession();
  const data = await signedPost(
    `${GATEWAY}/everydayrec.service/v3/everyday_song_recommend`,
    { platform: "android", ...params },
    body
  );
  return data?.data || {};
}

export async function dailySongs() {
  const first = await dailyRecommendation();
  const songs = Array.isArray(first.song_list) ? [...first.song_list] : [];
  const total = Number(first.song_list_size ?? first.total) || songs.length;
  const multipage = first.multipage === true || first.multipage === 1 || first.multipage === "1";
  const pageCount = total > 0 ? Math.ceil(total / 30) : (multipage ? 100 : 1);
  const seen = new Set(songs.map((song, i) => String(song.hash || song.album_audio_id || song.mixsongid || `first:${i}`).toUpperCase()));

  for (let page = 2; page <= Math.min(pageCount, 100); page++) {
    if (total > 0 && songs.length >= total) break;
    const next = await dailyRecommendation({
      page,
      pagesize: 30,
      ...(first.sign ? { sign: first.sign } : {}),
    });
    const nextSongs = Array.isArray(next.song_list) ? next.song_list : [];
    if (!nextSongs.length) break;
    let added = 0;
    for (let i = 0; i < nextSongs.length; i++) {
      const song = nextSongs[i];
      const key = String(song.hash || song.album_audio_id || song.mixsongid || `${page}:${i}`).toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      songs.push(song);
      added++;
    }
    if (!added || (nextSongs.length < 30 && (total <= 0 || songs.length >= total))) break;
  }
  return total > 0 ? songs.slice(0, total) : songs;
}

/** 我的歌单（自建 + 收藏）。 */
export async function cloudPlaylists(page = 1, pagesize = 100) {
  const value = requireSession();
  const data = await signedPost(
    `${GATEWAY}/cloudlist.service/v8/get_all_list`,
    { plat: 1, userid: value.userid, token: value.token },
    { userid: Number(value.userid), token: value.token, total_ver: 0, type: 2, page, pagesize }
  );
  return data?.data || {};
}

/** 歌单内的歌曲。 */
export async function cloudPlaylistSongs(listid, page = 1, pagesize = 200) {
  const value = requireSession();
  const data = await signedPost(
    `${GATEWAY}/cloudlist.service/v4/get_list_all_file`,
    { plat: 1, userid: value.userid, token: value.token },
    {
      listid,
      userid: Number(value.userid),
      area_code: 1,
      show_relate_goods: 0,
      pagesize,
      allplatform: 1,
      show_cover: 1,
      type: 0,
      token: value.token,
      page,
    }
  );
  return data?.data || {};
}

export async function lyric(hash, duration = 0) {
  const search = await request(
    `${KRCS}/search?ver=1&man=yes&client=mobi&keyword=&duration=${encodeURIComponent(duration || "")}&hash=${hash}`
  );
  const candidate = search?.candidates?.[0];
  if (!candidate?.id || !candidate?.accesskey) return { lrc: "", translation: "" };
  const data = await request(
    `${LYRICS}/download?ver=1&client=pc&id=${candidate.id}&accesskey=${candidate.accesskey}&fmt=lrc&charset=utf8`
  );
  const content = data?.content ? decodeBase64(String(data.content)) : "";
  return { lrc: content, translation: "" };
}

/** 纯 JS base64 解码：沙箱里没有 atob 时兜底。 */
function decodeBase64(text) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let buffer = "";
  let bits = 0;
  let value = 0;
  for (const ch of String(text).replace(/[^A-Za-z0-9+/]/g, "")) {
    const index = chars.indexOf(ch);
    if (index < 0) continue;
    value = (value << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      buffer += String.fromCharCode((value >> bits) & 0xff);
    }
  }
  return utf8(buffer);
}

function utf8(binary) {
  let out = "";
  for (let i = 0; i < binary.length; i++) {
    const c = binary.charCodeAt(i);
    if (c < 0x80) out += String.fromCharCode(c);
    else if (c < 0xe0) out += String.fromCharCode(((c & 0x1f) << 6) | (binary.charCodeAt(++i) & 0x3f));
    else if (c < 0xf0)
      out += String.fromCharCode(((c & 0x0f) << 12) | ((binary.charCodeAt(++i) & 0x3f) << 6) | (binary.charCodeAt(++i) & 0x3f));
    else {
      const cp =
        ((c & 0x07) << 18) |
        ((binary.charCodeAt(++i) & 0x3f) << 12) |
        ((binary.charCodeAt(++i) & 0x3f) << 6) |
        (binary.charCodeAt(++i) & 0x3f);
      // 不用 String.fromCodePoint：沙箱里的 JS 版本不一定有。
      const offset = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff));
    }
  }
  return out;
}
