/* Invoice camera: rear camera, guide frame, crop, rotate, enhance, compress. No external library. */
(function(){
'use strict';
var MAX_DIM = 1800;
var stream=null, sourceCanvas=null, rotation=0, enhance=true, callbacks={};
var crop={right:0,left:0,top:0,bottom:0};
function el(id){return document.getElementById(id)}
function inject(){
 if(el('invoiceCameraModal'))return;
 var style=document.createElement('style');
 style.textContent=[
 '#invoiceCameraModal{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.88);display:none;overflow:auto;padding:10px}',
 '#invoiceCameraModal.open{display:block}',
 '.cam-box{max-width:720px;margin:0 auto;background:var(--c-surface,#fff);color:var(--c-text,#111);border-radius:18px;padding:14px}',
 '.cam-box h3{margin:0 0 6px;font-size:20px}.cam-hint{color:var(--c-muted,#666);font-size:14px;margin:0 0 10px}',
 '.cam-stage{position:relative;background:#000;border-radius:14px;overflow:hidden;min-height:280px}',
 '.cam-stage video,.cam-stage canvas{width:100%;max-height:62vh;object-fit:contain;display:block;background:#000}',
 '.cam-guide{position:absolute;inset:7% 8%;border:3px solid #fff;border-radius:14px;box-shadow:0 0 0 999px rgba(0,0,0,.35);pointer-events:none}',
 '.cam-guide span{position:absolute;top:-34px;right:0;background:#fff;color:#111;border-radius:999px;padding:4px 10px;font-size:13px;font-weight:800}',
 '.cam-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}',
 '.cam-actions button{min-height:56px;border:0;border-radius:12px;font-size:16px;font-weight:800;cursor:pointer;background:var(--c-accent,#0f766e);color:#fff;padding:12px}',
 '.cam-actions button.secondary{background:var(--c-raised,#e5e7eb);color:var(--c-text,#111)}',
 '.cam-actions button.wide{grid-column:span 2;min-height:64px;font-size:18px}',
 '.cam-sliders{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;margin-top:12px}',
 '.cam-sliders label{display:grid;gap:2px;font-size:14px;font-weight:700}',
 '.cam-sliders input{width:100%;min-height:44px}',
 '.cam-msg{display:none;background:var(--c-danger-soft,#fee2e2);color:var(--c-danger-text,#991b1b);border-radius:12px;padding:12px;font-weight:700;margin-top:10px}',
 '@media(max-width:420px){.cam-box{padding:10px}.cam-actions{grid-template-columns:1fr 1fr}.cam-sliders{grid-template-columns:1fr}}'
 ].join('');
 document.head.appendChild(style);
 var modal=document.createElement('div');
 modal.id='invoiceCameraModal';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label','تصوير الفاتورة');
 modal.innerHTML='<div class="cam-box"><h3>تصوير الفاتورة</h3><p class="cam-hint" id="camHint">ضع الفاتورة داخل الإطار، واجعل الإضاءة واضحة دون ظل.</p>'
 +'<div class="cam-stage" id="camStage"><video id="camVideo" autoplay playsinline muted></video><canvas id="camCanvas" style="display:none"></canvas><div class="cam-guide" id="camGuide"><span>ضع الفاتورة داخل الإطار</span></div></div>'
 +'<div class="cam-msg" id="camMsg"></div>'
 +'<div id="camEdit" style="display:none"><div class="cam-sliders">'
 +'<label>قص من اليمين<input id="cropRight" type="range" min="0" max="40" value="0"></label>'
 +'<label>قص من اليسار<input id="cropLeft" type="range" min="0" max="40" value="0"></label>'
 +'<label>قص من الأعلى<input id="cropTop" type="range" min="0" max="40" value="0"></label>'
 +'<label>قص من الأسفل<input id="cropBottom" type="range" min="0" max="40" value="0"></label></div>'
 +'<div class="cam-actions"><button type="button" class="secondary" id="camAutoCrop">قص تلقائي مقترح</button>'
 +'<button type="button" class="secondary" id="camRotate">تدوير</button>'
 +'<button type="button" class="secondary" id="camEnhance">تحسين الوضوح: يعمل</button>'
 +'<button type="button" class="secondary" id="camRetake">إعادة تصوير</button></div></div>'
 +'<div class="cam-actions"><button type="button" class="wide" id="camCapture">التقاط</button>'
 +'<button type="button" class="wide" id="camUse" style="display:none">استخدام هذه الصورة</button>'
 +'<button type="button" class="secondary" id="camGallery">اختر صورة من المعرض</button>'
 +'<button type="button" class="secondary" id="camClose">إلغاء</button></div></div>';
 document.body.appendChild(modal);
 el('camCapture').onclick=capture;
 el('camUse').onclick=useImage;
 el('camClose').onclick=function(){close()};
 el('camGallery').onclick=function(){close();if(callbacks.onFallback)callbacks.onFallback()};
 el('camRetake').onclick=function(){showCamera()};
 el('camRotate').onclick=function(){rotation=(rotation+90)%360;drawPreview()};
 el('camEnhance').onclick=function(){enhance=!enhance;el('camEnhance').textContent='تحسين الوضوح: '+(enhance?'يعمل':'متوقف');drawPreview()};
 el('camAutoCrop').onclick=function(){suggestCrop();drawPreview()};
 ['cropRight','cropLeft','cropTop','cropBottom'].forEach(function(id){
   el(id).addEventListener('input',function(){
     crop.right=+el('cropRight').value;crop.left=+el('cropLeft').value;crop.top=+el('cropTop').value;crop.bottom=+el('cropBottom').value;drawPreview();
   });
 });
}
function stopStream(){if(stream){stream.getTracks().forEach(function(t){t.stop()});stream=null}}
function close(){stopStream();var m=el('invoiceCameraModal');if(m)m.classList.remove('open')}
function resetEdit(){rotation=0;enhance=true;crop={right:0,left:0,top:0,bottom:0};
 ['cropRight','cropLeft','cropTop','cropBottom'].forEach(function(id){el(id).value=0});
 el('camEnhance').textContent='تحسين الوضوح: يعمل';el('camMsg').style.display='none'}
function showCamera(){
 inject();resetEdit();sourceCanvas=null;
 el('camVideo').style.display='';el('camCanvas').style.display='none';el('camGuide').style.display='';
 el('camEdit').style.display='none';el('camCapture').style.display='';el('camUse').style.display='none';
 el('camHint').textContent='ضع الفاتورة داخل الإطار، واجعل الإضاءة واضحة دون ظل.';
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){fallback();return}
 navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}},audio:false})
 .then(function(s){stream=s;el('camVideo').srcObject=s})
 .catch(function(){fallback()});
}
function fallback(){
 stopStream();el('camVideo').style.display='none';el('camGuide').style.display='none';el('camCapture').style.display='none';
 var msg=el('camMsg');msg.textContent='لم نتمكن من فتح الكاميرا. اسمح للكاميرا من إعدادات المتصفح، أو اختر صورة من المعرض أو السكانر.';msg.style.display='block';
 el('camHint').textContent='يمكنك المتابعة بصورة من المعرض أو السكانر.';
}
function capture(){
 var v=el('camVideo');if(!v.videoWidth){fallback();return}
 sourceCanvas=document.createElement('canvas');sourceCanvas.width=v.videoWidth;sourceCanvas.height=v.videoHeight;
 sourceCanvas.getContext('2d').drawImage(v,0,0);
 stopStream();showEdit();
}
function showEdit(){
 el('camVideo').style.display='none';el('camCanvas').style.display='';el('camGuide').style.display='none';
 el('camEdit').style.display='';el('camCapture').style.display='none';el('camUse').style.display='';
 el('camHint').textContent='معاينة الفاتورة: قص الزوائد إن احتجت، ثم اضغط استخدام هذه الصورة.';
 drawPreview();
}
function croppedRect(){
 var w=sourceCanvas.width,h=sourceCanvas.height;
 var x=Math.round(w*crop.left/100),y=Math.round(h*crop.top/100);
 var cw=Math.max(50,w-Math.round(w*(crop.left+crop.right)/100));
 var ch=Math.max(50,h-Math.round(h*(crop.top+crop.bottom)/100));
 return{x:x,y:y,w:cw,h:ch};
}
function renderCanvas(maxDim){
 var r=croppedRect();var swap=rotation===90||rotation===270;
 var outW=swap?r.h:r.w,outH=swap?r.w:r.h;
 var scale=Math.min(1,maxDim/Math.max(outW,outH));
 var canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(outW*scale));canvas.height=Math.max(1,Math.round(outH*scale));
 var ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
 if(enhance)ctx.filter='contrast(1.18) brightness(1.06) saturate(0.92)';
 ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(rotation*Math.PI/180);ctx.scale(scale,scale);
 ctx.drawImage(sourceCanvas,r.x,r.y,r.w,r.h,-r.w/2,-r.h/2,r.w,r.h);ctx.restore();
 if(enhance)sharpen(canvas);
 return canvas;
}
function sharpen(canvas){
 try{
  var ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  if(w<3||h<3||w*h>4000000)return;
  var src=ctx.getImageData(0,0,w,h),out=ctx.createImageData(w,h),d=src.data,o=out.data;
  for(var y=1;y<h-1;y++)for(var x=1;x<w-1;x++){
   var i=(y*w+x)*4;
   for(var c=0;c<3;c++){
    var v=d[i+c]*1.6-(d[i-4+c]+d[i+4+c]+d[i-w*4+c]+d[i+w*4+c])*0.15;
    o[i+c]=Math.max(0,Math.min(255,v));
   }
   o[i+3]=255;
  }
  ctx.putImageData(out,0,0);
 }catch(e){}
}
function drawPreview(){
 if(!sourceCanvas)return;
 var rendered=renderCanvas(1100),canvas=el('camCanvas');
 canvas.width=rendered.width;canvas.height=rendered.height;
 canvas.getContext('2d').drawImage(rendered,0,0);
}
function suggestCrop(){
 if(!sourceCanvas)return;
 var w=160,h=Math.max(40,Math.round(160*sourceCanvas.height/sourceCanvas.width));
 var c=document.createElement('canvas');c.width=w;c.height=h;var ctx=c.getContext('2d');
 ctx.drawImage(sourceCanvas,0,0,w,h);
 var data;try{data=ctx.getImageData(0,0,w,h).data}catch(e){return}
 var minX=w,maxX=0,minY=h,maxY=0;
 for(var y=0;y<h;y++)for(var x=0;x<w;x++){
  var i=(y*w+x)*4,g=(data[i]+data[i+1]+data[i+2])/3;
  var right=(x+1<w)?Math.abs(g-(data[i+4]+data[i+5]+data[i+6])/3):0;
  var down=(y+1<h)?Math.abs(g-(data[i+w*4]+data[i+w*4+1]+data[i+w*4+2])/3):0;
  if(right>28||down>28){if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y}
 }
 if(maxX<=minX||maxY<=minY)return;
 function cap(v){return Math.max(0,Math.min(35,Math.round(v)))}
 crop.left=cap(minX/w*100-2);crop.right=cap((w-maxX)/w*100-2);
 crop.top=cap(minY/h*100-2);crop.bottom=cap((h-maxY)/h*100-2);
 el('cropLeft').value=crop.left;el('cropRight').value=crop.right;el('cropTop').value=crop.top;el('cropBottom').value=crop.bottom;
}
function useImage(){
 if(!sourceCanvas)return;
 var canvas=renderCanvas(MAX_DIM);
 canvas.toBlob(function(blob){
  if(!blob)return;
  var file=new File([blob],'invoice-'+Date.now()+'.jpg',{type:'image/jpeg'});
  close();if(callbacks.onDone)callbacks.onDone(file);
 },'image/jpeg',0.86);
}
function open(opts){callbacks=opts||{};inject();el('invoiceCameraModal').classList.add('open');showCamera()}
function editFile(file,opts){
 callbacks=opts||{};inject();el('invoiceCameraModal').classList.add('open');resetEdit();
 var img=new Image(),url=URL.createObjectURL(file);
 img.onload=function(){
  sourceCanvas=document.createElement('canvas');sourceCanvas.width=img.naturalWidth;sourceCanvas.height=img.naturalHeight;
  sourceCanvas.getContext('2d').drawImage(img,0,0);URL.revokeObjectURL(url);showEdit();
 };
 img.onerror=function(){URL.revokeObjectURL(url);fallback()};
 img.src=url;
}
window.InvoiceCamera={open:open,editFile:editFile,close:close};
})();
