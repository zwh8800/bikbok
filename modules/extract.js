/**
 * bikbok — 视频提取模块
 *
 * 从 B 站首页 DOM 中提取视频信息（BV 号 + 标题），支持视频池 refill
 * 和「换一换」按钮点击，确保 TikTok 模式下有源源不断的视频可供播放。
 *
 * @module modules/extract
 * @requires window.__bikbok
 */
(function (api) {
  'use strict';

  /**
   * 从 B 站首页 DOM 中提取视频卡片信息
   *
   * 遍历所有匹配 .feed-card a[href*="/video/BV"] 的链接元素，
   * 通过正则提取 BV 号，Set 去重后返回 {bvid, title} 数组。
   * 标题通过 api.inferTitle() 进行多级回退推断（优先卡片标题元素）。
   *
   * @returns {Array<{bvid: string, title: string}>} 提取到的视频列表
   */
  api.extractVideoCards = function () {
    const links = document.querySelectorAll('.feed-card a[href*="/video/BV"]');
    if (!links || links.length === 0) return [];
    const bvPattern = /\/video\/(BV[a-zA-Z0-9]+)/; // BV 号格式: /video/BV 后跟 10 位字母数字
    const seen = new Set(); // Set 去重，防止同一视频多次出现
    const videos = [];
    for (const link of links) {
      const href = link.getAttribute('href');
      if (!href) continue;
      const match = href.match(bvPattern);
      if (!match) continue;
      const bvid = match[1];
      if (seen.has(bvid)) continue;
      seen.add(bvid);
      videos.push({ bvid, title: api.inferTitle(link, bvid) });
    }
    return videos;
  };

  /**
   * 增量提取新视频并追加到 videos 数组
   *
   * 调用 extractVideoCards() 重新扫描 DOM，仅添加未见过的 BV 号
   * （通过 seenBvids Set 去重），同时更新 seenBvids。
   *
   * @returns {number} 新添加的视频数量
   */
  api.refillVideos = function () {
    var fresh = api.extractVideoCards();
    var added = 0; // 只添加未见过的视频，去重
    for (var i = 0; i < fresh.length; i++) {
      if (!api.seenBvids.has(fresh[i].bvid)) {
        api.seenBvids.add(fresh[i].bvid);
        api.videos.push(fresh[i]);
        added++;
      }
    }
    return added;
  };

  /**
   * 点击 B 站首页「换一换」按钮并轮询等待新视频出现
   *
   * 点击 button.roll-btn 触发页面刷新推荐内容，然后每 500ms 调用
   * refillVideos() 检测新视频，最多等待 15 秒。
   *
   * @returns {Promise<number>} 解析为新添加的视频数量
   */
  api.clickRefreshButton = function () {
    return new Promise(function (resolve) {
      var btn = document.querySelector('button.roll-btn'); // B 站首页「换一换」按钮
      if (!btn) { resolve(0); return; }
      btn.click();
      var start = Date.now();
      var timer = setInterval(function () { // 每 500ms 检查是否有新视频，最多等待 15s
        var count = api.refillVideos();
        if (count > 0) { clearInterval(timer); resolve(count); return; }
        if (Date.now() - start >= 15000) { clearInterval(timer); resolve(0); } // 超过 15 秒放弃等待
      }, 500);
    });
  };

  /**
   * 确保视频池中有足够视频可用（主 Refill 编排器）
   *
   * 三级策略：① DOM 增量提取（refillVideos）→ ② 点击「换一换」按钮
   * （clickRefreshButton）→ ③ 递归重试（最多 MAX_REFRESH_ATTEMPTS 次）。
   * 使用 refillPromise 防止并发重复触发，函数返回 Promise。
   *
   * @returns {Promise<number>} 解析为总共新添加的视频数量
   */
  api.ensureVideosAvailable = function () {
    if (api.refillPromise !== null) return api.refillPromise; // 已有 refill 在进行中，防止重复触发
    api.refillPromise = (function () {
      var totalAdded = 0;
      var attempts = 0;
      function tryRefill() {
        if (attempts >= api.MAX_REFRESH_ATTEMPTS) return Promise.resolve(totalAdded); // 达到最大重试次数，不再递归
        attempts++;
        api.refreshAttempts++;
        var fromDOM = api.refillVideos();
        if (fromDOM > 0) { totalAdded += fromDOM; return Promise.resolve(totalAdded); }
        return api.clickRefreshButton().then(function (fromRefresh) { // 递归重试：DOM 提取 → 换一换 → 最多 3 次
          totalAdded += fromRefresh;
          if (fromRefresh > 0) return totalAdded;
          return tryRefill();
        });
      }
      return tryRefill().then(function (result) {
        api.refillPromise = null;
        if (result > 0) api.refreshAttempts = 0;
        return result;
      });
    })();
    return api.refillPromise;
  };

  /**
   * 判断文本是否不能作为视频标题
   *
   * 需要过滤的典型脏数据：
   *   - 空文本或单字符
   *   - BV 号本身（提取彻底失败时的回退值）
   *   - 卡片统计浮层文本，如 "91.3万 8601 6:55"（播放量 + 弹幕数 + 时长）
   *
   * @param {string} text - 待校验的文本
   * @param {string} [bvid] - 当前视频 BV 号，用于识别「标题退化成 BV 号」的情况
   * @returns {boolean} true 表示该文本不可用作标题
   */
  api.isJunkTitle = function (text, bvid) {
    var t = (text || '').replace(/\s+/g, ' ').trim();
    if (t.length < 2) return true;
    if (bvid && t === bvid) return true;
    // 纯统计数字（播放量 / 弹幕数 / 时长），如 "91.3万 8601 6:55"、"1.2万"
    if (/^[\d.．,，:：%+\-万亿\s]+$/.test(t)) return true;
    return false;
  };

  /**
   * 从视频卡片中提取标题文本
   *
   * B 站首页卡片的标题保存在 h3.bili-video-card__info--tit 的 title 属性中
   * （完整标题，textContent 可能被省略号截断），因此优先读取 title 属性。
   * 只取最内层候选元素：外层容器会把标题、UP 主、播放量一起拼进来。
   *
   * @param {Element|null} card - 视频卡片容器
   * @returns {string} 合法标题，未找到时返回空字符串
   */
  api.pickCardTitle = function (card) {
    if (!card) return '';
    var candidates = card.querySelectorAll('.bili-video-card__info--tit, h3, h4, [class*="title"], a[title]');
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      // 跳过统计浮层（播放量 / 弹幕数 / 时长）内的节点
      if (el.closest('[class*="stats"], [class*="duration"]')) continue;
      // 跳过仍包含更内层候选元素的外层容器
      if (el.querySelector('h3, h4, [class*="title"], a[title]')) continue;
      var raw = (el.getAttribute('title') || '').trim();
      if (!raw) raw = (el.textContent || '').trim();
      raw = raw.replace(/\s+/g, ' ');
      if (!api.isJunkTitle(raw)) return raw;
    }
    return '';
  };

  /**
   * 从视频链接向上查找所属的卡片容器
   *
   * 注意：closest() 会命中元素自身，而图片链接本身带有
   * bili-video-card__image--link 类（含 "card"），因此必须从父元素开始查找，
   * 否则会在链接内部找标题，永远找不到。
   *
   * @param {Element} link - 视频链接元素
   * @returns {Element|null} 卡片容器
   */
  api.findCard = function (link) {
    var start = link && link.parentElement;
    if (!start) return null;
    // 优先命中真正的卡片根节点，其次才用宽松的 [class*="card"] 兜底
    return start.closest('.bili-video-card, .video-card, .feed-card')
      || start.closest('[class*="card"], [class*="Card"]');
  };

  /**
   * 从视频链接元素推断视频标题（多级回退链）
   *
   * 按优先级依次尝试：
   *   1. 卡片内的标题元素 — h3.bili-video-card__info--tit 的 title 属性（权威来源）
   *   2. 链接内 img[alt] — 懒加载阶段可能为空，必须通过脏数据校验
   *   3. <a> 的 title 属性
   *   4. <a> 的 textContent（长度 1-200 且非统计文本时才认为有效）
   *   5. 回退到 BV 号本身（由调用方在 UI 层用视频页 <title> 兜底）
   *
   * 注意：B 站图片链接 <a class="bili-video-card__image--link"> 内部同时包含
   * 播放量 / 弹幕数 / 时长浮层，其 textContent 形如 "91.3万 8601 6:55"。
   * 一旦 img[alt] 缺失，旧逻辑会把这段统计文本当成标题，因此这里必须先取
   * 卡片标题元素，并用 isJunkTitle() 过滤统计文本。
   *
   * @param {Element} link - 视频链接 DOM 元素（<a> 标签）
   * @param {string} bvid - BV 号（回退值）
   * @returns {string} 推断出的视频标题
   */
  api.inferTitle = function (link, bvid) {
    // 1. 卡片标题元素（h3.bili-video-card__info--tit[title]）
    var cardTitle = api.pickCardTitle(api.findCard(link));
    if (cardTitle) return api.truncateTitle(cardTitle);
    // 2. img[alt] — B 站缩略图上的标题（懒加载时可能为空）
    var img = link.querySelector('img[alt]');
    if (img) {
      var alt = (img.getAttribute('alt') || '').replace(/\s+/g, ' ').trim();
      if (!api.isJunkTitle(alt, bvid)) return api.truncateTitle(alt);
    }
    // 3. title 属性
    var attrTitle = (link.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    if (!api.isJunkTitle(attrTitle, bvid)) return api.truncateTitle(attrTitle);
    // 4. 直接 textContent（排除统计浮层文本）
    var directText = (link.textContent || '').replace(/\s+/g, ' ').trim();
    if (directText.length > 1 && directText.length < 200 && !api.isJunkTitle(directText, bvid)) return directText;
    // 5. 回退到 BV 号
    return bvid || '';
  };

  /**
   * 截断过长标题
   *
   * 超过 120 字符时截取前 117 字符并追加 '...'
   *
   * @param {string} text - 原始标题文本
   * @returns {string} 截断后的标题
   */
  api.truncateTitle = function (text) {
    return text.length > 120 ? text.slice(0, 117) + '...' : text;
  };

  /**
   * 在首页 DOM 中按 BV 号定位视频卡片链接
   *
   * 首页卡片可能被异步替换（换一换 / 无限滚动），因此不在 videos 中
   * 缓存 DOM 引用，修正标题时按 BV 号实时查询。
   *
   * @param {string} bvid - BV 号
   * @returns {Element|null} 匹配的链接元素
   */
  api.findVideoLink = function (bvid) {
    if (!bvid) return null;
    return document.querySelector('a[href*="/video/' + bvid + '"]');
  };

  /**
   * 重新推断单个视频的标题（仅在当前标题无效时执行）
   *
   * 卡片渲染是异步的，早期提取（document_end）可能拿不到标题，
   * 此时按 BV 号重新定位卡片并推断。
   *
   * @param {number} index - videos 数组索引
   * @returns {boolean} true 表示标题已被修正
   */
  api.refineVideoTitle = function (index) {
    var v = api.videos[index];
    if (!v || !api.isJunkTitle(v.title, v.bvid)) return false;
    var link = api.findVideoLink(v.bvid);
    if (!link) return false;
    var t = api.inferTitle(link, '');
    if (api.isJunkTitle(t, v.bvid)) return false;
    v.title = api.truncateTitle(t);
    return true;
  };

  /**
   * 批量修正视频池中无效的标题
   *
   * @returns {number} 被修正的视频数量
   */
  api.refineVideoTitles = function () {
    var fixed = 0;
    for (var i = 0; i < api.videos.length; i++) {
      if (api.refineVideoTitle(i)) fixed++;
    }
    return fixed;
  };

  /**
   * 清洗视频页 <title> 文本
   *
   * B 站视频页标题形如「视频标题_哔哩哔哩_bilibili」，需要去掉站点后缀；
   * 首页 / 出错页的通用标题（如「哔哩哔哩 (゜-゜)つロ 干杯~-bilibili」）不可用。
   *
   * @param {string} raw - document.title 原始值
   * @returns {string} 清洗后的标题，不可用时返回空字符串
   */
  api.cleanPageTitle = function (raw) {
    var t = (raw || '').replace(/\s+/g, ' ').trim();
    // 去掉「_哔哩哔哩_bilibili」「-bilibili」等站点后缀
    t = t.replace(/[_\-|—]\s*哔哩哔哩.*$/, '').replace(/[_\-|—]\s*bilibili\s*$/i, '').trim();
    // 站点通用标题（首页 / 出错页 / 视频不存在）不可作为标题
    if (/^(哔哩哔哩|bilibili)/i.test(t)) return '';
    return t;
  };

  /**
   * 用视频页 <title> 兜底修正标题
   *
   * iframe 内加载的是 www.bilibili.com/video/BVxxx/ 完整页面，其
   * document.title 形如「视频标题_哔哩哔哩_bilibili」，可作为首页卡片
   * 提取完全失败时的最后一道标题来源。仅在当前标题无效时覆盖。
   *
   * @param {Document} doc - iframe 的 contentDocument
   * @returns {void}
   */
  api.refineTitleFromIframe = function (doc) {
    if (!doc) return;
    var idx = api.currentIndex;
    // 竞态保护：活动槽位承载的必须就是当前视频，避免槽位交换过程中改错标题
    if (api.slotIndex[api.activeSlot] !== idx) return;
    var v = api.videos[idx];
    if (!v) return;
    // 标题已有效时不覆盖，避免与首页卡片的完整标题不一致
    if (!api.isJunkTitle(v.title, v.bvid)) return;
    var t = api.cleanPageTitle(doc.title);
    if (api.isJunkTitle(t, v.bvid)) return;
    v.title = api.truncateTitle(t);
    if (api.titleEl) api.titleEl.textContent = v.title;
    if (api.showTitleBriefly) api.showTitleBriefly();
  };

})(window.__bikbok);
