(() => {
  const MAX_PEOPLE = 10;
  const MAX_BYTES = 5 * 1024 * 1024;
  const $ = (id) => document.getElementById(id);
  const entriesBox = $('entries');

  const cleanText = (v) => String(v || '').replace(/\s+/g, ' ').trim();
  const validName = (n) => n.length >= 3 && n.length <= 80 && /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(n);
  function normalizeMobile(v) {
    let s = String(v || '').replace(/[\s\-()]/g, '');
    if (s.startsWith('00')) s = '+' + s.slice(2);
    if (/^03\d{9}$/.test(s)) s = '+92' + s.slice(1);
    else if (/^3\d{9}$/.test(s)) s = '+92' + s;
    else if (/^\d{10,15}$/.test(s)) s = '+' + s;
    return /^\+\d{10,15}$/.test(s) ? s : null;
  }

  const showErr = (m) => { $('formError').textContent = m; $('formError').hidden = false; window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const clrErr = () => { $('formError').hidden = true; };

  function el(tag, props = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    n.append(...children);
    return n;
  }

  function renumber() {
    const total = entriesBox.children.length;
    [...entriesBox.children].forEach((n, i) => {
      n.querySelector('.entry-title').textContent = `Shakhs ${i + 1}`;
      n.querySelector('.entry-remove').hidden = total === 1;
    });
  }

  function entryNode() {
    const node = el('div', { class: 'entry' },
      el('div', { class: 'entry-head' },
        el('h3', { class: 'entry-title' }, ''),
        el('button', { class: 'btn btn-small entry-remove', type: 'button' }, 'Remove')),
      el('div', { class: 'entry-grid' },
        el('div', { class: 'field' }, el('label', {}, 'Full name · پورا نام'),
          el('input', { class: 'f-name', maxlength: '80', autocomplete: 'off', placeholder: 'Pass par ye naam aaye ga' })),
        el('div', { class: 'field' }, el('label', {}, 'Mobile number (WhatsApp) · موبائل'),
          el('input', { class: 'f-mobile', inputmode: 'tel', autocomplete: 'off', placeholder: '03001234567' })),
        el('div', { class: 'field' }, el('label', {}, 'City / Village · شہر یا گاؤں'),
          el('input', { class: 'f-city', maxlength: '80', autocomplete: 'off', placeholder: 'e.g. Mandi Bahauddin' })),
        el('div', { class: 'field' }, el('label', {}, 'Photograph · تصویر'),
          el('input', { class: 'f-photo', type: 'file', accept: 'image/jpeg,image/png,image/webp' }))),
      el('div', { class: 'photo-preview small-preview f-preview' }, el('span', {}, 'Photo preview'))
    );
    node.querySelector('.entry-remove').addEventListener('click', () => {
      if (entriesBox.children.length === 1) return;
      node.remove();
      renumber();
    });
    node.querySelector('.f-photo').addEventListener('change', (e) => {
      clrErr();
      const f = e.target.files[0];
      const prev = node.querySelector('.f-preview');
      if (!f) return prev.replaceChildren(el('span', {}, 'Photo preview'));
      if (f.size > MAX_BYTES) {
        showErr('Photo 5 MB se choti honi chahiye.');
        e.target.value = '';
        return;
      }
      prev.replaceChildren(el('img', { src: URL.createObjectURL(f), alt: 'Photo preview' }));
    });
    return node;
  }

  function addEntry() {
    if (entriesBox.children.length >= MAX_PEOPLE) return showErr(`Ek baar mein zyada se zyada ${MAX_PEOPLE} log register ho sakte hain.`);
    entriesBox.append(entryNode());
    renumber();
  }

  $('addBtn').addEventListener('click', () => { clrErr(); addEntry(); });
  addEntry();

  $('regForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    clrErr();
    if (!$('consent').checked) return showErr('Consent box tick karein.');

    const nodes = [...entriesBox.children];
    const seen = new Set();
    const people = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const label = `Shakhs ${i + 1}: `;
      const name = cleanText(n.querySelector('.f-name').value);
      const city = cleanText(n.querySelector('.f-city').value);
      const mobile = normalizeMobile(n.querySelector('.f-mobile').value);
      const file = n.querySelector('.f-photo').files[0];
      if (!validName(name)) return showErr(label + 'naam sirf letters mein likhein (3 se 80 characters).');
      if (city.length < 2) return showErr(label + 'city ya village likhein.');
      if (!mobile) return showErr(label + 'sahi mobile number likhein, jaise 03001234567.');
      if (seen.has(mobile)) return showErr(label + 'ye mobile number form mein repeat hua hai.');
      if (!file) return showErr(label + 'photo upload karein.');
      seen.add(mobile);
      people.push({ name, city, mobile, file });
    }

    const btn = $('submitBtn');
    btn.disabled = true;
    btn.textContent = 'Passes ban rahe hain…';
    const made = [];
    try {
      for (const p of people) {
        const fd = new FormData();
        fd.set('full_name', p.name);
        fd.set('mobile', p.mobile);
        fd.set('city', p.city);
        fd.set('photo', p.file);
        fd.set('consent', 'true');
        const res = await fetch('/api/register', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${p.name}: ${data.error || 'registration nahi ho saki.'}`);
        made.push({ ...data, name: p.name, mobile: p.mobile });
      }
      showResults(made);
    } catch (err) {
      if (made.length) showResults(made);
      showErr(err.message + (made.length ? ` (${made.length} pass pehle ban chuke hain.)` : ''));
    } finally {
      btn.disabled = false;
      btn.textContent = 'Passes banayein';
    }
  });

  function showResults(list) {
    const box = $('resultList');
    box.replaceChildren();
    for (const r of list) {
      const jpg = r.pass_url.replace(/\.png$/, '.jpg');
      box.append(el('div', { class: 'pass-item card' },
        el('p', { class: 'eyebrow' }, r.serial),
        el('h3', {}, r.name),
        el('img', { class: 'pass-img', src: r.pass_url, alt: 'Pass ' + r.serial, draggable: 'false' }),
        el('div', { class: 'actions' },
          el('a', { class: 'btn btn-primary', href: r.pass_url, download: `${r.serial}.png` }, 'PNG Download'),
          el('a', { class: 'btn', href: jpg, download: `${r.serial}.jpg` }, 'JPG Download'),
          el('a', { class: 'btn', href: 'https://wa.me/?text=' + encodeURIComponent(`Mera pass PUNJAB WASEB Lohri Mela 2027 · Registration ${r.serial}. Verify: ${r.verify_url}`), target: '_blank', rel: 'noopener' }, 'WhatsApp'))));
    }
    $('registerView').hidden = true;
    $('results').hidden = false;
    window.scrollTo(0, 0);
  }

  $('againBtn').addEventListener('click', () => window.location.reload());
})();
