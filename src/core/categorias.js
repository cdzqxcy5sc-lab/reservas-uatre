export const CATEGORIAS = [
  { id: 'uatre', etiqueta: 'Afiliado UATRE' },
  { id: 'cgt', etiqueta: 'Afiliado CGT' },
  { id: 'particular', etiqueta: 'Particular' },
  { id: 'cortesia', etiqueta: 'Cortesía' },
];

export function etiquetaCategoria(id) {
  if (id === 'mixta') return 'Mixta';
  return CATEGORIAS.find((c) => c.id === id)?.etiqueta ?? '';
}
