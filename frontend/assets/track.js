/**
 * 轻量行为采集 · v1
 * 批次 1：只写骨架。采集端点在批次 3 实现。
 * 端点不可达时静默失败，不影响页面浏览。
 */
(function () {
  const endpoint = window.GJ_TRACK_ENDPOINT || "/api/track";
  const issueId = document.body.dataset.issueId || "";
  if (!issueId) return;

  function report(anchorIds, eventType, extra) {
    const payload = Object.assign({
      issue_id: issueId,
      anchor_ids: anchorIds,
      event_type: eventType,
      timestamp: new Date().toISOString(),
    }, extra || {});

    try {
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(function () { /* 静默失败 */ });
    } catch (e) { /* 静默失败 */ }
  }

  function parseAnchorIds(el) {
    const raw = el.getAttribute("data-anchor-ids") || "";
    return raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  }

  document.querySelectorAll("[data-anchor-ids]").forEach(function (section) {
    const anchorIds = parseAnchorIds(section);
    if (!anchorIds.length) return;

    // impression：进入视口（50% 可见，只报一次）
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            report(anchorIds, "impression");
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.5 });
      observer.observe(section);
    }

    // click：区块内任意点击
    section.addEventListener("click", function () {
      report(anchorIds, "click");
    });

    // dwell：鼠标停留 ≥2 秒报一次
    let dwellTimer = null;
    section.addEventListener("mouseenter", function () {
      dwellTimer = setTimeout(function () {
        report(anchorIds, "dwell", { dwell_ms: 2000 });
      }, 2000);
    });
    section.addEventListener("mouseleave", function () {
      if (dwellTimer) { clearTimeout(dwellTimer); dwellTimer = null; }
    });
  });
})();