(async () => {
  const token = location.pathname.split('/').filter(Boolean).pop() || '';
  const show = (id) => {
    for (const x of ['loading', 'result', 'notFound']) document.getElementById(x).hidden = x !== id;
  };

  try {
    const res = await fetch(`/api/verify/${encodeURIComponent(token)}`);
    if (!res.ok) return show('notFound');
    const d = await res.json();

    const badge = document.getElementById('statusBadge');
    badge.textContent = d.valid ? '✓ Genuine registration' : 'Registration revoked';
    badge.className = `badge-big ${d.valid ? 'ok' : 'bad'}`;
    document.getElementById('verifyPhoto').src = d.photo_url;
    document.getElementById('vSerial').textContent = d.serial;
    document.getElementById('vName').textContent = d.full_name;
    document.getElementById('vDate').textContent = d.registered_on;
    show('result');
  } catch {
    show('notFound');
  }
})();
