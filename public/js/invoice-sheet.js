/* ورقة فاتورة موحدة: معاينة السجل وفاتورة إقفال أمر العمل نسخة واحدة الشكل */
(function (global) {
  'use strict';
  function plate(p){
    var s=String(p==null?'':p).trim();
    if(!s||s==='-'||s==='---')return '---';
    var letters=s.match(/[\u0621-\u064A\u066E-\u06D3a-zA-Z]/g)||[];
    var digits=(s.match(/[0-9\u0660-\u0669\u06F0-\u06F9]/g)||[]).map(function(d){
      var c=d.charCodeAt(0);return c<128?d:String(c-(c>=0x06F0?0x06F0:0x0660));});
    if(letters.length&&digits.length)return letters.join(' ')+' - '+digits.join('');
    if(letters.length)return letters.join(' ');
    if(digits.length)return digits.join('');
    return s;
  }
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function money(n){return (Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function money3(n){return (Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:3});}
  var ONES=['','واحد','اثنان','ثلاثة','أربعة','خمسة','ستة','سبعة','ثمانية','تسعة','عشرة','أحد عشر','اثنا عشر','ثلاثة عشر','أربعة عشر','خمسة عشر','ستة عشر','سبعة عشر','ثمانية عشر','تسعة عشر'];
  var TENS=['','','عشرون','ثلاثون','أربعون','خمسون','ستون','سبعون','ثمانون','تسعون'];
  var HUND=['','مائة','مائتان','ثلاثمائة','أربعمائة','خمسمائة','ستمائة','سبعمائة','ثمانمائة','تسعمائة'];
  function under1000(n){var p=[];var h=Math.floor(n/100),r=n%100;if(h)p.push(HUND[h]);if(r){if(r<20)p.push(ONES[r]);else{var t=Math.floor(r/10),o=r%10;if(o)p.push(ONES[o]);p.push(TENS[t]);}}return p.join(' و');}
  function words(n){
    n=Math.round((Number(n)||0)*100)/100;var riyals=Math.floor(n),halalas=Math.round((n-riyals)*100);
    if(halalas===100){riyals++;halalas=0;}
    var parts=[];
    var scales=[[1000000,'مليون','مليونان','ملايين'],[1000,'ألف','ألفان','آلاف']];
    var rest=riyals;
    scales.forEach(function(s){var q=Math.floor(rest/s[0]);if(q){rest%=s[0];
      if(q===1)parts.push(s[1]);else if(q===2)parts.push(s[2]);
      else if(q<11)parts.push(under1000(q)+' '+s[3]);else parts.push(under1000(q)+' '+s[1]);}});
    if(rest)parts.push(under1000(rest));
    var text=(parts.length?parts.join(' و'):'صفر')+' ريال';
    if(halalas)text+=' و'+under1000(halalas)+' هللة';
    return text+' فقط لا غير';
  }
  var CSS=[
  '.uinv{font-family:Tahoma,Arial,sans-serif;color:#000;background:#fff;font-size:12px;line-height:1.35}',
  '.uinv *{box-sizing:border-box}',
  '.uinv .num{font-variant-numeric:tabular-nums;unicode-bidi:isolate;overflow-wrap:anywhere}',
  '.uinv-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2.5px solid #000;padding-bottom:6px}',
  '.uinv-head>div{flex:1;min-width:0}.uinv-head h2{margin:0;font-size:16px;line-height:1.25;overflow-wrap:anywhere}',
  '.uinv-head p{margin:1px 0;font-size:11.5px;color:#333}',
  '.uinv-head .en{direction:ltr;text-align:left}',
  '.uinv-meta{display:flex;gap:10px;margin-top:8px;align-items:stretch}',
  '.uinv-meta table{table-layout:fixed;min-width:0}',
  '.uinv-meta td.lbl{width:148px}',
  '.uinv-meta table{flex:1;margin-top:0}',
  '.uinv-qr{flex:0 0 118px;width:118px;border:1px solid #888;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px;gap:4px;overflow:hidden}',
  '.uinv-qr #uinvQrBox{width:92px;height:92px;display:flex;align-items:center;justify-content:center;overflow:hidden}',
  '.uinv-qr img,.uinv-qr canvas,.uinv-qr svg,.uinv-qr table{width:92px!important;height:92px!important;max-width:92px!important;max-height:92px!important;margin:0!important}',
  '.uinv-qr span{font-size:10.5px;font-weight:700}',
  '.uinv table{width:100%;border-collapse:collapse;margin-top:8px;border:1px solid #999;table-layout:fixed}',
  '.uinv th,.uinv td{border:1px solid #bbb;padding:3px 7px;text-align:right;vertical-align:middle;overflow-wrap:anywhere;word-break:break-word}',
  '.uinv th{background:#ececec;font-weight:800;text-align:center;border-color:#999}',
  '.uinv td.lbl{background:#f5f5f5;font-weight:800}',
  '.uinv td.val{font-weight:700}',
  '.uinv .items{margin-top:8px}',
  '.uinv .items thead{display:table-header-group}',
  '.uinv .items tr{break-inside:avoid;page-break-inside:avoid}',
  '.uinv .items td{padding:2.5px 6px;font-size:11.5px;line-height:1.3}',
  '.uinv .items th{padding:4px 6px;font-size:11.5px}',
  '.uinv .items td.c,.uinv .items th{text-align:center}',
  '.uinv .items td.desc{text-align:right;font-weight:700}',
  '.uinv-two{display:flex;gap:10px;margin-top:8px;align-items:flex-start;break-inside:avoid;page-break-inside:avoid}',
  '.uinv-two>div{flex:1}',
  '.uinv-two table{margin-top:0}',
  '.uinv .grand td{background:#ddd;font-weight:900;font-size:13.5px}',
  '.uinv .words{font-size:11.5px;font-weight:700}',
  '.uinv-stamp{margin-top:8px;text-align:center}',
  '.uinv-stamp img{object-fit:contain;vertical-align:middle;margin:0 6px}',
  '.uinv-stamp .txt{display:inline-block;border:2px solid #000;border-radius:8px;padding:6px 12px;font-weight:900;transform:rotate(-3deg)}',
  '.uinv-sign{display:flex;justify-content:space-between;gap:24px;margin-top:16px;font-weight:800;break-inside:avoid}',
  '.uinv-sign div{flex:1}.uinv-sign .line{border-bottom:1px solid #999;height:24px}',
  '.uinv-foot{margin-top:12px;border-top:1.5px solid #000;padding-top:5px;display:flex;justify-content:space-between;font-size:11.5px;font-weight:700}',
  '@page{size:A4 portrait;margin:9mm 9mm 12mm;@bottom-center{content:"صفحة " counter(page) " من " counter(pages);font-family:Tahoma,Arial,sans-serif;font-size:10px;color:#555}}',
  '@media print{.uinv{-webkit-print-color-adjust:exact;print-color-adjust:exact}}'
  ].join('\n');
  function ensureCss(){if(document.getElementById('uinvCss'))return;var s=document.createElement('style');s.id='uinvCss';s.textContent=CSS;document.head.appendChild(s);}
  function row(lbl,val){return '<tr><td class="lbl">'+lbl+'</td><td class="val">'+val+'</td></tr>';}
  function mrow(lbl,val,cls){return '<tr'+(cls?' class="'+cls+'"':'')+'><td class="lbl" style="width:58%">'+lbl+'</td><td class="val num" dir="ltr" style="text-align:left">'+money(val)+'</td></tr>';}
  function render(el,d){
    ensureCss();
    var shop=d.shop||{},inv=d.invoice||{},t=d.totals||{},items=d.items||[];
    var buyerVat=String(inv.buyerVat||d.buyerVat||'').trim();
    var buyerCr=String(inv.buyerCr||d.buyerCr||'').trim();
    var buyerAddress=String(inv.buyerAddress||d.buyerAddress||'').trim();
    var customerType=String(inv.customerType||d.customerType||'').toLowerCase();
    var isStandard=customerType==='b2b'||customerType==='business'||!!buyerVat;
    var phones=(shop.phones||[]).filter(Boolean);
    var itemsHtml=items.map(function(i,idx){
      var total=Number(i.total)||0, incl=Math.round(total*1.15*1000)/1000;
      return '<tr><td class="c num">'+(idx+1)+'</td><td class="c">'+esc(i.category||'غير محدد')+'</td>'
        +'<td class="desc">'+esc(i.desc||'')+'</td><td class="c num">'+esc(i.qty==null?1:i.qty)+'</td>'
        +'<td class="c num" dir="ltr">'+money3(i.price)+'</td><td class="c num" dir="ltr"><b>'+money3(incl)+'</b></td></tr>';
    }).join('')||'<tr><td colspan="6" class="c">لا بنود</td></tr>';
    var sections=(d.sections||[]).filter(function(s){return Math.abs(Number(s.total)||0)>0.004;});
    var stampHtml='';
    function clampSize(v,def,min,max){var n=parseInt(v,10);if(!n)n=def;return Math.max(min,Math.min(max,n));}
    var logoSize=clampSize(shop.logoSize,130,40,260);
    if(d.stamps){
      (d.stamps.texts||[]).forEach(function(x){stampHtml+='<span class="txt">'+esc(x)+'</span> ';});
      (d.stamps.imgs||[]).forEach(function(x,idx){var src=typeof x==='string'?x:(x&&x.src);if(!src)return;
        var sz=clampSize((x&&x.size)||(idx===0?d.stamps.warrantySize:d.stamps.extraSize),160,60,280);
        stampHtml+='<img src="'+esc(src)+'" alt="ختم" style="width:'+sz+'px;max-width:'+sz+'px;max-height:'+Math.round(sz*0.75)+'px">';});
    }
    el.innerHTML='<div class="uinv">'
      +'<div class="uinv-head"><div>'
      +(shop.logo?'<img src="'+esc(shop.logo)+'" alt="" style="width:'+logoSize+'px;max-width:'+logoSize+'px;max-height:'+Math.round(logoSize*0.6)+'px;object-fit:contain">':'')
      +'<h2>'+esc(shop.name||'مركز صيانة السيارات')+'</h2>'
      +(shop.desc?'<p>'+esc(shop.desc)+'</p>':'')
      +(phones.length?'<p class="num" dir="ltr" style="text-align:right">'+esc(phones.join(' - '))+'</p>':'')
      +'</div><div class="en"><h2>'+esc(shop.nameEn||'Auto Care Center')+'</h2>'
      +'<p>'+(isStandard?'Standard Tax Invoice':'Simplified Tax Invoice')+'</p>'
      +(phones.length?'<p class="num">'+esc(phones.join(' - '))+'</p>':'')
      +'</div></div>'
      +'<div class="uinv-meta"><table><tbody>'
      +row('نوع الفاتورة',isStandard?'فاتورة ضريبية':'فاتورة ضريبية مبسطة')
      +(shop.vat?row('الرقم الضريبي','<span class="num" dir="ltr">'+esc(shop.vat)+'</span>'):'')
      +(shop.cr?row('السجل التجاري','<span class="num" dir="ltr">'+esc(shop.cr)+'</span>'):'')
      +row('رقم الفاتورة','<span class="num" dir="ltr">'+esc(inv.number||'')+'</span>')
      +(inv.jobId?row('رقم كرت العمل','<span class="num" dir="ltr">'+esc(inv.jobId)+'</span>'):'')
      +row('الوقت والتاريخ','<span class="num" dir="ltr">'+esc(inv.dateTime||'')+'</span>')
      +row('اسم العميل',esc(inv.customer||'عميل نقدي'))
      +row('رقم جوال العميل','<span class="num" dir="ltr">'+esc(inv.phone||'---')+'</span>')
      +(isStandard&&buyerVat?row('الرقم الضريبي للعميل','<span class="num" dir="ltr">'+esc(buyerVat)+'</span>'):'')
      +(isStandard&&buyerCr?row('السجل التجاري للعميل','<span class="num" dir="ltr">'+esc(buyerCr)+'</span>'):'')
      +(isStandard&&buyerAddress?row('العنوان الوطني للعميل',esc(buyerAddress)):'')
      +'</tbody></table>'
      +'<div class="uinv-qr"><div id="uinvQrBox"></div><span>رمز الفاتورة</span></div></div>'
      +'<table class="car"><colgroup><col style="width:15%"><col style="width:19%"><col style="width:13%"><col style="width:19%"><col style="width:15%"><col style="width:19%"></colgroup><tbody><tr>'
      +'<td class="lbl">نوع السيارة</td><td class="val">'+esc(inv.carType||'---')+'</td>'
      +'<td class="lbl">الموديل</td><td class="val num">'+esc(inv.model||'---')+'</td>'
      +'<td class="lbl">رقم اللوحة</td><td class="val">'+esc(plate(inv.plate))+'</td></tr><tr>'
      +'<td class="lbl">رقم الشاص</td><td class="val num" dir="ltr" style="text-align:right">'+esc(inv.vin||'---')+'</td>'
      +'<td class="lbl">العداد</td><td class="val num">'+esc(inv.odometer||'---')+'</td>'
      +'<td class="lbl">لون السيارة</td><td class="val">'+esc(inv.color||'---')+'</td></tr>'
      +'</tbody></table>'
      +'<table class="items"><thead><tr><th style="width:34px">م</th><th style="width:92px">القسم</th><th>البيان</th>'
      +'<th style="width:52px">الكمية</th><th style="width:108px">السعر الإفرادي</th><th style="width:118px">الإجمالي مع الضريبة</th></tr></thead>'
      +'<tbody>'+itemsHtml+'</tbody></table>'
      +'<div class="uinv-two"><div><table><tbody>'
      +mrow('إجمالي الخدمات',t.services)
      +mrow('إجمالي القطع المصروفة من المستودع',t.warehouse)
      +mrow('الإجمالي',t.subtotal)
      +mrow('عربون مدفوع',t.deposit)
      +mrow('المبلغ المخصوم',t.discount)
      +mrow('الصافي قبل الضريبة',t.net)
      +mrow('القيمة المضافة 15%',t.vat)
      +mrow('الإجمالي مع الضريبة',t.grand,'grand')
      +'<tr><td colspan="2" class="words">'+esc(words(t.grand))+'</td></tr>'
      +mrow('المدفوع',t.paid)
      +mrow('المتبقي',t.remaining)
      +'</tbody></table></div>'
      +'<div><table><thead><tr><th colspan="2">إجمالي كل قسم قبل الضريبة</th></tr></thead><tbody>'
      +(sections.length?sections.map(function(s){return mrow(esc(s.name),s.total);}).join(''):'<tr><td colspan="2">---</td></tr>')
      +'</tbody></table>'
      +(stampHtml?'<div class="uinv-stamp">'+stampHtml+'</div>':'')
      +'</div></div>'
      +'<div class="uinv-sign"><div>توقيع المستلم<div class="line"></div></div>'
      +'<div>توقيع مدير المركز<div class="line"></div></div></div>'
      +'<div class="uinv-foot"><span>'+(phones.length?'للتواصل: <span class="num" dir="ltr">'+esc(phones.join(' - '))+'</span>':'شكراً لتعاملكم معنا')+'</span>'
      +'<span>المستخدم: '+esc(d.user||'')+'</span></div>'
      +'</div>';
    var qrBox=el.querySelector('#uinvQrBox');
    if(qrBox&&global.ZATCA&&typeof global.ZATCA.generateInvoiceQR==='function'){
      try{global.ZATCA.generateInvoiceQR(qrBox,{created_at:d.qrTime||new Date().toISOString(),final_amount:t.grand,vat_amount:t.vat},
        {workshop_name:shop.name,app_name:shop.name,vat_number:shop.vat});}catch(e){}
    }
  }
  global.UnifiedInvoice={render:render,words:words,money:money,money3:money3,plate:plate};
  if(typeof global.formatPlateDisplay!=='function')global.formatPlateDisplay=function(p,f){var r=plate(p);return r==='---'?(f||''):r;};
})(typeof window!=='undefined'?window:globalThis);
