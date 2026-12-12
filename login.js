// 酷狗扫码登录：直接调 login-user.kugou.com 的二维码接口，不经过内置浏览器。
// 内置浏览器（EmbeddedBrowserWebView.dll）在登录页会崩溃，所以登录必须走这条路。
//
// 协议来自公开的第三方 SDK 实现：
//   GET /v2/qrcode              取二维码 key
//   GET /v2/get_userinfo_qrcode 轮询扫码状态
// 两个接口都要 web 签名 + 同一套设备参数和风控头，缺一个都返回 20006/20010。

import { commonHeaders, device, signWeb, userAgent } from "./sign.js";

const LOGIN = "https://login-user.kugou.com";
const QR_TEXT = "https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=3116&";

async function loginRequest(path, extra) {
  const dev = device();
  const clienttime = Math.floor(Date.now() / 1000);
  const params = {
    // appid 决定这张二维码签到后发给客户端的是哪个客户端的 token：
    // 用 3116（概念版）拿到的 token 才能被概念版的播放接口接受。
    appid: 3116,
    type: 1,
    plat: 4,
    srcappid: 2919,
    clientver: 11520,
    qrcode_txt: QR_TEXT,
    ...extra,
    clienttime,
    dfid: dev.dfid || "-",
    mid: dev.mid,
    uuid: dev.uuid,
    token: "",
    userid: "0",
  };
  params.signature = signWeb(params);
  const query = Object.keys(params)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join("&");
  let response;
  try {
    response = await fetch(`${LOGIN}${path}?${query}`, { headers: { ...commonHeaders(clienttime), "User-Agent": userAgent() } });
  } catch (_) {
    throw Object.assign(new Error("无法连接酷狗登录服务，请检查网络"), { code: "failed", retryable: true });
  }
  if (!response.ok) throw Object.assign(new Error(`酷狗登录服务暂时不可用（HTTP ${response.status}）`), { code: "failed", retryable: true });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    throw Object.assign(new Error("酷狗登录服务返回了无法识别的响应"), { code: "failed", retryable: true });
  }
  if (Number(data?.error_code) !== 0) {
    throw Object.assign(new Error(`酷狗登录失败（${data?.error_code ?? "未知"}）${data?.data ? `：${data.data}` : ""}`), { code: "failed" });
  }
  return data;
}

/** 取二维码 key，返回 { key, image }。 */
export async function qrKey() {
  const data = await loginRequest("/v2/qrcode", {});
  const key = data?.data?.qrcode;
  if (!key) throw Object.assign(new Error("酷狗没有返回登录二维码"), { code: "failed", retryable: true });
  return { key: String(key), image: String(data.data.qrcode_img || "") };
}

/** 供宿主渲染二维码的扫码地址。 */
export function scanUrl(key) {
  return `https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=${encodeURIComponent(key)}`;
}

/**
 * 轮询扫码状态。
 * status: 1 等待扫码，2 已扫码待确认，4 登录成功（data 里带 token/userid）。
 */
export async function qrCheck(key) {
  const data = await loginRequest("/v2/get_userinfo_qrcode", { qrcode: key });
  return data?.data || {};
}
