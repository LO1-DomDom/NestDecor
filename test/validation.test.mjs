import test from "node:test";
import assert from "node:assert/strict";
import {
  preferencesSchema,
  validateAnalysis,
} from "../src/ai/domain.js";
import { normalizeProducts, safeUrl } from "../src/ai/providers.js";
import { listingPrice } from "../src/ai/listing.js";
const prefs = {
  budgetVnd: 1000000,
  minItems: 2,
  maxItems: 4,
  style: "Modern",
  required: [],
  excluded: [],
  keep: [],
  replace: [],
  prompt: "",
};

test("rejects inconsistent preferences", () => {
  assert.equal(
    preferencesSchema.safeParse({ ...prefs, minItems: 6 }).success,
    false,
  );
  assert.equal(
    preferencesSchema.safeParse({
      ...prefs,
      required: ["lamp"],
      keep: ["lamp"],
    }).success,
    false,
  );
  assert.equal(
    preferencesSchema.safeParse({ ...prefs, budgetVnd: 1.5 }).success,
    false,
  );
});
test("strict price and URL normalization", () => {
  assert.equal(
    listingPrice({ price: "199.000 ₫", extracted_price: 199000 }),
    199000,
  );
  for (const row of [
    { price: "$10", extracted_price: 10 },
    { price: "từ 199.000 ₫", extracted_price: 199000 },
    { price: "199.000 ₫ / tháng", extracted_price: 199000 },
    { price: "100 ₫", extracted_price: -100 },
    { price: "100 ₫", extracted_price: 1.5 },
  ])
    assert.equal(listingPrice(row), null);
  assert.equal(safeUrl("http://127.0.0.1"), null);
  assert.equal(safeUrl("https://localhost"), null);
  assert.equal(safeUrl("javascript:alert(1)"), null);
  const row = {
    title: "Đèn đẹp",
    price: "199.000 ₫",
    extracted_price: 199000,
    product_link: "https://shop.example/product/1",
    thumbnail: "https://images.example/1.png",
    product_id: "1",
  };
  assert.equal(
    normalizeProducts([row, row], { id: "lamp", label: "Đèn" }).length,
    1,
  );
});

test('Ignore placeholder sofa, unit price, mismatched amount and deposit before ranking',()=>{
  const sofa={title:'Ghế Sofa Da Cao Cấp Phòng Khách KS-CC-15005 (Vải bố/ Vải nhung nỉ/ Giả Da)',
    product_link:'https://shop.example/sofa',thumbnail:'https://images.example/sofa.jpg',extracted_price:1,price:'1 đ'};
  const real={...sofa,price:'950.000 ₫',extracted_price:950000};
  const rows=[sofa,{...real,price:'1 đ'},{...real,price:'950.000 ₫/m²'},
    {...real,title:'Đặt cọc ghế sofa'},real];
  const products=normalizeProducts(rows,{id:'need_2',label:'Ghế'});
  assert.deepEqual(products.map(x=>x.priceVnd),[950000]);
  for (const amount of [98000,374000,1450000]) {
    assert.equal(listingPrice({price:amount.toLocaleString('vi-VN')+' đ',extracted_price:amount}),amount);
  }
});

test("Independent need IDs and object labels without a classification", async () => {
  const { readObservation } = await import("../src/ai/observation.js");
  const observation = readObservation({
    verdict: "OK",
    observation: {
      detectedObjects: [
        { label: "Ghế cạnh cửa sổ" },
        { label: "Ghế cạnh bàn" }
      ]
    }
  });
  assert.deepEqual(observation, { detectedObjects: [
    { id: "o1", label: "Ghế cạnh cửa sổ" },
    { id: "o2", label: "Ghế cạnh bàn" }
  ] });
  assert.throws(() => readObservation({ verdict: "TOO_DARK" }),
    { rejection: "TOO_DARK" });
  const need = (id, label) => ({
    id, label, searchQuery: label, priority: "optional", action: "add"
  });
  const a = validateAnalysis({
    design: "Gỗ sáng",
    needs: [need("reading", "Ghế đọc sách"), need("work", "Ghế làm việc")]
  });
  assert.deepEqual(a.needs.map(n => n.id), ["reading", "work"]);
  assert.equal(a.design, "Gỗ sáng");
  assert.throws(() => validateAnalysis({
    design: "Gỗ sáng", needs: [need("reading", "Ghế đọc sách"), need("reading", "Ghế làm việc")]
  }));
  assert.throws(() => validateAnalysis({
    design: "Gỗ sáng", needs: [need("missing", "")]
  }));
});

test("An empty room is a valid observation", async () => {
  const { readObservation } = await import("../src/ai/observation.js");
  assert.deepEqual(
    readObservation({ verdict: "OK", observation: { detectedObjects: [] } }),
    { detectedObjects: [] }
  );
});
