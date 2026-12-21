// Each solver owns its state. Only the sum is uploaded and frozen for input.
const layers = new WeakMap();

export function publish(field, data, active) {
  if (data.length !== field.data.length || data === field.data) throw new RangeError('Expected an independent field layer');
  let set = layers.get(field);
  if (!set) layers.set(field, set = new Set());
  if (active) set.add(data);
  else if (!set.delete(data)) return;
  let first = true;
  for (const layer of set) {
    if (first) field.data.set(layer);
    else for (let i = 0; i < layer.length; i++) field.data[i] += layer[i];
    first = false;
  }
  if (first) field.data.fill(0);
  field.active = !first;
  field.changed();
}
