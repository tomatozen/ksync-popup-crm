// 방문객이 QR을 찍고 보는 화면. 미국 현지 방문객 대상이라 영어다.
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const shell = (title, inner) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
:root{--bg:#f4f0e6;--card:#fbf9f3;--ink:#171614;--muted:#6f6a60;--line:#d9d2c3;--pink:#e83e9d;--lime:#d8ff4f}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 "Bricolage Grotesque",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:460px;margin:0 auto;padding:20px 16px 40px}
.top{display:flex;justify-content:space-between;align-items:center;font:500 12px "IBM Plex Mono",monospace;letter-spacing:.04em;color:var(--muted);margin-bottom:14px}
.top b{background:var(--ink);color:#fff;padding:5px 11px;border-radius:999px;font-weight:500}
.card{background:var(--card);border:1.5px solid var(--ink);border-radius:18px;box-shadow:5px 5px 0 var(--ink);padding:20px;overflow:hidden}
.img{width:100%;aspect-ratio:4/3;object-fit:contain;background:#fff;border-radius:12px;border:1px solid var(--line);margin-bottom:16px}
.brand{font:500 12px "IBM Plex Mono",monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
h1{font-size:30px;line-height:1.08;letter-spacing:-.02em;margin:4px 0 8px;text-wrap:balance}
.meta{font:14px "IBM Plex Mono",monospace;color:var(--muted)}
dl{margin:16px 0 0;border-top:1px solid var(--line)}dl div{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid var(--line);font-size:14px}
dt{flex:0 0 96px;font:500 11px/1.9 "IBM Plex Mono",monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}dd{margin:0}
.coupon{display:inline-block;background:var(--lime);padding:1px 8px;border-radius:6px;font:500 14px "IBM Plex Mono",monospace}
.btn{display:block;width:100%;text-align:center;text-decoration:none;padding:15px 16px;border-radius:13px;border:1.5px solid var(--ink);font:700 16px "Bricolage Grotesque",sans-serif;margin-top:10px;cursor:pointer;min-height:52px}
.btn.primary{background:var(--ink);color:#fff}.btn.ghost{background:transparent;color:var(--ink)}
h2{font-size:15px;margin:26px 0 10px}
.react{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.react button{font:500 14px "Bricolage Grotesque",sans-serif;padding:13px 6px;border-radius:12px;border:1.5px solid var(--ink);background:var(--card);color:var(--ink);cursor:pointer;min-height:52px}
.react button[aria-pressed=true]{background:var(--pink);border-color:var(--pink);color:#fff}
.thanks{font-size:14px;color:var(--muted);min-height:22px;margin:8px 0 0}
footer{margin-top:22px;font-size:12px;line-height:1.55;color:var(--muted)}
:focus-visible{outline:3px solid var(--pink);outline-offset:2px}
</style></head><body><main>${inner}</main></body></html>`;

export const notFoundPage = () => shell('K-SYNC', `<div class="top"><b>K-SYNC</b></div><div class="card"><h1>We couldn’t find that product.</h1><p class="meta">Ask our booth staff and we’ll pull it up for you.</p></div>`);

export function productPage(p, S) {
  const price = p.price_usd != null ? `$${Number(p.price_usd).toFixed(2).replace(/\.00$/, '')}` : '';
  const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  return shell(`${p.name} · ${p.brand_name}`, `
<div class="top"><b>K-SYNC</b><span>${esc(S.event_name || '')}</span></div>
<div class="card">
  ${p.image_url ? `<img class="img" src="${esc(p.image_url)}" alt="${esc(p.name)} package">` : ''}
  <div class="brand">${esc(p.brand_name)}</div>
  <h1>${esc(p.name)}</h1>
  <div class="meta">${[p.volume, price].filter(Boolean).map(esc).join(' · ')}</div>
  <dl>
    ${row('Key', esc(p.key_ingredients))}
    ${row('At the booth', p.shelf_cell ? `Shelf cell ${esc(p.shelf_cell)}` : '')}
    ${row('Pop-up code', p.coupon_code ? `<span class="coupon">${esc(p.coupon_code)}</span> at the official store` : '')}
  </dl>
  ${p.official_url ? `<a class="btn primary" href="/go/${esc(p.code)}/official" rel="noopener">Shop the official store</a>` : ''}
  ${p.amazon_url ? `<a class="btn ghost" href="/go/${esc(p.code)}/amazon" rel="noopener">Find it on Amazon</a>` : ''}
  ${!p.official_url && !p.amazon_url ? `<p class="meta" style="margin-top:16px">Ask our booth staff where to buy this one.</p>` : ''}
  <h2>How does this one sound?</h2>
  <div class="react" role="group" aria-label="Your reaction">
    <button type="button" data-v="want" aria-pressed="false">Want to try</button>
    <button type="button" data-v="later" aria-pressed="false">Maybe later</button>
    <button type="button" data-v="no" aria-pressed="false">Not for me</button>
  </div>
  <p class="thanks" role="status"></p>
</div>
<footer>We count taps on this page anonymously to tell brands what visitors liked. No name, photo or contact details are stored. K-SYNC’s skin read is cosmetic guidance, not a medical diagnosis.</footer>
<script>
document.querySelectorAll('.react button').forEach(function (b) {
  b.addEventListener('click', function () {
    document.querySelectorAll('.react button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    var note = document.querySelector('.thanks');
    fetch('/v/reaction', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: ${JSON.stringify(p.code)}, value: b.dataset.v }) })
      .then(function (r) { note.textContent = r.ok ? 'Thanks — noted.' : 'That didn’t save. Please tap again.'; })
      .catch(function () { note.textContent = 'That didn’t save. Please tap again.'; });
  });
});
</script>`);
}
