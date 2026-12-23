export function listingPrice(row) {
  const n=row.extracted_price;
  if (!Number.isSafeInteger(n) || n<1000 || row.installment) return null;
  const text=String(row.price??'').normalize('NFC').trim();
  // A single VND amount only. Exclude ranges, deposits, monthly and unit prices.
  const m=text.match(/^(?:(?:VND|₫|đ)\s*)?([0-9]+|[0-9]{1,3}(?:[.,\s][0-9]{3})+)(?:[.,]00)?\s*(?:VND|₫|đ)?$/iu);
  if (!m || !/(?:VND|₫|đ)/iu.test(text) || Number(m[1].replace(/\D/g,''))!==n) return null;
  const title=String(row.title??'').normalize('NFC').toLowerCase();
  if (/đặt cọc|tiền cọc|giá liên hệ|liên hệ báo giá|giá tượng trưng|trả góp|giá mỗi mét|giá theo mét|giá 1m²|giá 1m2/u.test(title)) return null;
  return n;
}