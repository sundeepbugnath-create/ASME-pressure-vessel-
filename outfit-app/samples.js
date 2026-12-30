// Sample closet used only by "Try a sample closet". Never saved to anyone's data.
const SAMPLES = (() => {
  const m = (id, type, color, name, o = {}) => ({ ...Engine.mk(type, color, name), id: 'sample-' + id, status: 'own', worn: 0, ...o });
  return [
    m(1, 'tee', 'white', 'White tee'), m(2, 'tee', 'black', 'Black tee'), m(3, 'tee', 'navy', 'Striped tee', { pattern: 'stripe' }),
    m(4, 'shirt', 'lightblue', 'Oxford shirt'), m(5, 'dressshirt', 'white', 'White dress shirt'), m(6, 'polo', 'burgundy', 'Burgundy polo'), m(7, 'shirt', 'red', 'Flannel shirt', { pattern: 'check', formality: 2 }),
    m(8, 'sweater', 'grey', 'Crewneck sweater'), m(9, 'hoodie', 'charcoal', 'Zip hoodie'), m(10, 'overshirt', 'olive', 'Olive overshirt'),
    m(11, 'blazer', 'navy', 'Navy blazer'), m(12, 'coat', 'charcoal', 'Wool coat'), m(13, 'jacket', 'tan', 'Suede trucker'),
    m(14, 'jeans', 'denim', 'Straight jeans'), m(15, 'jeans', 'black', 'Black jeans'), m(16, 'chinos', 'beige', 'Khaki chinos'), m(17, 'trousers', 'grey', 'Grey wool trousers'), m(18, 'shorts', 'navy', 'Navy shorts'), m(19, 'suit', 'navy', 'Navy suit'),
    m(20, 'joggers', 'black', 'Training joggers'), m(21, 'sportstop', 'blue', 'Training top'),
    m(22, 'sneakers', 'white', 'White sneakers'), m(23, 'boots', 'brown', 'Chelsea boots'), m(24, 'dressshoes', 'black', 'Black oxfords'), m(25, 'trainers', 'grey', 'Running shoes'),
    m(26, 'belt', 'brown', 'Brown belt'), m(27, 'belt', 'black', 'Black belt'), m(28, 'watch', 'black', 'Field watch'), m(29, 'tie', 'burgundy', 'Knit tie'), m(30, 'cap', 'navy', 'Ball cap'),
    m(31, 'loafers', 'brown', 'Penny loafers', { status: 'want', price: '$140' }), m(32, 'leather', 'black', 'Leather jacket', { status: 'want', price: '$320' }), m(33, 'chinos', 'olive', 'Olive chinos', { status: 'want', price: '$65' }), m(34, 'sneakers', 'cream', 'Cream runners', { status: 'want', price: '$110' })
  ];
})();
if (typeof module !== 'undefined') module.exports = SAMPLES;
