// Static screen check: do the ids the page JS looks for exist in its HTML, privacy policy link, header promises, Naver Map links.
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

for (const page of [...PAGES, "privacy"]) {
  const html = read(`site/${page}.html`);
  assert.match(
    html,
    /href="privacy\.html"[^>]*>[^<]*개인정보 처리방침/,
    `${page}.html privacy link`,
  );
  assert.doesNotMatch(html, /login\.html|\?v=/, `${page}.html stale reference`);
}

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
