// 酷狗请求签名与设备身份。
// 两种签名：
//   web     md5(salt + 排序后 k=v 拼接 + salt)                —— 登录类接口
//   android md5(salt + 排序后 k=v 拼接 + body + salt)         —— 网关/播放类接口
// 标准版与概念版（Lite）用不同的 appid、salt、pid。

const WEB_SALT = "NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt";

export const LITE = {
  appid: 3116,
  clientver: 11520,
  salt: "LnT6xpN3khm36zse0QzvmgTZ3waWdRSA",
  keySalt: "185672dd44712f60bb1736df5a377e82",
  pid: 411,
  pageId: 967177915,
  ppageId: "356753938,823673182,967485191",
};

const UA =
  "Mozilla/5.0 (Linux; Android 12; V2134A Build/SP1A.210812.003) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

export function userAgent() {
  return UA;
}

/** 官方 mid = 十进制化的 MD5；沙箱不一定有 BigInt，用字符串做大数乘加。 */
function hexToDecimal(hex) {
  let digits = "0";
  for (const ch of String(hex).toLowerCase()) {
    let carry = parseInt(ch, 16);
    let out = "";
    for (let i = digits.length - 1; i >= 0; i--) {
      const value = Number(digits[i]) * 16 + carry;
      out = String(value % 10) + out;
      carry = Math.floor(value / 10);
    }
    while (carry > 0) {
      out = String(carry % 10) + out;
      carry = Math.floor(carry / 10);
    }
    digits = out;
  }
  return digits;
}

/** 设备身份只生成一次并落盘，频繁换 mid 会触发风控。 */
export function device() {
  const saved = host.storage.get("device");
  if (saved?.mid && saved?.uuid) return saved;
  const seed = host.crypto.md5(`${Date.now()}:${Math.random()}:${host.crypto.md5(String(Math.random()))}`);
  const value = { mid: hexToDecimal(seed), uuid: host.crypto.md5(`${seed}:uuid`), dfid: "-" };
  host.storage.set("device", value);
  return value;
}

function pairs(params) {
  return Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("");
}

export function signWeb(params) {
  return host.crypto.md5(WEB_SALT + pairs(params) + WEB_SALT);
}

export function signAndroid(params, body = "") {
  return host.crypto.md5(LITE.salt + pairs(params) + body + LITE.salt);
}

/** 播放地址的 key：md5(hash + keySalt + appid + mid + userid)。 */
export function playbackKey(hash, userid) {
  const dev = device();
  return host.crypto.md5(`${String(hash).toLowerCase()}${LITE.keySalt}${LITE.appid}${dev.mid}${userid || 0}`);
}

/** 所有接口都要带的风控头。 */
export function commonHeaders(clienttime) {
  const dev = device();
  return {
    "User-Agent": UA,
    dfid: dev.dfid || "-",
    mid: dev.mid,
    clienttime: String(clienttime),
    "kg-rc": "1",
    "kg-thash": "5d816a0",
    "kg-rec": "1",
    "kg-rf": "B9EDA08A64250DEFFBCADDEE00F8F25F",
  };
}

/** codever / 公共参数：appid、clientver、clienttime、dfid、mid、uuid、token、userid。 */
export function commonParams(session) {
  const dev = device();
  return {
    appid: LITE.appid,
    clientver: LITE.clientver,
    clienttime: Math.floor(Date.now() / 1000),
    dfid: dev.dfid || "-",
    mid: dev.mid,
    uuid: dev.uuid,
    token: session?.token || "",
    userid: String(session?.userid || 0),
  };
}
