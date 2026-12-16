// Read only the small XML entries when opening the editor. Repack a copy on save.
window.BookDropMetadata = (() => {
  const dc = 'http://purl.org/dc/elements/1.1/';
  const edits = new WeakMap();
  const dialog = document.getElementById('metadata-dialog');
  const form = dialog.querySelector('form');
  const fields = [...form.querySelectorAll('[name]')];
  const panel = document.getElementById('metadata-fields');
  const message = document.getElementById('metadata-message');
  const save = document.getElementById('metadata-save');
  const reset = document.getElementById('metadata-reset');
  let active;
  let loading;

  function loadWriter() {
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/vendor/jszip.min.js';
        script.onload = () => resolve(window.JSZip);
        script.onerror = () => {
          loading = null;
          reject(new Error('Could not load EPUB writer'));
        };
        document.head.appendChild(script);
      });
    }
    return loading;
  }

  async function readPackage(file) {
    const archive = window.BookDropArchive;
    const entries = await archive.listZipEntries(file);
    async function xml(path) {
      const entry = entries.find((e) => e.path === path);
      if (!entry) {
        throw new Error('Missing EPUB entry');
      }
      const data = await archive.extractZipEntry(file, entry, { maxBytes: 1024 * 1024 });
      const doc = new DOMParser().parseFromString(await data.text(), 'application/xml');
      if (doc.querySelector('parsererror')) {
        throw new Error('Invalid XML');
      }
      return doc;
    }
    const container = await xml('META-INF/container.xml');
    const path = container.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path');
    const doc = await xml(path);
    const metadata = doc.getElementsByTagNameNS('*', 'metadata')[0];
    if (!metadata) {
      throw new Error('Missing metadata');
    }
    return { doc, path, metadata };
  }

  async function open(file, button) {
    const session = { file, button };
    active = session;
    form.reset();
    save.disabled = true;
    reset.hidden = !edits.has(file);
    panel.hidden = true;
    dialog.querySelector('.zip-subtitle').textContent = file.name;
    message.textContent = 'Reading book details…';
    dialog.showModal();
    try {
      const book = await readPackage(edits.get(file) ?? file);
      if (active !== session) {
        return;
      }
      session.book = book;
      for (const input of fields) {
        const node = book.metadata.getElementsByTagNameNS(dc, input.name)[0];
        input.value = node?.textContent ?? '';
        input.dataset.initial = input.value;
      }
      panel.hidden = false;
      save.disabled = false;
      message.textContent =
        'Changes apply only to the copy you send. Google Books updates are skipped for edited books.';
      fields[0].focus();
    } catch {
      if (active === session) {
        message.textContent =
          'Could not read this EPUB’s metadata. You can still send the original file.';
      }
    }
  }

  dialog.addEventListener('close', () => {
    active = null;
  });
  document.getElementById('metadata-cancel').onclick = () => dialog.close();
  reset.onclick = () => {
    edits.delete(active.file);
    active.button.textContent = 'Edit metadata';
    dialog.close();
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!active?.book || save.disabled) {
      return;
    }
    const session = active;
    const { file, book, button } = session;
    const changed = fields.filter((input) => input.value !== input.dataset.initial);
    if (!changed.length) {
      dialog.close();
      return;
    }
    save.disabled = true;
    panel.disabled = true;
    message.textContent = 'Saving a copy…';
    try {
      const doc = book.doc.cloneNode(true);
      const metadata = doc.getElementsByTagNameNS('*', 'metadata')[0];
      for (const input of changed) {
        let node = metadata.getElementsByTagNameNS(dc, input.name)[0];
        if (!node) {
          node = doc.createElementNS(dc, `dc:${input.name}`);
          metadata.appendChild(node);
        }
        node.textContent = input.value.trim();
      }
      const writer = await loadWriter();
      const zip = await writer.loadAsync(edits.get(file) ?? file);
      zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
      zip.file(book.path, new XMLSerializer().serializeToString(doc), { createFolders: false });
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      if (active !== session) {
        return;
      }
      edits.set(file, new File([blob], file.name, { type: 'application/epub+zip' }));
      button.textContent = 'Metadata edited';
      dialog.close();
    } catch {
      if (active === session) {
        message.textContent =
          'Could not save the changes. Try again or cancel to keep the previous copy.';
      }
    } finally {
      if (active === session) {
        save.disabled = false;
        panel.disabled = false;
      }
    }
  };

  function render(files) {
    const list = document.getElementById('metadata-list');
    list.replaceChildren();
    for (const file of files.filter((f) => /\.epub$/i.test(f.name))) {
      const row = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = file.name;
      const button = document.createElement('button');
      button.className = 'btn-secondary';
      button.type = 'button';
      button.textContent = edits.has(file) ? 'Metadata edited' : 'Edit metadata';
      button.onclick = () => {
        panel.disabled = false;
        open(file, button);
      };
      row.append(name, button);
      list.append(row);
    }
  }
  return { render, edited: (file) => edits.get(file) };
})();
