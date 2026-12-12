// 酷狗概念版音源插件：只提供协议里声明过的能力，没导出的功能界面不会出现。
import {
  albumInfo, albumSongs, cloudPlaylistSongs, cloudPlaylists, dailyRecommendation, dailySongs, fail, hasSession, lyric,
  rankList, rankSongs, requireSession, resetSession,
  searchAlbums, searchSingers, searchSongs, searchSpecials, session, singerAlbums, singerInfo,
  singerSongs, specialInfo, specialSongs, trackUrl,
} from "./client.js";
import { qrCheck, qrKey, scanUrl } from "./login.js";
import * as model from "./models.js";

const PAGE = 30;
const HOME_PLAYLIST_PREVIEW = 6;
const SESSION_KEY = "session";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 播放地址按「选中的档位向下」依次尝试，取第一个能拿到的。
const QUALITY = ["hires", "lossless", "high", "standard"];
// 酷狗 tracker 的音质标签
const QUALITY_LABEL = { hires: "high", lossless: "flac", high: "320", standard: "128" };

/** 不同接口给 hash 的字段名不一样，这里统一取。 */
function hashesOf(x = {}) {
  return {
    hash: x.hash || x.hash_128 || "",
    high: x["320hash"] || x.hash_320 || "",
    lossless: x.sqhash || x.hash_flac || x.hash_sq || "",
    audioId: x.album_audio_id || x.mixsongid || "",
  };
}

/** 曲目 id 里带上 320k / 无损的 hash 和 album_audio_id，播放时不用再查一次详情。 */
function packId(item) {
  const value = hashesOf(item);
  return [value.hash, value.high, value.lossless, value.audioId].join(".");
}

function unpackId(value) {
  const [hash = "", high = "", lossless = "", albumAudioId = ""] = String(value || "").split(".");
  if (!/^[0-9a-f]{32}$/i.test(hash)) fail("unavailable", "无效的酷狗歌曲编号");
  return { hash, high, lossless, albumAudioId };
}

function withId(track, item) {
  return { ...track, id: packId(item) };
}

/**
 * 记住 hash → 歌名/歌手/时长。
 * 云歌单里常见已经失效的 hash（取链返回 status 3），播放失败时靠这份索引去搜同名歌兜底。
 */
function remember(tracks) {
  const index = host.storage.get("trackIndex") || {};
  for (const track of tracks) {
    const hash = String(track.id).split(".")[0];
    if (!/^[0-9a-f]{32}$/i.test(hash)) continue;
    index[hash.toUpperCase()] = {
      n: track.name,
      a: track.artists?.[0]?.name || "",
      d: track.duration || 0,
      at: Date.now(),
    };
  }
  const keys = Object.keys(index);
  if (keys.length > 800) {
    keys.sort((a, b) => (index[a].at || 0) - (index[b].at || 0));
    for (const key of keys.slice(0, keys.length - 800)) delete index[key];
  }
  host.storage.set("trackIndex", index);
}

/** 列表映射：统一打 id，并顺手记进索引（一次落盘）。 */
function mapTracks(items, mapper = model.track) {
  const tracks = items.map((x) => withId(mapper(x), x));
  remember(tracks);
  return tracks;
}

function pageOf(offset, size = PAGE) {
  const start = Math.max(0, Math.floor(Number(offset) || 0));
  return { page: Math.floor(start / size) + 1, start, size };
}

export async function account() {
  const value = session();
  if (!value?.userid) return null;
  return { id: String(value.userid), name: value.nickname || "酷狗用户", imageUrl: value.avatar || "" };
}

export async function signIn() {
  // 走接口扫码：内置浏览器（EmbeddedBrowserWebView.dll）打开酷狗登录页会崩，
  // 所以这里只取二维码 key，让宿主把扫码地址渲染成二维码。
  const current = session();
  const deadline = Date.now() + 4 * 60 * 1000;
  let key = "";
  let text = "正在获取酷狗登录二维码…";
  let lastStatus = -1;
  let refreshes = 0;
  const prompt = (qr) => {
    try {
      host.signInPrompt?.(qr ? { qr, text } : { text });
    } catch (_) { /* 提示层是可选能力 */ }
  };
  prompt();
  try {
    const first = await qrKey(current);
    key = first.key;
    text = "请用酷狗概念版 App 扫码登录";
    prompt(scanUrl(key));
    while (Date.now() < deadline) {
      await sleep(2000);
      let state;
      try {
        state = await qrCheck(key, current);
      } catch (e) {
        if (e.code === "failed") continue;
        throw e;
      }
      const status = Number(state.status ?? -1);
      if (state.token && (state.userid || state.user_id)) {
        return saveLogin(state);
      }
      if (status === 2 && lastStatus !== 2) {
        text = "已扫码，请在手机上确认登录";
        prompt(scanUrl(key));
      }
      if (status === 0 || status === 3 || status === -1) {
        // 二维码过期：换一张，最多换三次
        if (refreshes >= 3) fail("signIn", "二维码已失效，请重新点击登录");
        refreshes += 1;
        key = (await qrKey(current)).key;
        text = "二维码已刷新，请重新扫码";
        prompt(scanUrl(key));
      }
      lastStatus = status;
    }
    fail("signIn", "扫码登录超时，请重新点击登录");
  } finally {
    try { host.signInPrompt?.(); } catch (_) { /* 忽略 */ }
  }
}

function saveLogin(data) {
  const value = {
    userid: String(data.userid ?? data.user_id ?? ""),
    token: String(data.token || ""),
    nickname: String(data.username || data.nickname || ""),
    avatar: String(data.pic || data.avatar || ""),
    vipType: String(data.vip_type ?? data.viptype ?? ""),
    vipToken: String(data.vip_token ?? data.viptoken ?? ""),
    t1: String(data.t1 || ""),
  };
  if (!value.userid || !value.token) fail("signIn", "酷狗没有返回登录凭据，请重试");
  host.storage.set(SESSION_KEY, value);
  host.storage.set("account", { id: value.userid, name: value.nickname || "酷狗用户", imageUrl: value.avatar });
  return { id: value.userid, name: value.nickname || "酷狗用户", imageUrl: value.avatar };
}

export async function signOut() {
  resetSession();
}

export async function search({ query = "", kind = "tracks", offset = 0 }) {
  if (!query.trim()) return { [kind]: [], more: false };
  const { page, start, size } = pageOf(offset);
  const keyword = query.trim();
  if (kind === "albums") {
    const j = await searchAlbums(keyword, page, size);
    const items = (j.data?.info || []).map(model.album);
    return { albums: items, more: start + items.length < Number(j.data?.total || 0), total: Number(j.data?.total || 0) };
  }
  if (kind === "artists") {
    const j = await searchSingers(keyword, page, size);
    const items = (j.data || []).map(model.artist);
    return { artists: items, more: items.length >= size };
  }
  if (kind === "playlists") {
    const j = await searchSpecials(keyword, page, size);
    const items = (j.data?.info || []).map(model.playlist);
    return { playlists: items, more: start + items.length < Number(j.data?.total || 0), total: Number(j.data?.total || 0) };
  }
  if (kind !== "tracks") fail("unsupported", "不支持这种搜索类型");
  const j = await searchSongs(keyword, page, size);
  const items = mapTracks(j.data?.info || []);
  return { tracks: items, more: start + items.length < Number(j.data?.total || 0), total: Number(j.data?.total || 0) };
}

export async function suggest({ query = "" }) {
  if (!query.trim()) return [];
  const j = await searchSongs(query.trim(), 1, 6);
  return [...new Set((j.data?.info || []).map((x) => x.songname).filter(Boolean))].slice(0, 6);
}

export async function album({ id: value }) {
  const albumId = String(value || "");
  if (!/^\d+$/.test(albumId)) fail("unavailable", "无效的酷狗专辑编号");
  const [info, songs] = await Promise.all([albumInfo(albumId), albumSongs(albumId, 1, 100)]);
  const album = model.album(info.data || { albumid: albumId });
  const list = songs.data?.info || [];
  return {
    album: { ...album, trackCount: album.trackCount || list.length },
    tracks: mapTracks(list).map((track) => ({ ...track, album })),
  };
}
export async function artist({ id: value }) {
  const singerId = String(value || "");
  if (!/^\d+$/.test(singerId)) fail("unavailable", "无效的酷狗歌手编号");
  const [info, songs, albums] = await Promise.all([
    singerInfo(singerId),
    singerSongs(singerId, 1, PAGE),
    singerAlbums(singerId, 1, 30),
  ]);
  const data = info.data || {};
  return {
    artist: {
      id: singerId,
      name: data.singername || "未知歌手",
      imageUrl: String(data.img || data.avatar || "").replace("{size}", "480"),
    },
    tracks: mapTracks(songs.data?.info || []),
    albums: (albums.data?.info || []).map(model.album),
    related: [],
  };
}

export async function playlist({ id: value }) {
  const raw = String(value || "");
  if (raw === "daily") {
    const tracks = mapTracks(await dailySongs(), model.dailyTrack);
    return {
      id: raw,
      name: "每日推荐",
      imageUrl: "",
      description: "酷狗概念版今日精选",
      owner: "酷狗概念版",
      trackCount: tracks.length,
      tracks,
      mine: false,
      saved: false,
    };
  }
  if (raw.startsWith("c:")) {
    // 云歌单：编号是 listid，接口在 cloudlist.service
    const listid = raw.slice(2);
    if (!/^\d+$/.test(listid)) fail("unavailable", "无效的酷狗歌单编号");
    const data = await cloudPlaylistSongs(listid, 1, 200);
    const items = data.info || data.songs || data.list || [];
    // 云歌单接口按 sort 倒序返回（sort 越大越旧），所以第一页反而是最早收藏的。
    // 这里按 sort 升序重排：sort 0 = 最近收藏，和酷狗 App 的顺序一致。
    const ordered = items.every((x) => x.sort != null)
      ? [...items].sort((a, b) => Number(a.sort) - Number(b.sort))
      : items;
    const tracks = mapTracks(ordered, model.cloudTrack);
    const meta = (await playlists().catch(() => [])).find((x) => x.id === raw);
    return {
      ...(meta || { id: raw, name: "我的歌单", imageUrl: "", owner: "", trackCount: tracks.length, mine: true, saved: false }),
      tracks,
      trackCount: tracks.length,
    };
  }
  const specialId = raw;
  if (!/^\d+$/.test(specialId)) fail("unavailable", "无效的酷狗歌单编号");
  const [info, songs] = await Promise.all([specialInfo(specialId), specialSongs(specialId, 1, 200)]);
  const data = info.data;
  if (data) {
    const tracks = mapTracks(songs.data?.info || []);
    return { ...model.playlist(data), tracks, trackCount: Number(data.songcount || tracks.length) };
  }
  // 排行榜的编号和歌单编号共用一个数字空间，歌单接口查不到时按榜单再试一次。
  const ranks = await rankList(1, 60).catch(() => null);
  const rank = (ranks?.data?.info || []).find((x) => String(x.rankid ?? x.id) === specialId);
  if (!rank) fail("unavailable", "歌单不存在或没有访问权限");
  const list = await rankSongs(specialId, 1, 100);
  const tracks = mapTracks(list.data?.info || []);
  return { ...model.rank(rank), tracks, trackCount: tracks.length };
}

export async function stream({ id: value, quality = "high" }) {
  const { hash, high, lossless, albumAudioId } = unpackId(value);
  const setting = typeof host.setting === "function" ? host.setting("quality") : "";
  const selected = QUALITY.includes(setting) ? setting : QUALITY.includes(quality) ? quality : "high";
  const sessionValue = session();
  const candidates = {
    hires: lossless || high || hash,
    lossless: lossless || high || hash,
    high: high || hash,
    standard: hash,
  };
  const tried = new Set();
  for (const name of QUALITY.slice(QUALITY.indexOf(selected))) {
    const candidate = candidates[name];
    const tier = `${name}:${candidate}`;
    if (!candidate || tried.has(tier)) continue;
    tried.add(tier);
    for (const label of name === "hires" ? [QUALITY_LABEL.hires, QUALITY_LABEL.lossless] : [QUALITY_LABEL[name]]) {
      const result = await trackUrl(candidate, {
        userid: sessionValue?.userid,
        token: sessionValue?.token,
        quality: label,
        albumAudioId,
      });
      if (!result) continue;
      if (!/^https?:\/\//i.test(result.url)) fail("unavailable", "酷狗没有返回有效的音频地址");
      return { ...result, quality: name };
    }
  }
  // 云歌单里的 hash 可能已经失效（取链直接 status 3）。用索引里的歌名+时长去搜同名歌兜底，
  // 这样老歌单里"灰掉"的歌也能播。
  const index = host.storage.get("trackIndex") || {};
  const meta = index[hash.toUpperCase()];
  if (meta?.n) {
    const found = await searchSongs(`${meta.n} ${meta.a}`.trim(), 1, 10).catch(() => null);
    const alternatives = (found?.data?.info || []).filter((x) => {
      if (String(x.hash || "").toUpperCase() === hash.toUpperCase()) return false;
      if (!x.hash) return false;
      return !meta.d || Math.abs(Number(x.duration || 0) * 1000 - meta.d) <= 5000;
    });
    for (const alternative of alternatives.slice(0, 3)) {
      const value = hashesOf(alternative);
      for (const name of ["lossless", "high", "standard"]) {
        const candidate = name === "lossless" ? value.lossless : name === "high" ? value.high : value.hash;
        if (!candidate) continue;
        const result = await trackUrl(candidate, {
          userid: sessionValue?.userid,
          token: sessionValue?.token,
          quality: QUALITY_LABEL[name],
          albumAudioId: value.audioId,
        });
        if (result) return { ...result, quality: name, fallback: true };
      }
    }
  }
  fail(
    "unavailable",
    hasSession()
      ? "这首歌曲需要酷狗会员或单独购买，当前账号没有播放权限"
      : "这首歌曲需要登录酷狗概念版账号（会员歌曲还需会员权限）"
  );
}

export async function lyrics({ id: value }) {
  const { hash } = unpackId(value);
  const { lrc } = await lyric(hash);
  return { lrc: lrc || "", translation: "" };
}

export async function home() {
  const sections = [];
  const modes = [];
  const loggedIn = hasSession();
  if (loggedIn) {
    const daily = await dailyRecommendation().catch(() => ({}));
    modes.push({
      title: "每日推荐",
      subtitle: daily.song_list_size ? `${daily.song_list_size} 首今日精选` : "今日精选",
      playlist: "daily",
      imageUrl: daily.cover_img_url || "",
    });
  }
  let lists = [];
  if (loggedIn) {
    lists = await playlists().catch((e) => {
      if (e.code === "signIn") throw e;
      return [];
    });
  }
  const liked = lists.find((x) => x.fixed);
  if (liked) modes.push({ title: liked.name, subtitle: `${liked.trackCount} 首`, playlist: liked.id, imageUrl: liked.imageUrl });
  if (modes.length) sections.push({ style: "modes", modes });
  const userPlaylists = lists.filter((x) => !x.fixed);
  if (userPlaylists.length) {
    sections.push({
      title: "我的歌单",
      style: "shelf",
      playlists: userPlaylists.slice(0, HOME_PLAYLIST_PREVIEW),
      morePage: "lists",
    });
  }

  const [ranks, specials] = await Promise.all([
    rankList(1, 12).catch(() => ({ data: { info: [] } })),
    searchSpecials("热门", 1, 12).catch(() => ({ data: { info: [] } })),
  ]);
  const rankItems = (ranks.data?.info || []).map(model.rank);
  if (rankItems.length) sections.push({ title: "排行榜", style: "grid", playlists: rankItems });
  const hot = (specials.data?.info || []).map(model.playlist);
  if (hot.length) sections.push({ title: "热门歌单", style: "shelf", playlists: hot });
  sections.push({
    title: "发现音乐",
    links: [
      { title: "排行榜", page: "charts" },
      { title: "热门歌单", page: "playlists" },
    ],
  });
  return { title: "酷狗概念版", sections };
}

/** 我的歌单：云歌单接口，登录后可用。 */
export async function playlists() {
  const value = requireSession();
  const data = await cloudPlaylists(1, 100);
  return (data.info || []).map((x) => model.cloudPlaylist(x, value.userid));
}

const DISCOVER_TABS = [
  { title: "排行榜", page: "charts" },
  { title: "我的歌单", page: "lists" },
];

function browseTabs(page) {
  const selected = page === "playlists" ? "charts" : (page || "charts");
  return DISCOVER_TABS.map((tab) => ({ ...tab, selected: tab.page === selected }));
}

export async function browse({ page = "" }) {
  if (page === "lists") {
    const lists = await playlists();
    return {
      title: "我的歌单",
      tabs: browseTabs(page),
      sections: [{ style: "grid", playlists: lists, empty: "还没有歌单" }],
    };
  }
  if (page === "charts" || page === "" || page === "playlists") {
    const j = await rankList(1, 40);
    return {
      title: "排行榜",
      tabs: browseTabs(page),
      sections: [{ style: "grid", playlists: (j.data?.info || []).map(model.rank) }],
    };
  }
  const [prefix, id = ""] = page.split(":");
  if (prefix === "rank" && /^\d+$/.test(id)) {
    const j = await rankSongs(id, 1, 100);
    return {
      title: "排行榜",
      tabs: browseTabs("charts"),
      sections: [{ tracks: (j.data?.info || []).map((x) => withId(model.track(x), x)) }],
    };
  }
  fail("unsupported", "不支持这个发现页面");
}

export function trackMenu() {
  return [{ id: "open-kugou", title: "在酷狗网页打开" }];
}

export function menuAction({ id: action, track }) {
  if (action !== "open-kugou") fail("unsupported", "未知菜单操作");
  host.openURL(String(track?.url || "https://www.kugou.com/"));
  return {};
}
