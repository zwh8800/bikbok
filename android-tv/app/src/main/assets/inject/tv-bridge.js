/**
 * bikbok TV Bridge — Android TV 适配层
 *
 * 在所有扩展模块注入之后执行，负责：
 *   1. 绕过首页路径检查（扩展只在 / 和 /index.html 生效）
 *   2. 等待 B 站首页 DOM 渲染完成后自动进入 TikTok 模式
 *   3. 调整 UI 尺寸适配电视大屏远距离观看
 *   4. 修改提示文本为遥控器操作说明
 */
(function () {
  'use strict';

  var $ = window.__bikbok;
  if (!$) return;

  // 确保当前路径被识别为首页（绕过 content.js 的 early return）
  $.HOME_PAGE_PATHS.add(window.location.pathname);

  // TV 环境标记
  $.isTV = true;

  // 注入 TV 专属样式覆盖
  var tvStyle = document.createElement('style');
  tvStyle.textContent = [
    '#bikbok-overlay .bikbok-title { font-size: 24px; padding: 100px 40px 40px 40px; }',
    '#bikbok-overlay .bikbok-hints { font-size: 18px; bottom: 120px; }',
    '#bikbok-overlay .bikbok-counter { font-size: 16px; top: 24px; right: 24px; padding: 8px 16px; }',
    '#bikbok-overlay .bikbok-progress-indicator { font-size: 36px; padding: 16px 32px; }',
    '#bikbok-overlay .bikbok-speed-indicator { font-size: 40px; padding: 16px 32px; }',
    '#bikbok-overlay .bikbok-like-indicator { font-size: 40px; padding: 16px 32px; }',
    '#bikbok-overlay .bikbok-message { font-size: 20px; }',
    '#bikbok-toggle-btn { display: none !important; }',
  ].join('\n');
  document.head.appendChild(tvStyle);

  // 等待推荐卡片渲染后自动进入 TikTok 模式
  function tryAutoStart() {
    var cards = document.querySelectorAll('.feed-card a[href*="/video/BV"]');
    if (cards.length > 0) {
      startBikbok();
    } else {
      // 首页可能还在加载推荐内容，最多等 10 秒
      var attempts = 0;
      var maxAttempts = 20;
      var timer = setInterval(function () {
        attempts++;
        var c = document.querySelectorAll('.feed-card a[href*="/video/BV"]');
        if (c.length > 0) {
          clearInterval(timer);
          startBikbok();
        } else if (attempts >= maxAttempts) {
          clearInterval(timer);
        }
      }, 500);
    }
  }

  function startBikbok() {
    // 重新提取视频（content.js 可能因路径检查已 return）
    $.videos = $.extractVideoCards();
    $.videos.forEach(function (v) { $.seenBvids.add(v.bvid); });

    // 模拟按 B 键进入 TikTok 模式
    var evt = new KeyboardEvent('keydown', {
      key: 'B',
      bubbles: true,
      cancelable: true
    });
    window.dispatchEvent(evt);

    // 修改提示文本为遥控器说明
    setTimeout(function () {
      if ($.hintsEl) {
        $.hintsEl.textContent = '↑ ↓ 切换视频\n← → 快进快退\nOK 播放/暂停\n返回 退出';
      }
    }, 100);
  }

  // 延迟启动，确保页面 DOM 就绪
  if (document.readyState === 'complete') {
    setTimeout(tryAutoStart, 1500);
  } else {
    window.addEventListener('load', function () {
      setTimeout(tryAutoStart, 1500);
    });
  }

})();
