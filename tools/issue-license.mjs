#!/usr/bin/env node
// إصدار مفتاح ترخيص موقّع Ed25519 لنسخة مستقلة واحدة.
// المفتاح الخاص يبقى عند البائع خارج المستودع وخارج تثبيت العميل:
//   LICENSE_PRIVATE_KEY_FILE=/path/vendor-private.pem \
//     node tools/issue-license.mjs "اسم المنشأة" 2027-12-31
// توليد زوج مفاتيح البائع مرة واحدة:
//   node -e "const c=require('crypto');const k=c.generateKeyPairSync('ed25519');console.log(k.privateKey.export({type:'pkcs8',format:'pem'}));console.log(k.publicKey.export({type:'spki',format:'pem'}))"
// المفتاح العام يُضبط في تثبيت العميل بمتغير LICENSE_PUBLIC_KEY.
import crypto from 'node:crypto';
import fs from 'node:fs';

const [org, exp, plan = 'standalone'] = process.argv.slice(2);
if (!org || !/^\d{4}-\d{2}-\d{2}$/.test(exp || '')) {
  console.error('الاستخدام: node tools/issue-license.mjs "اسم المنشأة" YYYY-MM-DD [plan]');
  process.exit(1);
}
let pem = process.env.LICENSE_PRIVATE_KEY || '';
if (!pem && process.env.LICENSE_PRIVATE_KEY_FILE) {
  pem = fs.readFileSync(process.env.LICENSE_PRIVATE_KEY_FILE, 'utf8');
}
if (!pem) {
  console.error('عيّن LICENSE_PRIVATE_KEY_FILE لمسار مفتاح البائع الخاص (لا يُحفظ في المستودع)');
  process.exit(1);
}
if (!pem.includes('BEGIN')) pem = Buffer.from(pem, 'base64').toString('utf8');
const payload = Buffer.from(JSON.stringify({ org, exp, plan })).toString('base64url');
const sig = crypto.sign(null, Buffer.from(payload),
  crypto.createPrivateKey(pem.replace(/\\n/g, '\n'))).toString('base64url');
console.log(payload + '.' + sig);
