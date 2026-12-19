// Web Push داخلي بلا مكتبات خارجية (RFC 8291 aes128gcm + VAPID RFC 8292)
// بديل عن حزمة web-push حتى لا يحتاج النشر على الاستضافة المشتركة تثبيت حزم.
// واجهة متوافقة مع الاستخدام الحالي: generateVAPIDKeys / setVapidDetails / sendNotification
const crypto = require('crypto');

let vapid = null; // { subject, publicKey, privateKey }

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const fromB64url = (s) => Buffer.from(s, 'base64url');

function generateVAPIDKeys() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const pubJwk = publicKey.export({ format: 'jwk' });
    const privJwk = privateKey.export({ format: 'jwk' });
    const rawPub = Buffer.concat([Buffer.from([0x04]), fromB64url(pubJwk.x), fromB64url(pubJwk.y)]);
    return { publicKey: b64url(rawPub), privateKey: privJwk.d };
}

function setVapidDetails(subject, publicKey, privateKey) {
    vapid = { subject, publicKey, privateKey };
}

function hkdfExtract(salt, ikm) {
    return crypto.createHmac('sha256', salt).update(ikm).digest();
}
function hkdfExpand(prk, info, length) {
    const out = [];
    let t = Buffer.alloc(0);
    for (let i = 1; Buffer.concat(out).length < length; i++) {
        t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, info, Buffer.from([i])])).digest();
        out.push(t);
    }
    return Buffer.concat(out).subarray(0, length);
}

// تشفير الحمولة وفق RFC 8291 (aes128gcm)
function encryptPayload(subscription, payload) {
    const uaPublic = fromB64url(subscription.keys.p256dh); // 65 بايت
    const authSecret = fromB64url(subscription.keys.auth); // 16 بايت
    const { publicKey: asPubKeyObj, privateKey: asPrivKeyObj } =
        crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const asJwk = asPubKeyObj.export({ format: 'jwk' });
    const asPublic = Buffer.concat([Buffer.from([0x04]), fromB64url(asJwk.x), fromB64url(asJwk.y)]);

    const uaKeyObj = crypto.createPublicKey({
        key: { kty: 'EC', crv: 'P-256', x: b64url(uaPublic.subarray(1, 33)), y: b64url(uaPublic.subarray(33, 65)) },
        format: 'jwk'
    });
    const ecdhSecret = crypto.diffieHellman({ privateKey: asPrivKeyObj, publicKey: uaKeyObj });

    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
    const ikm = hkdfExpand(hkdfExtract(authSecret, ecdhSecret), keyInfo, 32);

    const salt = crypto.randomBytes(16);
    const prk = hkdfExtract(salt, ikm);
    const cek = hkdfExpand(prk, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16);
    const nonce = hkdfExpand(prk, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12);

    const plaintext = Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([0x02])]);
    const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

    const header = Buffer.alloc(16 + 4 + 1);
    salt.copy(header, 0);
    header.writeUInt32BE(4096, 16); // record size
    header[20] = asPublic.length;   // id length = 65
    return Buffer.concat([header, asPublic, ciphertext]);
}

function vapidJwt(endpoint) {
    const aud = new URL(endpoint).origin;
    const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const claims = b64url(JSON.stringify({
        aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: vapid.subject
    }));
    const signingInput = `${header}.${claims}`;
    const rawPub = fromB64url(vapid.publicKey);
    const privKeyObj = crypto.createPrivateKey({
        key: {
            kty: 'EC', crv: 'P-256', d: vapid.privateKey,
            x: b64url(rawPub.subarray(1, 33)), y: b64url(rawPub.subarray(33, 65))
        },
        format: 'jwk'
    });
    const signature = crypto.sign('sha256', Buffer.from(signingInput), {
        key: privKeyObj, dsaEncoding: 'ieee-p1363'
    });
    return `${signingInput}.${b64url(signature)}`;
}

async function sendNotification(subscription, payload) {
    if (!vapid) throw new Error('VAPID details not set');
    const body = encryptPayload(subscription, payload);
    const res = await fetch(subscription.endpoint, {
        method: 'POST',
        headers: {
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(body.length),
            'TTL': '86400',
            'Authorization': `vapid t=${vapidJwt(subscription.endpoint)}, k=${vapid.publicKey}`
        },
        body
    });
    if (!res.ok) {
        const err = new Error(`Push failed: ${res.status}`);
        err.statusCode = res.status;
        throw err;
    }
    return { statusCode: res.status };
}

module.exports = { generateVAPIDKeys, setVapidDetails, sendNotification, _encryptPayload: encryptPayload };
