(() => {
const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const P = window.PRODUCTOS, T = window.TIENDA, por = (id) => P.find((p) => p.id === id);
const cop = (n) => '$' + n.toLocaleString('es-CO'), baja = (p) => Math.round((1 - p.precio / p.antes) * 100);
const img = (p, alt = '') => `<img src="img/${p.id}.webp" alt="${alt}" loading="lazy" width="900" height="900">`;
const precio = (p) => `<p class="precio">${cop(p.precio)}<s>${cop(p.antes)}</s></p>`;
const estrellas = (p) => `<p class="estrellas"><i style="--p:${p.nota * 20}%" aria-hidden="true">★★★★★</i> ${String(p.nota).replace('.', ',')} (${p.op})</p>`;
const wa = (t) => `https://wa.me/${T.whatsapp}?text=${encodeURIComponent(t)}`;
$$('[data-wa]').forEach((a) => { a.href = wa(a.dataset.wa); a.target = '_blank'; a.rel = 'noopener'; });

// Lanzamientos
let n = 0, reloj;
const ver = (i) => { n = i; $$('.lamina').forEach((l, k) => l.classList.toggle('activa', k === i)); $$('.control [data-l]').forEach((b, k) => (k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'))); $('.control').classList.toggle('claro', !i); };
const andar = (si) => { clearInterval(reloj); if (si) reloj = setInterval(() => ver((n + 1) % 3), 6000); $('#pausa').classList.toggle('parado', !si); $('#pausa').ariaLabel = si ? 'Pausar' : 'Reproducir'; };
$$('.control [data-l]').forEach((b) => (b.onclick = () => { ver(+b.dataset.l); andar(false); }));
$('#pausa').onclick = () => andar($('#pausa').classList.contains('parado'));
ver(0); andar(!matchMedia('(prefers-reduced-motion: reduce)').matches);

// Vitrinas
const frases = ['Brillo de vitrina', 'Lista en diez minutos', 'Pelo con cuerpo', 'Piel fresca', 'Uñas de portada'].map((f) => `<span>${f}</span><i></i>`).join('');
$('#pista').innerHTML = frases + `<div aria-hidden="true" style="display:contents">${frases.repeat(5)}</div>`;
const tarjeta = (p) => `<article class="prenda ${p.nuevo ? 'nuevo' : ''}"><button class="foto" data-ver="${p.id}" aria-label="Ver ${p.nombre}"><span class="sello">−${baja(p)} %</span>${img(p)}<span class="oferta" aria-hidden="true"><b>${`${p.nuevo ? 'Recién salido' : `Oferta ${baja(p)} % menos`} &nbsp;•&nbsp; `.repeat(10)}</b></span></button><h3>${p.nombre}</h3>${estrellas(p)}${precio(p)}<button class="boton" data-mas="${p.id}">Añadir a la bolsa</button></article>`;
$('#duo').innerHTML = P.filter((p) => p.nuevo).map((p) => `<article><button class="foto" data-ver="${p.id}" aria-label="Ver ${p.nombre}"><span class="sello">Nuevo</span>${img(p)}</button><div class="pie"><div><h3>${p.nombre}</h3>${precio(p)}</div><button class="boton" data-ver="${p.id}">Lo quiero</button></div></article>`).join('');
$('#riel-fav').innerHTML = [...P].sort((a, b) => b.op - a.op).slice(0, 8).map(tarjeta).join('');
$$('.flecha').forEach((f) => (f.onclick = () => $('#riel-fav').scrollBy({ left: (f.classList.contains('der') ? 1 : -1) * $('#riel-fav').clientWidth * .75, behavior: 'smooth' })));
$('#riel-looks').innerHTML = [['soplo', 'Mujer en el baño mostrando el cepillo Soplo'], ['luna', 'Mujer pintándose los labios frente al espejo Luna'], ['destello', 'Mujer mostrando sus uñas rosadas junto a la lámpara Destello'], ['hielito', 'Mujer riendo mientras usa el rodillo Hielito']]
  .map(([id, alt], i) => `<article><img src="img/look-${i + 1}.webp" alt="${alt}" loading="lazy"><button data-ver="${id}">${img(por(id))}<span>${por(id).nombre}<span class="precio">${cop(por(id).precio)}</span></span></button></article>`).join('');

// Catálogo
const CATS = ['Todo', 'Cabello', 'Rostro', 'Cuerpo', 'Uñas'], plano = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let cat = 'Cabello', todas = false;
function pintar() {
  const q = plano($('#q').value.trim()), l = P.filter((p) => (q ? plano(p.nombre + p.cat + p.desc).includes(q) : cat === 'Todo' || p.cat === cat));
  const corta = cat === 'Todo' && !q && !todas;
  $('#rejilla').innerHTML = (corta ? l.slice(0, 8) : l).map(tarjeta).join('') || '<p class="vacio">No encontramos eso. Prueba con «plancha», «uñas» o «rostro».</p>';
  $('#mas').style.display = q || (cat === 'Todo' && todas) ? 'none' : '';
  $('#tabs').innerHTML = CATS.map((c) => `<button data-cat="${c}" aria-pressed="${!q && c === cat}">${c}</button>`).join('');
}
$('#q').oninput = pintar; $('#mas').onclick = () => { cat = 'Todo'; todas = true; pintar(); };
$('#ir-buscar').onclick = () => { $('#catalogo').scrollIntoView(); $('#q').focus({ preventScroll: true }); };
const menu = (si) => { $('#menu').classList.toggle('abierto', si); $('#abrir-menu').ariaExpanded = si; };
$('#abrir-menu').onclick = () => menu(!$('#menu').classList.contains('abierto')); $('#menu').onclick = () => menu(false);
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-cat]'), v = e.target.closest('[data-ver]'), m = e.target.closest('[data-mas]');
  if (c) { cat = c.dataset.cat; todas = cat === 'Todo'; $('#q').value = ''; pintar(); if (c.tagName === 'BUTTON') $(`#tabs [data-cat="${cat}"]`).focus({ preventScroll: true }); }
  if (v) { const p = por(v.dataset.ver); $('#ficha-c').innerHTML = `<div class="f">${img(p, p.nombre)}<div><h2 id="f-n">${p.nombre}</h2>${estrellas(p)}${precio(p)}<p>${p.desc}</p><ul>${p.puntos.map((x) => `<li>${x}</li>`).join('')}</ul><button class="boton" data-mas="${p.id}">Añadir a la bolsa</button></div></div>`; $('#ficha').showModal(); }
  if (m) { $('#ficha').close(); bolsa[m.dataset.mas] = (bolsa[m.dataset.mas] || 0) + 1; pintarBolsa(); $('#bolsa').showModal(); }
});

// Bolsa
let bolsa = {}; try { bolsa = JSON.parse(localStorage.getItem('melao-bolsa')) || {}; } catch { /* sin almacenamiento */ }
function pintarBolsa() {
  try { localStorage.setItem('melao-bolsa', JSON.stringify(bolsa)); } catch { /* sin almacenamiento */ }
  const l = Object.entries(bolsa).filter(([id]) => por(id)).map(([id, k]) => ({ p: por(id), k })), u = l.reduce((a, i) => a + i.k, 0), total = l.reduce((a, i) => a + i.k * i.p.precio, 0), falta = T.envioGratisDesde - total;
  $('#cuenta').textContent = u; $('#abrir-bolsa').ariaLabel = `Abrir la bolsa, ${u} productos`;
  if (!u) return void ($('#bolsa-c').innerHTML = '<p style="margin-bottom:18px">Está vacía. Empieza por algo que te haga ilusión.</p><a class="boton" href="#catalogo">Ver productos</a>');
  const texto = ['Hola, melao. Quiero pedir:', ...l.map((i) => `• ${i.k} × ${i.p.nombre} (${cop(i.k * i.p.precio)})`), `Total: ${cop(total)}${falta > 0 ? ' + envío' : ', envío gratis'}`].join('\n');
  $('#bolsa-c').innerHTML = `<p>${falta > 0 ? `Te faltan <strong>${cop(falta)}</strong> para el envío gratis.` : '<strong>Tu envío es gratis.</strong>'}</p><div class="avance"><i style="width:${Math.min(100, total / T.envioGratisDesde * 100)}%"></i></div>`
    + l.map(({ p, k }) => `<div class="item">${img(p)}<div><h3>${p.nombre}</h3><div class="cant"><button data-k="${p.id}" data-d="-1" aria-label="Quitar uno">−</button>${k}<button data-k="${p.id}" data-d="1" aria-label="Agregar otro">+</button></div></div><span>${cop(p.precio * k)}</span></div>`).join('')
    + `<div class="suma"><span>Envío</span><span>${falta > 0 ? 'Según tu ciudad' : 'Gratis'}</span><b>Total</b><b>${cop(total)}</b></div><a class="boton" target="_blank" rel="noopener" href="${wa(texto)}">Pedir por WhatsApp</a>`;
}
$('#abrir-bolsa').onclick = () => $('#bolsa').showModal();
$('#bolsa-c').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { const { k, d } = b.dataset; bolsa[k] += +d; if (!bolsa[k]) delete bolsa[k]; pintarBolsa(); $(`[data-k="${k}"][data-d="${d}"]`)?.focus(); } else if (e.target.closest('[href="#catalogo"]')) $('#bolsa').close(); };
$$('dialog').forEach((d) => (d.onclick = (e) => { const r = d.getBoundingClientRect(); if (e.target.classList.contains('cerrar') || (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom))) d.close(); }));
pintar(); pintarBolsa();
})();
