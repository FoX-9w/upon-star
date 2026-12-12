/* Upon Star · 分享卡：canvas 生成 PNG 下载（本地生成，不上传） */
(function () {
  'use strict';

  function wrapText(ctx, text, maxWidth) {
    var lines = [];
    var cur = '';
    String(text).split('').forEach(function (ch) {
      if (ch === '\n') { lines.push(cur); cur = ''; return; }
      if (ctx.measureText(cur + ch).width > maxWidth && cur) {
        lines.push(cur); cur = ch;
      } else { cur += ch; }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function download(opts) {
    var W = 900, H = 1200;
    var canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');

    // 背景
    var grad = ctx.createRadialGradient(W / 2, H * 0.32, 80, W / 2, H / 2, 760);
    grad.addColorStop(0, '#171726');
    grad.addColorStop(1, '#0a0a12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 星点（固定种子伪随机，保证每次同图）
    var seed = 42;
    function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
    ctx.fillStyle = 'rgba(232,220,190,.75)';
    for (var i = 0; i < 90; i++) {
      var x = rnd() * W, y = rnd() * H, r = rnd() * 1.6 + 0.4;
      ctx.globalAlpha = 0.25 + rnd() * 0.6;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 金框
    ctx.strokeStyle = 'rgba(200,164,92,.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, W - 72, H - 72);
    ctx.strokeStyle = 'rgba(200,164,92,.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(48, 48, W - 96, H - 96);

    ctx.textAlign = 'center';

    // kicker
    ctx.fillStyle = '#c8a45c';
    ctx.font = '28px Georgia, serif';
    ctx.fillText(opts.kicker || 'UPON STAR', W / 2, 150);

    // 标题
    ctx.fillStyle = '#f0e6cf';
    ctx.font = 'bold 64px "Songti SC", "STSong", serif';
    var titleLines = wrapText(ctx, opts.title || '', W - 220);
    var ty = 260;
    titleLines.forEach(function (l) { ctx.fillText(l, W / 2, ty); ty += 82; });

    // 分隔线
    ctx.strokeStyle = 'rgba(200,164,92,.6)';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 90, ty - 30); ctx.lineTo(W / 2 + 90, ty - 30);
    ctx.stroke();

    // 正文
    ctx.fillStyle = '#d8d2c2';
    ctx.font = '34px "Songti SC", "STSong", serif';
    var by = ty + 50;
    (opts.lines || []).forEach(function (para) {
      wrapText(ctx, para, W - 240).forEach(function (l) {
        ctx.fillText(l, W / 2, by); by += 54;
      });
      by += 26;
    });

    // 页脚
    ctx.fillStyle = '#c8a45c';
    ctx.font = '30px "Songti SC", "STSong", serif';
    ctx.fillText('问一次，心就定一次', W / 2, H - 140);
    ctx.fillStyle = 'rgba(216,210,194,.65)';
    ctx.font = '24px Georgia, serif';
    ctx.fillText('upon-star.com', W / 2, H - 96);

    var a = document.createElement('a');
    a.download = (opts.filename || 'upon-star') + '.png';
    a.href = canvas.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  window.ShareCard = { download: download };
})();
