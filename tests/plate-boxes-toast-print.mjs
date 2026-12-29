import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
let pass=0,fail=0; const t=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const toastCss=read('toast.css'), toastJs=read('toast.js'), insp=read('inspector.html'), job=read('job_order.html'), theme=read('public/css/theme.css');
// toast never prints, short save duration
t('toast container hidden in print (toast.css)', /@media print[^}]*\.toast-container[^}]*display:\s*none/.test(toastCss.replace(/\n/g,' ')));
t('inspector print hides .toast-container', insp.includes('.toast-container'));
t('job_order print hides .toast-container', job.includes('.toast-container'));
t('save success toast short <=1500ms', /showSuccess\(message,\s*1[0-4]\d\d\)|showSuccess\(message,\s*1500\)/.test(insp));
t('showSuccess accepts duration', /function showSuccess\(message,\s*duration/.test(toastJs));
t('beforeprint dismisses toasts', toastJs.includes('beforeprint'));
// plate boxes clear, not clipped
t('plate inputs min height 48', /\.plate-input\s*\{[^}]*height:\s*(4[8-9]|5\d)px/.test(insp.replace(/\n/g,' ')));
t('plate letter font small enough 16-18px', /\.plate-input\.letter\s*\{[^}]*font-size:\s*(1[6-8])px/.test(insp.replace(/\n/g,' ')));
t('plate number font small enough 16-18px', /\.plate-input\.number\s*\{[^}]*font-size:\s*(1[6-8])px/.test(insp.replace(/\n/g,' ')));
t('plate line-height not clipping', /\.plate-input\s*\{[^}]*line-height:\s*(normal|1\.2)/.test(insp.replace(/\n/g,' ')));
t('plate container wraps on narrow', /\.plate-container\s*\{[^}]*flex-wrap:\s*wrap/.test(insp.replace(/\n/g,' ')));
t('plate inputs flex basis min width', /\.plate-input\s*\{[^}]*flex:\s*1 1 (3[6-9]|4\d)px/.test(insp.replace(/\n/g,' ')));
t('plate-box display boxed cells theme', /\.plate-box\s*\{[^}]*letter-spacing/.test(theme.replace(/\n/g,' ')) && theme.includes('.plate-box'));
t('clear button full row on mobile', /@media[^{]*max-width:\s*560px[^]*?\.plate-clear-btn\s*\{[^}]*flex:\s*1 1 100%/.test(insp));
console.log(`${pass}/${pass+fail}`); process.exit(fail?1:0);
