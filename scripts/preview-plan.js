const fs=require('node:fs');
const path=require('node:path');
const sharp=require('sharp');

function escapeHtml(value){
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
module.exports=async function preview(bytes,plan){
  const nonce=require('node:crypto').randomBytes(18).toString('base64');
  const layout=require('./marker-layout');
  const {safeUrl}=await import('../src/ai/providers.js');
  const image=await sharp(bytes,{limitInputPixels:50000000}).rotate()
    .resize(1536,1536,{fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer();
  const money=n=>n.toLocaleString('vi-VN')+' ₫';
  const pins=[], rows=[];
  plan.items.forEach(({placement:p,title,priceVnd,productUrl,source},i)=>{
    const visible=p.status==='suggested' && [p.anchorX,p.anchorY].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
    if(visible) pins.push(`<i hidden style="left:${100*p.anchorX}%;top:${100*p.anchorY}%"></i><a data-x="${p.anchorX}" data-y="${p.anchorY}" href="#item${i}" aria-label="Món ${i+1}" style="left:${100*p.anchorX}%;top:${100*p.anchorY}%">${i+1}</a>`);
    const link=safeUrl(productUrl);
    const store=link ? `<a class="shop" href="${escapeHtml(link).replaceAll('"','&quot;')}" target="_blank" rel="noopener noreferrer">Xem trên trang mua sắm · ${escapeHtml(source || 'Google Shopping')} ↗</a>` : '';
    rows.push(`<article id="item${i}"><b>${i+1} · ${escapeHtml(title)}</b><strong>${money(priceVnd)}</strong>
    <p>${escapeHtml(p.placementHint)}</p><small>${visible?'Vị trí tham khảo':'Chưa có điểm trên ảnh'}</small>${store}</article>`);
  });
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'NestDecor-'));
  const file=path.join(dir,'plan.html');
  fs.writeFileSync(file,`<!doctype html><html lang="vi"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;script-src 'nonce-${nonce}';style-src 'unsafe-inline'">
  <title>NestDecor · Vị trí gợi ý</title><style>
  body{background:#f7f5ee;color:#18263b;font:16px/1.5 system-ui;margin:4vw auto;padding:0 5vw;max-width:1250px}
  header,small,strong{color:#356757;font-weight:700}h1{margin:4px 0;font-size:clamp(24px,3vw,38px)}
  main{display:grid;grid-template-columns:1.55fr 1fr;gap:32px;align-items:start}
  figure{margin:0;position:sticky;top:18px}img{width:100%;display:block;border-radius:18px}
  .shop{display:block;margin-top:10px;color:#285f50;font-weight:600}
  figure i{position:absolute;transform-origin:left center;height:2px;background:#174f41;box-shadow:0 0 2px white;pointer-events:none}
  figure i:before{content:"";position:absolute;top:-4px;left:-5px;width:7px;height:7px;border-radius:50%;background:#174f41;border:2px solid white}
  figure a{position:absolute;z-index:1;transform:translate(-50%,-50%);color:white;background:#174f41;border:3px solid white;font-weight:750;
  width:32px;line-height:32px;text-align:center;border-radius:50%;text-decoration:none;box-shadow:0 3px 12px #0006}
  article{border-radius:16px;padding:18px;background:white;margin-bottom:12px}article:target{outline:3px solid #5c8878}
  strong{display:block;margin-top:6px}p{margin:6px 0 16px} @media(max-width:740px){main{display:block}figure{position:relative;top:0;margin-bottom:20px}}
  </style><header>NestDecor · ${pins.length}/${rows.length} món có vị trí · Còn ${money(plan.budgetVnd-plan.totalVnd)} trước phí vận chuyển</header>
  <h1>${money(plan.totalVnd)} / ${money(plan.budgetVnd)}</h1><p>${escapeHtml(plan.summary)}</p>
  <main><figure><img alt="Phòng của bạn" src="data:image/jpeg;base64,${image.toString('base64')}">${pins.join('')}</figure>
  <section>${rows.join('')}</section></main><script nonce="${nonce}">(${layout.toString()})();</script></html>`,{mode:0o600});
  return file;
};
