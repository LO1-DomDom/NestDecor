import test from "node:test";
import assert from "node:assert/strict";
import { generateBundles, rng } from "../src/ai/optimizer.js";
import {
  validateBundle,
  preferencesSchema,
  enforceAnalysis,
  validateSelection,
} from "../src/ai/domain.js";
import { priceVnd, normalizeProducts, safeUrl } from "../src/ai/providers.js";
const prefs = {
  budgetVnd: 1000000,
  minItems: 2,
  maxItems: 4,
  style: "Modern",
  shoppingPreference: "balanced",
  required: [],
  excluded: [],
  keep: [],
  replace: [],
  prompt: "",
};
const fixture = () => {
  const needs = Array.from({ length: 6 }, (_, i) => ({
    id: `n${i}`,
    priority: i === 0 ? "required" : "optional",
  }));
  const products = needs.flatMap((n, i) =>
    Array.from({ length: 4 }, (_, j) => ({
      id: `p${i}_${j}`,
      needId: n.id,
      priceVnd: 100000 + i * 20000 + j * 50000,
    })),
  );
  return { needs, products };
};
test("500 seeded cases preserve constraints and deterministic results", () => {
  const random = rng(10);
  for (let k = 0; k < 500; k++) {
    const { needs, products } = fixture();
    const p = {
      ...prefs,
      budgetVnd: 250000 + Math.floor(random() * 1600000),
      shoppingPreference: ["more", "balanced", "fit"][k % 3],
    };
    const a = generateBundles(needs, products, p, {
      seed: k,
      maxAttempts: 60,
      timeLimitMs: 100000,
    });
    const b = generateBundles(needs, products, p, {
      seed: k,
      maxAttempts: 60,
      timeLimitMs: 100000,
    });
    assert.deepEqual(a.bundles, b.bundles);
    assert.ok(a.bundles.length >= 1 && a.bundles.length <= 10);
    for (const bundle of a.bundles) {
      assert.equal(validateBundle(bundle, needs, products, p), bundle.totalVnd);
      if (p.shoppingPreference === "more")
        assert.equal(bundle.productIds.length, a.stats.maxCount);
    }
  }
});
test("exact minimum budget and no silent count relaxation", () => {
  const { needs, products } = fixture();
  assert.throws(
    () => generateBundles(needs, products, { ...prefs, budgetVnd: 100000 }),
    (e) =>
      e.code === "BUDGET_INFEASIBLE" &&
      e.details.minimumRequiredBudgetVnd === 220000,
  );
  assert.throws(
    () => generateBundles(needs, [], prefs),
    (e) => e.code === "REQUIRED_PRODUCT_UNAVAILABLE",
  );
  assert.throws(
    () => generateBundles(needs.slice(0, 1), products, prefs),
    (e) => e.code === "ITEM_COUNT_INFEASIBLE",
  );
});
test("minimum-cost fallback with zero sampling", () => {
  const { needs, products } = fixture();
  const x = generateBundles(needs, products, prefs, { maxAttempts: 0 });
  assert.ok(x.bundles.length);
  x.bundles.forEach((b) => validateBundle(b, needs, products, prefs));
});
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
test("required categories restored and exclusions enforced", () => {
  const p = { ...prefs, required: ["lamp"], keep: ["chair"] };
  const a = enforceAnalysis(
    {
      roomSummary: "room",
      needs: [
        {
          id: "chair",
          category: "chair",
          searchQuery: "chair",
          priority: "optional",
          action: "add",
          reason: "test",
        },
      ],
    },
    p,
  );
  assert.deepEqual(
    a.needs.map((n) => n.category),
    ["lamp"],
  );
});
test("AI cannot invent IDs, coordinates or duplicate placements", () => {
  const bundles = [{ id: "b1", productIds: ["p1"] }],
    place = {
      productId: "p1",
      anchorX: 0.5,
      anchorY: 0.5,
      placementHint: "here",
      reason: "why",
      status: "suggested",
    },
    v = { selectedBundleId: "b1", summary: "x", placements: [place] };
  assert.equal(validateSelection(v, bundles, []).placements.length, 1);
  assert.throws(() =>
    validateSelection({ ...v, selectedBundleId: "bad" }, bundles, []),
  );
  assert.throws(() =>
    validateSelection(
      { ...v, placements: [{ ...place, anchorX: 1.5 }] },
      bundles,
      [],
    ),
  );
  assert.throws(() =>
    validateSelection({ ...v, placements: [place, place] }, bundles, []),
  );
  assert.throws(
    () => validateSelection({ ...v, selectedBundleId: null }, bundles, []),
    (e) => e.code === "NO_SUITABLE_BUNDLE",
  );
  assert.equal(
    validateSelection({ ...v, placements: [] }, bundles, []).placements[0]
      .status,
    "uncertain",
  );
});
test("strict price and URL normalization", () => {
  assert.equal(
    priceVnd({ price: "199.000 ₫", extracted_price: 199000 }),
    199000,
  );
  for (const row of [
    { price: "$10", extracted_price: 10 },
    { price: "từ 199.000 ₫", extracted_price: 199000 },
    { price: "199.000 ₫ / tháng", extracted_price: 199000 },
    { price: "100 ₫", extracted_price: -100 },
    { price: "100 ₫", extracted_price: 1.5 },
  ])
    assert.equal(priceVnd(row), null);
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
    normalizeProducts([row, row], { id: "lamp", category: "lamp" }).length,
    1,
  );
});


import parsePlan from '../scripts/plan-options.js';
import {isAccessory} from '../src/ai/product-filter.js';
test('CLI supports custom preferences without silently relaxing limits',()=>{
  const options=['room.png','--consent','--refine','--preview'];
  const {fields}=parsePlan(options);
  assert.equal(fields.minItems,'4');
  assert.equal(fields.maxItems,'6');
  assert.equal(fields.style,'minimalism');
  const user=parsePlan([...options,'--min','2','--max','3','--style','auto','--budget','1250000','--prompt','Đọc sách']);
  assert.deepEqual(user.fields,{budgetVnd:'1250000',minItems:'2',maxItems:'3',style:'auto',prompt:'Đọc sách'});
  for(const pair of [['--min','7'],['--max','13'],['--budget','-1'],['--style','bad'],['--promt','wrong']])
    assert.throws(()=>parsePlan([...options,...pair]));
  assert.throws(()=>parsePlan(['room.png']));
});
test('Drop DIY branch from actual scenario before optimizer, retain potted tree',()=>{
  const row={price:'30.250 ₫',extracted_price:30250,thumbnail:'https://images.example/tree.jpg',product_link:'https://shop.example/tree'};
  const bad='Cây nhân tạo xanh Trang trí cành hoa Trang trí hoa nhân tạo DIY Đảng Phòng cưới Trang trí nhà';
  const good='Cây nhân tạo nguyên chậu trang trí phòng khách';
  const products=normalizeProducts([{...row,title:bad},{...row,title:good,product_link:'https://shop.example/pot'}],{id:'need_2',category:'plant'});
  assert.deepEqual(products.map(p=>p.title),[good]);
});
test('Distinguish accessories from complete items with extras',()=>{
  for(const [category,part,complete] of [
    ['lamp','Bóng đèn LED','Đèn cây đứng kèm bóng đèn LED'],
    ['chair','Vỏ bọc ghế màu trắng','Ghế gỗ tặng đệm ghế'],
    ['shelf','Pát đỡ kệ inox','Kệ gỗ treo tường bao gồm pát đỡ kệ'],
    ['table','Đèn bàn học','Bàn trà gỗ'],
    ['cushion','Vỏ gối cotton','Gối tựa kèm vỏ gối']
  ]){
    assert.ok(isAccessory(part.normalize('NFD'),category));
    assert.ok(!isAccessory(complete,category));
  }
});

import {optimizeWithBudget} from '../src/ai/budget.js';
test('Budget diagnostics preserve the exact minimum and make no extra calls by default',async()=>{
  const needs=[{id:'a',priority:'required',category:'lamp',searchQuery:'đèn'}];
  let calls=0;
  const products=[{id:'p1',needId:'a',priceVnd:3500000}];
  const p={...prefs,minItems:1,budgetVnd:3000000};
  const run=enabled=>optimizeWithBudget(needs,products,p,async()=>{calls++;return [];},enabled);
  await assert.rejects(run(false),e=>e.code==='BUDGET_INFEASIBLE' && e.details.minimumRequiredBudgetVnd===3500000 && e.message.includes('500.000'));
  assert.equal(calls,0);
  await assert.rejects(run(true),e=>e.code==='BUDGET_INFEASIBLE');
  assert.equal(calls,1);
});
test('Search at most twice while preserving four items and the required category',async()=>{
  const needs=['chair','table','lamp','rug'].map((category,i)=>({id:category,category,searchQuery:category,priority:i?'optional':'required'}));
  const products=needs.map(({id},i)=>({id:'p'+i,needId:id,priceVnd:[1800000,1500000,500000,400000][i]}));
  const p={...prefs,minItems:4,maxItems:6,budgetVnd:3000000};
  let calls=0;
  await assert.rejects(optimizeWithBudget(needs,products,p,async()=>{calls++;return [];},true),e=>e.code==='BUDGET_INFEASIBLE');
  assert.equal(calls,2);
  calls=0;
  const result=await optimizeWithBudget(needs,products,p,async n=>{
    calls++;
    return [{id:'new'+n.id,needId:n.id,priceVnd:850000}];
  },true);
  assert.equal(calls,2);
  for(const bundle of result.bundles){
    assert.equal(bundle.productIds.length,4);
    assert.ok(bundle.productIds.includes('newchair'));
    assert.ok(bundle.totalVnd<=p.budgetVnd);
  }
});

import {publicSummary} from '../src/ai/listing.js';
test('Ignore placeholder sofa, unit price, mismatched amount and deposit before ranking',()=>{
  const sofa={title:'Ghế Sofa Da Cao Cấp Phòng Khách KS-CC-15005 (Vải bố/ Vải nhung nỉ/ Giả Da)',
    product_link:'https://shop.example/sofa',thumbnail:'https://images.example/sofa.jpg',extracted_price:1,price:'1 đ'};
  const real={...sofa,price:'950.000 ₫',extracted_price:950000};
  const rows=[sofa,{...real,price:'1 đ'},{...real,price:'950.000 ₫/m²'},
    {...real,title:'Đặt cọc ghế sofa'},real];
  const products=normalizeProducts(rows,{id:'need_2',category:'chair'});
  assert.deepEqual(products.map(x=>x.priceVnd),[950000]);
  for (const amount of [98000,374000,1450000]) {
    assert.equal(priceVnd({price:amount.toLocaleString('vi-VN')+' đ',extracted_price:amount}),amount);
  }
});
test('Do not show internal IDs in a plan summary',()=>{
  const items=['rug','lamp','table','chair'].map(category=>({category}));
  const text=publicSummary('Gói bundle_10 gồm thảm P5, đèn P9, bàn P1 và sofa P1',items);
  assert.match(text,/thảm, đèn, bàn, ghế/);
  assert.doesNotMatch(text,/bundle|P1/);
  assert.equal(publicSummary('Đèn tạo ánh sáng dịu.',items),'Đèn tạo ánh sáng dịu.');
});
