// Static screen check: do the ids the page JS looks for exist in its HTML, privacy policy link, header promises, Naver Map links.
// Then the screen behaviour: a fake browser runs the page modules — search, load error, share, submit button.
import assert from "node:assert/strict";
import fs from "node:fs";
import { naverQuery, naverWebUrl } from "../site/assets/common.js";

const read = (path) => fs.readFileSync(path, "utf8");
const PAGES = ["index", "mypage", "submit", "admin"];

for (const page of PAGES) {
  const html = read(`site/${page}.html`);
  const js = read(`site/assets/${page}.js`);
  const ids = new Set([...html.matchAll(/\sid="([\w-]+)"/g)].map((m) => m[1]));
  // If JS looks for a deleted id, the screen stops on null (10/20 csv-reset incident).
  for (const [, id] of js.matchAll(/\$\("([\w-]+)"\)/g)) {
    assert.ok(
      ids.has(id),
      `site/assets/${page}.js looks up #${id}, missing in ${page}.html`,
    );
  }
  assert.match(
    html,
    /<script type="module" src="\.\/assets\/[\w]+\.js"><\/script>/,
  );
}

for (const page of [...PAGES, "privacy", "404"]) {
  const html = read(`site/${page}.html`);
  assert.match(
    html,
    /href="\/?privacy\.html"[^>]*>[^<]*개인정보 처리방침/,
    `${page}.html privacy link`,
  );
  assert.doesNotMatch(html, /login\.html|\?v=/, `${page}.html stale reference`);
}

// 404.html serves nested paths (/foo/bar) too — "./assets/…" and "index.html" would resolve against
// the wrong folder, so its links must be root-absolute.
const notFound = read("site/404.html");
for (const href of [
  "/assets/base.css",
  "/assets/404.css",
  "/",
  "/privacy.html",
])
  assert.ok(notFound.includes(`href="${href}"`), `404.html link ${href}`);
assert.doesNotMatch(
  notFound,
  /href="\.|href="index\.html/,
  "404.html relative link",
);

// The home description and og:description carry the same words — a fact the owner confirmed.
const home = read("site/index.html");
const HOME_DESC =
  "오커맨이 고른 전국 카페 목록. 카페명·주소·지하철역으로 찾고, 네이버 지도로 바로 엽니다.";
assert.equal(home.split(`content="${HOME_DESC}"`).length - 1, 2);
assert.doesNotMatch(home, /직접 가보고/);

const headers = read("site/_headers");
// Blocking location kills 'near me' entirely in Chrome/Edge on desktop (10/21).
assert.match(headers, /geolocation=\(self\)/);
assert.match(headers, /\/assets\/\*\n {2}Cache-Control: no-cache/);
assert.match(read("site/privacy.html"), /koheelist@gmail\.com/);

console.log("[site] ok");

// Naver Map: name + road address (12/11 — name + city put another branch or shop first, e.g. 보난자 커피 → 군자,
// 연필 → a stationery shop). Floors and the number of a numbered road are not building numbers.
const queries = [
  [
    "보난자 커피",
    "서울 성동구 연무장3길 9 가동 1층",
    "보난자 커피 연무장3길 9",
  ],
  ["히떼 로스터리", "부산 부산진구 동성로 59", "히떼 로스터리 동성로 59"],
  [
    "오엘스",
    "부산 해운대구 달맞이길117번나길 55 A동 1층",
    "오엘스 달맞이길117번나길 55",
  ],
  [
    "언페이지",
    "서울 용산구 한남대로27가길 13 2층",
    "언페이지 한남대로27가길 13",
  ],
  [
    "커피파인더",
    "제주특별자치도 제주시 서광로32길 20",
    "커피파인더 서광로32길 20",
  ],
  [
    "메모러블모먼트",
    "서울 강동구 양재대로 83길 14",
    "메모러블모먼트 양재대로83길 14",
  ],
  ["유틸리티", "서울 용산구 원효로 48길 1층", "유틸리티 서울"],
  ["어딘가", "제주 제주시", "어딘가 제주"],
];
for (const [name, address, expected] of queries) {
  assert.equal(naverQuery({ name, address }), expected, address);
}
const place = "https://map.naver.com/p/entry/place/2001045856";
assert.equal(naverWebUrl({ name: "보난자 커피", naver_url: place }), place);
assert.equal(
  naverWebUrl({ name: "보난자 커피", address: "서울 성동구 연무장3길 9" }),
  `https://map.naver.com/p/search/${encodeURIComponent("보난자 커피 연무장3길 9")}`,
);
assert.match(
  naverWebUrl({ name: "x", address: "서울", naver_url: "javascript:alert(1)" }),
  /^https:\/\/map\.naver\.com\/p\/search\//,
);

// ---- Screen behaviour: a fake browser for the page modules ----

const textOf = (node) => (typeof node === "string" ? node : node.textContent);

// The few DOM pieces the page modules touch: elements with text, classes, listeners, fetch.
class El {
  constructor(tag = "div") {
    this.tagName = tag;
    this.children = [];
    this.parentNode = null;
    this.className = "";
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.open = false;
    this.id = "";
    this.name = "";
    this.type = "";
    this.innerText = "";
    this._text = "";
    const classes = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      contains: (name) => classes().includes(name),
      toggle: (name, force) => {
        const set = new Set(classes());
        const on = force === undefined ? !set.has(name) : force;
        if (on) set.add(name);
        else set.delete(name);
        this.className = [...set].join(" ");
        return on;
      },
    };
  }
  get textContent() {
    return this._text + this.children.map(textOf).join("");
  }
  set textContent(value) {
    this._text = String(value);
    this.children = [];
  }
  append(...nodes) {
    for (const node of nodes) {
      this.children.push(node);
      if (node instanceof El) node.parentNode = this;
    }
  }
  appendChild(node) {
    this.append(node);
    return node;
  }
  replaceChildren(...nodes) {
    this.children = [];
    this._text = "";
    this.append(...nodes);
  }
  setAttribute(name, value) {
    this[name === "id" ? "id" : `attr-${name}`] = String(value);
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  closest(selector) {
    const match = SELECTORS[selector] || (() => false);
    let node = this;
    while (node) {
      if (match(node)) return node;
      node = node.parentNode;
    }
    return null;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  reportValidity() {
    return true;
  }
}

const SELECTORS = {
  ".tab": (el) => el.classList.contains("tab"),
  ".cafe-card[data-cafe-id]": (el) =>
    el.classList.contains("cafe-card") && el.dataset.cafeId !== undefined,
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// One scenario's globals: document, location, navigator, fetch, alerts. dataOk false = /data answers 500.
function installEnv({ data = [], dataOk = true, submitReply = null } = {}) {
  const alerts = [];
  const fetchCalls = [];
  const made = [];
  const byId = new Map();
  const doc = {
    createElement: (tag) => {
      const el = new El(tag);
      made.push(el);
      return el;
    },
    getElementById: (id) => {
      if (!byId.has(id)) {
        const el = new El("div");
        el.id = id;
        byId.set(id, el);
      }
      return byId.get(id);
    },
    querySelectorAll: (selector) =>
      made.filter((el) => (SELECTORS[selector] || (() => false))(el)),
    addEventListener: () => {},
  };
  globalThis.document = doc;
  globalThis.location = {
    search: "",
    href: "http://127.0.0.1:8788/",
    origin: "http://127.0.0.1:8788",
    reload() {},
  };
  globalThis.window = {
    scrollTo() {},
    open() {},
    addEventListener() {},
    removeEventListener() {},
    location: { href: "", replace() {} },
  };
  globalThis.alert = (message) => alerts.push(message);
  globalThis.localStorage = {
    store: new Map(),
    getItem(key) {
      return this.store.has(key) ? this.store.get(key) : null;
    },
    setItem(key, value) {
      this.store.set(key, String(value));
    },
    removeItem(key) {
      this.store.delete(key);
    },
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    writable: true,
    value: {
      userAgent: "test",
      geolocation: {
        getCurrentPosition: (ok) =>
          ok({ coords: { latitude: 37.5, longitude: 127, accuracy: 25 } }),
      },
    },
  });
  globalThis.fetch = (url) => {
    fetchCalls.push(url);
    if (url === "/api/data")
      return Promise.resolve(
        dataOk
          ? { ok: true, status: 200, json: async () => data }
          : { ok: false, status: 500, json: async () => [] },
      );
    if (url === "/api/notice")
      return Promise.resolve({ ok: true, status: 200, text: async () => "" });
    return Promise.resolve(
      submitReply || {
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      },
    );
  };
  return {
    alerts,
    fetchCalls,
    $: (id) => doc.getElementById(id),
    fire: (el, type, event = {}) =>
      (el.listeners[type] || []).map((fn) => fn(event)),
  };
}

const fixture = (over) => ({
  id: "cafe_1",
  name: "테스트 카페",
  address: "서울 중구 테스트로 1",
  desc: "테스트",
  lat: 37.5,
  lng: 127,
  signature: [],
  beanShop: "",
  instagram: "",
  naver_url: "",
  region: "",
  category: [],
  oakerman_pick: false,
  updated_at: "2026-12-11T00:00:00.000Z",
  ...over,
});

// Live-like rows (2026-12-22 /api/data): region = a station name, addresses mix 서울 / 부산광역시 / 제주특별자치도.
const CAFES = [
  fixture({
    id: "c1",
    name: "패스로스터스",
    address: "서울 용산구 소월로2길 37 1층",
    region: "서울역",
    category: ["drip", "decaf"],
    oakerman_pick: true,
    desc: "국가대표 라테 아티스트가 운영하는 서울역 근처 로스터리.",
  }),
  fixture({
    id: "c2",
    name: "보난자 커피",
    address: "서울 성동구 연무장3길 9 가동 1층",
    region: "성수역",
    category: ["drip", "dessert"],
    desc: "2006년 베를린에서 시작한 보난자커피의 성수 매장.",
  }),
  fixture({
    id: "c3",
    name: "브루잉세레모니",
    address: "서울 성동구 연무장5가길 22-1 1층",
    region: "성수역",
    category: ["drip", "top100"],
    desc: "2026 아시아·퍼시픽 100대 커피숍 58위.",
  }),
  fixture({
    id: "c4",
    name: "지엠엘 도산",
    address: "서울 강남구 언주로164길 38-2",
    region: "압구정로데오역",
    category: ["top100"],
    desc: "지엠엘(GML)은 2026 아시아·퍼시픽 100대 커피숍 92위.",
  }),
  fixture({
    id: "c5",
    name: "카테고릭 신세계백화점 강남점",
    address: "서울 서초구 신반포로 176 신세계백화점 강남점 11층",
    region: "고속터미널역",
    desc: "신세계백화점 강남점 11층 카페.",
  }),
  fixture({
    id: "c6",
    name: "커피파인더",
    address: "제주특별자치도 제주시 서광로32길 20",
    category: ["top100"],
    desc: "2026 아시아·퍼시픽 100대 커피숍 82위, 제주에서 유일하게 오른 카페.",
  }),
  fixture({
    id: "c7",
    name: "음파",
    address: "제주 제주시 관덕로4길 6 1층",
    desc: "제주 원도심 관덕정 옆 LP 카페.",
  }),
  fixture({
    id: "c8",
    name: "상록수 라이트로스팅하우스",
    address: "부산 수영구 광안해변로 19 4층",
    region: "남천역",
    category: ["espresso", "drip", "decaf"],
    desc: "광안리 바닷가 건물 4층 라이트 로스팅 로스터리.",
  }),
  fixture({
    id: "c9",
    name: "블랙업커피 서면본점",
    address: "부산광역시 부산진구 서전로10번길 41",
    region: "서면역",
    category: ["drip", "top100"],
    desc: "2026 아시아·퍼시픽 100대 커피숍 100위.",
  }),
  fixture({
    id: "c10",
    name: "카페 사랑으로",
    address: "경기 수원시 팔달구 화서문로 64 4층",
    desc: "행궁동 디저트 카페로, 흑임자라떼와 생크림 케이크를 낸다.",
  }),
];

// Type a query, then read the list as cafe ids (or its message when nothing matches).
const searchIds = (env, query) => {
  const search = env.$("search");
  search.value = query;
  env.fire(search, "input");
  return env
    .$("list")
    .children.filter((card) => card.classList.contains("cafe-card"))
    .map((card) => card.dataset.cafeId);
};
const listText = (env) => env.$("list").textContent;
const sorted = (ids) => [...ids].sort();

{
  const env = installEnv({ data: CAFES });
  await import("../site/assets/index.js?case=load");
  await settle();
  // No category, no query: no cafes, only the hint — also after a search is cleared.
  assert.match(listText(env), /카테고리를 선택하거나/);
  assert.deepEqual(searchIds(env, "  "), []);
  assert.notEqual(searchIds(env, "서울").length, 0);
  assert.deepEqual(searchIds(env, ""), []);
  assert.match(listText(env), /카테고리를 선택하거나/);
  // Province names normalise on both sides: 서울특별시 = 서울, 제주도 = 제주.
  assert.deepEqual(
    sorted(searchIds(env, "서울특별시")),
    sorted(searchIds(env, "서울")),
  );
  assert.deepEqual(sorted(searchIds(env, "서울")), [
    "c1",
    "c2",
    "c3",
    "c4",
    "c5",
  ]);
  assert.deepEqual(
    sorted(searchIds(env, "제주도")),
    sorted(searchIds(env, "제주")),
  );
  assert.deepEqual(sorted(searchIds(env, "제주")), ["c6", "c7"]);
  // 서울역: a loaded cafe has 서울역 as its region, so the bare 서울 is not tried — 서울역 cafes only.
  assert.deepEqual(searchIds(env, "서울역"), ["c1"]);
  // 강남역: no 강남역 region and 강남 is no province short name — the bare word finds 강남 in region or address.
  assert.deepEqual(sorted(searchIds(env, "강남역")), ["c4", "c5"]);
  assert.deepEqual(
    sorted(searchIds(env, "강남역")),
    sorted(searchIds(env, "강남")),
  );
  // 부산역: no 부산역 region, but 부산 is a province short name — no 부산-wide address list.
  assert.deepEqual(searchIds(env, "부산역"), []);
  assert.deepEqual(sorted(searchIds(env, "부산")), ["c8", "c9"]);
  // Every word must match; the exact region match ranks first.
  assert.deepEqual(searchIds(env, "성수 디저트"), ["c2"]);
  assert.deepEqual(sorted(searchIds(env, "서울 드립")), ["c1", "c2", "c3"]);
  // Tag labels: TOP100 and 오커맨픽.
  assert.deepEqual(sorted(searchIds(env, "TOP100")), ["c3", "c4", "c6", "c9"]);
  assert.deepEqual(searchIds(env, "오커맨픽"), ["c1"]);
  // A nonsense word finds none.
  assert.deepEqual(searchIds(env, "ㅗㅜㅑzq"), []);
  assert.match(listText(env), /조건에 맞는 결과가 없습니다/);
}

{
  const env = installEnv({ dataOk: false });
  await import("../site/assets/index.js?case=fail");
  await settle();
  assert.match(listText(env), /데이터를 불러오지 못했습니다/);
  // Typing or picking a tab keeps the load error, never "no results".
  searchIds(env, "서울");
  assert.match(listText(env), /데이터를 불러오지 못했습니다/);
  assert.doesNotMatch(listText(env), /조건에 맞는 결과가 없습니다/);
  env.fire(env.$("tabs").children[0], "click");
  assert.match(listText(env), /데이터를 불러오지 못했습니다/);
}

{
  const env = installEnv({ data: CAFES });
  await import("../site/assets/index.js?case=share");
  await settle();
  searchIds(env, "서울"); // the first screen has no cards to click
  const card = env.$("list").children[0];
  env.fire(env.$("list"), "click", { target: card });
  assert.equal(env.$("cafe-sheet").open, true);
  const link = `http://127.0.0.1:8788/?cafe=${card.dataset.cafeId}`;
  // Web Share carries the link back to our own page.
  let payload = null;
  globalThis.navigator.share = async (p) => {
    payload = p;
  };
  await env.$("btn-share").onclick();
  assert.equal(payload.url, link);
  assert.ok(payload.text.includes(link));
  assert.deepEqual(env.alerts, []);
  // A cancelled share sheet shows nothing.
  globalThis.navigator.share = async () => {
    throw Object.assign(new Error("cancelled"), { name: "AbortError" });
  };
  await env.$("btn-share").onclick();
  assert.deepEqual(env.alerts, []);
  // Other errors still show.
  globalThis.navigator.share = async () => {
    throw new Error("boom");
  };
  await env.$("btn-share").onclick();
  assert.deepEqual(env.alerts, ["boom"]);
  // Without Web Share the text is copied, link included.
  globalThis.navigator.share = undefined;
  let copied = "";
  globalThis.navigator.clipboard = {
    writeText: async (text) => {
      copied = text;
    },
  };
  env.alerts.length = 0;
  await env.$("btn-share").onclick();
  assert.ok(copied.includes(link));
  assert.deepEqual(env.alerts, ["클립보드에 복사되었습니다."]);
}

{
  // Two or three fast clicks send one request: the button is disabled while the request runs.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const env = installEnv({ submitReply: gate });
  await import("../site/assets/submit.js?case=submit");
  const btn = env.$("submit-btn");
  env.$("name").value = "테스트 카페";
  env.$("address").value = "서울 테스트로 1";
  const clicks = [
    env.fire(btn, "click"),
    env.fire(btn, "click"),
    env.fire(btn, "click"),
  ];
  assert.equal(btn.disabled, true);
  assert.equal(env.fetchCalls.filter((url) => url === "/api/submit").length, 1);
  release({ ok: true, status: 200, json: async () => ({ ok: true }) });
  await Promise.all(clicks);
  await settle();
  assert.equal(btn.disabled, false);
  assert.equal(
    env.$("msg").textContent,
    "제보를 받았습니다. 운영진이 확인한 뒤 사이트에 올립니다.",
  );
}

{
  // The failure path re-enables the button too, and shows the server's words.
  const env = installEnv({
    submitReply: {
      ok: false,
      status: 500,
      json: async () => ({ ok: false, error: "서버 오류" }),
    },
  });
  await import("../site/assets/submit.js?case=fail");
  const btn = env.$("error-submit-btn");
  env.fire(btn, "click");
  env.fire(btn, "click");
  await settle();
  assert.equal(
    env.fetchCalls.filter((url) => url === "/api/error-report").length,
    1,
  );
  assert.equal(btn.disabled, false);
  assert.equal(env.$("error-msg").textContent, "서버 오류");
}

console.log("[site] behaviour ok");
