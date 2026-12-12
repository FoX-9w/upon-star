/* =========================================================
   Upon Star — 通用探索工具控制器（塔罗 / 雷诺曼 共用）
   职责：
     · 可旋转圆环选牌（全部牌张围成一圈，拖曳旋转、点环上牌选入）
     · 牌阵切换、逆位（可选）、牌阵结果区（仅塔罗）
     · 桌布（占星猫）洗牌互动：双击 / 双触 / 摇一摇洗牌
     · 上下滑动（或点击桌布标题）在塔罗 ↔ 雷诺曼间切换牌种
   零外部依赖；所有计算于本机完成。
   ========================================================= */
(function(){
  'use strict';

  function escapeHtml(s){
    var d = document.createElement('div'); d.textContent = (s == null ? '' : s); return d.innerHTML;
  }

  // 提问领域情境化解读（供「问题导向解读」区块使用）
  var QUESTION_CONTEXTS = {
    love:     { label:'感情 · 爱情关系', lead:'在感情与关系中，这张牌', revLead:'逆位时，这张牌提醒你感情里' },
    career:   { label:'事业 · 工作发展', lead:'于事业与工作层面，这张牌', revLead:'逆位时，它在工作上' },
    wealth:   { label:'财运 · 金钱物质', lead:'就财运与金钱而言，这张牌', revLead:'逆位时，它在财务上' },
    health:   { label:'健康 · 身心状态', lead:'关于身心状态，这张牌',     revLead:'逆位时，它在健康上' },
    study:    { label:'学业 · 考试进修', lead:'就学业与进修而言，这张牌', revLead:'逆位时，它在学习上' },
    decision: { label:'决策 · 当前抉择', lead:'面对眼前的抉择，这张牌',   revLead:'逆位提醒你，这项决策' }
  };

  // 圆环几何（逻辑座标，由 .ring-scaler 负责缩放以贴合容器）
  var RING_CENTER = 500;   // 逻辑舞台中心（1000×1000 内）
  var RING_RADIUS = 380;   // 卡牌中心所在的圆半径

  function DivTool(){}

  DivTool.init = function(cfg){
    var decks = cfg && cfg.decks;
    if(!decks || !decks.length) return;

    // 过滤出数据就绪的牌组
    var valid = decks.filter(function(d){
      return d && d.data && d.data.cards && d.data.cards.length;
    });
    if(!valid.length){
      var dh = document.getElementById('deckHint');
      if(dh) dh.textContent = '卡牌数据载入失败，请确认对应的 cards/*.js。';
      return;
    }

    // DOM 引用
    var deckEl       = document.getElementById('deck');
    var counterEl    = document.getElementById('counter');
    var gridEl       = document.getElementById('grid');
    var actionsEl    = document.getElementById('actions');
    var metaNote     = document.getElementById('metaNote');
    var deckHint     = document.getElementById('deckHint');
    var shuffleBtn   = document.getElementById('shuffleBtn');
    var redoBtn      = document.getElementById('redoBtn');
    var questionEl   = document.getElementById('question');
    var questionSelEl= document.getElementById('questionSel');
    var spreadTabsEl = document.getElementById('spreadTabs');
    var revWrap      = document.getElementById('revWrap');
    var revChk       = document.getElementById('revChk');
    var revToggle    = document.getElementById('revToggle');
    var tcMount      = document.getElementById('tcMount');
    var heroKicker   = document.querySelector('.tool-hero .kicker');
    var heroTitle    = document.querySelector('.tool-hero h1');
    var heroLead     = document.querySelector('.tool-hero .lead');
    var bcTail       = document.getElementById('bcTail');
    var deckSwitchEl = document.getElementById('deckSwitch');

    // 圆环内部结构（renderDeck 时建立）
    var scaler = null;
    var core   = null;

    var startIdx = 0;
    for(var i=0;i<valid.length;i++){ if(valid[i].key === cfg.startKey){ startIdx = i; break; } }

    var activeIdx = startIdx;
    var DATA   = valid[activeIdx].data;
    var target = valid[activeIdx].defaultCount || 1;
    var deckOrder = [];
    var baseAngles = {};      // ci -> 基础角度（deg）
    var selected = [];
    var reversedMap = {};
    var tc = null;

    // ---- 洗牌方式（用户可选，记住上一次的选择） ----
    // fan   = 能量注入 + 扇形手选（逐张亲手抽）
    // cloth = 占星猫桌布自动洗牌（原有方式）
    var MODE_KEY = 'uponstar_shuffle_mode';
    var shuffleMode = 'fan';
    try{
      var savedMode = localStorage.getItem(MODE_KEY);
      if(savedMode === 'fan' || savedMode === 'cloth') shuffleMode = savedMode;
    }catch(eMode){}
    function saveMode(){ try{ localStorage.setItem(MODE_KEY, shuffleMode); }catch(eMode2){} }

    // ---- 解读结果持久化 ----
    // sessionStorage：同一页签刷新后自动恢复上一次解读（关掉页签即清，不留痕迹）
    // localStorage（UserStore）：每次解读完成自动写入「我的」最近记录
    var SESSION_KEY = 'uponstar_last_reading:' + (location.pathname || '');

    // 扇形几何（舞台逻辑宽 1000、16:10；牌沿圆弧排布并随弧旋转）
    var FAN_COUNT = 22;   // 扇面可见牌数（从洗匀牌堆前 22 张采样）
    var FAN_SPAN = 170;   // 扇形总张角（度）
    var FAN_R = 420;      // 弧半径（逻辑单位）
    var FAN_TOP = 100;    // 顶点卡片中心的逻辑 y
    var fanPicking = false;
    var fanTimers = [];
    function clearFanTimers(){ for(var ft=0; ft<fanTimers.length; ft++){ clearTimeout(fanTimers[ft]); } fanTimers = []; }

    // 旋转状态
    var ringAngle = 0;
    var dragging = false, dragMoved = false, lastAngle = 0, startX = 0, startY = 0;
    var suppressClickUntil = 0;
    var rafPending = false, pendingDelta = 0;

    function cur(){ return valid[activeIdx]; }

    /* ---------- 问题入种子（2026-12-11） ----------
       原来洗牌用 Math.random：问题只用来分类和展示，不影响牌序，问什么都一样。
       现在每次洗牌前按「问题文字 + 提问时刻 + 牌堆」重定种子：问法不同结果不同；
       同一句话重问，时刻不同结果也不同。Fisher-Yates 本身不变，仍是无偏洗牌；
       动画只是演给眼睛看的，牌序在洗牌那一刻已经定好 */
    function hashStr(s){
      var h = 2166136261 >>> 0;
      for(var i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    }
    function mulberry32(a){
      return function(){
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    var drawRng = Math.random; /* 当前这次抽牌的随机源；未提问时就是 Math.random */
    function reseedDraw(){
      var q = currentQuestion();
      var deckKey = '';
      try{ deckKey = cur() ? cur().key : ''; }catch(e){}
      var seed = (hashStr(q.display || '') ^ (Date.now() >>> 0) ^ hashStr(deckKey)) >>> 0;
      drawRng = mulberry32(seed);
    }

    function shuffleArray(a){
      for(var i=a.length-1;i>0;i--){
        var j = Math.floor(drawRng()*(i+1));
        var t=a[i]; a[i]=a[j]; a[j]=t;
      }
      return a;
    }
    function buildDeckOrder(){ deckOrder = shuffleArray(DATA.cards.map(function(_,i){ return i; })); }

    // 占位卡:无图或图片加载失败时的兜底(buildFront / buildCardVisual 共用)
    function makePlaceholder(card){
      var d = document.createElement('div');
      d.className = 'ph-card';
      d.innerHTML = '<div class="ph-name"></div><div class="ph-tag">图像生成中</div>';
      d.querySelector('.ph-name').textContent = (card.nameCn || '') + ' ' + (card.name || '');
      return d;
    }

    // 建立正面内容：有图（art 或 img 非空）则 <img>，无图则占位卡
    function buildFront(card){
      if(card.art || (card.img && card.img.length > 0)){
        var f = document.createElement('img');
        f.alt = (card.name || '卡牌') + ' 正面';
        f.loading = 'lazy';
        f.onerror = function(){ f.replaceWith(makePlaceholder(card)); };
        if(card.img && card.img.length > 0 && !card.art){ f.src = card.img; } // 雷诺曼：图即档案，立即载入
        return f;
      }
      return makePlaceholder(card);
    }

    // 依当前 ringAngle 计算并写入每张卡的 transform（保持萤幕正向）
    function positionCard(el, ci){
      var a = (baseAngles[ci] || 0) + ringAngle;
      el.style.transform = 'translate(-50%,-50%) rotate(' + a + 'deg) translate(' + RING_RADIUS + 'px) rotate(' + (-a) + 'deg)';
    }
    function layoutRing(){
      if(!scaler) return;
      var cards = scaler.querySelectorAll('.deck-card');
      for(var i=0;i<cards.length;i++){
        var ci = parseInt(cards[i].getAttribute('data-ci'), 10);
        positionCard(cards[i], ci);
      }
    }
    function fitRing(){
      if(!deckEl || deckEl.clientWidth <= 0) return;
      var s = deckEl.clientWidth / 1000;
      deckEl.style.setProperty('--ring-scale', s);
    }
    function queueAngle(d){
      pendingDelta += d;
      if(rafPending) return;
      rafPending = true;
      requestAnimationFrame(function(){
        ringAngle += pendingDelta; pendingDelta = 0; rafPending = false;
        layoutRing();
      });
    }

    function updateRingCore(){
      var cc = deckEl.querySelector('.ring-core .core-count');
      if(cc) cc.textContent = selected.length + ' / ' + target;
    }

    function renderDeck(){
      deckEl.className = 'deck-ring';
      deckEl.style.display = '';
      deckEl.classList.remove('completing','collapsed');
      deckEl.innerHTML = '';
      deckEl.classList.toggle('full', selected.length >= target);

      scaler = document.createElement('div'); scaler.className = 'ring-scaler';
      core = document.createElement('div'); core.className = 'ring-core';
      core.innerHTML = '<div class="core-count">0 / ' + target + '</div><div class="core-label">已选</div>';
      deckEl.appendChild(scaler);
      deckEl.appendChild(core);

      var N = deckOrder.length;
      deckOrder.forEach(function(ci, pos){
        var card = DATA.cards[ci];
        var base = (360 / N) * pos - 90;   // -90 让第 0 张自正上方开始
        baseAngles[ci] = base;

        var el = document.createElement('div');
        el.className = 'deck-card on-ring dealing';
        el.setAttribute('role','button');
        el.setAttribute('tabindex','0');
        el.setAttribute('data-ci', String(ci));
        el.setAttribute('aria-label','卡牌 ' + (ci+1) + ' ' + (card.name || '') + '（点击选取）');
        el.setAttribute('aria-pressed','false');

        var inner = document.createElement('div'); inner.className = 'flip-inner';
        var fd = document.createElement('div'); fd.className = 'face face-down';
        var b = document.createElement('img'); b.src = DATA.back; b.alt = '卡背';
        fd.appendChild(b);
        var fu = document.createElement('div'); fu.className = 'face face-up';
        var f = buildFront(card);
        fu.appendChild(f);
        inner.appendChild(fd); inner.appendChild(fu);

        var badge = document.createElement('span'); badge.className = 'pick-badge'; badge.hidden = true;
        el.appendChild(inner); el.appendChild(badge);

        el.style.left = RING_CENTER + 'px';
        el.style.top  = RING_CENTER + 'px';
        el.style.animationDelay = (pos * 5) + 'ms';

        (function(ci, el, fu, f){
          el.addEventListener('click', function(e){
            if(Date.now() < suppressClickUntil){ e.preventDefault(); return; }
            toggle(ci, el, fu, f);
          });
          el.addEventListener('keydown', function(e){
            if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); toggle(ci, el, fu, f); }
          });
        })(ci, el, fu, f);

        scaler.appendChild(el);
        positionCard(el, ci);
      });

      fitRing();
      updateRingCore();
    }

    function renumberBadges(){
      selected.forEach(function(ci, i){
        var el = scaler.querySelector('.deck-card[data-ci="' + ci + '"]');
        if(!el) return;
        var b = el.querySelector('.pick-badge');
        if(b){ b.textContent = String(i + 1); }
      });
    }

    function toggle(ci, el, fu, fimg){
      var idx = selected.indexOf(ci);
      if(idx > -1){
        selected.splice(idx, 1);
        delete reversedMap[ci];
        el.classList.remove('flipped','chosen');
        el.setAttribute('aria-pressed','false');
        var ob = el.querySelector('.pick-badge'); if(ob) ob.hidden = true;
        renumberBadges();
      } else {
        if(selected.length >= target){
          if(deckHint) deckHint.textContent = '已选满 ' + target + ' 张。点击已选中的卡可取消或更换。';
          return;
        }
        selected.push(ci);
        var deck = cur();
        reversedMap[ci] = (deck.allowReverse && revChk && revChk.checked) ? (drawRng() < 0.5) : false;
        if(DATA.cards[ci].art && fimg && fimg.tagName === 'IMG' && !fimg.getAttribute('src')){
          fimg.src = DATA.cards[ci].img;
        }
        fu.classList.toggle('rev', !!reversedMap[ci]);
        el.classList.add('flipped','chosen');
        el.setAttribute('aria-pressed','true');
        var nb = el.querySelector('.pick-badge');
        if(nb){ nb.textContent = String(selected.length); nb.hidden = false; }
      }
      updateCounter();
      updateRingCore();
      if(selected.length === target){ flyToCenter(); }
      else {
        if(actionsEl) actionsEl.hidden = true;
        clearPremium();
        clearCeltic();
      }
    }

    function flyToCenter(){
      deckEl.classList.add('completing');
      if(core) core.classList.add('done');
      var cards = scaler.querySelectorAll('.deck-card');
      for(var i=0;i<cards.length;i++){
        var el = cards[i];
        if(el.classList.contains('chosen')){
          el.style.transform = 'translate(-50%,-50%) scale(.16)';
          el.style.opacity = '0';
          el.style.zIndex = '40';
        } else {
          el.style.opacity = '0';
        }
      }
      renderReading(false);   // 同步显示牌阵（选满即展开），逐张揭示
      setTimeout(function(){
        if(deckEl.classList.contains('completing')){
          deckEl.classList.add('collapsed');
          deckEl.style.display = 'none';
        }
      }, 760);
    }

    function updateCounter(){
      counterEl.textContent = '已选 ' + selected.length + ' / ' + target;
      deckEl.classList.toggle('full', selected.length >= target);
    }

    function clearCeltic(){ var o = document.querySelector('.celtic-cross-wrap'); if(o) o.remove(); }
    function clearPremium(){ var pz = document.getElementById('premiumZone'); if(pz) pz.hidden = true; }

    // 组合牌义内容：只输出「针对你的问题」一个解读块（产品口径：不要通用牌面意思）
    // 领域正文优先级：释义库领域行(enrich) → 卡牌核心义 → 领域指南(QUESTION_GUIDES)
    function buildMeaningContent(card, rev, label, showShared){
      var meaningEl = document.createElement('div'); meaningEl.className = 'slot-meaning';
      var qInfo = currentQuestion();
      var qBlock = buildQuestionBlock(card, rev, qInfo.cat, qInfo.display, label, showShared);
      if(qBlock) meaningEl.appendChild(qBlock);
      return meaningEl;
    }

    // 左栏：卡牌视觉（卡面 + 位置 / 名称 / 逆位标记）
    function buildCardVisual(ci, label){
      var deck = cur();
      var card = DATA.cards[ci];
      var rev = !!reversedMap[ci];
      var slot = document.createElement('div'); slot.className = 'slot';
      var rc = document.createElement('div'); rc.className = 'read-card' + (rev ? ' rev' : '');

      if(card.art || (card.img && card.img.length > 0)){
        var im = document.createElement('img'); im.loading = 'lazy'; im.decoding = 'async';
        im.alt = (card.name || '卡牌') + (rev ? ' 逆位' : ' 正面');
        im.src = card.img;
        var setAR = function(){ if(im.naturalWidth && im.naturalHeight){ rc.style.aspectRatio = (im.naturalWidth/im.naturalHeight).toFixed(4); } };
        if(im.complete){ setAR(); }
        im.addEventListener('load', setAR);
        im.addEventListener('error', function(){ im.replaceWith(makePlaceholder(card)); rc.style.aspectRatio = '2 / 3'; });
        rc.appendChild(im);
      } else {
        rc.appendChild(makePlaceholder(card));
        rc.style.aspectRatio = '2 / 3';
      }

      var cap = document.createElement('div'); cap.className = 'slot-caption';
      cap.innerHTML = '<div class="slot-label"></div><div class="slot-name"></div><div class="slot-rev"></div>';
      cap.querySelector('.slot-label').textContent = label;
      cap.querySelector('.slot-name').textContent = (card.nameCn || card.name || '—') + (card.name ? ' · ' + card.name : '');
      cap.querySelector('.slot-rev').textContent = rev ? 'REVERSED · 逆位' : '';

      slot.appendChild(rc); slot.appendChild(cap);
      return slot;
    }

    // 右栏：牌义区块（位置 + 名称 抬头 + 组合牌义）
    function buildMeaningBlock(ci, label, showShared){
      var card = DATA.cards[ci];
      var rev = !!reversedMap[ci];
      var block = document.createElement('div'); block.className = 'read-meaning';
      var h = document.createElement('div'); h.className = 'rm-head';
      h.innerHTML = '<span class="rm-pos"></span><span class="rm-name"></span>';
      h.querySelector('.rm-pos').textContent = label;
      h.querySelector('.rm-name').textContent = (card.nameCn || card.name || '—') + (card.name ? ' · ' + card.name : '') + (rev ? ' · 逆位' : '');
      block.appendChild(h);
      block.appendChild(buildMeaningContent(card, rev, label, showShared));
      return block;
    }

    // 取得当前提问：自由输入优先（关键词自动识别领域），否则取下拉所选常见问题
    // 二者必填其一（shuffle 处把关）；自由输入的文字将原文引用进解读
    function currentQuestion(){
      var free = (questionEl && questionEl.value || '').trim();
      if(free){
        var fCat = window.QuestionClassify ? window.QuestionClassify.classify(free) : 'decision';
        return { cat: fCat, text: free, free: free, display: free };
      }
      var cat = questionSelEl ? (questionSelEl.value || '') : '';
      var text = '';
      if(cat && questionSelEl && questionSelEl.selectedIndex >= 0){
        text = questionSelEl.options[questionSelEl.selectedIndex].textContent.trim();
      }
      return { cat: cat, text: text, free: free, display: text };
    }

    function updateReadingQuestion(qLabel, q){
      var rq = document.getElementById('readingQuestion');
      if(!rq) return;
      if(qLabel || q){
        rq.textContent = '你的提问' + (qLabel ? '（' + qLabel + '）' : '') + (q ? '：' + q : '');
        rq.hidden = false;
      } else {
        rq.hidden = true;
      }
    }

    function buildQuestionBlock(card, rev, qCat, qText, label, showShared){
      var ctx = qCat ? QUESTION_CONTEXTS[qCat] : null;
      if(!ctx) return null;
      // 大白话一句话优先（tarot-plain.js）；未收录的牌回落传统释义
      var PL = (window.TAROT_PLAIN && card.id) ? window.TAROT_PLAIN[card.id] : null;
      var meaningText = PL ? (rev ? PL.r : PL.u)
        : (rev ? (card.reversed || card.meaning || '') : (card.meaning || ''));
      if(!meaningText) return null;
      var guide = (window.QUESTION_GUIDES && window.QUESTION_GUIDES[qCat]) || null;
      var guideText = guide ? (rev ? guide.rev : guide.up) : '';
      var wrap = document.createElement('div'); wrap.className = 'exp-block exp-question';
      var label = '针对你的问题' + (ctx ? ' · ' + ctx.label : '');
      wrap.innerHTML = '<div class="exp-label">' + escapeHtml(label) + '</div>';
      var body = document.createElement('div'); body.className = 'exp-body';
      /* 同一牌阵里每张牌的解读不能雷同：落点句带上位置（过去/现在/未来…），各张不同；
         共用的提问引用和领域指南只在第一张出现一次，其余牌只讲自己的牌义 */
      var leadText = (label ? label + ' · ' : '') + (rev ? ctx.revLead : ctx.lead);
      body.innerHTML = (showShared && qText ? '<div class="q-quote">「' + escapeHtml(qText) + '」</div>' : '')
        + '<div class="q-lead">' + escapeHtml(leadText) + '</div>'
        + '<div class="q-body">' + escapeHtml(meaningText) + '</div>'
        + (card.detail ? '<div class="q-detail" style="color:var(--text-dim);font-size:.92rem;line-height:1.85;margin-top:8px;">' + escapeHtml(card.detail) + '</div>' : '')
        + (showShared && guideText ? '<div class="q-guide">' + escapeHtml(guideText) + '</div>' : '');
      wrap.appendChild(body);
      return wrap;
    }

    // 以「常见问题」填充提问下拉（若清单已载入）
    function populateQuestionSel(){
      if(!questionSelEl) return;
      var list = window.COMMON_QUESTIONS;
      if(!list || !list.length) return;
      var html = '<option value="">— 选择常见问题（与自由输入二选一）—</option>';
      list.forEach(function(g){
        html += '<optgroup label="' + escapeHtml(g.group) + '">';
        (g.items || []).forEach(function(q){
          html += '<option value="' + g.key + '">' + escapeHtml(q) + '</option>';
        });
        html += '</optgroup>';
      });
      questionSelEl.innerHTML = html;
    }

    // 结果收尾：总体总结（回扣提问 + 综合全部牌面 + 收束语 + 行动建议）
    function buildSummaryBlock(){
      var SG = window.QUESTION_SUMMARY || null;
      if(!SG) return null;
      var qInfo = currentQuestion();
      var cat = (qInfo.cat && QUESTION_CONTEXTS[qInfo.cat]) ? qInfo.cat : 'decision';
      var ctx = QUESTION_CONTEXTS[cat];
      var sg = SG[cat];
      if(!sg) return null;
      var n = selected.length;
      if(!n) return null;
      var revCount = selected.filter(function(c){ return reversedMap[c]; }).length;
      var tone = ((n - revCount) / n) >= 0.5 ? 'up' : 'rev';
      var labels = cur().labels[target] || [];
      var firstCi = selected[0], lastCi = selected[n-1];
      var firstCard = DATA.cards[firstCi], lastCard = DATA.cards[lastCi];
      var firstLab = labels[0] || '第 1 位', lastLab = labels[n-1] || ('第 ' + n + ' 位');
      var base = '本次共 ' + n + ' 张牌' + (revCount ? ('，其中 ' + revCount + ' 张逆位') : '，全部正位')
        + '。综合牌面，' + (tone === 'up' ? '整体基调偏顺。' : '整体基调偏紧。');
      var arcs = '开局（' + firstLab + '）落在「' + (firstCard.nameCn || firstCard.name || '') + (firstCard.name ? ' · ' + firstCard.name : '') + (reversedMap[firstCi] ? '（逆位）' : '') + '」'
        + '，收束（' + lastLab + '）落在「' + (lastCard.nameCn || lastCard.name || '') + (lastCard.name ? ' · ' + lastCard.name : '') + (reversedMap[lastCi] ? '（逆位）' : '') + '」'
        + '——从起点到落点的这段路径，就是你眼下这件事的走向。';

      var wrap = document.createElement('div'); wrap.className = 'exp-block exp-summary';
      wrap.innerHTML = '<div class="exp-label">总体总结</div>';
      var body = document.createElement('div'); body.className = 'exp-body';
      body.innerHTML = (qInfo.display ? '<div class="q-quote">「' + escapeHtml(qInfo.display) + '」</div>' : '')
        + '<div class="q-overview">' + escapeHtml(base) + '</div>'
        + '<div class="q-arcs">' + escapeHtml(arcs) + '</div>'
        + '<div class="q-verdict">' + escapeHtml(sg[tone]) + '</div>'
        + '<div class="q-action"><b>建议</b>' + escapeHtml(sg.action) + '</div>'
        + '<div class="q-note">以上为文化视角的整理与提醒，不构成命运定论，具体决定请结合你的现实情况。</div>';
      wrap.appendChild(body);
      return wrap;
    }

    /* 影子牌（牌底）+ 精华牌（牌面数字和归约的大阿卡纳），仅塔罗 */
    function buildShadowQuintBlock(){
      var deck = cur();
      if(!deck || deck.key !== 'tarot' || !selected.length) return null;
      var shadowCi = null;
      for(var i = deckOrder.length - 1; i >= 0; i--){
        if(selected.indexOf(deckOrder[i]) < 0){ shadowCi = deckOrder[i]; break; }
      }
      var sum = 0;
      selected.forEach(function(ci){
        var c = DATA.cards[ci];
        sum += (typeof c.num === 'number' ? c.num : 0);
      });
      while(sum > 22){
        sum = String(sum).split('').reduce(function(s, ch){ return s + parseInt(ch, 10); }, 0);
      }
      var quintNum = sum === 22 ? 0 : sum;
      var quint = DATA.cards.filter(function(c){ return c.arcana === 'major' && c.num === quintNum; })[0];
      var shadow = shadowCi != null ? DATA.cards[shadowCi] : null;
      if(!shadow && !quint) return null;
      var wrap = document.createElement('div'); wrap.className = 'exp-block';
      wrap.innerHTML = '<div class="exp-label">影子牌 · 精华牌</div>';
      var body = document.createElement('div'); body.className = 'exp-body';
      var html = '';
      if(shadow){
        html += '<div class="q-body"><b>影子牌「' + escapeHtml(shadow.nameCn || shadow.name) + '」</b>——牌堆最底下那张，是这件事没说出口的底色：'
          + escapeHtml(shadow.meaning || '') + '。你没问的，可能正是它。</div>';
      }
      if(quint){
        html += '<div class="q-body"><b>精华牌「' + escapeHtml(quint.nameCn || quint.name) + '」</b>——全部牌面数字相加归约而得，是整组牌的底噪主题：'
          + escapeHtml(quint.meaning || '') + '。</div>';
      }
      body.innerHTML = html;
      wrap.appendChild(body);
      return wrap;
    }

    function revealSummary(){
      var sm = document.querySelector('#readingText .exp-summary');
      if(sm) sm.classList.add('show');
    }

    function renderReading(instant){
      lastRecordKey = null; /* 新一次解读，日记挂到新记录上 */
      var deck = cur();
      var labels = deck.labels[target] || [];
      var qInfo = currentQuestion();
      var qLabel = qInfo.cat ? (QUESTION_CONTEXTS[qInfo.cat] ? QUESTION_CONTEXTS[qInfo.cat].label : qInfo.cat) : '';
      updateReadingQuestion(qLabel, qInfo.display);
      var cardsCol = document.getElementById('readingCards');
      var textCol = document.getElementById('readingText');
      if(!cardsCol || !textCol) return;
      cardsCol.innerHTML = '';
      textCol.innerHTML = '';
      clearCeltic();

      if(deck.celtic && target === 10){
        var wrap = document.createElement('div'); wrap.className = 'celtic-cross-wrap';
        var cross = document.createElement('div'); cross.className = 'celtic-cross';
        var staff = document.createElement('div'); staff.className = 'celtic-staff';
        selected.forEach(function(ci, i){
          var slot = buildCardVisual(ci, labels[i] || ('No.' + (i+1)));
          if(i < 6){ cross.appendChild(slot); } else { staff.appendChild(slot); }
        });
        wrap.appendChild(cross); wrap.appendChild(staff);
        cardsCol.appendChild(wrap);
      } else {
        var grid = document.createElement('div'); grid.className = 'cards-grid';
        grid.setAttribute('data-count', String(selected.length));
        selected.forEach(function(ci, i){
          grid.appendChild(buildCardVisual(ci, labels[i] || ('No.' + (i+1))));
        });
        cardsCol.appendChild(grid);
      }

      // 右栏：与左栏卡牌一一对应的牌义
      selected.forEach(function(ci, i){
        textCol.appendChild(buildMeaningBlock(ci, labels[i] || ('No.' + (i+1)), i === 0));
      });

      // 影子牌 + 精华牌（总结之前）
      var sqBlock = buildShadowQuintBlock();
      if(sqBlock) textCol.appendChild(sqBlock);

      // 收尾：总体总结（逐牌解读之后，作为整段结果的总括）
      var summaryBlock = buildSummaryBlock();
      if(summaryBlock) textCol.appendChild(summaryBlock);
      textCol.appendChild(buildJournalBox());

      // 整体淡入（占星猫桌布淡出后，牌张与牌义渐次浮现）
      var split = document.querySelector('.reading-split');
      if(split){ split.classList.remove('in'); void split.offsetWidth; split.classList.add('in'); }

      var revCount = selected.filter(function(c){ return reversedMap[c]; }).length;
      metaNote.textContent = '牌组共 ' + DATA.total + ' 张 · 你选出 ' + selected.length + ' 张'
        + (revCount ? '（其中 ' + revCount + ' 张逆位）' : '')
        + ((qLabel || qInfo.display) ? ' · 提问：' + (qLabel ? qLabel + (qInfo.display ? '（' + qInfo.display + '）' : '') : qInfo.display) : '');

      if(instant){
        var allS = cardsCol.querySelectorAll('.slot');
        var allM = textCol.querySelectorAll('.read-meaning');
        for(var si=0; si<allS.length; si++){ allS[si].classList.add('show'); }
        for(var mi=0; mi<allM.length; mi++){ allM[mi].classList.add('show'); }
        revealSummary();
        actionsEl.hidden = false;
        if(deck.premium) renderPremium();
      } else {
        actionsEl.hidden = true;
        if(deckHint) deckHint.textContent = '正在依次翻开牌阵…';
        dealSequence();
      }
    }

    // 逐张揭示：抽牌改为一张张翻开，让用户看清「位置 ↔ 牌义」的对应关系
    var DEAL_MS = 760;
    var dealTimers = [];
    function clearDealTimers(){ for(var i=0;i<dealTimers.length;i++){ clearTimeout(dealTimers[i]); } dealTimers = []; }
    function dealSequence(){
      clearDealTimers();
      var cardsCol = document.getElementById('readingCards');
      var textCol = document.getElementById('readingText');
      if(!cardsCol || !textCol){ finishDeal(); return; }
      var slots = cardsCol.querySelectorAll('.slot');
      var means = textCol.querySelectorAll('.read-meaning');
      var n = Math.min(selected.length, slots.length);
      if(n === 0){ finishDeal(); return; }
      for(var i=0;i<n;i++){
        (function(i){
          var t = setTimeout(function(){
            if(slots[i]) slots[i].classList.add('show');
            if(means[i]) means[i].classList.add('show');
            if(deckHint){
              var lab = (slots[i] && slots[i].querySelector('.slot-label')) ? slots[i].querySelector('.slot-label').textContent : '';
              deckHint.textContent = (i+1) + ' / ' + n + ' · 翻开：' + lab;
            }
            if(i === n-1) finishDeal();
          }, 420 + i*DEAL_MS);
          dealTimers.push(t);
        })(i);
      }
    }
    function finishDeal(){
      if(actionsEl) actionsEl.hidden = false;
      if(deckHint) deckHint.textContent = '';
      revealSummary();
      if(cur().premium) renderPremium();
      persistReading();
    }

    /* ---------- 占卜日记（2026-12-12） ----------
       解读后写一句自己的感受/验证，存进这条记录的 note，
       在「我的」回看修改；记录同时带 cards/deck/rev/cat 供镜子统计 */
    var lastRecordKey = null;
    function buildJournalBox(){
      var wrap = document.createElement('div');
      wrap.className = 'journal-box';
      wrap.innerHTML = '<div class="journal-label">占卜日记 · 写一句你此刻的感受，或日后回来验证</div>' +
        '<textarea class="journal-input" rows="2" maxlength="300" placeholder="例如：问的是换工作，心里其实已经有答案了…"></textarea>' +
        '<div class="journal-row"><button type="button" class="btn journal-save">存入日记</button>' +
        '<span class="journal-hint">存在本浏览器「我的」里，可回看修改</span></div>';
      var btn = wrap.querySelector('.journal-save');
      var input = wrap.querySelector('.journal-input');
      try{
        if(window.UserStore && lastRecordKey && window.UserStore.getRecords){
          var recs = window.UserStore.getRecords();
          for(var i=0;i<recs.length;i++){
            if(recs[i].key === lastRecordKey && recs[i].note){ input.value = recs[i].note; break; }
          }
        }
      }catch(ePre){}
      btn.addEventListener('click', function(){
        var note = input.value.trim();
        if(!note){ input.focus(); return; }
        var ok = false;
        try{
          if(window.UserStore && lastRecordKey && window.UserStore.updateRecordNote){
            ok = window.UserStore.updateRecordNote(lastRecordKey, note);
          }
          if(!ok && window.UserStore && window.UserStore.addRecord && selected.length){
            lastRecordKey = 'draw-' + Date.now();
            window.UserStore.addRecord({
              key: lastRecordKey,
              kind: cur().title || '卡牌解读',
              title: '提问解读',
              summary: selected.map(function(ci){ var c = DATA.cards[ci]; return c ? (c.nameCn || c.name || '') : ''; }).join('、'),
              cards: selected.map(function(ci){ return DATA.cards[ci] && DATA.cards[ci].id; }),
              deck: cur().key,
              rev: selected.filter(function(c){ return reversedMap[c]; }).length,
              cat: currentQuestion().cat || '',
              note: note,
              at: Date.now()
            });
            ok = true;
          }
        }catch(eSave){}
        btn.textContent = ok ? '已存入日记 ✓' : '保存失败';
        setTimeout(function(){ btn.textContent = '存入日记'; }, 1800);
      });
      return wrap;
    }

    // 解读完成后：存 sessionStorage（刷新自动恢复）+ 写入「我的」最近记录
    function persistReading(){
      try{ sessionStorage.setItem(SESSION_KEY, JSON.stringify(DivTool.getState())); }catch(eS){}
      try{
        if(window.UserStore && typeof window.UserStore.addRecord === 'function' && selected.length){
          var qText = (questionEl && questionEl.value || '').trim();
          if(!qText && questionSelEl && questionSelEl.selectedIndex >= 0){
            qText = questionSelEl.options[questionSelEl.selectedIndex].textContent.trim();
          }
          var names = selected.map(function(ci){
            var c = DATA.cards[ci];
            return (c.nameCn || c.name || '') + (reversedMap[ci] ? '（逆位）' : '');
          }).join('、');
          lastRecordKey = 'draw-' + Date.now();
          window.UserStore.addRecord({
            key: lastRecordKey,
            kind: cur().title || '卡牌解读',
            title: qText ? ('提问：' + qText) : (cur().title || '卡牌解读'),
            summary: names,
            cards: selected.map(function(ci){ return DATA.cards[ci] && DATA.cards[ci].id; }),
            deck: cur().key,
            rev: selected.filter(function(c){ return reversedMap[c]; }).length,
            cat: currentQuestion().cat || '',
            at: Date.now()
          });
        }
      }catch(eU){}
      /* 入册：塔罗 / 雷诺曼抽到的牌进收藏册 */
      try{
        if(window.UserStore && typeof window.UserStore.collectMany === 'function' && (cur().key === 'tarot' || cur().key === 'lenormand') && selected.length){
          var ids = selected.map(function(ci){ return DATA.cards[ci] && DATA.cards[ci].id; });
          var res = window.UserStore.collectMany(cur().key, ids);
          if(res.newIds.length){
            var idToName = {};
            selected.forEach(function(ci){ var c = DATA.cards[ci]; if(c) idToName[c.id] = c.nameCn || c.name || c.id; });
            var names = res.newIds.map(function(id){ return idToName[id] || id; });
            var lines = window.UserStore.collectToastLines(cur().key === 'tarot' ? '塔罗' : '雷诺曼', names, res);
            if(lines.length) window.UserStore.toast(lines);
          }
        }
      }catch(eC){}
    }

    // 刷新 / 回到本页时自动恢复上一次的解读结果（分享连结 #r= 优先）
    function autoRestore(){
      try{ if(/[#&]r=/.test(location.hash)) return; }catch(eH){}
      var raw = null;
      try{ raw = sessionStorage.getItem(SESSION_KEY); }catch(eS2){}
      if(!raw) return;
      var st = null;
      try{ st = JSON.parse(raw); }catch(eP){ return; }
      if(!st || !st.picks || !st.picks.length || !DivTool.restore) return;
      setTimeout(function(){
        try{
          if(DivTool.restore(st) && deckHint){
            deckHint.textContent = '已为你恢复上一次的解读结果；点击「洗牌」可开始新的一次。';
          }
        }catch(eR){}
      }, 350);
    }

    function renderPremium(){
      // 合规：本平台为个人备案的非经营性网站，不提供有偿服务。
      // 原付费引导卡片已移除；全站仅保留页脚的
      // 非商业内容交流入口，功能结果页不出现任何价格或服务引导。
    }

    // 洗牌总入口：提问必填把关后，按用户选择的洗牌方式分流
    function shuffle(){
      // 提问必填：常见问题下拉 与 自由输入 二选一；未填则引导并中止抽牌
      var qCheck = currentQuestion();
      if(!qCheck.display){
        if(deckHint) deckHint.textContent = '请先在「你的提问」处选择一个常见问题，或输入你的问题（二选一），再开始抽牌。';
        var qHost = questionEl || questionSelEl;
        if(qHost){
          qHost.classList.add('q-required');
          setTimeout(function(){ qHost.classList.remove('q-required'); }, 1800);
          if(qHost.scrollIntoView) qHost.scrollIntoView({ behavior:'smooth', block:'center' });
          try{ qHost.focus({ preventScroll:true }); }catch(err){ qHost.focus(); }
        }
        return;
      }
      selected = [];
      reversedMap = {};
      ringAngle = 0;
      var oldCut = document.getElementById('cutPanel');
      if(oldCut && oldCut.parentNode) oldCut.parentNode.removeChild(oldCut);
      reseedDraw(); /* 问题入种子：这次洗牌的牌序由问题文字 + 时刻决定 */
      buildDeckOrder();
      var deck = cur();
      clearPremium();
      clearCeltic();
      showCut(shuffleMode === 'fan' ? startFan : shuffleCloth); /* 先切牌，再展开/自动抽牌 */
    }

    /* ---------- 切牌（2026-12-12，第 2 批） ----------
       洗牌和抽牌之间补传统切牌：牌堆按切点旋转，前半叠到后半下面，切点不同牌序不同。
       切点由用户拖滑杆定，默认切点用本轮随机源取；也可以跳过。切完再按原方式展开/抽牌 */
    function showCut(next){
      if(tcMount){ tcMount.style.display = 'none'; }
      if(deckEl){ deckEl.className = 'cut-stage'; deckEl.style.display = ''; deckEl.innerHTML = ''; }
      if(counterEl) counterEl.textContent = '';
      if(deckHint) deckHint.textContent = '牌已洗好 · 请切一刀，再展开牌阵';
      var n = deckOrder.length;
      var cut = 1 + Math.floor(drawRng() * (n - 1));
      var panel = document.createElement('div');
      panel.id = 'cutPanel';
      panel.setAttribute('style', 'max-width:420px;margin:24px auto;text-align:center;');
      panel.innerHTML = '<div aria-hidden="true" style="position:relative;width:120px;height:168px;margin:0 auto 16px;">'
        + '<img src="' + DATA.back + '" alt="" style="position:absolute;inset:0;width:100%;height:100%;border-radius:8px;transform:rotate(-4deg) translate(-6px,2px);opacity:.55;">'
        + '<img src="' + DATA.back + '" alt="" style="position:absolute;inset:0;width:100%;height:100%;border-radius:8px;transform:rotate(3deg) translate(6px,-2px);opacity:.75;">'
        + '<img src="' + DATA.back + '" alt="牌堆" style="position:relative;width:100%;height:100%;border-radius:8px;">'
        + '</div>'
        + '<p style="margin:0 0 8px;color:var(--text);">在第 <b id="cutNum">' + cut + '</b> 张处切开（共 ' + n + ' 张）</p>'
        + '<input id="cutRange" type="range" min="1" max="' + (n - 1) + '" value="' + cut + '" aria-label="切牌位置" style="width:100%;accent-color:var(--gold);">'
        + '<div style="margin-top:14px;display:flex;gap:12px;justify-content:center;">'
        + '<button type="button" id="cutOk" class="shuffle-btn">确认切牌</button>'
        + '<button type="button" id="cutSkip" class="shuffle-btn" style="background:transparent;">跳过</button>'
        + '</div>';
      deckEl.appendChild(panel);
      var range = panel.querySelector('#cutRange');
      var num = panel.querySelector('#cutNum');
      range.addEventListener('input', function(){ cut = parseInt(range.value, 10); num.textContent = String(cut); });
      function done(apply){
        if(apply && cut > 0 && cut < n){ deckOrder = deckOrder.slice(cut).concat(deckOrder.slice(0, cut)); }
        if(panel.parentNode) panel.parentNode.removeChild(panel);
        if(deckHint) deckHint.textContent = '';
        next();
      }
      panel.querySelector('#cutOk').addEventListener('click', function(){ done(true); });
      panel.querySelector('#cutSkip').addEventListener('click', function(){ done(false); });
    }

    // 原有方式：占星猫桌布自动洗牌（自动抽牌）
    function shuffleCloth(){
      var deck = cur();
      var picks = deckOrder.slice(0, target);
      picks.forEach(function(ci){
        selected.push(ci);
        reversedMap[ci] = (deck.allowReverse && revChk && revChk.checked) ? (drawRng() < 0.5) : false;
      });
      if(deckEl){ deckEl.classList.add('collapsed'); deckEl.style.display = 'none'; }
      actionsEl.hidden = true;
      clearPremium();
      clearCeltic();
      // 确保占星猫舞台可见，洗牌动画在其上演出
      if(tcMount){ tcMount.style.display = ''; tcMount.style.transition = ''; tcMount.style.opacity = '1'; }
      if(counterEl) counterEl.textContent = '';
      if(deckHint) deckHint.textContent = '正在洗牌——牌堆被打散、重排……';

      // 洗牌结束后的揭示：占星猫桌布缓缓淡出，牌张与牌义渐次浮现
      function reveal(){
        if(deckHint) deckHint.textContent = '';
        if(tcMount){
          tcMount.style.transition = 'opacity .8s ease';
          tcMount.style.opacity = '0';
          setTimeout(function(){ if(tcMount) tcMount.style.display = 'none'; }, 840);
        }
        renderReading(false);
        var rsec = document.getElementById('reading');
        if(rsec && rsec.scrollIntoView) rsec.scrollIntoView({ behavior:'smooth', block:'start' });
      }

      if(tc && tc.playShuffle){ tc.playShuffle(reveal); }
      else { reveal(); }
    }

    // ---- 扇形手选：能量注入 → 大扇展开 → 用户逐张亲手抽牌 ----
    function startFan(){
      fanPicking = true;
      clearFanTimers();
      if(tcMount){ tcMount.style.display = 'none'; }
      if(counterEl) counterEl.textContent = '';
      if(deckHint) deckHint.textContent = '正在为牌堆注入能量……';
      deckEl.className = 'fan-stage';
      deckEl.classList.remove('completing','collapsed','full');
      deckEl.style.display = '';
      deckEl.innerHTML = '';

      // 1) 能量注入覆盖层：竖立牌背 + 金色能量球脉动 + 法阵环旋转
      var charge = document.createElement('div'); charge.className = 'fan-charge';
      charge.innerHTML = '<div class="fc-wrap">'
        + '<div class="fc-card"><img src="' + DATA.back + '" alt="牌堆">'
        + '<div class="fc-orb" aria-hidden="true"></div><div class="fc-ring" aria-hidden="true"></div></div>'
        + '<div class="fc-text">为牌堆注入能量…</div></div>';
      deckEl.appendChild(charge);

      // 2) 预建扇形牌张（全部叠在中心不可见，注入完成后展扇）
      var F = Math.min(FAN_COUNT, deckOrder.length);
      var fanIdx = deckOrder.slice(0, F);
      var fanEls = [];
      fanIdx.forEach(function(ci, i){
        var el = document.createElement('div');
        el.className = 'fan-card';
        el.setAttribute('role','button');
        el.setAttribute('tabindex','0');
        el.setAttribute('data-ci', String(ci));
        el.setAttribute('data-pos', String(i));
        el.setAttribute('aria-label','扇形牌阵第 ' + (i+1) + ' 张（点击选取）');
        el.innerHTML = '<img src="' + DATA.back + '" alt="牌背"><span class="pick-badge" hidden></span>';
        el.style.left = '50%';
        el.style.top = (FAN_TOP / 6.25) + '%';
        el.style.transform = 'translate(-50%,-50%) rotate(0deg)';
        el.addEventListener('click', function(){ fanPick(ci, el); });
        el.addEventListener('keydown', function(e){
          if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); fanPick(ci, el); }
        });
        deckEl.appendChild(el);
        fanEls.push(el);
      });

      // 3) 注入 1.6s → 覆盖层淡出 → 牌从中心叠态展成扇形
      fanTimers.push(setTimeout(function(){
        charge.classList.add('out');
        fanTimers.push(setTimeout(function(){ if(charge.parentNode) charge.parentNode.removeChild(charge); }, 460));
        fanEls.forEach(function(el, i){
          var F2 = fanEls.length;
          var t = F2 === 1 ? 0.5 : i / (F2 - 1);
          var thetaDeg = -FAN_SPAN / 2 + t * FAN_SPAN;
          var theta = thetaDeg * Math.PI / 180;
          var xL = 500 + FAN_R * Math.sin(theta);
          var yL = FAN_TOP + FAN_R * (1 - Math.cos(theta));
          el.style.transitionDelay = (i * 26) + 'ms';
          el.style.left = (xL / 10) + '%';                 // 舞台逻辑宽 1000 → %
          el.style.top = (yL / 6.25) + '%';                // 逻辑高 625 → %
          el.style.transform = 'translate(-50%,-50%) rotate(' + thetaDeg + 'deg)';
          el.classList.add('dealt');
          fanTimers.push(setTimeout(function(){ el.style.transitionDelay = ''; }, 900 + i * 26));
        });
        if(deckHint) deckHint.textContent = '牌阵已展开 · 从扇中点选第 1 张牌（共需 ' + target + ' 张）';
      }, 1650));
    }

    // 扇形点选：再点已选的牌可取消，选满自动进入解读
    function fanPick(ci, el){
      if(!fanPicking) return;
      var badge = el.querySelector('.pick-badge');
      var idx = selected.indexOf(ci);
      if(idx > -1){
        selected.splice(idx, 1);
        delete reversedMap[ci];
        el.classList.remove('picked');
        if(badge) badge.hidden = true;
        renumberFanBadges();
        if(deckHint) deckHint.textContent = '抽取第 ' + (selected.length + 1) + ' 张牌 · 已选 ' + selected.length + ' / ' + target;
      } else {
        if(selected.length >= target){
          if(deckHint) deckHint.textContent = '已选满 ' + target + ' 张。点击已选中的牌可取消或更换。';
          return;
        }
        selected.push(ci);
        var deck = cur();
        reversedMap[ci] = (deck.allowReverse && revChk && revChk.checked) ? (drawRng() < 0.5) : false;
        el.classList.add('picked');
        if(badge){ badge.textContent = String(selected.length); badge.hidden = false; }
        renumberFanBadges();
        if(selected.length === target){
          fanPicking = false;
          if(deckHint) deckHint.textContent = '';
          deckEl.classList.add('full');
          fanTimers.push(setTimeout(fanFinish, 460));
        } else if(deckHint){
          deckHint.textContent = '抽取第 ' + (selected.length + 1) + ' 张牌 · 已选 ' + selected.length + ' / ' + target;
        }
      }
      updateCounter();
    }

    function renumberFanBadges(){
      selected.forEach(function(ci, i){
        var el = deckEl.querySelector('.fan-card[data-ci="' + ci + '"]');
        var b = el ? el.querySelector('.pick-badge') : null;
        if(b){ b.textContent = String(i + 1); }
      });
    }

    // 选满：扇面淡出，进入逐张揭示
    function fanFinish(){
      deckEl.classList.add('completing');
      var cards = deckEl.querySelectorAll('.fan-card');
      for(var i=0;i<cards.length;i++){ cards[i].style.opacity = '0'; }
      renderReading(false);
      fanTimers.push(setTimeout(function(){
        if(deckEl.classList.contains('completing')){
          deckEl.classList.add('collapsed');
          deckEl.style.display = 'none';
        }
      }, 720));
    }

    // 洗牌方式选择器（扇形手选 / 桌布速抽），插在牌阵 tab 之前
    function buildModeTabs(){
      if(!spreadTabsEl || spreadTabsEl.parentNode.querySelector('.shuffle-mode')) return;
      var bar = document.createElement('div');
      bar.className = 'shuffle-mode';
      bar.setAttribute('role','tablist');
      bar.setAttribute('aria-label','洗牌方式');
      var defs = [
        { key:'fan',   label:'扇形 · 手选抽牌' },
        { key:'cloth', label:'桌布 · 自动抽牌' }
      ];
      defs.forEach(function(d){
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role','tab');
        b.setAttribute('data-mode', d.key);
        b.textContent = d.label;
        b.addEventListener('click', function(){
          if(shuffleMode === d.key) return;
          shuffleMode = d.key;
          saveMode();
          updateModeTabs(defs);
          // 若扇形选牌正在进行中切换，则取消扇面回到待洗状态
          var fanActive = fanPicking || (deckEl && deckEl.classList.contains('fan-stage') && deckEl.style.display !== 'none');
          if(fanActive){
            fanPicking = false;
            clearFanTimers();
            deckEl.classList.add('collapsed');
            deckEl.style.display = 'none';
          }
          // 桌布舞台仅在「桌布速抽」且尚未出结果时可见
          var readingShown = document.getElementById('readingCards') && document.getElementById('readingCards').children.length > 0;
          if(tcMount){
            tcMount.style.display = (shuffleMode === 'cloth' && !readingShown) ? '' : 'none';
            if(shuffleMode === 'cloth' && !readingShown){ tcMount.style.opacity = '1'; }
          }
          if(deckHint) deckHint.textContent = (shuffleMode === 'fan')
            ? '已切换为「扇形手选」——点击「洗牌」，注入能量后从扇中亲手抽牌。'
            : '已切换为「桌布速抽」——点击桌布中央或「洗牌」按钮，自动为你抽牌。';
        });
        bar.appendChild(b);
      });
      spreadTabsEl.parentNode.insertBefore(bar, spreadTabsEl);
      updateModeTabs(defs);
    }
    function updateModeTabs(defs){
      var bar = document.querySelector('.shuffle-mode');
      if(!bar) return;
      var btns = bar.querySelectorAll('button[data-mode]');
      for(var i=0;i<btns.length;i++){
        var on = btns[i].getAttribute('data-mode') === shuffleMode;
        btns[i].classList.toggle('active', on);
        btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }

    function buildSpreadTabs(){
      if(!spreadTabsEl) return;
      spreadTabsEl.innerHTML = '';
      cur().spreads.forEach(function(sp){
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role','tab');
        b.setAttribute('data-count', String(sp.count));
        b.textContent = sp.label;
        if(sp.count === target){ b.classList.add('active'); b.setAttribute('aria-selected','true'); }
        else { b.setAttribute('aria-selected','false'); }
        b.addEventListener('click', function(){
          spreadTabsEl.querySelectorAll('button').forEach(function(x){
            x.classList.remove('active'); x.setAttribute('aria-selected','false');
          });
          b.classList.add('active'); b.setAttribute('aria-selected','true');
          target = sp.count;
          shuffle();
        });
        spreadTabsEl.appendChild(b);
      });
      if(revWrap) revWrap.style.display = cur().allowReverse ? '' : 'none';
    }

    function updateHero(){
      var deck = cur();
      if(heroKicker) heroKicker.textContent = deck.kicker;
      if(heroTitle)  heroTitle.textContent  = deck.title;
      if(heroLead)   heroLead.textContent   = deck.lead;
      if(bcTail)     bcTail.textContent      = deck.title;
    }

    function switchToDeck(i){
      i = ((i % valid.length) + valid.length) % valid.length;
      if(i === activeIdx) return;
      activeIdx = i;
      DATA = cur().data;
      target = cur().defaultCount || 1;
      updateHero();
      buildSpreadTabs();
      if(tc) tc.setDeckLabel(cur().title);
      shuffle();
      updateDeckSwitch();
    }
    function switchDeck(dir){ switchToDeck(activeIdx + dir); }
    function updateDeckSwitch(){
      if(!deckSwitchEl) return;
      var btns = deckSwitchEl.querySelectorAll('button[data-deck]');
      for(var i=0;i<btns.length;i++){
        var on = (btns[i].getAttribute('data-deck') === cur().key);
        btns[i].classList.toggle('active', on);
        btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }

    // ---- 圆环旋转手势（拖曳 / 触控） ----
    function center(){
      var r = deckEl.getBoundingClientRect();
      return { x: r.left + r.width/2, y: r.top + r.height/2 };
    }
    function angleAt(x, y){
      var c = center();
      return Math.atan2(y - c.y, x - c.x) * 180 / Math.PI;
    }
    function onDown(e){
      if(deckEl.classList.contains('completing')) return;
      if(e.target && e.target.closest && e.target.closest('.ring-core')) return;
      dragging = true; dragMoved = false;
      lastAngle = angleAt(e.clientX, e.clientY);
      startX = e.clientX; startY = e.clientY;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    }
    function onMove(e){
      if(!dragging) return;
      var dx = e.clientX - startX, dy = e.clientY - startY;
      if(dx*dx + dy*dy > 36) dragMoved = true;
      var a = angleAt(e.clientX, e.clientY);
      var d = a - lastAngle;
      if(d > 180) d -= 360;
      if(d < -180) d += 360;
      lastAngle = a;
      queueAngle(d);
    }
    function onUp(){
      if(!dragging) return;
      dragging = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if(dragMoved){ suppressClickUntil = Date.now() + 350; }
    }

    function shuffleWithFx(){ shuffle(); }
    if(shuffleBtn) shuffleBtn.addEventListener('click', shuffleWithFx);
    if(redoBtn)    redoBtn.addEventListener('click', shuffleWithFx);
    if(revChk){
      revChk.addEventListener('change', function(){
        if(revToggle) revToggle.classList.toggle('on', revChk.checked);
      });
    }
    // 改变提问领域 / 补充文字时，若已出结果则即时重算「问题导向解读」
    function rerenderIfReading(){
      var shown = !!document.getElementById('readingCards') && document.getElementById('readingCards').children.length > 0;
      if(shown) renderReading(true);
    }
    if(questionSelEl) questionSelEl.addEventListener('change', rerenderIfReading);
    if(questionEl) questionEl.addEventListener('change', rerenderIfReading);
    // 轮盘选牌已停用，移除拖曳旋转手势
    if(window.addEventListener){
      var rT = null;
      window.addEventListener('resize', function(){
        if(rT) clearTimeout(rT);
        rT = setTimeout(fitRing, 120);
      });
    }

    // 桌布（占星猫）互动
    if(tcMount && window.Tablecloth && window.Tablecloth.create){
      tc = window.Tablecloth.create({
        root: tcMount,
        gestureRoot: tcMount,
        onShuffle: shuffle,
        onSwitch: switchDeck,
        onSwitchTo: function(i){ switchToDeck(i); },
        decks: valid.map(function(d){ return d.title; }),
        getActive: function(){ return activeIdx; },
        getLabel: function(){ return cur().title; }
      });
    }

    // 牌种切换 UI（页面若提供 #deckSwitch 容器则自动生成）
    if(deckSwitchEl){
      deckSwitchEl.innerHTML = '';
      valid.forEach(function(d, i){
        var b = document.createElement('button');
        b.type = 'button'; b.setAttribute('role', 'tab');
        b.setAttribute('data-deck', d.key); b.textContent = d.title;
        b.setAttribute('aria-selected', 'false');
        b.addEventListener('click', function(){ switchToDeck(i); });
        deckSwitchEl.appendChild(b);
      });
      updateDeckSwitch();
    }

    // 初始化
    populateQuestionSel();
    updateHero();
    buildModeTabs();
    buildSpreadTabs();
    buildDeckOrder();
    if(deckEl){ deckEl.classList.add('collapsed'); deckEl.style.display = 'none'; }  // 轮盘选牌区已停用
    if(tcMount && shuffleMode === 'fan'){ tcMount.style.display = 'none'; }          // 扇形模式不展示桌布舞台
    if(counterEl) counterEl.textContent = '';
    if(deckHint) deckHint.textContent = (shuffleMode === 'fan')
      ? '点击下方「洗牌」按钮，为牌堆注入能量后从扇形牌阵中亲手抽牌。'
      : '点击上方桌布中央，或下方「洗牌」按钮，自动为你抽牌。';
    // 对外 API：供 share.js / div-nav.js 使用（置于 init 作用域内，方能存取 cur/valid/selected 等）
    DivTool.getState = function(){
      var qi = currentQuestion();
      return {
        deck: cur().key,
        count: target,
        question: (questionEl && questionEl.value || '').trim(),
        qCat: (questionSelEl ? questionSelEl.value : '') || '',
        qSel: qi.text || '',
        picks: selected.map(function(ci){
          var c = DATA.cards[ci];
          return { n: c.name, r: !!reversedMap[ci] };
        })
      };
    };
    DivTool.redo = function(){ if(typeof shuffle === 'function') shuffle(); };
    DivTool.switchTo = function(key){
      for(var i=0;i<valid.length;i++){ if(valid[i].key === key){ switchToDeck(i); return true; } }
      return false;
    };
    DivTool.otherDeckKey = function(){
      for(var i=0;i<valid.length;i++){ if(valid[i].key !== cur().key) return valid[i].key; }
      return null;
    };
    DivTool.restore = function(state){
      if(!state || !state.deck) return false;
      var di = -1;
      for(var i=0;i<valid.length;i++){ if(valid[i].key === state.deck){ di = i; break; } }
      if(di < 0) return false;
      switchToDeck(di);
      target = state.count || cur().defaultCount || 1;
      selected = []; reversedMap = {};
      (state.picks || []).forEach(function(p){
        var ci = -1;
        for(var j=0;j<DATA.cards.length;j++){ if(DATA.cards[j].name === p.n){ ci = j; break; } }
        if(ci < 0) return;
        selected.push(ci); reversedMap[ci] = !!p.r;
      });
      if(questionSelEl && state.qCat) questionSelEl.value = state.qCat;
      if(questionSelEl && state.qSel){
        for(var k=0;k<questionSelEl.options.length;k++){
          if(questionSelEl.options[k].textContent.trim() === state.qSel){ questionSelEl.selectedIndex = k; break; }
        }
      }
      if(questionEl && state.question) questionEl.value = state.question;
      deckEl.classList.add('completing','collapsed');
      deckEl.style.display = 'none';
      if(tcMount){ tcMount.style.transition = ''; tcMount.style.opacity = '0'; tcMount.style.display = 'none'; }
      renderReading(true);
      var rsec = document.getElementById('reading');
      if(rsec && rsec.scrollIntoView){ rsec.scrollIntoView({behavior:'smooth'}); }
      return true;
    };

    // 初始化末尾：若本页签此前刚做过一次解读，则自动恢复（分享连结优先）
    autoRestore();
  };

  window.DivTool = DivTool;
  })();
