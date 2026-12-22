// SPDX-License-Identifier: Apache-2.0
const dialog = document.querySelector('.search-dialog');
const container = dialog?.querySelector('#site-search');
const versionSelect = dialog?.querySelector('#site-search-version');
const kbd = document.querySelector('.search-button__kbd');
if (kbd && /Mac|iPhone|iPad/.test(navigator.platform)) kbd.textContent = '⌘ K';

// Starlight's default ranking, so results rank as they did with its search.
const ranking = { pageLength: 0.1, termFrequency: 0.1, termSaturation: 2, termSimilarity: 9, diacriticSimilarity: 0.8 };

let ready;
const load = () =>
  (ready ??= new Promise((resolve, reject) => {
    const { bundle, baseUrl, merge, mergeBaseUrl, version: currentVersion, versionLabel = 'Latest' } = dialog.dataset;
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = `${bundle}pagefind-ui.css`;
    document.head.append(css);
    const js = document.createElement('script');
    js.src = `${bundle}pagefind-ui.js`;
    js.onload = async () => {
      const versions = await fetch(`${bundle}versions.json`)
        .then((response) => (response.ok ? response.json() : []))
        .catch(() => []);
      const versionsById = new Map(versions.map((version) => [version.id, version]));
      const versionBundle = (id) => `${bundle}versions/${id}/`;
      const mount = () => {
        const selected = versionSelect.value;
        const defaultScope = selected === '';
        const indexes = defaultScope
          ? versions
              .filter(({ id, dev }) => dev || id === currentVersion)
              .map(({ id }) => ({
                bundlePath: versionBundle(id),
                baseUrl,
                indexWeight: id === currentVersion ? 1.3 : 0.8,
                ranking,
              }))
          : [];
        if (defaultScope && merge)
          indexes.push({ bundlePath: merge, baseUrl: mergeBaseUrl, indexWeight: 0.5, ranking });

        return new window.PagefindUI({
          element: '#site-search',
          bundlePath: versionsById.has(selected) ? versionBundle(selected) : bundle,
          baseUrl,
          mergeIndex: indexes,
          showSubResults: true,
          showImages: false,
          processResult: (result) => {
            const { version, ...meta } = result.meta;
            if (version && version !== versionLabel) meta.version = version;
            return { ...result, meta };
          },
          ranking,
        });
      };

      versionSelect.add(new Option('Recommended', ''));
      versionSelect.add(new Option('Latest', 'latest'));
      for (const { id, label } of versions) versionSelect.add(new Option(label, id));
      versionSelect.parentElement.hidden = versions.length === 0;

      let search = mount();
      versionSelect.addEventListener('change', () => {
        const query = container.querySelector('.pagefind-ui__search-input').value;
        search.destroy();
        search = mount();
        if (query) search.triggerSearch(query);
      });
      resolve();
    };
    js.onerror = reject;
    document.head.append(js);
  }));

if (container)
  new MutationObserver(() => {
    for (const tag of container.querySelectorAll('[data-pagefind-ui-meta="section"]')) {
      const value = tag.textContent.replace(/^Section:\s*/, '').trimEnd();
      if (tag.textContent !== value) tag.textContent = value;
    }
    for (const tag of container.querySelectorAll('[data-pagefind-ui-meta="version"]:not(:has(strong))')) {
      const value = Array.from(tag.childNodes).findLast(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
      );
      if (!value) continue;
      const strong = document.createElement('strong');
      value.before(strong);
      strong.append(value);
    }
  }).observe(container, { childList: true, subtree: true, characterData: true });

async function open() {
  if (dialog.open) return;
  dialog.showModal();
  await load();
  dialog.querySelector('.pagefind-ui__search-input')?.focus();
}

if (dialog) {
  // Arrow keys move between the search field and the results (pages, their
  // sections, and the "Load more" button); Enter opens the focused result.
  dialog.addEventListener('keydown', (e) => {
    if (e.target === versionSelect) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const input = dialog.querySelector('.pagefind-ui__search-input');
    const items = [...dialog.querySelectorAll('.pagefind-ui__result-link, .pagefind-ui__button')];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const next = e.key === 'ArrowDown' ? items[Math.min(i + 1, items.length - 1)] : i <= 0 ? input : items[i - 1];
    e.preventDefault();
    next.focus();
    next
      .closest('.pagefind-ui__result-nested, .pagefind-ui__result-inner, .pagefind-ui__button')
      ?.scrollIntoView({ block: 'nearest' });
  });
  for (const b of document.querySelectorAll('[data-search-open]')) b.addEventListener('click', open);
  dialog.querySelector('[data-search-close]')?.addEventListener('click', () => dialog.close());
  // A click on the backdrop closes the dialog; Esc closes it natively.
  dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      dialog.open ? dialog.close() : open();
    }
  });
}
