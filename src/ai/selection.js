import {fail, selectionSchema, validateSelection} from './domain.js';

// IDs are local to one provider call. The API continues to use the original IDs.
export function selectionContext(bundles, products, template) {
  const included = new Set(bundles.flatMap(b=>b.productIds));
  const original = products.filter(p=>included.has(p.id));
  const short = new Map(original.map((p,i)=>[p.id,'P'+(i+1)]));
  const full = new Map([...short].map(([id,alias])=>[alias,id]));
  const choices = bundles.map(b=>({...b,productIds:b.productIds.map(id=>short.get(id))}));
  const items = original.map(p=>({...p,id:short.get(p.id)}));
  const schema = structuredClone(template);
  schema.properties.rejectedProductIds={type:'array',items:{type:'string',enum:[...full.keys()]}};
  schema.properties.selectedBundleId={type:'string',enum:[...choices.map(b=>b.id),'NONE']};
  schema.properties.placements.items.properties.productId={type:'string',enum:[...full.keys()]};
  schema.properties.placements.maxItems=Math.max(...choices.map(b=>b.productIds.length));
  return {choices,items,schema,full};
}

export function readChoice(raw, ctx, warnings) {
  const id=raw?.selectedBundleId;
  if(id===null || id==='NONE') fail('NO_SUITABLE_BUNDLE','Chưa có phương án phù hợp với yêu cầu.');
  const chosen=ctx.choices.find(b=>b.id===id);
  if(!chosen) fail('AI_SELECTION_INVALID','Mã phương án không hợp lệ.',{detail:'UNKNOWN_BUNDLE_ID'});
  const rows=Array.isArray(raw.placements)?raw.placements:[];
  const valid=[];
  let foreign=0, duplicate=0, malformed=0;
  const groups=new Map(chosen.productIds.map(pid=>[pid,[]]));
  for(const row of rows) {
    const group=groups.get(row?.productId);
    if(group) group.push(row);
    else foreign++;
  }
  for(const group of groups.values()) {
    if(group.length>1) {duplicate++; continue;}
    if(!group.length) continue;
    const row={...group[0]};
    if(![row.anchorX,row.anchorY].every(n=>Number.isFinite(n)&&n>=0&&n<=1)){
      if(row.status==='suggested') malformed++;
      Object.assign(row,{status:'uncertain',anchorX:null,anchorY:null});
    }
    const parsed=selectionSchema.shape.placements.element.safeParse(row);
    if(parsed.success) valid.push(parsed.data);
    else malformed++;
  }
  if(foreign || duplicate || malformed)
    warnings.push(`Bỏ qua vị trí ngoài gói: ${foreign}, nhóm bị trùng: ${duplicate}, vị trí sai định dạng: ${malformed}.`);
  // Strict validator adds uncertain placeholders only for actual bundle members.
  const result=validateSelection({...raw,placements:valid},ctx.choices,ctx.items);
  result.placements=chosen.productIds.map(pid=>result.placements.find(p=>p.productId===pid));
  return result;
}

export function restoreIds(data,ctx,bundles,products) {
  const placements=data.placements.map(p=>({...p,productId:ctx.full.get(p.productId)}));
  return validateSelection({...data,placements},bundles,products);
}
