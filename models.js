// 酷狗数据 → YesPlayMusic 插件协议字段（沿用网易云插件的字段名）。

const sid = (x) => (x == null ? "" : String(x));
const image = (x) => String(x || "").replace(/^http:\/\//, "https://").replace("{size}", "480");

export function artist(x = {}) {
  return {
    id: sid(x.singerid ?? x.author_id ?? x.id),
    name: x.singername || x.author_name || x.name || "未知歌手",
    imageUrl: image(x.imgurl || x.avatar || x.sizable_avatar || ""),
  };
}

export function album(x = {}) {
  return {
    id: sid(x.albumid ?? x.album_id ?? x.id),
    name: x.albumname || x.album_name || x.name || "未知专辑",
    imageUrl: image(x.imgurl || x.img || x.cover || ""),
    artists: x.singername ? [{ id: sid(x.singerid), name: x.singername }] : [],
    trackCount: Number(x.songcount ?? x.song_count ?? 0),
    released: String(x.publishtime || "").slice(0, 10),
    kind: "album",
  };
}

/** 专辑/歌手/歌单列表只给 "歌手 - 歌名" 形式的 filename，没有拆开的字段。 */
function fromFilename(x = {}) {
  const raw = String(x.filename || "");
  const dash = raw.indexOf(" - ");
  return dash > 0 ? { artist: raw.slice(0, dash), name: raw.slice(dash + 3) } : { artist: "", name: raw };
}

export function track(x = {}) {
  const parsed = fromFilename(x);
  const authors = Array.isArray(x.authors) && x.authors.length
    ? x.authors.map((a) => ({ id: sid(a.author_id), name: a.author_name || "未知歌手" }))
    : null;
  const names = String(x.singername || "").split(/、|&/).filter(Boolean);
  const ids = Array.isArray(x.singerid) ? x.singerid : x.singerid ? [x.singerid] : [];
  const artists = authors
    || (names.length ? names.map((name, i) => ({ id: sid(ids[i] || ""), name })) : null)
    || (parsed.artist ? [{ id: "", name: parsed.artist }] : [{ id: "", name: "未知歌手" }]);
  return {
    id: sid(x.hash),
    name: x.songname || parsed.name || "未知歌曲",
    artists,
    album: { id: sid(x.album_id ?? x.albumid), name: x.album_name || x.albumname || "", imageUrl: image(x.trans_param?.union_cover || "") },
    duration: Number(x.duration || 0) * 1000,
    url: `https://www.kugou.com/song/#hash=${sid(x.hash)}`,
    // 不能拿 privilege/pay_type 推断"能不能播"：免费曲的 privilege 是 0，
    // 榜单曲常见 8，会员曲是 10；按 <10 判断会把最能播的歌标成不可播。
    // 真实权限在取播放地址时由服务端判定（stream 里报错）。
    unavailable: false,
  };
}

export function playlist(x = {}) {
  return {
    id: sid(x.specialid ?? x.slid ?? x.id),
    name: x.specialname || x.nickname || x.name || "未命名歌单",
    imageUrl: image(x.imgurl || x.img || x.cover || x.avatar || x.trans_param?.union_cover || ""),
    description: x.intro || "",
    owner: x.nickname || "",
    trackCount: Number(x.songcount ?? x.song_count ?? 0),
    plays: Number(x.playcount ?? x.play_times ?? 0),
    mine: false,
    saved: false,
  };
}

/** 每日推荐的曲目字段和搜索接口不一样：hash_320 / hash_flac / author_name。 */
export function dailyTrack(x = {}) {
  const parsed = fromFilename(x);
  return {
    id: sid(x.hash),
    name: x.songname || x.original_songname || parsed.name || "未知歌曲",
    artists: x.author_name ? [{ id: "", name: x.author_name }] : [{ id: "", name: parsed.artist || "未知歌手" }],
    album: {
      id: sid(x.album_id),
      name: x.album_name || "",
      imageUrl: image(x.sizable_cover || x.trans_param?.union_cover || ""),
    },
    duration: Number(x.time_length || x.timelength_320 || 0) * 1000,
    url: `https://www.kugou.com/song/#hash=${sid(x.hash)}`,
    unavailable: false,
  };
}

/** 云歌单里的曲目：name 是 "歌手 - 歌名.mp3"，时长是毫秒，只有 128k 的 hash。 */
export function cloudTrack(x = {}) {
  const raw = String(x.name || "").replace(/\.(mp3|flac|m4a|ape|wav|ogg|opus)$/i, "");
  const parsed = (() => {
    const dash = raw.indexOf(" - ");
    return dash > 0 ? { artist: raw.slice(0, dash), name: raw.slice(dash + 3) } : { artist: "", name: raw };
  })();
  const singers = Array.isArray(x.singerinfo) && x.singerinfo.length
    ? x.singerinfo.map((a) => ({ id: sid(a.id), name: a.name || "未知歌手" }))
    : [{ id: "", name: parsed.artist || "未知歌手" }];
  return {
    id: sid(x.hash),
    name: parsed.name || "未知歌曲",
    artists: singers,
    album: {
      id: sid(x.album_id ?? x.albuminfo?.id),
      name: x.albuminfo?.name || "",
      imageUrl: image(x.cover || x.albuminfo?.pic || ""),
    },
    duration: Number(x.timelen || 0),
    url: `https://www.kugou.com/song/#hash=${sid(x.hash)}`,
    // 同上：media_privilege 不是可播性开关，交给取链结果判定。
    unavailable: false,
  };
}

/** 云歌单（我的歌单 / 收藏）。 */
export function cloudPlaylist(x = {}, userid = "") {
  const mine = String(x.list_create_userid || "") === String(userid) || Boolean(Number(x.is_mine));
  return {
    id: `c:${sid(x.listid ?? x.global_collection_id)}`,
    name: x.name || "未命名歌单",
    imageUrl: image(x.pic || x.create_user_pic || ""),
    description: x.intro || "",
    owner: x.list_create_username || "",
    trackCount: Number(x.count ?? x.per_count ?? 0),
    plays: 0,
    mine,
    saved: false,
    fixed: Number(x.listid) === 2,
  };
}

export function rank(x = {}) {
  return {
    id: sid(x.rankid ?? x.rank_id ?? x.id),
    name: x.rankname || x.rank_name || x.name || "排行榜",
    imageUrl: image(x.imgurl || x.img_9 || x.base_img || ""),
    description: x.intro || "",
    owner: "酷狗",
    trackCount: Number(x.songcount ?? x.count ?? 0),
    plays: Number(x.play_times ?? x.playcount ?? 0),
    mine: false,
    saved: false,
  };
}
