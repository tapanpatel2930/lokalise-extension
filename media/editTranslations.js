// @ts-check
(function () {
  const vscode = acquireVsCodeApi();

  const fieldsEl = document.getElementById('fields');
  const metaEl = document.getElementById('meta');
  const statusEl = document.getElementById('status');
  const saveBtn = document.getElementById('save');
  const titleEl = document.getElementById('title');

  /** @type {Record<string, HTMLTextAreaElement>} */
  const areas = {};

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') {
      return;
    }
    if (msg.type === 'init') {
      render(msg);
    }
    if (msg.type === 'saveResult') {
      saveBtn.disabled = false;
      if (msg.ok) {
        statusEl.textContent = 'Saved.';
        statusEl.className = 'status ok';
      } else {
        statusEl.textContent = msg.message || 'Save failed.';
        statusEl.className = 'status err';
      }
    }
  });

  /**
   * @param {any} msg
   */
  function render(msg) {
    titleEl.textContent = `“${msg.keyName}”`;
    const status = msg.exists ? 'Exists in Lokalise' : 'New key (will be created on save)';
    const plural = msg.isPlural ? ' · plural key' : '';
    metaEl.textContent = `${status}${plural}`;
    fieldsEl.innerHTML = '';
    Object.keys(areas).forEach((k) => delete areas[k]);
    const langs = msg.languages || [];
    const values = msg.values || {};
    for (const l of langs) {
      const iso = l.lang_iso;
      const label = document.createElement('label');
      label.textContent = `${l.lang_name} (${iso})`;
      const ta = document.createElement('textarea');
      ta.dataset.lang = iso;
      ta.value = values[iso] ?? '';
      fieldsEl.appendChild(label);
      fieldsEl.appendChild(ta);
      areas[iso] = ta;
    }
    statusEl.textContent = '';
    statusEl.className = 'status';
  }

  saveBtn.addEventListener('click', () => {
    statusEl.textContent = '';
    statusEl.className = 'status';
    saveBtn.disabled = true;
    /** @type {Record<string, string>} */
    const values = {};
    for (const [iso, el] of Object.entries(areas)) {
      values[iso] = el.value;
    }
    vscode.postMessage({ type: 'save', values });
  });
})();
