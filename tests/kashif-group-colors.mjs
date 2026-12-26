import fs from 'node:fs';
const insp = fs.readFileSync('inspector.html','utf8');
const jo = fs.readFileSync('job_order.html','utf8');
const theme = fs.readFileSync('public/css/theme.css','utf8');
const sw = fs.readFileSync('sw.js','utf8');
let pass=0, fail=0;
const t=(name,cond)=>{ cond?pass++:fail++; console.log((cond?'PASS':'FAIL')+' '+name); };
const count=(src,re)=>(src.match(re)||[]).length;

// inspector: 4 inspection labels + 2 inspection buttons; 2 work labels + 2 work buttons
t('inspector inspection group on 6 controls', count(insp,/group-inspection/g)===6);
t('inspector work group on 4 controls', count(insp,/group-work/g)===4);
// job_order: same grouping in closing panel
t('job_order inspection group on 6 controls', count(jo,/group-inspection/g)===6);
t('job_order work group on 4 controls', count(jo,/group-work/g)===4);
// identity colors only: existing vars, distinct per group
t('inspection uses identity info color', /\.group-inspection[^{]*\{[^}]*var\(--c-info\)/.test(theme));
t('work uses identity accent color', /\.group-work[^{]*\{[^}]*var\(--c-accent\)/.test(theme));
t('group controls get 2px frame', /\.group-inspection select[^{]*\{[^}]*border:\s*2px solid var\(--c-info\)/.test(theme)
  && /\.group-work select[^{]*\{[^}]*border:\s*2px solid var\(--c-accent\)/.test(theme));
t('no new hex colors in group rules', !/\.group-(inspection|work)[^{]*\{[^}]*#[0-9a-fA-F]{3,8}/.test(theme));
t('dark readable soft backgrounds', theme.includes('--c-info-soft') && theme.includes('--c-success-soft'));
t('cache bumped past v8.26', !sw.includes('v8.26'));
console.log(`\n${pass}/${pass+fail}`);
process.exit(fail?1:0);
