/* =========================================================
   Upon Star — 用户档案与历史记录（localStorage 本地存储）
   隐私：全部数据仅存于你当前浏览器，不上传任何服务器。
   profile: { nickname, mbti, year, month, day, hour, lat, lng, cityName }
   history: 最近最多 60 条记录 [{ key, kind, title, summary, at, note?, cards?, deck?, rev?, cat? }]
   note 为占卜日记（用户自己写的一句），cards/deck/rev/cat 供「镜子」聚合统计
   专属印记（2026-10-07）：首次访问生成的匿名稳定标识，
   用于「每日内容每人不同」——同一人同一天结果稳定，
   不同人各自不同；印记不与任何账号/个人信息关联。
   ========================================================= */
(function () {
  'use strict';
  var PK = 'uponstar_profile_v1';
  var HK = 'uponstar_history_v1';
  var UK = 'uponstar_uid_v1';
  var MAX = 60;

  function getProfile() {
    try { var r = localStorage.getItem(PK); return r ? JSON.parse(r) : null; } catch (e) { return null; }
  }
  function setProfile(p) {
    try { localStorage.setItem(PK, JSON.stringify(p || {})); } catch (e) {}
  }
  function getRecords() {
    try { var r = localStorage.getItem(HK); return r ? JSON.parse(r) : []; } catch (e) { return []; }
  }
  // 写入一条记录；同 key 覆盖（用于「每日/每月/每周」每期仅留一条）
  function addRecord(rec) {
    rec = rec || {};
    if (!rec.key) return getRecords();
    var arr = getRecords();
    var idx = -1;
    for (var i = 0; i < arr.length; i++) { if (arr[i].key === rec.key) { idx = i; break; } }
    if (idx >= 0) arr[idx] = rec; else arr.unshift(rec);
    if (arr.length > MAX) arr = arr.slice(0, MAX);
    try { localStorage.setItem(HK, JSON.stringify(arr)); } catch (e) {}
    return arr;
  }

  // 给一条记录写/改占卜日记（按 key 找，找不到返回 false）
  function updateRecordNote(key, note) {
    if (!key) return false;
    var arr = getRecords();
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].key === key) {
        arr[i].note = String(note || '').slice(0, 300);
        try { localStorage.setItem(HK, JSON.stringify(arr)); } catch (e) {}
        return true;
      }
    }
    return false;
  }

  /* ---------- 专属印记 ---------- */
  // 4 位十六进制印记（如 "A3F2"）。首次生成后永久固定于本浏览器。
  // localStorage 不可用（隐私模式/被禁）时返回固定值 —— 全站退回
  // 「同一天同一结果」的旧行为，页面不报错。
  function getUid() {
    try {
      var u = localStorage.getItem(UK);
      if (u && /^[0-9A-F]{4}$/.test(u)) return u;
      var bytes = new Uint8Array(2);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        bytes[0] = Math.floor(Math.random() * 256);
        bytes[1] = Math.floor(Math.random() * 256);
      }
      var HEXC = '0123456789ABCDEF';
      var hex = HEXC[bytes[0] >> 4] + HEXC[bytes[0] & 15] +
                HEXC[bytes[1] >> 4] + HEXC[bytes[1] & 15];
      localStorage.setItem(UK, hex);
      return hex;
    } catch (e) { return '0000'; }
  }

  // 个性化日种子：hash(日期种子 + 专属印记) → 32 位无符号整数。
  // 确定性：同印记同日期必得同种子（刷新/回访不变）；不同印记必不同。
  // FNV-1a 32bit，纯整型运算，无依赖。
  function personalSeed(dateSeed) {
    var s = String(dateSeed) + '|' + getUid();
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /* =========================================================
     收藏册 + 连续打卡 + 印记（2026-12-12 留人闭环）
     收藏：塔罗 78 张（id m00–m21 大阿尔克那，w/c/s/p 四花色各 14）
           六十四卦（id 为 YIJING.guas 下标 0–63）
     连续：当天看过今日指引（主页 / 今日页）算一天，断了清零，最长保留
     印记：集齐一套 / 连续满 7·30·100 天解锁，只做荣誉，不改任何概率
     全部仅存本浏览器 localStorage，与档案/记录同一隐私口径
     ========================================================= */
  var CK = 'uponstar_collection_v1';
  var SK = 'uponstar_streak_v1';
  var EK = 'uponstar_seals_v1';
  var TOTALS = { tarot: 78, gua: 64, lenormand: 43 };

  var SEAL_DEFS = [
    { key: 'major',     name: '大阿尔克那全集', desc: '集齐 22 张大阿尔克那' },
    { key: 'suit-w',    name: '权杖全集',       desc: '集齐 14 张权杖' },
    { key: 'suit-c',    name: '圣杯全集',       desc: '集齐 14 张圣杯' },
    { key: 'suit-s',    name: '宝剑全集',       desc: '集齐 14 张宝剑' },
    { key: 'suit-p',    name: '星币全集',       desc: '集齐 14 张星币' },
    { key: 'tarot78',   name: '塔罗全集',       desc: '集齐全部 78 张塔罗' },
    { key: 'gua64',     name: '六十四卦全集',   desc: '集齐全部 64 卦' },
    { key: 'lenormand43', name: '雷诺曼全集',   desc: '集齐全部 43 张雷诺曼' },
    { key: 'streak7',   name: '七日印记',       desc: '连续 7 天来看今日指引' },
    { key: 'streak30',  name: '卅日印记',       desc: '连续 30 天来看今日指引' },
    { key: 'streak100', name: '百日印记',       desc: '连续 100 天来看今日指引' }
  ];

  function readJSON(key, fallback) {
    try { var r = localStorage.getItem(key); return r ? JSON.parse(r) : fallback; }
    catch (e) { return fallback; }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }
  function getCollection() {
    var c = readJSON(CK, null);
    if (!c || typeof c !== 'object') c = {};
    if (!c.tarot || typeof c.tarot !== 'object') c.tarot = {};
    if (!c.gua || typeof c.gua !== 'object') c.gua = {};
    if (!c.lenormand || typeof c.lenormand !== 'object') c.lenormand = {};
    return c;
  }
  function getSeals() {
    var s = readJSON(EK, null);
    return (s && typeof s === 'object') ? s : {};
  }
  function countKeys(obj) { var n = 0; for (var k in obj) { if (Object.prototype.hasOwnProperty.call(obj, k)) n++; } return n; }
  function collectionCounts() {
    var c = getCollection();
    return {
      tarot: { count: countKeys(c.tarot), total: TOTALS.tarot },
      gua:   { count: countKeys(c.gua),   total: TOTALS.gua },
      lenormand: { count: countKeys(c.lenormand), total: TOTALS.lenormand }
    };
  }

  // 检查并写入新解锁的印记，返回新解锁的定义数组
  function checkSeals() {
    var c = getCollection();
    var seals = getSeals();
    var streak = readJSON(SK, null) || {};
    var best = streak.best || 0;
    function suitCount(prefix) {
      var n = 0;
      for (var id in c.tarot) { if (id.charAt(0) === prefix) n++; }
      return n;
    }
    var earned = {
      'major':     suitCount('m') >= 22,
      'suit-w':    suitCount('w') >= 14,
      'suit-c':    suitCount('c') >= 14,
      'suit-s':    suitCount('s') >= 14,
      'suit-p':    suitCount('p') >= 14,
      'tarot78':   countKeys(c.tarot) >= 78,
      'gua64':     countKeys(c.gua) >= 64,
      'lenormand43': countKeys(c.lenormand) >= 43,
      'streak7':   best >= 7,
      'streak30':  best >= 30,
      'streak100': best >= 100
    };
    var fresh = [];
    SEAL_DEFS.forEach(function (def) {
      if (earned[def.key] && !seals[def.key]) {
        seals[def.key] = Date.now();
        fresh.push(def);
      }
    });
    if (fresh.length) writeJSON(EK, seals);
    return fresh;
  }

  // 入册：kind 'tarot' | 'gua'，ids 数组。返回新入册 id、当前计数、新印记
  function collectMany(kind, ids) {
    var total = TOTALS[kind] || 0;
    var c = getCollection();
    var bucket = c[kind] || (c[kind] = {});
    var newIds = [];
    (ids || []).forEach(function (id) {
      if (id == null) return;
      id = String(id);
      if (!bucket[id]) { bucket[id] = Date.now(); newIds.push(id); }
    });
    if (newIds.length) writeJSON(CK, c);
    return {
      newIds: newIds,
      count: countKeys(bucket),
      total: total,
      newSeals: newIds.length ? checkSeals() : []
    };
  }
  function collect(kind, id) { return collectMany(kind, [id]); }

  function dayStr(d) {
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function getStreak() {
    var s = readJSON(SK, null);
    if (!s || typeof s !== 'object') s = { last: '', count: 0, best: 0 };
    // 昨天之前断的，当前连续视为 0（最长保留）
    var y = new Date(); y.setDate(y.getDate() - 1);
    var alive = (s.last === dayStr(new Date())) || (s.last === dayStr(y));
    return { last: s.last || '', count: alive ? (s.count || 0) : 0, best: s.best || 0, alive: alive };
  }
  // 今日打卡：同一天重复调用无副作用
  function touchStreak() {
    var today = dayStr(new Date());
    var y = new Date(); y.setDate(y.getDate() - 1);
    var yesterday = dayStr(y);
    var s = readJSON(SK, null);
    if (!s || typeof s !== 'object') s = { last: '', count: 0, best: 0 };
    var isNewDay = s.last !== today;
    var graceUsed = false;
    if (isNewDay) {
      var two = new Date(); two.setDate(two.getDate() - 2);
      var dayBefore = dayStr(two);
      var graceReady = !s.graceAt || (Date.now() - s.graceAt) >= 7 * 86400000;
      if (s.last === yesterday) {
        s.count = (s.count || 0) + 1;
      } else if (s.last === dayBefore && s.count > 0 && graceReady) {
        /* 补签：漏一天自动补上，每 7 天一次，不改任何概率 */
        s.count = (s.count || 0) + 2;
        s.graceAt = Date.now();
        graceUsed = true;
      } else {
        s.count = 1;
      }
      s.last = today;
      if (s.count > (s.best || 0)) s.best = s.count;
      writeJSON(SK, s);
    }
    return {
      count: s.count || 0,
      best: s.best || 0,
      isNewDay: isNewDay,
      graceUsed: graceUsed,
      newSeals: isNewDay ? checkSeals() : []
    };
  }

  /* ---------- 入册提示（toast，样式在 base.css .us-toast） ---------- */
  var toastEl = null, toastTimer = null;
  function toast(lines) {
    try {
      if (!lines || !lines.length || typeof document === 'undefined') return;
      if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.className = 'us-toast';
        toastEl.setAttribute('role', 'status');
        toastEl.setAttribute('aria-live', 'polite');
        toastEl.addEventListener('click', function () { hideToast(); });
        document.body.appendChild(toastEl);
      }
      toastEl.innerHTML = lines.map(function (ln) {
        if (typeof ln === 'string') return '<div class="us-toast-line">' + ln + '</div>';
        return '<div class="us-toast-line"><b>' + (ln.t || '') + '</b>' +
               (ln.s ? '<span>' + ln.s + '</span>' : '') + '</div>';
      }).join('');
      // 强制重排后加 .show，确保过渡生效
      void toastEl.offsetWidth;
      toastEl.classList.add('show');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(hideToast, 3800);
    } catch (e) {}
  }
  function hideToast() {
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (toastEl) toastEl.classList.remove('show');
  }
  // 把 collectMany / touchStreak 的结果拼成提示行（新入册 + 新印记）
  function collectToastLines(kindLabel, names, res) {
    var lines = [];
    if (res && res.newIds && res.newIds.length) {
      var label = (names && names.length) ? names.join('、') : (res.newIds.length + ' 张');
      lines.push({ t: '新入册 · ' + label, s: kindLabel + '已集 ' + res.count + ' / ' + res.total });
    }
    (res && res.newSeals || []).forEach(function (def) {
      lines.push({ t: '印记解锁 · ' + def.name, s: def.desc });
    });
    return lines;
  }

  window.UserStore = {
    getProfile: getProfile,
    setProfile: setProfile,
    getRecords: getRecords,
    addRecord: addRecord,
    updateRecordNote: updateRecordNote,
    getUid: getUid,
    personalSeed: personalSeed,
    collect: collect,
    collectMany: collectMany,
    getCollection: getCollection,
    collectionCounts: collectionCounts,
    touchStreak: touchStreak,
    getStreak: getStreak,
    getSeals: getSeals,
    SEAL_DEFS: SEAL_DEFS,
    toast: toast,
    collectToastLines: collectToastLines,
    MAX: MAX
  };
})();
