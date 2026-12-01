/* DeonGame 界面原型 · 公共脚本（静态原型，数据写死，不连后端） */
var P = (function () {
  var ME = { name: '小明', score: 1000, chips: -2340 };

  function qs(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function fmt(n) {
    var s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '-' : '') + s;
  }

  // 顶栏：已登录时显示积分、筹码余额、用户名、退出登录
  function topbar(opts) {
    opts = opts || {};
    var el = document.getElementById('topbar');
    if (!el) return;
    if (!opts.loggedIn) {
      el.innerHTML = '<a class="logo" href="login.html">Deon<span>Game</span></a><div class="spacer"></div>' +
        '<a style="color:#cfd5f0" href="login.html">登录</a><a style="color:#cfd5f0" href="register.html">注册</a>';
      return;
    }
    var score = opts.score != null ? opts.score : ME.score;
    var chips = opts.chips != null ? opts.chips : ME.chips;
    el.innerHTML =
      '<a class="logo" href="lobby.html">Deon<span>Game</span></a>' +
      (opts.back ? '<a style="color:#cfd5f0" href="' + opts.back + '">← 返回大厅</a>' : '') +
      '<div class="spacer"></div>' +
      '<div class="stat">象棋积分<b id="tb-score">' + fmt(score) + '</b></div>' +
      '<div class="stat">德州筹码余额<b id="tb-chips" class="' + (chips < 0 ? 'neg' : '') + '">' + fmt(chips) + '</b></div>' +
      '<div class="user"><span class="avatar">' + ME.name[0] + '</span>' + ME.name + '</div>' +
      '<button class="btn-ghost" onclick="P.logout()">退出登录</button>';
  }

  function logout() {
    if (confirm('确定退出登录吗？')) location.href = 'login.html?state=loggedout';
  }

  var toastTimer;
  function toast(msg, isErr, ms) {
    var t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, ms || 2600);
  }

  function show(id) { document.getElementById(id).classList.add('show'); }
  function hide(id) { document.getElementById(id).classList.remove('show'); }

  // 原型状态面板：右下角黄色面板，用来切换页面的关键状态；不是产品界面
  function panel(items, current) {
    var html = '<div class="ph" onclick="this.parentNode.classList.toggle(\'collapsed\')"><span>原型：切换状态</span><span>▾</span></div><div class="pb">';
    items.forEach(function (it) {
      if (it.sec) { html += '<div class="sec">' + it.sec + '</div>'; return; }
      var cls = it.key === current ? ' class="cur"' : '';
      if (it.href) html += '<a' + cls + ' href="' + it.href + '">' + it.label + '</a>';
      else html += '<button' + cls + ' onclick="' + it.onclick + '">' + it.label + '</button>';
    });
    html += '<div class="sec"><a href="index.html">↩ 原型导览</a></div></div>';
    var d = document.createElement('div');
    d.className = 'proto-panel';
    d.innerHTML = html;
    document.body.appendChild(d);
  }

  return { ME: ME, qs: qs, fmt: fmt, topbar: topbar, logout: logout, toast: toast, show: show, hide: hide, panel: panel };
})();
