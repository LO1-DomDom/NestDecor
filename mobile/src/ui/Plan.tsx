import React, { useState } from 'react';
import { View, Text, Image, Pressable } from 'react-native';
import { Button, green, s, Chip, mint, Link } from './kit';
import { Saved, cost, money, pick, labels } from '../types/plan';
import { Thumb, ShopLink } from './Product';
import { Alternatives } from './Alternatives';

export default function Plan({
  entry,
  change,
  save,
  editing,
  waiting,
}: {
  entry: Saved;
  change: (v: Saved) => void;
  save: () => void;
  editing?: () => void;
  waiting: boolean;
}) {
  const { result, choices, image, ratio } = entry;
  const [active, setActive] = useState(0),
    [swap, setSwap] = useState(false),
    [width, setWidth] = useState(0);
  const [broken, setBroken] = useState(false);
  const plan = result.plan;
  if (!plan?.items.length)
    return (
      <View style={s.card}>
        <Text style={s.title}>Chưa có phương án mua sắm</Text>
        <Text style={s.body}>
          {result.roomSummary ||
            'Máy chủ chỉ trả kết quả phân tích. Kiểm tra cấu hình live của backend.'}
        </Text>
        {editing && <Button text="Chỉnh yêu cầu" onPress={editing} />}
      </View>
    );
  const { items, budgetVnd } = plan;
  const total = cost(items, choices),
    remaining = budgetVnd - total;
  const count = items.filter((i) => pick(i, choices)).length;
  const item = items[active],
    product = pick(item, choices);
  const others = new Set(
    items
      .filter((it) => it.id !== item.id)
      .map((it) => pick(it, choices)?.productUrl)
      .filter((url): url is string => !!url),
  );
  const nAlt = item.alternatives?.length ?? 0;
  const choose = (id: string | null) => {
    const next = { ...choices };
    if (id === item.id) delete next[item.id];
    else next[item.id] = id;
    change({ ...entry, choices: next });
    setSwap(false);
  };
  const focus = (i: number) => {
    setActive(i);
    setSwap(false);
  };
  const height = width / ratio;
  const occupied: { x: number; y: number }[] = [];
  return (
    <>
      <View style={{ gap: 5 }}>
        <Text style={s.small}>PHƯƠNG ÁN · {count} MÓN</Text>
        <Text style={s.h}>{money(total)}</Text>
        <View
          style={{
            height: 7,
            borderRadius: 6,
            backgroundColor: '#DBE6DC',
            marginVertical: 5,
          }}
        >
          <View
            style={{
              width: `${Math.min(100, (100 * total) / budgetVnd)}%`,
              height: 7,
              borderRadius: 6,
              backgroundColor: remaining < 0 ? '#AD3528' : green,
            }}
          />
        </View>
        <Text style={[s.body, remaining < 0 && { color: '#A03525' }]}>
          {remaining < 0
            ? 'Vượt ngân sách ' + money(-remaining)
            : 'Còn ' + money(remaining) + ' trong ' + money(budgetVnd)}{' '}
          · Chưa tính phí vận chuyển
        </Text>
      </View>
      {!broken && image ? (
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{
            width: '100%',
            aspectRatio: ratio,
            backgroundColor: mint,
            borderRadius: 18,
            overflow: 'hidden',
          }}
        >
          <Image
            source={{ uri: image }}
            style={{ width: '100%', height: '100%' }}
            resizeMode="contain"
            onError={() => setBroken(true)}
          />
          {width > 0 &&
            items.map((it, i) => {
              const p = it.placement;
              if (
                !pick(it, choices) ||
                p?.status !== 'suggested' ||
                p.anchorX == null ||
                p.anchorY == null
              )
                return null;
              const x = p.anchorX * width,
                y = p.anchorY * height;
              let best = { x, y },
                score = Infinity;
              for (let r = 0; r <= 160; r += 8) {
                for (let k = 0; k < 16; k++) {
                  const a = (k * Math.PI) / 8,
                    X = Math.max(22, Math.min(width - 22, x + r * Math.cos(a))),
                    Y = Math.max(
                      22,
                      Math.min(height - 22, y + r * Math.sin(a)),
                    );
                  const value =
                    Math.hypot(X - x, Y - y) +
                    occupied.reduce(
                      (v, o) =>
                        v + 50 * Math.max(0, 44 - Math.hypot(X - o.x, Y - o.y)),
                      0,
                    );
                  if (value < score) {
                    score = value;
                    best = { x: X, y: Y };
                  }
                }
                if (score <= r + 0.01) break;
              }
              occupied.push(best);
              const len = Math.hypot(best.x - x, best.y - y);
              return (
                <React.Fragment key={it.id}>
                  {len > 18 && (
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: (x + best.x - len) / 2,
                        top: (y + best.y) / 2,
                        width: len,
                        height: 2,
                        backgroundColor: green,
                        transform: [
                          {
                            rotate: Math.atan2(best.y - y, best.x - x) + 'rad',
                          },
                        ],
                      }}
                    />
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'Vị trí ' + (i + 1)}
                    onPress={() => focus(i)}
                    style={{
                      position: 'absolute',
                      left: best.x - 22,
                      top: best.y - 22,
                      width: 44,
                      height: 44,
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 1,
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: i === active ? green : 'white',
                        width: 34,
                        height: 34,
                        borderRadius: 20,
                        borderWidth: 2,
                        borderColor: i === active ? 'white' : green,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={[
                          s.label,
                          { color: i === active ? 'white' : green },
                        ]}
                      >
                        {i + 1}
                      </Text>
                    </View>
                  </Pressable>
                </React.Fragment>
              );
            })}
        </View>
      ) : (
        <Text style={s.body}>
          Không tìm thấy ảnh gốc. Bạn vẫn có thể xem danh sách.
        </Text>
      )}
      <View style={{ gap: 4 }}>
        <Text style={s.title}>Sản phẩm đề xuất</Text>
        <Text style={s.body}>
          {image &&
          !broken &&
          items.some(
            (i) => pick(i, choices) && i.placement.status === 'suggested',
          )
            ? 'Chạm vào chấm trên ảnh hoặc chọn món bên dưới.'
            : 'Chọn một món để xem chi tiết và giá bán.'}
        </Text>
      </View>
      <View style={s.wrap}>
        {items.map((it, i) => (
          <Chip
            key={it.id}
            active={active === i}
            text={`${i + 1} · ${labels[it.category] ?? it.category}${pick(it, choices) ? '' : ' (đã bỏ)'}`}
            onPress={() => focus(i)}
          />
        ))}
      </View>
      <View style={s.card}>
        {product ? (
          <>
            <View style={s.row}>
              <Thumb key={product.id} url={product.imageUrl} />
              <View style={{ flex: 1, gap: 5 }}>
                <Text style={s.label} numberOfLines={4}>
                  {product.title}
                </Text>
                <Text style={[s.title, { color: green }]}>
                  {money(product.priceVnd)}
                </Text>
              </View>
            </View>
            {nAlt > 0 ? (
              <Button
                icon="refresh-cw"
                text={nAlt + ' lựa chọn thay thế'}
                onPress={() => setSwap(true)}
              />
            ) : (
              <Text style={s.body}>Chưa có lựa chọn thay thế phù hợp.</Text>
            )}
            <View style={s.note}>
              <Text style={s.label}>
                {product.id === item.id
                  ? item.placement.placementHint
                  : 'Dùng vị trí của món ban đầu'}
              </Text>
              <Text style={s.body}>
                {product.id === item.id
                  ? item.placement.reason
                  : product.fit || 'Kiểm tra lại kích thước trước khi mua.'}
              </Text>
            </View>
            <ShopLink product={product} />
            <View style={s.row}>
              {product.id !== item.id && (
                <Button
                  flex
                  soft
                  text="Về món gốc"
                  onPress={() => choose(item.id)}
                  disabled={others.has(item.productUrl)}
                />
              )}
              <Button
                flex
                soft
                icon="minus-circle"
                text="Bỏ món"
                onPress={() => choose(null)}
              />
            </View>
          </>
        ) : (
          <>
            <Text style={s.label}>Đã bỏ món khỏi tổng tiền</Text>
            <Button text="Chọn lại sản phẩm" onPress={() => setSwap(!swap)} />
          </>
        )}
        {swap && (
          <Alternatives
            item={item}
            current={product}
            total={total}
            budget={budgetVnd}
            choose={choose}
            close={() => setSwap(false)}
            used={others}
          />
        )}
      </View>
      {remaining < 0 && (
        <View style={[s.note, { backgroundColor: '#FFF1E7' }]}>
          <Text style={[s.label, { color: '#993920' }]}>
            Vượt ngân sách {money(-remaining)}
          </Text>
          <Text style={s.body}>Thay hoặc bỏ bớt món để lưu phương án.</Text>
        </View>
      )}
      {Object.keys(choices).length > 0 && (
        <Link
          text="Khôi phục toàn bộ gợi ý ban đầu"
          onPress={() => change({ ...entry, choices: {} })}
        />
      )}
      <Button
        text={waiting ? 'Đang lưu…' : 'Lưu phương án'}
        icon="bookmark"
        disabled={waiting || !count || remaining < 0}
        onPress={save}
      />
      <Text style={s.body}>
        {Object.keys(choices).length
          ? 'Đã chỉnh sửa danh sách trên máy. Tổng tiền được tính lại theo lựa chọn hiện tại.'
          : plan.summary}
      </Text>
      {plan.warnings?.length ? (
        <View style={s.note}>
          <Text style={s.label}>Lưu ý cho phương án ban đầu</Text>
          {[
            ...new Set(
              plan.warnings.map((w) =>
                w.includes('thumbnail')
                  ? 'Một số sản phẩm được đánh giá qua mô tả vì thiếu ảnh.'
                  : w,
              ),
            ),
          ].map((w) => (
            <Text key={w} style={s.body}>
              {w}
            </Text>
          ))}
        </View>
      ) : null}
      {editing && (
        <Button
          soft
          text="Xem đồ hiện có và chỉnh yêu cầu"
          icon="sliders"
          onPress={editing}
        />
      )}
    </>
  );
}
