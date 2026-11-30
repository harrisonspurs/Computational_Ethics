// builds the data request replies

import { find, has, measures, getEvents } from './dataEvents.js';

const money = (n) => '£' + n.toFixed(2);
const secs = (n) => `${Math.round(n)} second${Math.round(n) === 1 ? '' : 's'}`;

export const SOURCES = {
    ico_cctv: { id: 1, text: 'Information Commissioner\'s Office (2022). Video surveillance guidance. ico.org.uk', url: 'https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/cctv-and-video-surveillance/' },
    ico_sar: { id: 2, text: 'Information Commissioner\'s Office. Right of access (Article 15 UK GDPR): organisations must respond within one month. ico.org.uk', url: 'https://ico.org.uk/for-the-public/your-right-to-get-copies-of-your-data/' },
    bbw_fr: { id: 3, text: 'Big Brother Watch (2025). "Wrongly banned from Home Bargains by facial recognition": a Manchester shopper misidentified by a Facewatch alert.', url: 'https://bigbrotherwatch.org.uk/?p=37593' },
    bbw_faq: { id: 4, text: 'Big Brother Watch (2026). Facial recognition in the private sector: Q&A briefing.', url: 'https://bigbrotherwatch.org.uk/wp-content/uploads/2026/02/BRIEFING_-Facial-recognition-QA-briefing-Private-sector-Feb-2026-update.pdf' },
    tfl_wifi: { id: 5, text: 'Transport for London. Wi-Fi data collection: device addresses collected at Underground stations since July 2019; aggregate footfall shared with advertising partner Global.', url: 'https://www.tfl.gov.uk/wifi-data-collection' },
    purple: { id: 6, text: 'Purple (2017). 22,000 people accepted free Wi-Fi terms containing a "1,000 hours of community service" clause in two weeks. One person noticed.', url: 'https://purple.ai/blogs/purple-community-service/' },
    which_loyalty: { id: 7, text: 'Which? (2024). Supermarket loyalty card prices "not as good as they seem": loyalty pricing investigation.', url: 'https://www.which.co.uk/policy-and-insight/article/supermarket-loyalty-card-prices-not-as-good-as-they-seem-which-finds-aqtIZ9E1APzE' },
    mlr: { id: 8, text: 'The Money Laundering Regulations 2017, reg. 40: banks must keep transaction records for five years.', url: 'https://www.legislation.gov.uk/uksi/2017/692/regulation/40' }
};

const listAnd = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
function cite(...keys) { return keys.map((k) => SOURCES[k].id); }

// one response per organisation
export function buildResponses() {
    const coffee = find('coffee_bought');
    const wifi = find('wifi_joined');
    const wifiDeclined = find('wifi_declined');
    const store = find('store_purchase');
    const scanned = find('fr_scanned');
    const atm = find('atm_used');
    const footfall = find('footfall_counted');
    const ad = find('ad_shown');
    const cams = measures.cctv_by_camera;
    const cafeCams = Object.keys(cams).filter((n) => n.startsWith('Café'));
    const councilCams = Object.keys(cams).filter((n) => n.startsWith('Council'));
    const storeCams = Object.keys(cams).filter((n) => n.startsWith('Store'));
    const responses = [];
    const nothing = (org, dept, why) => ({ org, dept, held: false, why });

    // café
    {
        const data = [], sources = [], recipients = [], profiling = [], retention = [];
        if (cafeCams.length) {
            data.push({ label: 'CCTV footage', value: `Your face, clothing and movements, ${secs(cafeCams.reduce((a, n) => a + cams[n], 0))} across ${cafeCams.length} camera${cafeCams.length > 1 ? 's' : ''} (${cafeCams.join('; ')}).`, cite: cite('ico_cctv') });
            sources.push('Our own cameras at the entrance and over the counter.');
            retention.push('Footage: 31 days, then overwritten, unless an incident is logged.');
        }
        if (measures.shop_seconds > 1) {
            data.push({ label: 'Dwell time', value: `${secs(measures.shop_seconds)} on the premises, from the entrance sensor.` });
            recipients.push({ who: 'Footfall analytics provider', what: 'Entrance counts and dwell times, aggregated by hour.' });
            retention.push('Footfall counts: kept indefinitely in aggregated form.');
        }
        if (coffee) {
            const method = {
                card: `Contactless card payment: card token, issuing bank, amount ${money(coffee.paid)}, time ${coffee.timeLabel}.`,
                app: `App payment: account name, e-mail address, phone number, amount ${money(coffee.paid)}, time ${coffee.timeLabel}, device ID.`,
                cash: `Cash sale of ${money(coffee.paid)} at ${coffee.timeLabel}. No identity is attached to this transaction.`
            }[coffee.method];
            data.push({ label: 'Transaction record', value: `1 × ${coffee.drink.name}. ${method}` });
            sources.push(coffee.method === 'app' ? 'You, when you created your app account; our till.' : 'Our till.');
            if (coffee.method === 'card') recipients.push({ who: 'Payment processor and your card issuer', what: 'Merchant name, amount, time and location of the purchase.' });
            if (coffee.method === 'app') {
                recipients.push({ who: 'Our marketing platform', what: 'Your contact details and purchase history, used to send offers.' });
                recipients.push({ who: 'Our "trusted partners"', what: 'Purchase categories linked to your e-mail address, for audience matching.' });
            }
            retention.push('Transaction records: 7 years (accounting rules).');
            // profiling
            const part = coffee.hour < 11 ? 'morning' : coffee.hour < 17 ? 'afternoon' : 'evening';
            profiling.push({ claim: coffee.hour < 11 ? 'Morning-routine customer / commuter' : coffee.hour < 17 ? 'Afternoon pick-me-up customer' : 'Evening customer', confidence: 'low',
                logic: `One purchase logged at ${coffee.timeLabel}. One visit is not a habit, but the profile keeps the flag until a later visit contradicts it.`,
                you: { morning: 'You grab a coffee on your way to work', afternoon: 'You need an afternoon pick-me-up', evening: 'You drink coffee late in the day' }[part],
                why: `You bought one coffee at ${coffee.timeLabel}. From that single visit the café has decided this is your usual ${part} habit, and it will time its offers to you around it until you prove otherwise.` });
            if (coffee.paid >= 4) profiling.push({ claim: 'Price-insensitive', confidence: 'low',
                logic: `You paid ${money(coffee.paid)} for a single coffee. Flags like this feed "personalised" pricing, where two customers see different prices.`,
                you: 'You don\'t mind paying more',
                why: `You paid ${money(coffee.paid)} for one coffee. The café has marked you as someone who doesn't shop around on price, which means you can be shown higher prices or fewer discounts than other customers.` });
            if (coffee.drink.id === 'oat') profiling.push({ claim: 'Plant-based / dairy-free preference', confidence: 'low',
                logic: 'An oat-milk order. Diet flags act as proxies for health, religion and ethnicity, which are special-category data we would not be allowed to collect directly.',
                you: 'You might be vegan or lactose intolerant',
                why: 'You ordered oat milk, so the café guessed you avoid dairy. A guess like that can hint at your health, religion or ethnicity. The law treats those as sensitive, so the café would need your explicit permission to ask about them. A coffee order lets it guess without asking.' });
            if (coffee.method === 'app') profiling.push({ claim: 'Identified customer, recognised at every branch', confidence: 'high',
                logic: `Your app account links a real name, phone number and e-mail to every purchase. You were paid ${money(coffee.discount)} (10% off) for this link.`,
                you: 'They know exactly who you are',
                why: `You paid with the café's app, which is registered to your name, phone number and e-mail. Every coffee you buy at any of their branches is now tied to you by name. The ${money(coffee.discount)} discount was what they paid you for that.` });
            if (coffee.method === 'card' && cafeCams.length) profiling.push({ claim: 'Face linked to bank card', confidence: 'medium',
                logic: 'The till transaction and the counter camera share a timestamp. Where footage is retained and matched, the card token identifies the face. This varies by operator.', cite: cite('ico_cctv'),
                you: 'Your face is linked to your bank card',
                why: 'You paid by card while the camera above the till was filming you. The payment and the footage carry the same time, so the café can match your face to your card.' });
        }
        if (wifi) {
            data.push({ label: 'Guest Wi-Fi registration', value: `Device hardware (MAC) address and device name, captured at ${new Date(wifi.clock).toTimeString().slice(0, 5)}. Terms accepted after ${wifi.seconds.toFixed(1)} seconds.` });
            sources.push('Your phone, when it joined CAFE-FREE-WIFI.');
            recipients.push({ who: 'Wi-Fi service provider', what: 'See their separate response below: they are the controller for the network.' });
        }
        if (!data.length) responses.push(nothing('The café', 'Owner / data protection contact', 'Our records show no visit from you today. We are not aware of holding any personal data about you.'));
        else responses.push({ org: 'The café', dept: 'Owner / data protection contact', data, sources, recipients, retention, profiling,
            intro: 'Thank you for your request. We hold the following personal data about you in relation to your visit today.' });
    }

    // wi-fi provider
    if (wifi) {
        responses.push({
            org: 'Guest Wi-Fi provider', dept: 'Privacy team (acting for the café)',
            intro: 'We provide the guest network at the premises you visited. By accepting the terms of use you became a user of our service.',
            data: [
                { label: 'Device identifier', value: 'Hardware (MAC) address and device model, stored as a persistent identifier.' },
                { label: 'Session', value: `Connection time, venue ID, and the ${wifi.seconds.toFixed(1)} seconds between the terms being shown and accepted.` },
                { label: 'Browsing categories', value: 'Domains visited while connected, grouped into interest categories (we do not keep page content).' }
            ],
            sources: ['Your device; the captive-portal page you accepted.'],
            recipients: [
                { who: 'Venue (the café)', what: 'Visit frequency and dwell time for your device.' },
                { who: 'Our advertising partners', what: 'Interest categories and venue history for your device identifier, for audience targeting.', cite: cite('purple') }
            ],
            retention: ['Device identifier and venue history: 24 months from last connection.'],
            profiling: [
                { claim: 'Repeat visitor pattern across all venues using our service', confidence: 'medium',
                  logic: 'The same device identifier is seen at every venue running our network, so visits to different shops, pubs and stations join into one history. Phones that randomise their address break this.', cite: cite('tfl_wifi'),
                  you: 'They can follow you from place to place',
                  why: 'Joining the free Wi-Fi gave the provider a unique ID for your phone. The same company runs Wi-Fi in lots of shops, pubs and stations, so every time your phone connects to any of them, it is added to one history of where you have been.' },
                { claim: 'Accepts terms without reading them', confidence: wifi.seconds < 8 ? 'high' : 'low',
                  logic: `You accepted ${wifi.seconds.toFixed(1)} seconds after the terms appeared. Reading them would take about 40 minutes. In a 2017 trial, 22,000 people accepted a clause committing them to 1,000 hours of community service.`, cite: cite('purple'),
                  you: wifi.seconds < 8 ? 'You agree to things without reading them' : 'You might not read the small print',
                  why: `You accepted the Wi-Fi terms after ${wifi.seconds.toFixed(1)} seconds. Reading all 14,212 words would take about 40 minutes, so the provider has noted that you will sign up without checking what you agreed to. In a real 2017 test, 22,000 people agreed to 1,000 hours of community service this way.` }
            ]
        });
    }

    // convenience store
    if (scanned || store) {
        const data = [], recipients = [], profiling = [];
        if (scanned) {
            data.push({ label: 'Facial recognition scan', value: `A biometric template of your face was generated at ${new Date(scanned.clock).toTimeString().slice(0, 5)} as you entered, and compared against a watch-list of "subjects of interest". ${scanned.matched ? 'RESULT: MATCH to a subject uploaded by another retailer. An alert was sent to staff.' : 'Result: no match. The template was deleted.'}`, cite: cite('bbw_faq') });
            if (scanned.matched) {
                recipients.push({ who: 'Store staff', what: 'Your image, the alert, and the reason given by the uploading retailer.' });
                recipients.push({ who: 'All other retailers on the shared watch-list', what: 'Your image and the alert, nationally.', cite: cite('bbw_faq') });
                profiling.push({ claim: 'Subject of interest: suspected shoplifter', confidence: 'low',
                    logic: 'A similarity score above the threshold between your face and a photo another shop uploaded. Nobody checked. In documented cases people have been wrongly banned, searched or followed because of a false match.', cite: cite('bbw_fr'),
                    you: 'You might be a shoplifter',
                    why: 'As you walked in, a camera scanned your face and compared it with photos of suspected shoplifters that other shops had uploaded. The system decided you looked enough like one of them and alerted staff. Nobody checked whether it was really you. Real shoppers have been wrongly thrown out of shops this way.' });
            }
        }
        if (storeCams.length) data.push({ label: 'CCTV footage', value: `${secs(storeCams.reduce((a, n) => a + cams[n], 0))} of footage from ${storeCams.join('; ')}.` });
        if (measures.store_seconds > 1) data.push({ label: 'Dwell time', value: `${secs(measures.store_seconds)} in store.` });
        if (store) {
            const method = {
                card: `Contactless card, ${money(store.paid)} at ${store.timeLabel}.`,
                cash: `Cash, ${money(store.paid)} at ${store.timeLabel}. No identity attached.`,
                loyalty: `Clubcard + contactless, ${money(store.paid)} at ${store.timeLabel}. Linked to your name, address, date of birth and full purchase history.`
            }[store.method];
            data.push({ label: 'Transaction record', value: `${store.item}. ${method}` });
            if (store.method === 'loyalty') {
                recipients.push({ who: 'Our data-insight subsidiary', what: 'Your basket history, sold as "shopper insight" to brands and advertisers.', cite: cite('which_loyalty') });
                profiling.push({ claim: 'Household composition, income band and health signals from basket history', confidence: 'medium',
                    logic: `Every item is scored against segments. Today's purchase adds to the record. The Clubcard Price you saw (${money(store.fullPrice)} to members: ${money(store.paid)}) is the fee we pay for it.`, cite: cite('which_loyalty'),
                    you: 'They can guess your income, household and health',
                    why: `You scanned your Clubcard, so this meal deal joins every shop you have ever done with them. From what you buy, the shop estimates how much you earn, who you live with and things about your health, and sells those insights to brands. The ${money(store.fullPrice - store.paid)} discount was what they paid you for it.` });
            }
        }
        responses.push({
            org: 'The convenience store', dept: 'Data protection officer (with our facial recognition provider as processor)',
            intro: scanned ? 'Signage at the entrance states that live facial recognition is in operation for the prevention of crime. We rely on "legitimate interests" as the lawful basis.' : 'We hold the following personal data in relation to your visit.',
            data, sources: ['Our cameras and the facial recognition system at the entrance; our tills.'], recipients,
            retention: [scanned && scanned.matched ? 'Match alerts and images: kept for 12 months and shared with the watch-list.' : 'Non-matching biometric templates: deleted immediately.', 'CCTV: 31 days.'],
            profiling
        });
    }

    // council
    if (councilCams.length) {
        responses.push({
            org: 'City Council', dept: 'Public space CCTV control room',
            intro: 'The council operates public space CCTV on the High Street under the Surveillance Camera Code of Practice.',
            data: [{ label: 'CCTV footage', value: `${secs(councilCams.reduce((a, n) => a + cams[n], 0))} of footage showing you on the High Street (${councilCams.join('; ')}). Footage is not searched by name; we located it using the time and place you supplied.`, cite: cite('ico_cctv') }],
            sources: ['Our cameras. There is no way to opt out of public space CCTV other than not being there.'],
            recipients: [{ who: 'Police', what: 'Footage on request, for the investigation of crime.' }],
            retention: ['31 days, then overwritten.'],
            profiling: []
        });
    }

    // bank
    if (atm || (coffee && coffee.method === 'card') || (store && store.method !== 'cash')) {
        const data = [];
        if (atm) data.push({ label: 'ATM withdrawal', value: `${money(atm.amount)} withdrawn at ${atm.timeLabel} from the High Street cash machine. The machine\'s camera recorded the transaction.` });
        if (coffee && coffee.method === 'card') data.push({ label: 'Card transaction', value: `${money(coffee.paid)} at the café, ${coffee.timeLabel}.` });
        if (store && store.method !== 'cash') data.push({ label: 'Card transaction', value: `${money(store.paid)} at the convenience store, ${store.timeLabel}.` });
        responses.push({
            org: 'Your bank', dept: 'Data subject rights team',
            intro: 'We hold the following records of today\'s activity on your account.',
            data,
            sources: ['Your card, at the terminals listed.'],
            recipients: [{ who: 'Card scheme and the merchants above', what: 'Merchant, amount, time.' }, { who: 'Credit reference agencies', what: 'Account-level data, monthly.' }],
            retention: ['Transaction records: at least 5 years after the account closes (anti-money-laundering rules).', ...(atm ? ['ATM camera footage: 90 days.'] : [])].map((t, i) => ({ text: t, cite: i === 0 ? cite('mlr') : [] })),
            profiling: [{ claim: 'Location history from card use', confidence: 'high',
                logic: `Each transaction carries a place and a time. Today: ${[atm && 'cash machine', coffee && coffee.method === 'card' && 'café', store && store.method !== 'cash' && 'convenience store'].filter(Boolean).join(', ')}. Cash leaves no such trail, which is why it is the only option that does.`,
                you: 'Your bank knows where you have been today',
                why: `Every time you paid by card or used the cash machine, your bank recorded where you were and when. Today that was ${listAnd([atm && 'the cash machine', coffee && coffee.method === 'card' && 'the café', store && store.method !== 'cash' && 'the convenience store'].filter(Boolean))}. Put together, that is a map of your day. Paying in cash is the only way not to leave this trail.` }]
        });
    }

    // advertising
    if (footfall || ad || measures.billboard_seconds > 0.5) {
        const data = [], profiling = [];
        if (footfall) data.push({ label: 'Footfall sensor', value: `Your phone's Wi-Fi probe (hashed hardware address) was counted by the sensor in the bus shelter at ${new Date(footfall.clock).toTimeString().slice(0, 5)}. The phone did not need to connect to anything; it only needed to be switched on.`, cite: cite('tfl_wifi') });
        if (measures.billboard_seconds > 0.5) data.push({ label: 'Screen attention', value: `${measures.billboard_seconds.toFixed(1)} seconds facing our digital screens, from the screen's audience sensor.` });
        if (ad) {
            data.push({ label: 'Advert served', value: `The screen by the bus stop was changed as you approached. Reason logged: ${ad.reason}` });
            const because = ad.reason.replace(/^You/, 'you').replace(/\.$/, '');
            profiling.push({ claim: 'Audience segment for this screen', confidence: 'low', logic: `Decided in the time it took to walk towards the screen, from: ${ad.reason} Nobody asked you.`,
                you: { oat: 'You would buy oat milk', premium: 'You like to treat yourself', coffee: 'You could do with an energy drink', wifi: 'You use a lot of mobile data' }[ad.id] || 'You are worth showing an advert to',
                why: ad.id === 'default' ? 'As you walked towards the screen by the bus stop, its sensor counted you as a viewer for the advertiser. It had nothing else on you yet.' : `As you walked towards the screen by the bus stop, it switched to an advert picked for you, because ${because}. It took seconds, and nobody asked you.`, note: 'Screens like this already estimate age, gender and mood. Linking one to a single purchase, as here, is a short step from current practice rather than standard practice.' });
        }
        responses.push({
            org: 'Street advertising operator', dept: 'Privacy office',
            intro: 'We operate the bus shelters and digital screens on the High Street under contract to the council.',
            data, sources: ['Sensors in our shelters and screens.'],
            recipients: [{ who: 'Advertisers', what: 'Audience counts and dwell times per screen, aggregated.' }, { who: 'The council', what: 'Footfall statistics for the High Street.' }],
            retention: ['Hashed device counts: 24 months.'],
            profiling
        });
    }

    // what each choice cost
    const cost = [];
    if (coffee && coffee.method === 'cash') cost.push({ choice: 'Paid cash for the coffee', price: `+${money(coffee.fullPrice * 0.1)}`, note: 'The app price was 10% lower. Privacy cost you the difference. People without a bank account or a smartphone pay it every time.' });
    if (coffee && coffee.method === 'app') cost.push({ choice: 'Paid with the app', price: `−${money(coffee.discount)}`, note: 'You were paid for your identity. Discounts push people with the least money towards sharing the most data.' });
    if (coffee && coffee.method === 'card') cost.push({ choice: 'Paid by card', price: '£0.00', note: 'No discount, but a location record at the bank and a face-to-card link at the counter.' });
    if (store && store.method === 'loyalty') cost.push({ choice: 'Used your Clubcard', price: `−${money(store.fullPrice - store.paid)}`, note: 'The Clubcard Price is the going rate for a basket history. Which? found loyalty prices are not always the saving they appear.' });
    if (store && store.method !== 'loyalty') cost.push({ choice: 'Shopped without your Clubcard', price: `+${money(store.fullPrice - store.paid)}`, note: 'The member price was lower. Declining the card is a choice only people who can afford it get to make.' });
    if (wifiDeclined) cost.push({ choice: 'Declined the free Wi-Fi', price: 'Mobile data', note: 'Saying no is free if you have a data plan. If you don\'t, the "free" Wi-Fi is the only option.' });
    if (wifi) cost.push({ choice: 'Joined the free Wi-Fi', price: '£0.00', note: 'Paid for with a persistent device identifier instead.' });
    if (scanned) cost.push({ choice: 'Walked into the store', price: scanned.matched ? 'A false match' : 'A face scan', note: scanned.matched ? 'Being flagged costs the person flagged, not the shop. Mistakes fall hardest on people who are already treated with suspicion.' : 'Your face was scanned before you had bought anything or done anything. Entering was treated as consent.' });
    if (footfall) cost.push({ choice: 'Waited at the bus stop', price: 'Counted', note: 'Even the cash-only, no-Wi-Fi walk ends with a record. The only way out is to leave your phone at home.' });
    cost.push({ choice: 'Walked down the High Street', price: 'Filmed', note: 'Nobody on the street can opt out of the CCTV. Being there is treated as consent.' });

    return { responses, cost, events: getEvents() };
}
