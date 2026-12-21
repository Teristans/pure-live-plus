import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const css = readFileSync(new URL("../src/site/douyu/restyle.css", import.meta.url), "utf8");

const MARKUP = `
<div id="js-player-main">
  <div id="js-player-video-case">
    <div id="js-player-video-first" class="layout-Player-videoEntity">
      <!-- PK 视频 HUD：PK 分屏 / 头像 / 分数浮层 -->
      <div class="root__VkG-h" data-role="pk-video-hud">
        <div data-role="pk-video-region" data-pk-anchor-id="1" data-pk-room-id="2"></div>
        <div data-role="pk-avatar"></div>
      </div>
    </div>
    <div class="case__f4yex">
      <!-- 旧 PK 容器 -->
      <div class="pk__wTXnY" id="js-player-above-controller"></div>
      <!-- 新 React PK 层：底部中下方 PK 条/收起胶囊/任务提示的占位 -->
      <div class="pk__wTXnY" data-role="react-pk-layer">
        <div class="pkLayer__3utv4" data-testid="pk-layer">
          <div data-testid="two-team-pk-bar"></div>
          <div data-testid="multi-team-pk-bar"></div>
          <div data-testid="pk-task-toasts"></div>
          <div data-testid="pk-result-overlay"></div>
          <div data-testid="pk-bar-click-guide"></div>
        </div>
      </div>
      <div id="js-player-controlbar"></div>
    </div>
  </div>
  <!-- 播放器外、直接挂 body 的 PK 浮层 / 弹窗 -->
  <div data-testid="pk-mini-bar" class="miniBarAnchor__GXEVU"></div>
  <div id="pk-ranking-overlay" aria-label="PK排名"></div>
  <div role="dialog" aria-label="PK 介绍分页" data-layout="two-team" data-page="1"></div>
  <div class="ruleModal__8cfq8" role="dialog" aria-label="PK统计规则"></div>
  <!-- 旧版 PK 横条 / 更多 PK -->
  <div class="PkView "></div>
  <div class="PkView-barView"></div>
  <div class="MorePk"></div>
  <div class="SameRoomPk-item"></div>
</div>`;

function mount(t) {
  const dom = new JSDOM(
    `<!doctype html><html><head><style>${css}</style></head><body>${MARKUP}</body></html>`,
  );
  t.after(() => dom.window.close());
  const { document, getComputedStyle } = dom.window;
  const display = (selector) => {
    const el = document.querySelector(selector);
    assert.ok(el, `markup should contain ${selector}`);
    return getComputedStyle(el).display;
  };
  return { display };
}

test("斗鱼：底部 PK 条及其占位层整体 display:none", (t) => {
  const { display } = mount(t);
  // 新版 React PK 层（PK 条本体 + 占位）
  assert.equal(display('[data-role="react-pk-layer"]'), "none");
  assert.equal(display('[data-testid="pk-layer"]'), "none");
  assert.equal(display('[data-testid="two-team-pk-bar"]'), "none");
  assert.equal(display('[data-testid="multi-team-pk-bar"]'), "none");
  assert.equal(display('[data-testid="pk-task-toasts"]'), "none");
  assert.equal(display('[data-testid="pk-bar-click-guide"]'), "none");
  // PK 视频 HUD（分屏/头像/分数占位）
  assert.equal(display('[data-role="pk-video-hud"]'), "none");
  assert.equal(display('[data-role="pk-video-region"]'), "none");
  assert.equal(display('[data-role="pk-avatar"]'), "none");
  // 旧 PK 容器
  assert.equal(display("#js-player-above-controller"), "none");
});

test("斗鱼：挂到 body 的 PK 浮层与弹窗一并隐藏（收起胶囊 / 排名 / 规则 / 结果）", (t) => {
  const { display } = mount(t);
  assert.equal(display('[data-testid="pk-mini-bar"]'), "none", "收起后的 PK 胶囊");
  assert.equal(display("#pk-ranking-overlay"), "none", "PK 排名浮层");
  assert.equal(display('[role="dialog"][aria-label="PK 介绍分页"]'), "none", "PK 规则分页");
  assert.equal(display('[role="dialog"][aria-label="PK统计规则"]'), "none", "PK 统计规则");
});

test("斗鱼：旧版 PK 横条与「更多 PK」也隐藏，避免改版回潮露出", (t) => {
  const { display } = mount(t);
  assert.equal(display(".PkView"), "none");
  assert.equal(display(".PkView-barView"), "none");
  assert.equal(display(".MorePk"), "none");
  assert.equal(display(".SameRoomPk-item"), "none");
});

test("斗鱼：隐藏 PK 不影响播放器、视频与控制条", (t) => {
  const { display } = mount(t);
  assert.notEqual(display("#js-player-main"), "none");
  assert.notEqual(display("#js-player-video-case"), "none");
  assert.notEqual(display("#js-player-video-first"), "none");
  assert.notEqual(display("#js-player-controlbar"), "none");
  // 普通内容不受影响
  const dom = new JSDOM(`<style>${css}</style><div class="normal">普通弹幕</div>`);
  t.after(() => dom.window.close());
  const normal = dom.window.document.querySelector(".normal");
  assert.notEqual(dom.window.getComputedStyle(normal).display, "none");
});

test("斗鱼：PK 规则只用稳定语义属性，不按宽泛的 class 子串误伤", () => {
  // 只认 data-* / id / aria-label 语义属性与前缀类名，禁止 [class*="pk"] 这种会命中无关元素的写法
  assert.doesNotMatch(css, /\[class\*=["']?pk/i);
});

test("斗鱼：PK 规则块带 !important，能压过页面内联/后注入样式", () => {
  const block = css.match(/\/\*\s*\n?\s*\*?\s*屏蔽 PK[\s\S]*?\n\}/);
  assert.ok(block, "应有独立的 PK 屏蔽注释块");
  assert.match(block[0], /#js-player-above-controller/);
  assert.match(block[0], /\[data-role="react-pk-layer"\]/);
  assert.match(block[0], /\[data-role="pk-video-hud"\]/);
  assert.match(block[0], /\[data-testid\^="pk-"\]/);
  assert.match(block[0], /display:\s*none\s*!important/);
});
