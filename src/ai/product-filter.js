// Reject titles advertising components as the main product. Word boundaries
// use padded tokens because JS regex \b does not handle Vietnamese accents.
const accessory = {
  plant: ['cành hoa','cành lá','cành cây giả','cành cây nhân tạo','hạt giống','chậu không cây','chậu trồng cây','artificial stem','plant pot only'],
  lamp: ['bóng đèn','đui đèn','chụp đèn','chân đèn','dây nguồn đèn','lamp shade','light bulb','đèn cầy','lồng đèn trung thu','không có đèn'],
  shelf: ['kệ cpu','kệ máy tính cpu','kệ để cpu','kệ đỡ cpu','kệ case máy tính','ke góc','ke đỡ kệ','pát đỡ','giá đỡ kệ','chân kệ','thanh đỡ kệ','shelf bracket'],
  chair: ['cắm trại','câu cá','dã ngoại','camping','fishing chair','vỏ bọc ghế','áo ghế','áo trùm ghế','đệm ghế','nệm ghế','chân ghế','chair cover','seat cushion','bọc ghế co giãn','sofa bơm hơi','ghế bơm hơi','ghế đồ chơi'],
  table: ['chân bàn','khăn trải bàn','tấm lót bàn','mặt bàn rời','đèn bàn','bàn phím','bàn chải','desk lamp','table lamp','tablecloth','bàn thờ','bộ bàn thờ'],
  cushion: ['vỏ gối','áo gối','vỏ bọc gối','pillowcase','cushion cover'],
  curtain: ['thanh treo rèm','móc rèm','khoen rèm','dây buộc rèm','curtain rod'],
  rug: ['miếng dán thảm','băng keo dán thảm','rug tape'],
  clock: ['kim đồng hồ','máy đồng hồ','bộ máy đồng hồ','clock movement']
};
export function isAccessory(title,category){
  const t=' '+String(title).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
  // Don't disqualify complete items just because they mention included hardware.
  const main=t.split(/ (?:kèm|tặng|bao gồm|đi kèm|không kèm|with|includes) /u)[0]+' ';
  if(category==='plant' && main.includes(' diy ') && !main.includes(' nguyên chậu ')) return true;
  return (accessory[category] || []).some(word=>main.includes(' '+word+' '));
}

// "Đèn" also describes tools. Require evidence of room lighting for specific lamp queries.
export function roomLighting(title, query = '') {
  const words = s => ' ' + String(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim() + ' ';
  const t = words(title);
  if (/ (?:đèn pin|đèn soi trứng|phát hiện trứng|ấp trứng|kiểm tra trứng|nến trứng|egg candler|egg candling|flashlight|đèn pha xe|đèn xe|đèn đội đầu|đèn khám|đèn soi tiền|đèn bắt muỗi|đèn câu cá|đèn cắm trại|đèn bể cá|đèn hồ cá|đèn hơ móng|đèn trợ sáng) /u.test(t)) return false;
  const floor = / (?:đèn (?:cây|đứng|sàn|trụ đứng|led đứng)|floor lamp|standing lamp) /u;
  const q = words(query);
  if (floor.test(q)) return floor.test(t);
  if (/ (?:đèn bàn|đèn để bàn|đèn học|desk lamp|table lamp) /u.test(q))
    return / (?:đèn bàn|đèn để bàn|đèn học|đèn đọc sách|desk lamp|table lamp) /u.test(t);
  return true;
}
