// Return a bounded subset of the current search. No further provider calls.
export function withAlternatives(chosen, products, placements) {
  const selected = chosen.productIds.map((id) =>
    products.find((p) => p.id === id),
  );
  const urls = new Set(selected.map((p) => p.productUrl));
  return selected.map((p) => {
    const seen = new Set(urls);
    const alternatives = products
      .filter(
        (q) =>
          q.needId === p.needId && q.category === p.category && q.id !== p.id,
      )
      .sort((a, b) => a.priceVnd - b.priceVnd)
      .filter((q) => {
        if (seen.has(q.productUrl)) return false;
        seen.add(q.productUrl);
        return true;
      })
      .slice(0, 5)
      .map(
        ({
          id,
          needId,
          category,
          title,
          priceVnd,
          productUrl,
          imageUrl,
          source,
        }) => ({
          id,
          needId,
          category,
          title,
          priceVnd,
          productUrl,
          imageUrl,
          source,
        }),
      );
    return {
      ...p,
      placement: placements.find((x) => x.productId === p.id),
      alternatives,
    };
  });
}
