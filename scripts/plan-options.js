const defaults = {
  budgetVnd:'3000000',minItems:'4',maxItems:'6',style:'minimalism',
  prompt:'Trang trí phòng khách trống thành không gian sinh hoạt ấm cúng, hài hòa và có tính ứng dụng cao. Ưu tiên sản phẩm hoàn chỉnh có thể sử dụng ngay.'
};
const names = {'--required':'addItems','--budget':'budgetVnd','--min':'minItems','--max':'maxItems','--style':'style','--prompt':'prompt'};
module.exports = function parse(args) {
  const [file,...rest]=args;
  const flags=new Set(), fields={...defaults};
  if (!file || file.startsWith('--')) throw Error('Cần đường dẫn ảnh.');
  for(let i=0;i<rest.length;i++){
    const flag=rest[i];
    if(flags.has(flag)) throw Error('Tham số bị lặp: '+flag);
    flags.add(flag);
    if(['--consent','--refine','--preview','--cheaper'].includes(flag)) continue;
    if(!Object.hasOwn(names,flag)) throw Error('Tham số không hợp lệ: '+flag);
    const value=rest[++i]?.trim();
    if(!value || value.startsWith('--')) throw Error('Thiếu giá trị cho '+flag);
    fields[names[flag]]=value;
  }
  if(!flags.has('--consent')) throw Error('Cần --consent để gửi ảnh tới Gemini.');
  if(!/^[1-9][0-9]{5,9}$/.test(fields.budgetVnd) || +fields.budgetVnd>1e9)
    throw Error('--budget phải từ 100000 đến 1000000000 VND, chỉ nhập chữ số.');
  if(![fields.minItems,fields.maxItems].every(v=>/^([1-9]|1[0-2])$/.test(v)) || +fields.minItems>+fields.maxItems)
    throw Error('Cần 1 ≤ --min ≤ --max ≤ 12.');
  if(!['minimalism','auto','vintage','scandinavian'].includes(fields.style))
    throw Error('--style phải là auto, minimalism, scandinavian hoặc vintage.');
  if(fields.prompt.length>500) throw Error('--prompt tối đa 500 ký tự.');
  return {file,fields,cheaper:flags.has('--cheaper'),refine:flags.has('--refine'),preview:flags.has('--preview')};
};
