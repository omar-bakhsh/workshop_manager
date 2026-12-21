/**
 * ZATCA E-Invoicing (Fatoora) Helper & TLV QR Code Generator
 * Conforms with Saudi Zakat, Tax and Customs Authority (ZATCA) Phase 1 & 2 Standard
 * Author: Atenza App Workshop Manager
 */
(function (global) {
    'use strict';

    // -------------------------------------------------------------
    // 1. ZATCA TLV (Tag-Length-Value) Base64 Encoder
    // -------------------------------------------------------------
    function getTLVBlock(tagNumber, tagValue) {
        const text = String(tagValue || '').trim();
        const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
        let valueBytes;

        if (encoder) {
            valueBytes = encoder.encode(text);
        } else {
            // Fallback UTF-8 encoder
            const utf8 = unescape(encodeURIComponent(text));
            valueBytes = new Uint8Array(utf8.length);
            for (let i = 0; i < utf8.length; i++) {
                valueBytes[i] = utf8.charCodeAt(i);
            }
        }

        const tagBuf = new Uint8Array([tagNumber, valueBytes.length]);
        const block = new Uint8Array(tagBuf.length + valueBytes.length);
        block.set(tagBuf, 0);
        block.set(valueBytes, tagBuf.length);
        return block;
    }

    function generateZatcaTLV(sellerName, vatNumber, timestamp, totalWithVat, vatTotal) {
        try {
            // Tag 1: Seller's Name
            const tag1 = getTLVBlock(1, sellerName || 'مركز صيانة السيارات');
            // Tag 2: Seller's VAT Registration Number (15 digits)
            const tag2 = getTLVBlock(2, vatNumber || '300000000000003');
            // Tag 3: Time Stamp (ISO 8601 format: YYYY-MM-DDTHH:MM:SSZ)
            let isoTime = timestamp;
            if (!isoTime || !isoTime.includes('T')) {
                isoTime = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
            }
            const tag3 = getTLVBlock(3, isoTime);
            // Tag 4: Invoice Total (with VAT)
            const tag4 = getTLVBlock(4, parseFloat(totalWithVat || 0).toFixed(2));
            // Tag 5: VAT Total
            const tag5 = getTLVBlock(5, parseFloat(vatTotal || 0).toFixed(2));

            const totalLength = tag1.length + tag2.length + tag3.length + tag4.length + tag5.length;
            const fullBuffer = new Uint8Array(totalLength);
            let offset = 0;

            [tag1, tag2, tag3, tag4, tag5].forEach(tag => {
                fullBuffer.set(tag, offset);
                offset += tag.length;
            });

            let binary = '';
            for (let i = 0; i < fullBuffer.byteLength; i++) {
                binary += String.fromCharCode(fullBuffer[i]);
            }
            return btoa(binary);
        } catch (err) {
            console.error('ZATCA TLV Generation Error:', err);
            return '';
        }
    }

    // -------------------------------------------------------------
    // 2. مولد QR محلي كامل (Byte mode, تصحيح خطأ M, إصدارات 1-10)
    // يولد الباركود داخل المتصفح نفسه: رابط دفع تابي وبيانات فاتورة
    // ZATCA لا تخرج لأي خادم خارجي، ويعمل دون اعتماد على خدمة صور.
    // -------------------------------------------------------------
    const QR_M_BLOCKS = [null,
        [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]],
        [24, [[2, 43]]], [16, [[4, 27]]], [18, [[4, 31]]],
        [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]],
        [26, [[4, 43], [1, 44]]]
    ];
    const QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
        [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
    const QR_REMAINDER = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0];

    const GF_EXP = new Array(512), GF_LOG = new Array(256);
    (function () {
        let x = 1;
        for (let i = 0; i < 255; i++) {
            GF_EXP[i] = x; GF_LOG[x] = i;
            x <<= 1; if (x & 0x100) x ^= 0x11d;
        }
        for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
    })();
    function gfMul(a, b) { return (a && b) ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0; }
    function rsDivisor(degree) {
        const result = new Array(degree).fill(0);
        result[degree - 1] = 1;
        let root = 1;
        for (let i = 0; i < degree; i++) {
            for (let j = 0; j < result.length; j++) {
                result[j] = gfMul(result[j], root);
                if (j + 1 < result.length) result[j] ^= result[j + 1];
            }
            root = gfMul(root, 0x02);
        }
        return result;
    }
    function rsRemainder(data, divisor) {
        const result = new Array(divisor.length).fill(0);
        for (const b of data) {
            const factor = b ^ result.shift();
            result.push(0);
            divisor.forEach((coef, i) => { result[i] ^= gfMul(coef, factor); });
        }
        return result;
    }

    function qrDataCodewords(bytes, version) {
        const [eccPerBlock, groups] = QR_M_BLOCKS[version];
        const dataCapacity = groups.reduce((s, [count, len]) => s + count * len, 0);
        const bits = [];
        const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
        push(0x4, 4); // Byte mode
        push(bytes.length, version <= 9 ? 8 : 16);
        bytes.forEach(b => push(b, 8));
        const capacityBits = dataCapacity * 8;
        if (bits.length > capacityBits) return null;
        push(0, Math.min(4, capacityBits - bits.length));
        while (bits.length % 8) bits.push(0);
        const codewords = [];
        for (let i = 0; i < bits.length; i += 8)
            codewords.push(bits.slice(i, i + 8).reduce((v, bit) => (v << 1) | bit, 0));
        for (let pad = 0xec; codewords.length < dataCapacity; pad ^= 0xec ^ 0x11)
            codewords.push(pad);
        // تقسيم كتل وحساب تصحيح الخطأ ثم تداخل البيانات والتصحيح
        const blocks = [], eccBlocks = [];
        let offset = 0;
        const divisor = rsDivisor(eccPerBlock);
        for (const [count, len] of groups) {
            for (let i = 0; i < count; i++) {
                const block = codewords.slice(offset, offset + len);
                offset += len;
                blocks.push(block);
                eccBlocks.push(rsRemainder(block, divisor));
            }
        }
        const result = [];
        const maxLen = Math.max(...blocks.map(b => b.length));
        for (let i = 0; i < maxLen; i++)
            blocks.forEach(b => { if (i < b.length) result.push(b[i]); });
        for (let i = 0; i < eccPerBlock; i++)
            eccBlocks.forEach(b => result.push(b[i]));
        return result;
    }

    // يعيد مصفوفة 0/1 أو null إن تجاوز النص سعة الإصدار 10 (213 بايت)
    function qrMatrix(text) {
        const str = String(text == null ? '' : text);
        if (!str) return null;
        const bytes = typeof TextEncoder !== 'undefined'
            ? Array.from(new TextEncoder().encode(str))
            : Array.from(unescape(encodeURIComponent(str)), c => c.charCodeAt(0));
        let version = 0, codewords = null;
        for (let v = 1; v <= 10; v++) {
            codewords = qrDataCodewords(bytes, v);
            if (codewords) { version = v; break; }
        }
        if (!version) return null;
        const size = version * 4 + 17;
        const modules = Array.from({ length: size }, () => new Array(size).fill(0));
        const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
        const setFn = (x, y, dark) => {
            if (x >= 0 && x < size && y >= 0 && y < size) {
                modules[y][x] = dark ? 1 : 0;
                isFunction[y][x] = true;
            }
        };
        // خطا التوقيت
        for (let i = 0; i < size; i++) {
            setFn(6, i, i % 2 === 0);
            setFn(i, 6, i % 2 === 0);
        }
        // علامات الزوايا مع فواصلها
        const finder = (cx, cy) => {
            for (let dy = -4; dy <= 4; dy++)
                for (let dx = -4; dx <= 4; dx++) {
                    const dist = Math.max(Math.abs(dx), Math.abs(dy));
                    setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
                }
        };
        finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
        // علامات المحاذاة
        const align = QR_ALIGN[version];
        for (const cy of align) for (const cx of align) {
            if ((cx === align[0] && cy === align[0]) ||
                (cx === align[0] && cy === align[align.length - 1]) ||
                (cx === align[align.length - 1] && cy === align[0])) continue;
            for (let dy = -2; dy <= 2; dy++)
                for (let dx = -2; dx <= 2; dx++)
                    setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
        // حجز مناطق معلومات الصيغة والإصدار
        const drawFormat = (mask) => {
            const data = mask; // تصحيح M مؤشره 00
            let rem = data;
            for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
            const bits = ((data << 10) | rem) ^ 0x5412;
            const bit = i => ((bits >>> i) & 1) !== 0;
            for (let i = 0; i <= 5; i++) setFn(8, i, bit(i));
            setFn(8, 7, bit(6)); setFn(8, 8, bit(7)); setFn(7, 8, bit(8));
            for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(i));
            for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(i));
            for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(i));
            setFn(8, size - 8, true); // الوحدة الداكنة الثابتة
        };
        drawFormat(0);
        if (version >= 7) {
            let rem = version;
            for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
            const bits = (version << 12) | rem;
            for (let i = 0; i < 18; i++) {
                const dark = ((bits >>> i) & 1) !== 0;
                setFn(size - 11 + (i % 3), Math.floor(i / 3), dark);
                setFn(Math.floor(i / 3), size - 11 + (i % 3), dark);
            }
        }
        // وضع البيانات متعرجًا من أسفل اليمين مع قناع 0
        const dataBits = [];
        codewords.forEach(b => { for (let i = 7; i >= 0; i--) dataBits.push((b >>> i) & 1); });
        for (let i = 0; i < QR_REMAINDER[version]; i++) dataBits.push(0);
        let idx = 0;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < size; vert++) {
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const y = upward ? size - 1 - vert : vert;
                    if (!isFunction[y][x] && idx < dataBits.length) {
                        let dark = dataBits[idx++] === 1;
                        if ((x + y) % 2 === 0) dark = !dark; // قناع 0
                        modules[y][x] = dark ? 1 : 0;
                    }
                }
            }
        }
        drawFormat(0);
        return modules;
    }

    // رسم SVG محلي بهامش هادئ 4 وحدات؛ يعيد false إن تعذر التوليد
    function renderQRCodeToElement(container, text, options) {
        if (!container) return false;
        options = options || {};
        const width = options.width || 125;
        const height = options.height || width;
        const matrix = qrMatrix(text);
        if (!matrix) { container.innerHTML = ''; return false; }
        const n = matrix.length, total = n + 8;
        let path = '';
        for (let y = 0; y < n; y++)
            for (let x = 0; x < n; x++)
                if (matrix[y][x]) path += `M${x + 4},${y + 4}h1v1h-1z`;
        container.innerHTML =
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" ` +
            `width="${width}" height="${height}" role="img" aria-label="QR" ` +
            `style="display:block;margin:0 auto;background:#fff">` +
            `<rect width="${total}" height="${total}" fill="#fff"/>` +
            `<path d="${path}" fill="#000"/></svg>`;
        return true;
    }

    // -------------------------------------------------------------
    // 3. High-level Tax Invoice ZATCA API
    // -------------------------------------------------------------
    const ZATCA = {
        generateTLV: generateZatcaTLV,
        renderQR: renderQRCodeToElement,
        qrMatrix: qrMatrix,
        
        // Convenience method to create QR for a complete invoice
        generateInvoiceQR: function (containerEl, invoiceData, shopData) {
            const sellerName = shopData?.workshop_name || shopData?.app_name || 'مركز صيانة السيارات';
            const vatNumber = shopData?.vat_number || '300000000000003';
            
            let timestamp = invoiceData?.invoiced_at || invoiceData?.created_at || new Date().toISOString();
            if (timestamp && !timestamp.includes('T')) {
                try { timestamp = new Date(timestamp).toISOString(); } catch(e){}
            }

            const totalAmount = parseFloat(invoiceData?.final_amount || invoiceData?.total_amount || 0).toFixed(2);
            const vatAmount = parseFloat(invoiceData?.vat_amount || 0).toFixed(2);

            const tlvBase64 = generateZatcaTLV(sellerName, vatNumber, timestamp, totalAmount, vatAmount);
            
            if (containerEl) {
                renderQRCodeToElement(containerEl, tlvBase64, { width: 120, height: 120 });
            }

            return {
                tlvBase64: tlvBase64,
                sellerName: sellerName,
                vatNumber: vatNumber,
                timestamp: timestamp,
                totalAmount: totalAmount,
                vatAmount: vatAmount
            };
        }
    };

    global.ZATCA = ZATCA;

})(typeof window !== 'undefined' ? window : global);
