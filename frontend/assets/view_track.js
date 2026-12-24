(function () {
  try {
    if (location.protocol === 'file:') return;
    const pubId = document.body.dataset.pubId || '';
    const issueKey = document.body.dataset.issueKey || document.body.dataset.issueId || '';
    const subId = document.body.dataset.subId || '';
    if (!pubId || !issueKey) return;
    if (location.pathname.indexOf('/admin/') !== -1) return;

    let visitorId = localStorage.getItem('gj_visitor_id');
    if (!visitorId) {
      visitorId = 'vis_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('gj_visitor_id', visitorId);
    }

    let sessionId = sessionStorage.getItem('gj_session_id');
    if (!sessionId) {
      sessionId = 'ses_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      sessionStorage.setItem('gj_session_id', sessionId);
    }

    const payload = {
      pub_id: pubId,
      issue_id: issueKey,
      sub_id: subId,
      path: location.pathname + (location.hash || ''),
      referrer: document.referrer || '',
      visitor_id: visitorId,
      session_id: sessionId
    };

    fetch('/api/track/view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(function () {});
  } catch (e) {}
})();