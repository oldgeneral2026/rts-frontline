// v5_1c 前端交互：API 优先，失败降级 localStorage；保留主题化模态与多组投票
document.addEventListener('DOMContentLoaded', () => {
  const issueId = document.body.dataset.issueKey || document.body.dataset.issueId;
  const pubId = document.body.dataset.pubId || 'default';
  if (!issueId) return;

  const apiBase = (window.GJ_API_BASE || '').replace(/\/$/, '');

  // ─── 0. 主题化模态组件 ───
  function ensureModalRoot() {
    let root = document.getElementById('gj-modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'gj-modal-root';
      document.body.appendChild(root);
    }
    return root;
  }

  function openGjModal(options) {
    const opts = Object.assign({
      title: '提示',
      message: '',
      showInput: false,
      inputPlaceholder: '',
      defaultValue: '',
      showCancel: true,
      confirmText: '确定',
      cancelText: '取消'
    }, options || {});

    return new Promise((resolve) => {
      const root = ensureModalRoot();
      const backdrop = document.createElement('div');
      backdrop.className = 'gj-modal-backdrop';

      const modal = document.createElement('div');
      modal.className = 'gj-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');

      const titleEl = document.createElement('div');
      titleEl.className = 'gj-modal-title';
      titleEl.textContent = opts.title;
      modal.appendChild(titleEl);

      if (opts.message) {
        const msgEl = document.createElement('p');
        msgEl.className = 'gj-modal-message';
        msgEl.textContent = opts.message;
        modal.appendChild(msgEl);
      }

      let inputEl = null;
      if (opts.showInput) {
        inputEl = document.createElement('input');
        inputEl.type = 'text';
        inputEl.className = 'gj-modal-input';
        inputEl.placeholder = opts.inputPlaceholder || '';
        inputEl.value = opts.defaultValue || '';
        modal.appendChild(inputEl);
      }

      const actions = document.createElement('div');
      actions.className = 'gj-modal-actions';

      if (opts.showCancel) {
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'gj-modal-btn gj-modal-btn--secondary';
        cancelBtn.textContent = opts.cancelText;
        cancelBtn.addEventListener('click', () => close(false, ''));
        actions.appendChild(cancelBtn);
      }

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'gj-modal-btn gj-modal-btn--primary';
      confirmBtn.textContent = opts.confirmText;
      confirmBtn.addEventListener('click', () => {
        const val = inputEl ? inputEl.value.trim() : '';
        close(true, val);
      });
      actions.appendChild(confirmBtn);
      modal.appendChild(actions);

      function onKeyDown(e) {
        if (e.key === 'Escape') close(false, '');
        else if (e.key === 'Enter' && inputEl) close(true, inputEl.value.trim());
      }

      function close(confirmed, value) {
        document.removeEventListener('keydown', onKeyDown);
        document.body.classList.remove('gj-modal-open');
        backdrop.remove();
        resolve({ confirmed: confirmed, value: value });
      }

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close(false, '');
      });
      document.addEventListener('keydown', onKeyDown);
      document.body.classList.add('gj-modal-open');

      backdrop.appendChild(modal);
      root.appendChild(backdrop);
      if (inputEl) setTimeout(() => inputEl.focus(), 0);
    });
  }

  // ─── 1. 结构化投票（多题 + 总体立场）───
  const voteGroups = document.querySelectorAll('[data-vote-group]');
  const authStatusEl = document.getElementById('vote-auth-status');
  const loginBtn = document.getElementById('vote-login-btn');

  if (voteGroups.length > 0) {
    const tokenKey = 'gj_voter_token';
    const voteEventsKey = 'gj_vote_events';
    const apiAvailable = { ok: true };

    const getTokenObj = () => {
      try { return JSON.parse(localStorage.getItem(tokenKey) || 'null'); }
      catch (e) { return null; }
    };

    const saveTokenObj = (obj) => {
      localStorage.setItem(tokenKey, JSON.stringify(obj));
    };

    const ensureToken = async () => {
      let obj = getTokenObj();
      if (obj && obj.token) return obj;
      const res = await openGjModal({
        title: '轻量登录',
        message: '请输入你的代号，用于生成投票 Token 标识。',
        showInput: true,
        inputPlaceholder: '例如：旧将军',
        showCancel: true,
        confirmText: '确认登录',
        cancelText: '取消'
      });
      if (!res.confirmed) return null;
      const alias = (res.value || '').trim();
      if (!alias) {
        await openGjModal({
          title: '提示',
          message: '代号不能为空，请重新点击参与。',
          showInput: false,
          showCancel: false,
          confirmText: '知道了'
        });
        return null;
      }
      obj = {
        alias: alias,
        token: 'tok_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
      };
      saveTokenObj(obj);
      return obj;
    };

    const refreshAuthStatus = () => {
      const obj = getTokenObj();
      if (authStatusEl) {
        authStatusEl.textContent = obj && obj.token
          ? `已登录：${obj.alias}（Token: ${obj.token.slice(0, 10)}…）`
          : '未登录（轻量 Token 门控）';
      }
    };

    const groupStateKey = (groupId) => `gj_poll_group_${pubId}_${issueId}_${groupId}`;

    const loadGroupState = (groupId) => {
      try {
        const raw = localStorage.getItem(groupStateKey(groupId));
        if (raw) return JSON.parse(raw);
      } catch (e) {}
      return { votedOptionId: null, counts: {} };
    };

    const saveGroupState = (groupId, state) => {
      localStorage.setItem(groupStateKey(groupId), JSON.stringify(state));
    };

    const appendVoteEvent = (eventObj) => {
      try {
        const list = JSON.parse(localStorage.getItem(voteEventsKey) || '[]');
        list.unshift(eventObj);
        localStorage.setItem(voteEventsKey, JSON.stringify(list.slice(0, 500)));
      } catch (e) {}
    };

    const renderGroupStats = (groupEl, serverGroupStat) => {
      const groupId = groupEl.dataset.voteGroup;
      const btns = groupEl.querySelectorAll('.vote-btn');
      const state = loadGroupState(groupId);

      let votedOptionId = state.votedOptionId;
      let totals = {};
      let sum = 0;

      if (serverGroupStat && Array.isArray(serverGroupStat.options)) {
        votedOptionId = serverGroupStat.voted_option_id || votedOptionId;
        serverGroupStat.options.forEach(o => {
          totals[o.option_id] = Number(o.count || 0);
          sum += totals[o.option_id];
        });
      } else {
        btns.forEach(btn => {
          const optId = btn.dataset.option;
          const base = parseInt(btn.dataset.baseCount || '0', 10) || 0;
          const extra = state.counts && state.counts[optId] ? state.counts[optId] : 0;
          totals[optId] = base + extra;
          sum += totals[optId];
        });
      }

      btns.forEach(btn => {
        const optId = btn.dataset.option;
        const count = totals[optId] || 0;
        const pct = sum > 0 ? Math.round((count / sum) * 100) : 0;
        const statKey = `${groupId}__${optId}`;
        const statEl = btn.querySelector(`[data-stat-for="${statKey}"]`);
        const barEl = btn.querySelector(`[data-bar-for="${statKey}"]`);
        if (statEl) statEl.textContent = `${count} 票 · ${pct}%`;
        if (barEl) barEl.style.width = pct + '%';
        btn.classList.toggle('is-active', votedOptionId === optId);
      });
    };

    const applyServerStats = (stats) => {
      if (!stats || !Array.isArray(stats.groups)) return;
      const map = {};
      stats.groups.forEach(g => { map[g.group_id] = g; });
      voteGroups.forEach(groupEl => {
        const gid = groupEl.dataset.voteGroup;
        renderGroupStats(groupEl, map[gid]);
      });
    };

    const fetchServerStats = async () => {
      const tokenObj = getTokenObj();
      const params = new URLSearchParams({
        pub_id: pubId,
        issue_id: issueId
      });
      if (tokenObj && tokenObj.token) params.set('voter_token', tokenObj.token);
      const res = await fetch(`${apiBase}/api/vote/stats?${params.toString()}`);
      if (!res.ok) throw new Error('stats http ' + res.status);
      return await res.json();
    };

    const submitVoteApi = async (groupId, optId, voter) => {
      let res;
      try {
        res = await fetch(`${apiBase}/api/vote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pub_id: pubId,
            issue_id: issueId,
            group_id: groupId,
            option_id: optId,
            voter_token: voter.token,
            voter_alias: voter.alias || ''
          })
        });
      } catch (networkErr) {
        const err = new Error('network_error');
        err.isNetwork = true;
        throw err;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.detail || ('http_' + res.status));
        err.status = res.status;
        err.detail = data.detail || '';
        throw err;
      }
      return data;
    };

    refreshAuthStatus();

    if (loginBtn) {
      loginBtn.addEventListener('click', async () => {
        const obj = await ensureToken();
        if (obj) refreshAuthStatus();
      });
    }

    voteGroups.forEach(groupEl => {
      const groupId = groupEl.dataset.voteGroup;
      renderGroupStats(groupEl);

      const btns = groupEl.querySelectorAll('.vote-btn');
      btns.forEach(btn => {
        btn.addEventListener('click', async () => {
          const voter = await ensureToken();
          if (!voter) return;
          refreshAuthStatus();

          const optId = btn.dataset.option;
          const optLabelEl = btn.querySelector('.vote-option-label');
          const optLabel = optLabelEl ? optLabelEl.textContent.trim() : optId;

          // 1) 优先写入服务端
          if (apiAvailable.ok) {
            try {
              const resp = await submitVoteApi(groupId, optId, voter);
              if (resp && resp.stats) {
                applyServerStats(resp.stats);
              }
              // 同步一份本地镜像，离线可读
              const state = loadGroupState(groupId);
              if (!state.counts) state.counts = {};
              state.votedOptionId = optId;
              saveGroupState(groupId, state);
              appendVoteEvent({
                pub_id: pubId, issue_id: issueId, group_id: groupId,
                option_id: optId, label: optLabel,
                voter_token: voter.token, voter_alias: voter.alias,
                timestamp: new Date().toISOString(), source: 'api'
              });
              return;
            } catch (e) {
              if (!e || !e.isNetwork) {
                // 业务错误（如 400/500）：提示并停止，不再假装本地投票成功
                await openGjModal({
                  title: '投票未记录',
                  message: e && e.detail ? e.detail : ('提交失败：' + (e && e.message ? e.message : '未知错误')),
                  showInput: false,
                  showCancel: false,
                  confirmText: '知道了'
                });
                return;
              }
              apiAvailable.ok = false;
              // 仅网络不可达时落入本地降级
            }
          }
          
          // 2) 降级到本地统计
          const state = loadGroupState(groupId);
          if (!state.counts) state.counts = {};
          if (state.votedOptionId && state.votedOptionId !== optId) {
            state.counts[state.votedOptionId] = Math.max(0, (state.counts[state.votedOptionId] || 1) - 1);
          }
          if (state.votedOptionId !== optId) {
            state.counts[optId] = (state.counts[optId] || 0) + 1;
            state.votedOptionId = optId;
            appendVoteEvent({
              pub_id: pubId, issue_id: issueId, group_id: groupId,
              option_id: optId, label: optLabel,
              voter_token: voter.token, voter_alias: voter.alias,
              timestamp: new Date().toISOString(), source: 'local_fallback'
            });
          }
          saveGroupState(groupId, state);
          renderGroupStats(groupEl);
        });
      });
    });

    // 启动时尝试拉取服务端统计
    fetchServerStats()
      .then(stats => applyServerStats(stats))
      .catch(() => { apiAvailable.ok = false; });
  }

  // ─── 1.5 简刊轻互动：同意 / 有用 ───
  const fbBtns = document.querySelectorAll('.gj-feedback-btn');
  if (fbBtns.length > 0) {
    const fbStateKey = `feedback_${pubId}_${issueId}`;
    const savedFb = JSON.parse(localStorage.getItem(fbStateKey) || '{}');

    fbBtns.forEach(btn => {
      const fbId = btn.dataset.fbId;
      const baseCount = parseInt(btn.dataset.baseCount || '0', 10);
      const countEl = btn.querySelector('.fb-count');

      const refresh = () => {
        const count = baseCount + (savedFb[fbId] ? 1 : 0);
        countEl.textContent = count;
        btn.classList.toggle('is-active', Boolean(savedFb[fbId]));
      };
      refresh();

      btn.addEventListener('click', () => {
        if (savedFb[fbId]) delete savedFb[fbId];
        else savedFb[fbId] = true;
        localStorage.setItem(fbStateKey, JSON.stringify(savedFb));
        refresh();
      });
    });
  }

  // ─── 2. 留言逻辑（游客可用，本地存储占位） ───
  const submitBtn = document.getElementById('comment-submit');
  const commentList = document.getElementById('comment-list');

  if (submitBtn && commentList) {
    const commentKey = `comments_${pubId}_${issueId}`;

    const renderComments = () => {
      const comments = JSON.parse(localStorage.getItem(commentKey) || '[]');
      commentList.innerHTML = comments.map(c => `
        <div class="comment-item">
          <strong>${c.name || '匿名读者'}</strong> <span>${c.time}</span>
          <p>${c.content}</p>
        </div>
      `).join('');
    };

    renderComments();

    submitBtn.addEventListener('click', () => {
      const name = document.getElementById('comment-name').value.trim();
      const content = document.getElementById('comment-content').value.trim();
      if (!content) {
        openGjModal({
          title: '提示',
          message: '留言不能为空。',
          showInput: false,
          showCancel: false,
          confirmText: '知道了'
        });
        return;
      }

      const comments = JSON.parse(localStorage.getItem(commentKey) || '[]');
      comments.unshift({
        name: name,
        content: content,
        time: new Date().toLocaleString()
      });
      localStorage.setItem(commentKey, JSON.stringify(comments));

      document.getElementById('comment-content').value = '';
      renderComments();
    });
  }
});