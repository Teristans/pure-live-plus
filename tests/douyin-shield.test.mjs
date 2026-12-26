import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const sources = ["common/dom", "site/douyin/shield"]
  .map((path) =>
    readFileSync(new URL(`../src/${path}.js`, import.meta.url), "utf8")
      .replace(/^import[\s\S]*?from\s+["'][^"']+["'];\r?\n/gm, "")
      .replace(/^export /gm, ""),
  )
  .join("\n");

const ON_BG = "rgb(254, 44, 85)";
const OFF_BG = "rgba(255, 255, 255, 0.34)";
const FAST = {
  roundIntervalMs: 40,
  openWaitMs: 120,
  openPollMs: 10,
  settleWaitMs: 80,
  settlePollMs: 10,
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 仿真实抖音直播页面：
 * - 礼物设置 / 弹幕设置两个图标，点开后才把面板渲染到图标外层容器里（同真实结构）
 * - 面板根节点收到 mouseleave 就卸载
 * - 开关轨道按背景色区分开/关，click 后由「页面」自己切换
 */
function setup(t, initial = {}) {
  const state = {
    gift: initial.gift ?? false, // 屏蔽礼物特效（真实默认关）
    songli: initial.songli ?? true, // 送礼信息（真实默认开）
    fudai: initial.fudai ?? true, // 福袋口令（真实默认开）
    clicks: [],
    iconClicks: { gift: 0, danmaku: 0 },
    visibleAtClick: [],
  };
  const dom = new JSDOM(
    `<!doctype html><html><body>
      <div id="bar">
        <div class="slot"><div data-e2e="gift-setting" id="gift-icon"></div></div>
        <div class="slot"><div data-e2e="danmaku-setting-icon" id="dm-icon"><svg></svg></div></div>
      </div>
    </body></html>`,
    { runScripts: "outside-only", url: "https://live.douyin.com/123" },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  window.eval(`${sources}
    window.__shield = { SHIELD_PANELS, parseRgb, isSwitchOn, findSwitchRow, findPopupRoot, startDouyinShield };`);

  const trackStyle = (on) => `background-color: ${on ? ON_BG : OFF_BG}`;

  function renderPanel(icon, kind) {
    const slot = icon.parentElement;
    const popup = document.createElement("div");
    popup.className = "popup";
    popup.dataset.popup = kind;
    const rows =
      kind === "gift"
        ? [{ text: "屏蔽礼物特效", key: "gift" }]
        : [
            { text: "送礼信息", key: "songli" },
            { text: "福袋口令", key: "fudai" },
          ];
    for (const row of rows) {
      const wrap = document.createElement("div");
      const label = document.createElement("span");
      label.textContent = row.text;
      const holder = document.createElement("div");
      if (kind === "gift") holder.dataset.e2e = "effect-switch";
      const track = document.createElement("div");
      track.className = "track";
      track.setAttribute("style", trackStyle(state[row.key]));
      track.addEventListener("click", () => {
        state[row.key] = !state[row.key];
        track.setAttribute("style", trackStyle(state[row.key]));
        state.clicks.push(row.text);
        state.visibleAtClick.push(window.getComputedStyle(popup).visibility);
      });
      const knob = document.createElement("div");
      knob.className = "knob";
      track.appendChild(knob);
      holder.appendChild(track);
      wrap.append(label, holder);
      popup.appendChild(wrap);
    }
    popup.addEventListener("mouseleave", () => popup.remove());
    slot.appendChild(popup);
  }

  document.querySelector("#gift-icon").addEventListener("click", () => {
    state.iconClicks.gift += 1;
    if (!document.querySelector('[data-popup="gift"]')) renderPanel(document.querySelector("#gift-icon"), "gift");
  });
  document.querySelector("#dm-icon").addEventListener("click", () => {
    state.iconClicks.danmaku += 1;
    if (!document.querySelector('[data-popup="danmaku"]')) renderPanel(document.querySelector("#dm-icon"), "danmaku");
  });

  return { dom, window, document, state };
}

test("抖音直播：按文案找到开关行与轨道（礼物设置 / 弹幕设置两种结构）", (t) => {
  const { window, document, state } = setup(t);
  document.querySelector("#gift-icon").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  document.querySelector("#dm-icon").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  const { findSwitchRow, isSwitchOn } = window.__shield;

  const gift = findSwitchRow(document, "屏蔽礼物特效");
  assert.ok(gift, "要找到屏蔽礼物特效");
  assert.equal(gift.track.className, "track");
  assert.equal(isSwitchOn(gift.track, window), false, "默认关");

  const songli = findSwitchRow(document, "送礼信息");
  assert.ok(songli);
  assert.equal(isSwitchOn(songli.track, window), true, "默认开");
  assert.equal(findSwitchRow(document, "不存在的开关"), null);
  assert.equal(state.gift, false);
});

test("抖音直播：isSwitchOn 识别背景色 / aria-checked / 圆点位移，读不出时返回 null", (t) => {
  const { window, document } = setup(t);
  const { isSwitchOn } = window.__shield;
  const make = (html) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el.firstElementChild;
  };
  assert.equal(isSwitchOn(make(`<div style="background-color:${ON_BG}"></div>`), window), true);
  assert.equal(isSwitchOn(make(`<div style="background-color:${OFF_BG}"></div>`), window), false);
  assert.equal(isSwitchOn(make(`<div aria-checked="true"></div>`), window), true);
  assert.equal(isSwitchOn(make(`<div aria-checked="false"></div>`), window), false);
  // 背景透明 + 圆点右移 → 打开
  assert.equal(
    isSwitchOn(
      make('<div style="background-color: transparent"><div style="transform: matrix(1, 0, 0, 1, 12, 0)"></div></div>'),
      window,
    ),
    true,
  );
  assert.equal(
    isSwitchOn(make('<div><div style="transform: translateX(12px)"></div></div>'), window),
    true,
  );
  assert.equal(isSwitchOn(make("<div></div>"), window), null);
});

test("抖音直播：进房自动打开「屏蔽礼物特效」、关闭「送礼信息」「福袋口令」并收起面板", async (t) => {
  const { window, document, state } = setup(t, { gift: false, songli: true, fudai: true });

  const stop = window.__shield.startDouyinShield({ document, timings: FAST });
  await sleep(500);
  stop();

  assert.equal(state.gift, true, "屏蔽礼物特效要打开");
  assert.equal(state.songli, false, "送礼信息要关闭");
  assert.equal(state.fudai, false, "福袋口令要关闭");
  const byText = (a, b) => a.localeCompare(b);
  assert.deepEqual(
    [...state.clicks].sort(byText),
    ["屏蔽礼物特效", "福袋口令", "送礼信息"].sort(byText),
  );
  assert.equal(document.querySelector('[data-popup="gift"]'), null, "礼物设置面板要收起");
  assert.equal(document.querySelector('[data-popup="danmaku"]'), null, "弹幕设置面板要收起");
  assert.ok(
    state.visibleAtClick.every((v) => v === "hidden"),
    "点击开关时面板应当是不可见的，避免页面闪烁",
  );
});

test("抖音直播：开关已是目标状态时不重复点击（幂等）", async (t) => {
  const { window, document, state } = setup(t, { gift: true, songli: false, fudai: false });

  const stop = window.__shield.startDouyinShield({ document, timings: FAST });
  await sleep(400);
  stop();

  assert.deepEqual(state.clicks, [], "不该点任何开关");
  assert.equal(state.gift, true);
  assert.equal(state.songli, false);
  assert.equal(state.fudai, false);
  assert.equal(document.querySelector('[data-popup="gift"]'), null);
  assert.equal(document.querySelector('[data-popup="danmaku"]'), null);
});

test("抖音直播：开关状态读不出来时不乱点", async (t) => {
  const { window, document, state } = setup(t);
  // 把轨道样式改成认不出的颜色，模拟页面改版后读不出状态
  for (const sel of ["#gift-icon", "#dm-icon"]) {
    document.querySelector(sel).addEventListener("click", () => {
      for (const tr of document.querySelectorAll(".track")) {
        tr.innerHTML = "";
        tr.setAttribute("style", "background-color: rgb(10, 200, 100)");
      }
    });
  }
  const stop = window.__shield.startDouyinShield({ document, timeoutMs: 300, timings: FAST });
  await sleep(400);
  stop();
  assert.deepEqual(state.clicks, [], "状态未知时不能点击");
  assert.equal(state.gift, false);
});

test("抖音直播：控制栏还没有设置图标时不报错，能自行停止", async (t) => {
  const dom = new JSDOM("<!doctype html><html><body><div id='bar'></div></body></html>", {
    runScripts: "outside-only",
    url: "https://live.douyin.com/123",
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.eval(`${sources}
    window.__start = startDouyinShield;`);

  let stop;
  assert.doesNotThrow(() => {
    stop = window.__start({ document: window.document, timeoutMs: 300, timings: FAST });
  });
  await sleep(400);
  stop();
  assert.equal(typeof stop, "function");
});

test("抖音直播：面板一直打不开时限制重试次数，不无限戳图标", async (t) => {
  const { window, document, state } = setup(t);
  const state2 = { tries: { gift: 0, danmaku: 0 } };
  for (const [sel, key] of [
    ["#gift-icon", "gift"],
    ["#dm-icon", "danmaku"],
  ]) {
    // 抢先截住点击：面板始终不渲染
    document.querySelector(sel).addEventListener(
      "click",
      (e) => {
        state2.tries[key] += 1;
        e.stopImmediatePropagation();
      },
      true,
    );
  }
  const stop = window.__shield.startDouyinShield({ document, timeoutMs: 3000, timings: FAST });
  await sleep(1500);
  stop();
  for (const key of ["gift", "danmaku"]) {
    assert.ok(state2.tries[key] >= 1, `${key} 应当尝试打开过`);
    assert.ok(state2.tries[key] <= 5, `${key} 最多试 5 次，实际 ${state2.tries[key]}`);
  }
  assert.deepEqual(state.clicks, []);
  assert.equal(document.querySelector('[data-popup="gift"]'), null);
});
