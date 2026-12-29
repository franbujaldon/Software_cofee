export type CartLine = {
  id: string; productId: string; productName: string; optionId: string|null;
  optionName: string|null; quantity: number; note: string; unitPrice: number;
};
type CartChange = { quantity?: number; note?: string };
type MenuProduct = { id: string; name: string; price: number; options: { id: string; name: string }[] };

export function changeCartLine(lines: CartLine[], id: string, change: CartChange, locked: boolean): CartLine[] {
  if (locked || !lines.some(line => line.id === id)) return lines;
  if (change.quantity !== undefined && (!Number.isInteger(change.quantity) || change.quantity < 1 || change.quantity > 50)) return lines;
  return lines.map(line => line.id === id ? { ...line, ...change, note: change.note === undefined ? line.note : change.note.slice(0,300) } : line);
}

export function refreshCartPrices(lines: CartLine[], products: MenuProduct[]): CartLine[] {
  return lines.map(line => {
    const product = products.find(p => p.id === line.productId);
    if (!product) return line;
    const option = product.options.find(o => o.id === line.optionId);
    return { ...line, productName: product.name, optionName: option?.name || line.optionName, unitPrice: product.price };
  });
}
