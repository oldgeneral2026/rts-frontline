/**
 * virtual_backend.js · v5_1d
 * 面向 GitHub Pages 静态页的独立采集器：把浏览/点击事件发往远程 HTTPS 端点。
 * 与 view_track.js 互斥加载；仅在 window.GJ_VIRTUAL_ENDPOINT 非空时工作。
 */
(function () {
  try {
    if (location.protocol === 'file:') return;
    if (location.pathname.indexOf('/admin') !== -1) return;

    const endpoint = (window.GJ_VIRTUAL_ENDPOINT || '').trim();
    if (!endpoint) return;

    const pubId = document.body.dataset.pubId || '';
    const issueKey = document.body.dataset.issueKey || document.body.dataset.issueId || '';
    const subId = document.body.dataset.subId || '';
    if (!pubId || !issueKey) return;

    function getVisitorId() {
      let v = localStorage.getItem('gj_visitor_id');
      if (!v) {
        v = 'vis_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('gj_visitor_id', v);
      }
      return v;
    }

    function getSessionId() {
      let s = sessionStorage.getItem('gj_session_id');
      if (!s) {
        s = 'ses_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        sessionStorage.setItem('gj_session_id', s);
      }
      return s;
    }

    const lastSent = {};
    function shouldSend(payload) {
      const key = payload.event_type + '|' + (payload.anchor_id || '') + '|' + (payload.target_url || '');
      const now = Date.now();
      if (lastSent[key] && now - lastSent[key] < 800) return false;
      lastSent[key] = now;
      return true;
    }

    function send(payload, useBeacon) {
      if (!shouldSend(payload)) return;
      const body = JSON.stringify(payload);

      if (useBeacon && navigator.sendBeacon) {
        try {
          const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
          if (navigator.sendBeacon(endpoint, blob)) return;
        } catch (e) {}
      }

      try {
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          keepalive: true
        }).catch(function () {});
      } catch (e) {}
    }

    function basePayload(eventType) {
      return {
        pub_id: pubId,
        issue_id: issueKey,
        sub_id: subId,
        path: location.pathname + (location.hash || ''),
        referrer: document.referrer || '',
        visitor_id: getVisitorId(),
        session_id: getSessionId(),
        event_type: eventType,
        timestamp: new Date().toISOString()
      };
    }

    // 1) 页面浏览：普通 keepalive fetch 即可
    send(basePayload('page_view'), false);

    // 2) 点击事件：捕获阶段 + sendBeacon，避免跳转/外部协议中断请求
    document.addEventListener('click', function (e) {
      const target = e.target;
      if (!target || !target.closest) return;

      const mailEl = target.closest('a[href^="mailto:"], .gj-mailto-btn, .gj-copy-btn');
      if (mailEl) {
        const p = basePayload('email_click');
        p.target_url = mailEl.getAttribute('href') || mailEl.getAttribute('data-copy-text') || '';
        send(p, true);
        return;
      }

      const extLink = target.closest('a[href^="http"]');
      if (extLink && !extLink.href.startsWith(location.origin)) {
        const p = basePayload('external_click');
        p.target_url = extLink.href;
        send(p, true);
        return;
      }

      const anchorEl = target.closest('[data-anchor-ids]');
      if (anchorEl) {
        const ids = (anchorEl.getAttribute('data-anchor-ids') || '')
          .split(',')
          .map(function (s) { return s.trim(); })
          .filter(Boolean);
        if (ids.length) {
          const p = basePayload('anchor_click');
          p.anchor_id = ids.join(',');
          send(p, true);
        }
      }
    }, true);
  } catch (e) {}
})();