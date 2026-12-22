import {categoryLabels} from './domain.js';

const names = {plant:'cây trang trí', shelf:'kệ', storage:'đồ lưu trữ'};
const describe = c => names[c] || categoryLabels[c].toLowerCase();
const money = n => n.toLocaleString('vi-VN')+' ₫';

// Use the validated purchase list only. The room analysis may describe more items.
export function planFacts(items, groups, totalVnd, budgetVnd) {
  const labels = items.map(p=>describe(p.category));
  const list = labels.length===1 ? labels[0] : labels.slice(0,-1).join(', ')+' và '+labels.at(-1);
  const included = new Set(items.map(p=>p.category));
  const skipped = groups.filter(g=>!included.has(g.category)).map(g=>({
    category:g.category, minVnd:g.minVnd,
    extraVnd:g.minVnd==null?null:Math.max(0,totalVnd+g.minVnd-budgetVnd),
  }));
  const allMinVnd = groups.every(g=>g.minVnd!=null)
    ? groups.reduce((sum,g)=>sum+g.minVnd,0) : null;
  let summary='Phương án gồm '+items.length+' món: '+list+'.';
  if (allMinVnd>budgetVnd && groups.length>items.length)
    summary+=' Với các sản phẩm đã lọc, mua đủ '+groups.length+' nhóm cần ít nhất '+money(allMinVnd)+', vượt ngân sách '+money(allMinVnd-budgetVnd)+'.';
  return {summary,skipped,allMinVnd};
}
