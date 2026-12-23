export function summarizePlan(items) {
  const labels = items.map(p => p.needLabel.toLowerCase());
  const list = labels.length === 1
    ? labels[0]
    : labels.slice(0, -1).join(', ') + ' và ' + labels.at(-1);
  return 'Phương án gồm ' + items.length + ' món: ' + list + '.';
}
