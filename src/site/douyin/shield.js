/*
 * pure-live, a script that makes live webpages pure.
 * Copyright (C) 2025-present ljezio and contributors
 *
 * This program is free software: you can redistribute it and/or modify it under the
 * terms of the GNU General Public License as published by the Free Software Foundation,
 * either version 3 of the License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
 * without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 * See the GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */
import { normalizeText } from "@/common/dom";

/**
 * 抖音直播：进房自动设置「礼物设置 / 弹幕设置」里的三个开关
 *
 * - 礼物设置：「屏蔽礼物特效」→ 开
 * - 弹幕设置：「送礼信息」→ 关，「福袋口令」→ 关
 *
 * 面板是点开 / 悬停对应图标才渲染的，类名全是哈希（dNuSIvAp、SpsbqNUm…），
 * 所以一律按「开关文案 + 同行的开关轨道」定位；状态优先看轨道计算样式的背景色，
 * 读不出来再看圆点位移。面板打开后立刻隐藏，设置完用 mouseleave 关掉，用户无感。
 */
export const SHIELD_PANELS = [
  {
    key: "gift",
    icon: '[data-e2e="gift-setting"]',
    items: [{ text: "屏蔽礼物特效", want: true }],
  },
  {
    key: "danmaku",
    icon: '[data-e2e="danmaku-setting-icon"]',
    items: [
      { text: "送礼信息", want: false },
      { text: "福袋口令", want: false },
    ],
  },
];

const DEFAULT_TIMINGS = {
  roundIntervalMs: 1000,
  roundLimit: 60,
  openWaitMs: 1500,
  openPollMs: 100,
  settleWaitMs: 800,
  settlePollMs: 100,
  maxClicks: 3,
  maxOpenFailures: 5,
  maxMisses: 5,
};

/** 把 rgb()/rgba() 文本拆成通道值；解析不了返回 null */
export function parseRgb(value) {
  const m = String(value ?? "").match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i,
  );
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] === undefined ? 1 : Number(m[4]),
  };
}

/** 圆点是否向右移了（读不了背景色时的备选判据） */
function knobShifted(track, win) {
  const knob = track?.firstElementChild;
  if (!knob || typeof win?.getComputedStyle !== "function") return null;
  let tf = "";
  try {
    tf = win.getComputedStyle(knob)?.transform ?? "";
  } catch {
    return null;
  }
  if (!tf || tf === "none") return false;
  const matrix = tf.match(/matrix\(([^)]+)\)/);
  if (matrix) {
    const parts = matrix[1].split(",").map(Number);
    return parts.length >= 6 ? parts[4] > 1 : null;
  }
  const translate = tf.match(/translateX?\(\s*(-?[\d.]+)px/);
  return translate ? Number(translate[1]) > 1 : null;
}

/**
 * 开关是否处于打开状态
 * @returns {boolean|null} 判断不了返回 null（此时不要乱点）
 */
export function isSwitchOn(track, win) {
  if (!track) return null;
  const aria = track.getAttribute?.("aria-checked");
  if (aria === "true") return true;
  if (aria === "false") return false;
  if (track.tagName === "INPUT") return !!track.checked;

  const view = win || track.ownerDocument?.defaultView;
  let bg = null;
  if (typeof view?.getComputedStyle === "function") {
    try {
      bg = parseRgb(view.getComputedStyle(track)?.backgroundColor);
    } catch {
      bg = null;
    }
  }
  if (bg && bg.a !== 0) {
    // 打开是品牌红（rgb(254, 44, 85)），关闭是半透明白
    if (bg.r - Math.max(bg.g, bg.b) >= 60) return true;
    if (bg.r >= 200 && bg.g >= 200 && bg.b >= 200) return false;
  }
  return knobShifted(track, view);
}

/**
 * 按文案找开关行：文本节点 + 同行的开关轨道（label 后面的第一个元素，
 * 有包裹层就再往里取一层）
 * @returns {{label: Element, holder: Element, track: Element}|null}
 */
export function findSwitchRow(doc, text) {
  if (!doc?.querySelectorAll) return null;
  const target = normalizeText(text);
  if (!target) return null;
  for (const label of doc.querySelectorAll("span,label,p,div")) {
    if (normalizeText(label.textContent) !== target) continue;
    // 只认最内层的文本节点，避免整行容器命中
    if (Array.from(label.children).some((child) => normalizeText(child.textContent))) continue;
    let node = label;
    let holder = null;
    for (let depth = 0; depth < 3 && node; depth++) {
      if (node.nextElementSibling) {
        holder = node.nextElementSibling;
        break;
      }
      node = node.parentElement;
    }
    if (!holder) continue;
    const track = holder.firstElementChild || holder;
    return { label, holder, track };
  }
  return null;
}

/** 面板根节点：从文案往上爬到「父节点把设置图标也包住」的那一层 */
export function findPopupRoot(icon, label) {
  if (!icon || !label) return null;
  let node = label;
  while (node?.parentElement) {
    if (node.parentElement.contains(icon)) return node;
    node = node.parentElement;
  }
  return null;
}

/** 用合成事件打开设置面板（面板只认悬停/按下这一串） */
export function openShieldPanel(icon, win) {
  if (!icon || typeof icon.dispatchEvent !== "function") return false;
  const init = { bubbles: true, cancelable: true, composed: true, view: win, button: 0 };
  const fire = (type) => {
    const Ctor = type.startsWith("pointer")
      ? win?.PointerEvent || win?.MouseEvent
      : win?.MouseEvent;
    if (typeof Ctor !== "function") return;
    try {
      icon.dispatchEvent(new Ctor(type, init));
    } catch {
      /* 单个事件失败不影响其余 */
    }
  };
  for (const type of [
    "pointerover",
    "mouseover",
    "mouseenter",
    "pointerdown",
    "mousedown",
    "pointerup",
    "mouseup",
    "click",
  ]) {
    fire(type);
  }
  return true;
}

/** 用 mouseleave / mouseout 让设置面板收起（React 的重渲会自己卸载面板） */
export function closeShieldPanel(root, win) {
  if (!root || typeof root.dispatchEvent !== "function") return false;
  const init = {
    bubbles: true,
    cancelable: true,
    view: win,
    relatedTarget: win?.document?.body ?? null,
  };
  const fire = (type, bubbles) => {
    const Ctor = type.startsWith("pointer")
      ? win?.PointerEvent || win?.MouseEvent
      : win?.MouseEvent;
    if (typeof Ctor !== "function") return;
    try {
      root.dispatchEvent(new Ctor(type, { ...init, bubbles }));
    } catch {
      /* 忽略 */
    }
  };
  fire("mouseout", true);
  fire("mouseleave", false);
  fire("pointerout", true);
  fire("pointerleave", false);
  return true;
}

/** 点一下开关轨道（抖音的开关只认冒泡的 click） */
export function toggleSwitch(track, win) {
  if (!track || typeof track.dispatchEvent !== "function") return false;
  try {
    track.dispatchEvent(
      new win.MouseEvent("click", { bubbles: true, cancelable: true, view: win }),
    );
    return true;
  } catch {
    return false;
  }
}

function wait(win, ms) {
  return new Promise((resolve) => {
    try {
      win.setTimeout(resolve, ms);
    } catch {
      resolve();
    }
  });
}

/**
 * 启动抖音直播设置面板自动开关
 * @returns {() => void} 停止函数
 */
export function startDouyinShield({
  document: doc,
  timeoutMs = 60000,
  shouldApply = () => true,
  timings = {},
} = {}) {
  const win = doc?.defaultView;
  if (!win) return () => {};

  const cfg = { ...DEFAULT_TIMINGS, ...timings };
  let stopped = false;
  let running = false;
  const done = new Set();
  const giveUp = new Set();
  const clicks = new Map();
  const misses = new Map();
  const openFailures = new Map();
  const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : Infinity;

  function stop() {
    if (stopped) return;
    stopped = true;
    doc.removeEventListener?.("pagehide", stop);
  }

  function allSettled() {
    return SHIELD_PANELS.every((panel) =>
      panel.items.every((item) => done.has(item.text) || giveUp.has(item.text)),
    );
  }

  async function applyPanel(panel, items) {
    const icon = doc.querySelector(panel.icon);
    if (!icon) return;

    let row = null;
    for (const item of items) {
      row = findSwitchRow(doc, item.text);
      if (row) break;
    }
    if (!row) {
      const failures = openFailures.get(panel.key) ?? 0;
      if (failures >= cfg.maxOpenFailures) return;
      openFailures.set(panel.key, failures + 1);
      openShieldPanel(icon, win);
      const until = Date.now() + cfg.openWaitMs;
      while (!stopped && !row && Date.now() < until) {
        await wait(win, cfg.openPollMs);
        for (const item of items) {
          row = findSwitchRow(doc, item.text);
          if (row) break;
        }
      }
      if (!row) return;
    }
    openFailures.delete(panel.key);

    const popupRoot = findPopupRoot(icon, row.label);
    const prevVisibility = popupRoot?.style?.visibility ?? "";
    if (popupRoot?.style) popupRoot.style.visibility = "hidden";
    try {
      for (const item of items) {
        if (stopped) break;
        if (done.has(item.text) || giveUp.has(item.text)) continue;
        const hit = findSwitchRow(doc, item.text);
        if (!hit) {
          const count = (misses.get(item.text) ?? 0) + 1;
          misses.set(item.text, count);
          if (count >= cfg.maxMisses) giveUp.add(item.text);
          continue;
        }
        const state = isSwitchOn(hit.track, win);
        if (state === null) continue;
        if (state === item.want) {
          done.add(item.text);
          continue;
        }
        const used = clicks.get(item.text) ?? 0;
        if (used >= cfg.maxClicks) {
          giveUp.add(item.text);
          continue;
        }
        clicks.set(item.text, used + 1);
        toggleSwitch(hit.track, win);
        // 等页面把开关切过去；切到位才继续，否则留给下一轮重新读状态再点
        const until = Date.now() + cfg.settleWaitMs;
        while (!stopped && Date.now() < until) {
          await wait(win, cfg.settlePollMs);
          const again = findSwitchRow(doc, item.text);
          const now = again ? isSwitchOn(again.track, win) : null;
          if (now === item.want) {
            done.add(item.text);
            break;
          }
          if (now === null) break;
        }
      }
    } finally {
      closeShieldPanel(popupRoot, win);
      if (popupRoot?.style) popupRoot.style.visibility = prevVisibility;
    }
  }

  async function run() {
    if (running) return;
    running = true;
    for (let round = 0; round < cfg.roundLimit && !stopped; round++) {
      if (!shouldApply() || Date.now() > deadline) break;
      if (allSettled()) break;
      for (const panel of SHIELD_PANELS) {
        if (stopped) break;
        const items = panel.items.filter(
          (item) => !done.has(item.text) && !giveUp.has(item.text),
        );
        if (!items.length) continue;
        await applyPanel(panel, items);
      }
      if (allSettled()) break;
      if (Date.now() >= deadline) break;
      await wait(win, cfg.roundIntervalMs);
    }
    const missing = SHIELD_PANELS.flatMap((panel) => panel.items)
      .filter((item) => !done.has(item.text))
      .map((item) => item.text);
    if (missing.length && !stopped) {
      console.debug("[pure-live] 抖音直播设置项未全部生效：", missing.join("、"));
    }
    stop();
  }

  doc.addEventListener?.("pagehide", stop);
  run().catch(() => stop());
  return stop;
}
