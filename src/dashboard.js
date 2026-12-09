// the ending screen: the replies to your data requests, a map of your walk and the "receipt"
import { buildResponses, SOURCES } from './inference.js';
import { route, measures } from './dataEvents.js';

// ---------- helpers ----------

// stop text being read as HTML
function esc(text) {
    const replacements = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
    return String(text).replace(/[&<>]/g, (char) => replacements[char]);
}

function fmtDate(date) {
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function fmtTime(date) {
    return date.toTimeString().slice(0, 5);
}

// little reference numbers like [1,3]
function sup(ids = []) {
    if (!ids.length) return '';
    const links = ids.map((id) => `<a href="#ref-${id}">${id}</a>`);
    return `<sup>${links.join(',')}</sup>`;
}

const CONFIDENCE_SCORE = { low: '0.2 – 0.4', medium: '0.5 – 0.7', high: '0.9 +' };
const CONFIDENCE_BAR = { low: 30, medium: 60, high: 95 };  // bar width in %

// how each event is written in the timeline
const EVENT_LABEL = {
    cctv_first_seen: (e) => `Entered the view of: ${e.camera}`,
    coffee_bought: (e) => `Café: ${e.drink.name}, paid by ${e.method}`,
    wifi_joined: () => 'Joined CAFE-FREE-WIFI',
    wifi_declined: () => 'Declined the guest Wi-Fi',
    fr_scanned: (e) => `Store entrance: facial recognition scan (${e.matched ? 'MATCH' : 'no match'})`,
    store_purchase: (e) => `Store: ${e.item}, paid by ${e.method === 'loyalty' ? 'Rewards card + contactless' : e.method}`,
    atm_used: (e) => `Cash machine: £${e.amount} withdrawn`,
    footfall_counted: () => 'Bus shelter: phone counted by footfall sensor',
    ad_shown: (e) => `Digital screen changed (${e.id})`,
    walk_ended: () => 'Subject Access Requests sent'
};

// ---------- the map ----------

// top-down map of the street with camera zones and your route
function drawMap(canvas, cctvs) {
    const SCALE = 5;  // pixels per metre
    const SHARPNESS = 2;  // draw at double size so it isn't blurry
    const minX = -18, maxX = 18, minZ = -56, maxZ = 33;

    canvas.width = (maxX - minX) * SCALE * SHARPNESS;
    canvas.height = (maxZ - minZ) * SCALE * SHARPNESS;
    // keep the map a sensible size on screen
    Object.assign(canvas.style, {
        display: 'block',
        width: 'auto',
        height: 'auto',
        maxWidth: '100%',
        maxHeight: 'min(520px, 60vh)',
        aspectRatio: `${maxX - minX} / ${maxZ - minZ}`,
        margin: '0 auto',
        position: 'static'
    });

    const ctx = canvas.getContext('2d');
    ctx.scale(SHARPNESS, SHARPNESS);
    // world position to map position
    const X = (x) => (x - minX) * SCALE;
    const Z = (z) => (z - minZ) * SCALE;

    // background
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width / SHARPNESS, canvas.height / SHARPNESS);

    // buildings either side
    ctx.fillStyle = '#e6e3dc';
    ctx.fillRect(X(-18), Z(-54), 12 * SCALE, 85 * SCALE);
    ctx.fillRect(X(6), Z(-54), 12 * SCALE, 85 * SCALE);

    // café and store a bit darker
    ctx.fillStyle = '#d5d1c8';
    ctx.fillRect(X(-16), Z(-6), 10 * SCALE, 12 * SCALE);
    ctx.fillRect(X(6), Z(-5), 10 * SCALE, 10 * SCALE);
    ctx.fillStyle = '#555';
    ctx.font = '10px Arial';
    ctx.fillText('CAFÉ', X(-14.5), Z(0.5));
    ctx.fillText('STORE', X(7.5), Z(0.5));

    // planters down the middle
    ctx.fillStyle = '#e6e3dc';
    for (let z = 22; z > -48; z -= 7) {
        ctx.fillRect(X(-1), Z(z - 1), 2 * SCALE, 2 * SCALE);
    }

    // camera zones, red if it filmed you
    for (const cam of cctvs) {
        const filmedYou = (measures.cctv_by_camera[cam.name] || 0) > 0;
        const facing = Math.atan2(cam.home.x - cam.pos.x, cam.home.z - cam.pos.z);

        ctx.fillStyle = filmedYou ? 'rgba(180,40,40,0.18)' : 'rgba(0,0,0,0.05)';
        ctx.strokeStyle = filmedYou ? 'rgba(180,40,40,0.6)' : 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1;

        // fan shape covering the whole sweep
        ctx.beginPath();
        ctx.moveTo(X(cam.pos.x), Z(cam.pos.z));
        const start = facing - cam.sweep - cam.cone;
        const end = facing + cam.sweep + cam.cone;
        for (let a = start; a <= end; a += 0.05) {
            ctx.lineTo(X(cam.pos.x + Math.sin(a) * cam.range), Z(cam.pos.z + Math.cos(a) * cam.range));
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // the camera itself
        ctx.fillStyle = filmedYou ? '#b42828' : '#333';
        ctx.beginPath();
        ctx.arc(X(cam.pos.x), Z(cam.pos.z), 3, 0, Math.PI * 2);
        ctx.fill();
    }

    // your route as a dotted line
    if (route.length > 1) {
        ctx.strokeStyle = '#222';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        route.forEach((point, i) => {
            if (i === 0) {
                ctx.moveTo(X(point.x), Z(point.z));
            } else {
                ctx.lineTo(X(point.x), Z(point.z));
            }
        });
        ctx.stroke();
        ctx.setLineDash([]);

        const first = route[0];
        const last = route[route.length - 1];
        ctx.fillStyle = '#222';
        ctx.font = '9px Arial';
        ctx.fillText('start', X(first.x) + 5, Z(first.z) + 3);
        ctx.fillText('end', X(last.x) + 5, Z(last.z) + 3);
    }
}

// ---------- the page ----------

export function showDashboard(root, cctvs) {
    const { responses, cost, events } = buildResponses();

    const sent = new Date();
    const due = new Date(sent);
    due.setMonth(due.getMonth() + 1);  // they have one month to reply
    const yourRef = `SAR/${sent.getFullYear()}/${String(Math.floor(Math.random() * 9000) + 1000)}`;

    // keep track of which references are used so only those are listed
    const usedRefs = new Set();
    function collect(ids = []) {
        ids.forEach((id) => usedRefs.add(id));
        return sup(ids);
    }

    function tableRow(label, html) {
        return `<tr><th>${esc(label)}</th><td>${html}</td></tr>`;
    }

    // a reply from an organisation that says it holds nothing
    function emptyLetter(r, n) {
        return `
            <section class="page letter">
                <div class="lh"><div><b>${esc(r.org)}</b><br>${esc(r.dept)}</div><div class="refs">Our ref: ${esc(r.org.slice(0, 3).toUpperCase())}-${String(1800 + n * 37)}<br>Your ref: ${yourRef}<br>${fmtDate(due)}</div></div>
                <p>Dear Sir / Madam,</p>
                <p><b>Re: your request for access to personal data</b></p>
                <p>${esc(r.why)}</p>
                <p>Yours faithfully,<br>${esc(r.dept)}</p>
            </section>`;
    }

    // a full reply, laid out under the headings Article 15 asks for
    function letter(r, n) {
        if (r.held === false) return emptyLetter(r, n);

        let purposes = 'Provision of services; security; analytics; marketing (where you have an account); compliance with legal obligations.';
        if (r.org === 'City Council') {
            purposes = 'Prevention and detection of crime; public safety.';
        }

        const dataRows = r.data.map((d) => `<tr><td>${esc(d.label)}</td><td>${esc(d.value)}${collect(d.cite)}</td></tr>`);

        let recipientsHtml = 'Not shared outside the organisation.';
        if (r.recipients.length) {
            const recipientRows = r.recipients.map((x) => `<tr><td>${esc(x.who)}</td><td>${esc(x.what)}${collect(x.cite)}</td></tr>`);
            recipientsHtml = `<table class="inner">${recipientRows.join('')}</table>`;
        }

        // retention can be plain text or text with a reference
        const retentionItems = r.retention.map((item) => {
            if (typeof item === 'string') return `<li>${esc(item)}</li>`;
            return `<li>${esc(item.text)}${collect(item.cite)}</li>`;
        });

        const sourceItems = r.sources.map((s) => `<li>${esc(s)}</li>`);

        let profilingHtml = 'No automated decision-making or profiling is carried out using your data.';
        if (r.profiling.length) {
            const profileRows = r.profiling.map((p) => {
                const note = p.note ? `<br><span class="small"><i>Simulation note: ${esc(p.note)}</i></span>` : '';
                return `<tr><td><b>${esc(p.claim)}</b><br><span class="small">Confidence score ${CONFIDENCE_SCORE[p.confidence]} (${p.confidence})</span></td><td>${esc(p.logic)}${collect(p.cite)}${note}</td></tr>`;
            });
            profilingHtml = `<p class="small">Article 15(1)(h) requires "meaningful information about the logic involved". The following profile attributes have been derived automatically:</p>
               <table class="inner prof">${profileRows.join('')}</table>`;
        }

        const rows = [
            tableRow('1. Purposes of processing', purposes),
            tableRow('2. Categories of personal data we hold', `<table class="inner">${dataRows.join('')}</table>`),
            tableRow('3. Recipients', recipientsHtml),
            tableRow('4. Retention period', `<ul>${retentionItems.join('')}</ul>`),
            tableRow('5. Source of the data', `<ul>${sourceItems.join('')}</ul>`),
            tableRow('6. Automated decision-making and profiling', profilingHtml)
        ];

        // e.g. "City Council" -> "CC"
        const ourRef = r.org.replace(/[^A-Z]/g, '').slice(0, 3) || 'DSR';

        return `
            <section class="page letter">
                <div class="lh"><div><b>${esc(r.org)}</b><br>${esc(r.dept)}</div><div class="refs">Our ref: ${esc(ourRef)}-${String(1800 + n * 37)}<br>Your ref: ${yourRef}<br>${fmtDate(due)}</div></div>
                <p>Dear Sir / Madam,</p>
                <p><b>Re: your request for access to personal data (UK GDPR, Article 15)</b></p>
                <p>${esc(r.intro)} Our response is set out below in the form required by Article 15(1).</p>
                <table class="art15">${rows.join('')}</table>
                <p class="small">You have the right to request rectification or erasure of this data, to object to profiling, and to complain to the Information Commissioner's Office if you are dissatisfied with this response.${collect([SOURCES.ico_sar.id])}</p>
                <p>Yours faithfully,<br>${esc(r.dept)}</p>
            </section>`;
    }

    // ---------- numbers for the top of the page ----------

    const held = responses.filter((r) => r.held !== false);

    let recordCount = 0;
    const guesses = [];
    for (const r of held) {
        recordCount += r.data.length;
        for (const guess of r.profiling || []) {
            guesses.push({ ...guess, org: r.org });
        }
    }

    let secondsOnCamera = 0;
    for (const seconds of Object.values(measures.cctv_by_camera)) {
        secondsOnCamera += seconds;
    }
    secondsOnCamera = Math.round(secondsOnCamera);
    const camerasThatSawYou = cctvs.filter((cam) => (measures.cctv_by_camera[cam.name] || 0) > 0).length;

    const timeline = events.filter((e) => EVENT_LABEL[e.type]);

    // ---------- cards ----------

    // one guess an organisation made about you
    function guessCard(g) {
        const note = g.note ? `<p class="g-note">Simulation note: ${esc(g.note)}</p>` : '';
        return `
        <details class="guess">
            <summary>
                <span class="g-org">${esc(g.org)}</span>
                <span class="g-claim">${esc(g.you || g.claim)}</span>
                <span class="g-meter"><i style="width:${CONFIDENCE_BAR[g.confidence]}%"></i></span>
                <span class="g-conf">${esc(g.confidence)} confidence <b class="g-how">How do they know?</b></span>
            </summary>
            <p>${esc(g.why || g.logic)}${collect(g.cite)}</p>
            ${note}
        </details>`;
    }

    // an envelope you can open to read the letter
    function envelope(r, n) {
        let count;
        if (r.held === false) {
            count = 'Says it holds nothing';
        } else {
            count = `${r.data.length} record${r.data.length === 1 ? '' : 's'}`;
            if (r.profiling && r.profiling.length) {
                count += ` · ${r.profiling.length} guess${r.profiling.length === 1 ? '' : 'es'}`;
            }
        }
        return `
        <details class="env${r.held === false ? ' none' : ''}">
            <summary>
                <span class="e-org">${esc(r.org)}</span>
                <span class="e-count">${count}</span>
                <span class="e-open">Open letter</span>
            </summary>
            ${letter(r, n)}
        </details>`;
    }

    // ---------- sections ----------

    let guessSection = '';
    if (guesses.length) {
        guessSection = `<section class="block">
            <h2>What they think they know</h2>
            <p class="sub">Nobody asked you any of this. Each organisation worked it out from what you did on the street. Click a card to see how.</p>
            <div class="guesses">${guesses.map(guessCard).join('')}</div>
        </section>`;
    }

    let timelineItems = timeline.map((e) => `<li><time>${fmtTime(e.clock)}</time>${esc(EVENT_LABEL[e.type](e))}</li>`).join('');
    if (!timelineItems) {
        timelineItems = '<li>No events recorded.</li>';
    }

    const receiptLines = cost.map((c) => `<div class="r-line"><span>${esc(c.choice)}</span><b>${esc(c.price)}</b></div><div class="r-note">${esc(c.note)}</div>`);

    // this has to be built before the references list so every citation is counted
    const page = `<div class="sar v2">
        <header class="hero">
            <div class="kicker">Subject Access Request · ${fmtDate(sent)}</div>
            <h1>What the High Street holds on you</h1>
            <p class="lede">At the end of your walk you asked every organisation for a copy of your data, as UK GDPR lets anyone do.${collect([SOURCES.ico_sar.id])} This is what came back.</p>
            <div class="stats">
                <div><b>${held.length}</b><span>organisations recorded you</span></div>
                <div><b>${recordCount}</b><span>records about one short walk</span></div>
                <div><b>${guesses.length}</b><span>guesses made about who you are</span></div>
                <div><b>${secondsOnCamera}s</b><span>on camera, by ${camerasThatSawYou} camera${camerasThatSawYou === 1 ? '' : 's'}</span></div>
            </div>
            <div class="scroll-cue">Scroll</div>
        </header>

        ${guessSection}

        <section class="block">
            <h2>Your walk, as they saw it</h2>
            <p class="sub">Shaded areas are what each camera covers. Red ones recorded you.</p>
            <div class="day">
                <div class="mapwrap"><canvas id="routeMap"></canvas>
                    <div class="key"><span><i class="k-seen"></i>Recorded you</span><span><i class="k-cam"></i>Did not</span><span><i class="k-route"></i>Your route</span></div></div>
                <ol class="tl">
                    ${timelineItems}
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
                ${receiptLines.join('')}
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
        </section>`;

    // only list the references that were actually cited
    const references = Object.values(SOURCES)
        .filter((s) => usedRefs.has(s.id))
        .sort((a, b) => a.id - b.id)
        .map((s) => `<li id="ref-${s.id}">${esc(s.text)} <a href="${s.url}" target="_blank" rel="noopener">${s.url.replace(/^https?:\/\//, '')}</a></li>`);

    root.innerHTML = page + `

        <footer class="block foot">
            <details class="refs-box" id="refsBox"><summary>References (${usedRefs.size})</summary>
                <ol class="references">
                    ${references.join('')}
                </ol>
            </details>
            <p class="small">Generated inside your browser from the choices you made. Nothing was uploaded or stored; closing the tab erases it. The organisations are fictional; the practices, cases and figures cited are real.</p>
            <p class="small">Model assets: Poly Haven (polyhaven.com), Quaternius (Downtown City MegaKit), Kenney (Furniture Kit, Food Kit), all CC0.
                "supermarket" by Pasha (sketchfab.com/Pasha.) and "ATM" by AspectStudios (sketchfab.com/AspectStudio), both CC BY 4.0 (creativecommons.org/licenses/by/4.0); the supermarket's signage and posters were replaced and its front wall removed.
                Characters and animations: Adobe Mixamo (mixamo.com).</p>
            <button id="walkAgain">Walk again</button>
        </footer>
    </div>`;

    // open the references box when a citation number is clicked
    root.querySelectorAll('sup a').forEach((link) => {
        link.addEventListener('click', () => {
            root.querySelector('#refsBox').open = true;
        });
    });
    root.style.display = 'block';
    drawMap(root.querySelector('#routeMap'), cctvs);
    root.querySelector('#walkAgain').addEventListener('click', () => location.reload());
    root.scrollTop = 0;
}
