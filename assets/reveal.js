/* 滚动显现：卡片与段落进入视口时淡入上浮 */
(function () {
  try {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var els = document.querySelectorAll('.feature-card, .section > .container > *, .gate, .hm-card');
    if (!('IntersectionObserver' in window) || !els.length) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('rv-in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    els.forEach(function (el, i) {
      el.classList.add('rv');
      el.style.transitionDelay = (i % 4) * 70 + 'ms';
      io.observe(el);
    });
  } catch (e) {}
})();

/* 结果自动滚动：结果区出现时平滑滚到它 */
(function () {
  try {
    var SEL = '.result-card, .exp-block, .fusion-verdict, .hm-qian-result.show, [id$="Result"], [id$="-result"]';
    var seen = new WeakSet();
    function maybeScroll(el) {
      if (!el || seen.has(el)) return;
      var r = el.getBoundingClientRect();
      if (r.height < 40) return;
      seen.add(el);
      setTimeout(function () {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 350);
    }
    var mo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type === 'attributes' && m.target.matches && m.target.matches(SEL)) maybeScroll(m.target);
        m.addedNodes && m.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1) return;
          if (n.matches && n.matches(SEL)) maybeScroll(n);
          n.querySelectorAll && n.querySelectorAll(SEL).forEach(maybeScroll);
        });
      });
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  } catch (e) {}
})();
