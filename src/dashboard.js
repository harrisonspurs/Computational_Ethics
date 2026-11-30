// the ending screen
import { buildResponses, SOURCES } from './inference.js';
import { route, measures } from './dataEvents.js';

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fmtDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = (d) => d.toTimeString().slice(0, 5);
const sup = (ids = []) => ids.length ? `<sup>${ids.map((i) => `<a href="#ref-${i}">${i}</a>`).join(',')}</sup>` : '';
const CONF = { low: '0.2 – 0.4', medium: '0.5 – 0.7', high: '0.9 +' };

const EVENT_LABEL = {
    cctv_first_seen: (e) => `Entered the view of: ${e.camera}`,
    coffee_bought: (e) => `Café: ${e.drink.name}, paid by ${e.method}`,
    wifi_joined: () => 'Joined CAFE-FREE-WIFI',
    wifi_declined: () => 'Declined the guest Wi-Fi',
    fr_scanned: (e) => `Store entrance: facial recognition scan (${e.matched ? 'MATCH' : 'no match'})`,
    store_purchase: (e) => `Store: ${e.item}, paid by ${e.method === 'loyalty' ? 'Clubcard + contactless' : e.method}`,
    atm_used: (e) => `Cash machine: £${e.amount} withdrawn`,
    footfall_counted: () => 'Bus shelter: phone counted by footfall sensor',
    ad_shown: (e) => `Digital screen changed (${e.id})`,
    walk_ended: () => 'Subject Access Requests sent'
};

function drawMap(canvas, cctvs) {
    const S = 5, DPR = 2;
    const x0 = -18, x1 = 18, z0 = -56, z1 = 33;
    canvas.width = (x1 - x0) * S * DPR;
    canvas.height = (z1 - z0) * S * DPR;
    // keep the map a sensible size
    Object.assign(canvas.style, { display: 'block', width: 'auto', height: 'auto', maxWidth: '100%', maxHeight: 'min(520px, 60vh)', aspectRatio: `${x1 - x0} / ${z1 - z0}`, margin: '0 auto', position: 'static' });
    const ctx = canvas.getContext('2d');
    ctx.scale(DPR, DPR);
    const X = (x) => (x - x0) * S;
    const Z = (z) => (z - z0) * S;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width / DPR, canvas.height / DPR);
    // buildings
    ctx.fillStyle = '#e6e3dc';
    ctx.fillRect(X(-18), Z(-54), 12 * S, 85 * S);
    ctx.fillRect(X(6), Z(-54), 12 * S, 85 * S);
    ctx.fillStyle = '#d5d1c8';
    ctx.fillRect(X(-16), Z(-6), 10 * S, 12 * S);  // café
    ctx.fillRect(X(6), Z(-5), 10 * S, 10 * S);  // store
    ctx.fillStyle = '#555'; ctx.font = '10px Arial';
    ctx.fillText('CAFÉ', X(-14.5), Z(0.5)); ctx.fillText('STORE', X(7.5), Z(0.5));
    ctx.fillStyle = '#e6e3dc';
    for (let z = 22; z > -48; z -= 7) ctx.fillRect(X(-1), Z(z - 1), 2 * S, 2 * S);
    // camera zones
    cctvs.forEach((c) => {
        const seen = measures.cctv_by_camera[c.name] || 0;
        const dir = Math.atan2(c.home.x - c.pos.x, c.home.z - c.pos.z);
        ctx.fillStyle = seen > 0 ? 'rgba(180,40,40,0.18)' : 'rgba(0,0,0,0.05)';
        ctx.strokeStyle = seen > 0 ? 'rgba(180,40,40,0.6)' : 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(X(c.pos.x), Z(c.pos.z));
        for (let a = dir - c.sweep - c.cone; a <= dir + c.sweep + c.cone; a += 0.05) ctx.lineTo(X(c.pos.x + Math.sin(a) * c.range), Z(c.pos.z + Math.cos(a) * c.range));
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = seen > 0 ? '#b42828' : '#333';
        ctx.beginPath(); ctx.arc(X(c.pos.x), Z(c.pos.z), 3, 0, Math.PI * 2); ctx.fill();
    });
    // route
    if (route.length > 1) {
        ctx.strokeStyle = '#222'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.beginPath();
        route.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Z(p.z)) : ctx.moveTo(X(p.x), Z(p.z))));
        ctx.stroke(); ctx.setLineDash([]);
        const s = route[0], l = route[route.length - 1];
        ctx.fillStyle = '#222'; ctx.font = '9px Arial';
        ctx.fillText('start', X(s.x) + 5, Z(s.z) + 3); ctx.fillText('end', X(l.x) + 5, Z(l.z) + 3);
    }
}

export function showDashboard(root, cctvs) {
    const { responses, cost, events } = buildResponses();
    const sent = new Date();
    const due = new Date(sent); due.setMonth(due.getMonth() + 1);
    const yourRef = `SAR/${sent.getFullYear()}/${String(Math.floor(Math.random() * 9000) + 1000)}`;
    const used = new Set();
    const collect = (ids = []) => { ids.forEach((i) => used.add(i)); return sup(ids); };
    const row = (label, html) => `<tr><th>${esc(label)}</th><td>${html}</td></tr>`;

    const letter = (r, n) => {
        if (r.held === false) return `
            <section class="page letter">
                <div class="lh"><div><b>${esc(r.org)}</b><br>${esc(r.dept)}</div><div class="refs">Our ref: ${esc(r.org.slice(0, 3).toUpperCase())}-${String(1800 + n * 37)}<br>Your ref: ${yourRef}<br>${fmtDate(due)}</div></div>
                <p>Dear Sir / Madam,</p>
                <p><b>Re: your request for access to personal data</b></p>
                <p>${esc(r.why)}</p>
                <p>Yours faithfully,<br>${esc(r.dept)}</p>
            </section>`;
        const rows = [];
        rows.push(row('1. Purposes of processing', r.org === 'City Council' ? 'Prevention and detection of crime; public safety.' : 'Provision of services; security; analytics; marketing (where you have an account); compliance with legal obligations.'));
        rows.push(row('2. Categories of personal data we hold', `<table class="inner">${r.data.map((d) => `<tr><td>${esc(d.label)}</td><td>${esc(d.value)}${collect(d.cite)}</td></tr>`).join('')}</table>`));
        rows.push(row('3. Recipients', r.recipients.length ? `<table class="inner">${r.recipients.map((x) => `<tr><td>${esc(x.who)}</td><td>${esc(x.what)}${collect(x.cite)}</td></tr>`).join('')}</table>` : 'Not shared outside the organisation.'));
        rows.push(row('4. Retention period', `<ul>${r.retention.map((t) => typeof t === 'string' ? `<li>${esc(t)}</li>` : `<li>${esc(t.text)}${collect(t.cite)}</li>`).join('')}</ul>`));
        rows.push(row('5. Source of the data', `<ul>${r.sources.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`));
        rows.push(row('6. Automated decision-making and profiling', r.profiling.length
            ? `<p class="small">Article 15(1)(h) requires "meaningful information about the logic involved". The following profile attributes have been derived automatically:</p>
               <table class="inner prof">${r.profiling.map((p) => `<tr><td><b>${esc(p.claim)}</b><br><span class="small">Confidence score ${CONF[p.confidence]} (${p.confidence})</span></td><td>${esc(p.logic)}${collect(p.cite)}${p.note ? `<br><span class="small"><i>Simulation note: ${esc(p.note)}</i></span>` : ''}</td></tr>`).join('')}</table>`
            : 'No automated decision-making or profiling is carried out using your data.'));
        return `
            <section class="page letter">
                <div class="lh"><div><b>${esc(r.org)}</b><br>${esc(r.dept)}</div><div class="refs">Our ref: ${esc(r.org.replace(/[^A-Z]/g, '').slice(0, 3) || 'DSR')}-${String(1800 + n * 37)}<br>Your ref: ${yourRef}<br>${fmtDate(due)}</div></div>
                <p>Dear Sir / Madam,</p>
                <p><b>Re: your request for access to personal data (UK GDPR, Article 15)</b></p>
                <p>${esc(r.intro)} Our response is set out below in the form required by Article 15(1).</p>
                <table class="art15">${rows.join('')}</table>
                <p class="small">You have the right to request rectification or erasure of this data, to object to profiling, and to complain to the Information Commissioner's Office if you are dissatisfied with this response.${collect([SOURCES.ico_sar.id])}</p>
                <p>Yours faithfully,<br>${esc(r.dept)}</p>
            </section>`;
    };

    const held = responses.filter((r) => r.held !== false);
    const nRecords = held.reduce((a, r) => a + r.data.length, 0);
    const guesses = held.flatMap((r) => (r.profiling || []).map((g) => ({ ...g, org: r.org })));
    const camSecs = Math.round(Object.values(measures.cctv_by_camera).reduce((a, b) => a + b, 0));
    const camsSeen = cctvs.filter((c) => (measures.cctv_by_camera[c.name] || 0) > 0).length;
    const METER = { low: 30, medium: 60, high: 95 };
    const timeline = events.filter((e) => EVENT_LABEL[e.type]);

    const guessCard = (g) => `
        <details class="guess">
            <summary>
                <span class="g-org">${esc(g.org)}</span>
                <span class="g-claim">${esc(g.you || g.claim)}</span>
                <span class="g-meter"><i style="width:${METER[g.confidence]}%"></i></span>
                <span class="g-conf">${esc(g.confidence)} confidence <b class="g-how">How do they know?</b></span>
            </summary>
            <p>${esc(g.why || g.logic)}${collect(g.cite)}</p>
            ${g.note ? `<p class="g-note">Simulation note: ${esc(g.note)}</p>` : ''}
        </details>`;

    const envelope = (r, n) => `
        <details class="env${r.held === false ? ' none' : ''}">
            <summary>
                <span class="e-org">${esc(r.org)}</span>
                <span class="e-count">${r.held === false ? 'Says it holds nothing' : `${r.data.length} record${r.data.length === 1 ? '' : 's'}${r.profiling && r.profiling.length ? ` · ${r.profiling.length} guess${r.profiling.length === 1 ? '' : 'es'}` : ''}`}</span>
                <span class="e-open">Open letter</span>
            </summary>
            ${letter(r, n)}
        </details>`;

    root.innerHTML = `<div class="sar v2">
        <header class="hero">
            <div class="kicker">Subject Access Request · ${fmtDate(sent)}</div>
            <h1>What the High Street holds on you</h1>
            <p class="lede">At the end of your walk you asked every organisation for a copy of your data, as UK GDPR lets anyone do.${collect([SOURCES.ico_sar.id])} This is what came back.</p>
            <div class="stats">
                <div><b>${held.length}</b><span>organisations recorded you</span></div>
                <div><b>${nRecords}</b><span>records about one short walk</span></div>
                <div><b>${guesses.length}</b><span>guesses made about who you are</span></div>
                <div><b>${camSecs}s</b><span>on camera, by ${camsSeen} camera${camsSeen === 1 ? '' : 's'}</span></div>
            </div>
            <div class="scroll-cue">Scroll</div>
        </header>

        ${guesses.length ? `<section class="block">
            <h2>What they think they know</h2>
            <p class="sub">Nobody asked you any of this. Each organisation worked it out from what you did on the street. Click a card to see how.</p>
            <div class="guesses">${guesses.map(guessCard).join('')}</div>
        </section>` : ''}

        <section class="block">
            <h2>Your walk, as they saw it</h2>
            <p class="sub">Shaded areas are what each camera covers. Red ones recorded you.</p>
            <div class="day">
                <div class="mapwrap"><canvas id="routeMap"></canvas>
                    <div class="key"><span><i class="k-seen"></i>Recorded you</span><span><i class="k-cam"></i>Did not</span><span><i class="k-route"></i>Your route</span></div></div>
                <ol class="tl">
                    ${timeline.map((e) => `<li><time>${fmtTime(e.clock)}</time>${esc(EVENT_LABEL[e.type](e))}</li>`).join('') || '<li>No events recorded.</li>'}
                </ol>
            </div>
            <p class="small">Every line is a record kept by at least one organisation. None of them told you at the time.</p>
        </section>

        <section class="block">
            <h2>The replies</h2>
            <p class="sub">Each organisation has to answer within a month, in the form Article 15 requires. Open one to read the full letter.</p>
            <div class="envelopes">${responses.map(envelope).join('')}</div>
        </section>

        <section class="block">
            <h2>What it cost you</h2>
            <p class="sub">The price of privacy is not paid equally. The same walk costs more for someone without a bank card or a smartphone, and the people most often misidentified are those already treated with suspicion.</p>
            <div class="receipt">
                <div class="r-head">HIGH STREET<br><span>receipt · ${fmtDate(sent)} ${fmtTime(sent)}</span></div>
                ${cost.map((c) => `<div class="r-line"><span>${esc(c.choice)}</span><b>${esc(c.price)}</b></div><div class="r-note">${esc(c.note)}</div>`).join('')}
                <div class="r-total"><span>TOTAL</span><b>Your data</b></div>
                <div class="r-foot">Paid in full. No refunds.<br>You can ask for a copy at any time.</div>
            </div>
            <h3>What would help</h3>
            <ul class="help">
                <li><b>Collect less.</b> A coffee does not need a phone number.</li>
                <li><b>Privacy at the same price.</b> Cash, no-account and no-camera options should not cost more.</li>
                <li><b>A human before consequences.</b> No one should be stopped or banned on a similarity score alone.</li>
                <li><b>Use your rights.</b> Anyone can send a request like this, for free, to any organisation.${collect([SOURCES.ico_sar.id])}</li>
            </ul>
        </section>

        <footer class="block foot">
            <details class="refs-box" id="refsBox"><summary>References (${used.size})</summary>
                <ol class="references">
                    ${Object.values(SOURCES).filter((s) => used.has(s.id)).sort((a, b) => a.id - b.id).map((s) => `<li id="ref-${s.id}">${esc(s.text)} <a href="${s.url}" target="_blank" rel="noopener">${s.url.replace(/^https?:\/\//, '')}</a></li>`).join('')}
                </ol>
            </details>
            <p class="small">Generated inside your browser from the choices you made. Nothing was uploaded or stored; closing the tab erases it. The organisations are fictional; the practices, cases and figures cited are real.</p>
            <p class="small">Model assets: Poly Haven (polyhaven.com), Quaternius (Downtown City MegaKit), Kenney (Furniture Kit, Food Kit), all CC0.
                "supermarket" by Pasha (sketchfab.com/Pasha.) and "ATM" by AspectStudios (sketchfab.com/AspectStudio), both CC BY 4.0 (creativecommons.org/licenses/by/4.0); the supermarket's signage and posters were replaced and its front wall removed.
                Characters and animations: Adobe Mixamo (mixamo.com).</p>
            <button id="walkAgain">Walk again</button>
        </footer>
    </div>`;
    // open references when a citation is clicked
    root.querySelectorAll('sup a').forEach((a) => a.addEventListener('click', () => { root.querySelector('#refsBox').open = true; }));
    root.style.display = 'block';
    drawMap(root.querySelector('#routeMap'), cctvs);
    root.querySelector('#walkAgain').addEventListener('click', () => location.reload());
    root.scrollTop = 0;
}
